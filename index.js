/**
 * Session capability toggle — a per-session tool switchboard.
 *
 * Two independent enforcement layers, because each covers what the other
 * cannot:
 *
 *  - `tools.restrict()` on the agent scope hides tools from the model. It must
 *    run in a scoped context, and it cannot mask a tool an agent registered on
 *    its own scope.
 *  - one root-context `tools.guard()` denies execution regardless of where the
 *    tool came from, and keeps working while a visibility restriction is
 *    briefly missing.
 *
 * Policy lives in one JSON document under the profile directory, keyed by
 * session. It is deliberately not a session event: `Session.append()` cannot
 * mark an unknown event type `ignorable`, so a custom event type would make the
 * session refuse to reopen.
 *
 * Every session is eligible except those bound to a preset listed in
 * `excludePresets`, for presets that ship their own tool policy. A session
 * with no stored policy is untouched.
 */

import { homedir } from 'node:os'

import { createHttpHandler } from './lib/http.js'
import { asNodeHandler } from './lib/node-adapter.js'
import { resolveDataDir } from './lib/paths.js'
import { createRescanner } from './lib/rescan.js'
import { collectTools, createCatalogue } from './lib/catalogue.js'
import { describeTools, missingConditional } from './lib/catalog.js'
import { DEFAULT_EXCLUDED_PRESETS, forcedOff, isRestrictExempt, matchesRule, mergeDeny, normalizePolicy, normalizeRules, resolveDeny, sameNames, skipsPreset } from './lib/policy.js'
import { createFileStore } from './lib/store.js'

/** Route the browser panel talks to. */
const ROUTE = '/capability-toggle/state'
/** Path prefix the request handler strips before routing. */
const BASE_PATH = '/capability-toggle'

export const inject = ['tools', 'agents', 'webServer']

export function apply(ctx, config = {}) {
  /** sessionId -> the deny list currently installed on that agent. */
  const applied = new Map()
  /** sessionId -> the disposer lifting that agent's restriction. */
  const lifters = new Map()

  const excludedPresets =
    Array.isArray(config?.excludePresets) && config.excludePresets.length > 0
      ? config.excludePresets.filter((id) => typeof id === 'string' && id !== '')
      : DEFAULT_EXCLUDED_PRESETS

  /**
   * Machine-specific vocabulary.
   *
   * Only the tools that ship with the Host are curated in `lib/catalog.js`;
   * every other tool is grouped by its own name prefix. These two maps let an
   * installation rename a bucket or a single tool without editing code, which
   * is where an environment-specific inventory belongs.
   */
  const vocab = {
    labels: config?.labels !== null && typeof config?.labels === 'object' ? config.labels : {},
    groups: config?.groups !== null && typeof config?.groups === 'object' ? config.groups : {},
  }

  /**
   * Tools this installation never offers in a session it manages.
   *
   * Each entry is an exact name or a `prefix*` pattern. Unlike a stored policy
   * these cannot be switched on from the panel, and they apply to a session
   * whose policy is still empty — which is what makes them a guarantee rather
   * than a default.
   */
  const alwaysDeny = normalizeRules(config?.alwaysDeny)

  /**
   * Resolve the directory that holds `policies.json`.
   *
   * `DSH_PROFILE_DIR` is set for shells the Host spawns, but not reliably on the
   * Host process itself, so fall back through `DSH_HOME`/`DSH_PROFILE`. An
   * explicit `config.dir` wins over all of them. Without any usable directory
   * the store stays in memory and says so.
   */
  const dataDir = resolveDataDir(config, process.env, homedir())
  const store = createFileStore({ dir: dataDir })

  if (dataDir === null) {
    warn('no profile directory could be resolved; policies will not persist')
  } else {
    ctx.logger?.info?.(`[capability-toggle] storing policies in ${dataDir}`)
  }

  function warn(message, error) {
    ctx.logger?.warn?.(`[capability-toggle] ${message}`, error)
  }

  /** The preset a live agent is composed from, when the registry is available. */
  function presetOf(agent) {
    try {
      const presets = ctx.get?.('agentPresets')
      return presets?.composedPreset?.(agent.ctx) ?? undefined
    } catch {
      // A missing registry must not break the switchboard; the session simply
      // stays eligible.
      return undefined
    }
  }

  /** Whether this session is owned by another plugin's tool policy. */
  function outOfScope(agent) {
    return skipsPreset(presetOf(agent), excludedPresets)
  }

  /**
   * Find the live agent behind a session id.
   *
   * `agents.get()` is the direct route, but the id the browser panel sends does
   * not always match the key the registry stores, so fall back to a scan before
   * concluding the session is not live. Getting this wrong is not cosmetic: the
   * panel would silently report the global catalogue instead of the session's
   * own tools.
   */
  function findAgent(sessionId) {
    try {
      const direct = ctx.agents.get(sessionId)
      if (direct !== undefined) return direct
    } catch {
      // Fall through to the scan.
    }
    try {
      for (const agent of ctx.agents.list()) {
        if (agent?.id === sessionId || agent?.session?.id === sessionId) return agent
      }
    } catch {
      // No registry to scan.
    }
    return undefined
  }

  function readPolicy(sessionId) {
    try {
      return normalizePolicy(store.get(sessionId))
    } catch (error) {
      warn(`could not read the policy for ${sessionId}`, error)
      return { disabled: [] }
    }
  }

  /**
   * The tools one session can actually reach.
   *
   * The global catalogue alone is wrong for this panel: built-in tools live in
   * the preset scope, so every session would otherwise report the same handful
   * of globally registered plugins. The session's own composed view is the
   * accurate answer, and the global layer is kept as the fallback for a session
   * that has no live agent yet.
   *
   * @param {import('@deepseek-ai/dsh-agent').Agent | undefined} agent
   * @param {readonly string[]} [alsoInclude]
   *   Names to keep in the list even though they are currently masked away.
   *   Without this a tool the user switched off would vanish from the panel and
   *   could never be switched back on.
   * @returns {Array<{ name: string, label: string, group: object, description: string | undefined }>}
   */
  function sessionTools(agent, alsoInclude = []) {
    /** @type {Map<string, { name: string, description: string | undefined }>} */
    const collected = new Map()

    const remember = (schema) => {
      const name = schema?.name
      if (typeof name !== 'string' || name === '' || collected.has(name)) return
      collected.set(name, {
        name,
        description: typeof schema.description === 'string' ? schema.description : undefined,
      })
    }

    // The session's composed view is what the model really sees. It is used on
    // its own: unioning the global catalogue in would show every session the
    // same plugin list on top of its real tools, which is exactly the confusion
    // this panel is meant to remove.
    //
    // The reader lives in lib/catalogue.js because DSH 0.3 replaced
    // `tools.schemas(scope)` with `tools.getAll(scope)`; isolating the version
    // matrix keeps that break unit-tested instead of silently emptying the panel.
    // DSH 0.4 keeps `getAll(scope)` and documents `scope` as the viewing scope,
    // i.e. the agent itself — which is why `agent` is tried before `agent.ctx`.
    let catalogue
    try {
      catalogue = createCatalogue(ctx.tools)
    } catch (error) {
      warn('this Host exposes neither ctx.tools.getAll() nor ctx.tools.schemas()', error)
      return []
    }

    let resolved = false
    if (agent !== undefined) {
      for (const candidate of [agent, agent.ctx]) {
        try {
          const definitions = collectTools(catalogue.list(candidate))
          if (definitions.length > 0) {
            for (const definition of definitions) remember(definition)
            resolved = true
            break
          }
        } catch {
          // Try the next shape; the Host has changed this signature before.
        }
      }
    }

    // A session with no live agent has no composed view to read, so the global
    // catalogue is the only honest answer left. The panel labels it as such.
    if (!resolved) {
      try {
        for (const definition of collectTools(catalogue.list())) remember(definition)
      } catch (error) {
        warn('could not read the global tool catalogue', error)
      }
    }

    for (const name of alsoInclude) {
      if (typeof name === 'string' && name !== '' && !collected.has(name)) {
        collected.set(name, { name, description: undefined })
      }
    }

    // Labels and buckets are resolved on the Host so the browser only renders
    // what it is told. That keeps the environment-specific mapping in one place
    // instead of duplicating a grouping table into the client bundle.
    return describeTools([...collected.values()], vocab)
  }

  function dropRestriction(sessionId) {
    const lift = lifters.get(sessionId)
    if (lift !== undefined) {
      try {
        lift()
      } catch {
        // The agent scope may already be torn down; nothing is left to lift.
      }
      lifters.delete(sessionId)
    }
    applied.delete(sessionId)
  }

  /**
   * Reconcile one agent's visible tools with its stored policy.
   *
   * Never throws: this runs from the serial `agent/created` listener, where a
   * rejection would fail session creation, and from request handlers.
   */
  function applyAgent(agent) {
    const sessionId = agent.id

    if (outOfScope(agent)) {
      // The preset that owns this session already controls its tool surface;
      // a second restriction could only narrow it and confuse the panel.
      dropRestriction(sessionId)
      return
    }

    const policy = readPolicy(sessionId)
    const previous = applied.get(sessionId)

    // Lift first: `restrict()` throws on a name this session does not have, so
    // the deny set has to be checked against the session's own catalogue — a
    // name left behind by an uninstalled plugin must not break the whole mask.
    dropRestriction(sessionId)
    const catalog = sessionTools(agent)
    const known = catalog.map((tool) => tool.name)
    const deny = mergeDeny(known, resolveDeny(policy.disabled, known), forcedOff(known, alwaysDeny))
    if (deny.length < policy.disabled.length) {
      // A name the Host reserves for `restrict()` (DSH 0.4: `run_code`) is not
      // "unreachable": the guard still denies its execution, so it is filtered
      // out here instead of being reported as dropped.
      const dropped = policy.disabled.filter((name) => !deny.includes(name) && !isRestrictExempt(name))
      if (dropped.length > 0) warn(`ignoring ${dropped.length} tool(s) this session cannot reach: ${dropped.join(', ')}`)
    }

    if (previous !== undefined && sameNames(previous, deny)) return
    if (deny.length === 0) return

    try {
      // `deny` never names a Host-reserved entry: DSH 0.4 throws for `run_code`
      // and one rejected name would fail this whole mask (lib/policy.js filters it).
      lifters.set(sessionId, agent.ctx.tools.restrict({ deny }))
      applied.set(sessionId, deny)
    } catch (error) {
      // An inactive context, or a name that vanished between the catalogue read
      // and the call. The guard below still denies execution.
      warn(`could not restrict the tools of ${sessionId}`, error)
    }
  }

  ctx.on('agent/created', ({ agent }) => {
    applyAgent(agent)
  })

  ctx.on('agent/disposed', ({ agent }) => {
    dropRestriction(agent.id)
  })

  // A plugin that loads later — or an MCP server that connects mid-session —
  // adds tools that never existed when the mask was installed. Without this
  // rescan those tools would stay visible no matter what the panel says.
  //
  // Our own `restrict()` emits `tools/change` too, so the rescanner refuses to
  // re-enter and one pass cannot start the next.
  const rescan = createRescanner({
    list: () => ctx.agents.list(),
    apply: (agent) => applyAgent(agent),
    onError: warn,
  })
  ctx.on('tools/change', () => rescan.run())

  // Execution-side denial. Registered once on the plugin context, so it lives
  // as long as the plugin and covers every agent — including tools registered
  // on an agent scope that `restrict()` cannot mask.
  ctx.tools.guard((exec) => {
    try {
      const agent = exec.agent
      if (agent === undefined) return undefined
      // A session owned by an excluded preset keeps its own policy; denying
      // here would overrule that preset instead of staying out of its way.
      if (outOfScope(agent)) return undefined
      // Configuration beats a stored policy: a forced-off tool is denied even
      // when the session's own list is empty.
      if (matchesRule(exec.name, alwaysDeny)) {
        return `tool "${exec.name}" is disabled for every session by configuration`
      }
      const { disabled } = readPolicy(agent.id)
      if (disabled.length === 0) return undefined
      if (!disabled.includes(exec.name)) return undefined
      return `tool "${exec.name}" is switched off for this session`
    } catch {
      return undefined
    }
  })

  const handler = createHttpHandler({
    basePath: BASE_PATH,
    store: {
      get: (sessionId) => readPolicy(sessionId),
      set: async (sessionId, disabled) => {
        await store.set(sessionId, disabled)
        const agent = findAgent(sessionId)
        if (agent !== undefined) applyAgent(agent)
      },
    },
    listTools: (sessionId) => sessionTools(findAgent(sessionId), readPolicy(sessionId).disabled),
    // Native tools that only register under some compositions (read_image needs
    // an attachment store and an image-capable route). Reporting the absence
    // turns "where did the second image tool go?" into a one-line explanation.
    missing: (sessionId) => {
      const present = new Set(sessionTools(findAgent(sessionId)).map((tool) => tool.name))
      return missingConditional(present, vocab)
    },
    liveOf: (sessionId) => findAgent(sessionId) !== undefined,
    forcedOf: (sessionId) =>
      forcedOff(
        sessionTools(findAgent(sessionId)).map((tool) => tool.name),
        alwaysDeny,
      ),
    ownershipOf: (sessionId) => {
      const agent = findAgent(sessionId)
      if (agent === undefined) return undefined
      return { outOfScope: outOfScope(agent), preset: presetOf(agent) ?? null }
    },
  })

  // A `resource` route only ever sees GET and HEAD — the carrier answers every
  // other method 405 before matching — so the panel's save goes through a raw
  // `handler` route instead.
  //
  // `auth` states the admission policy explicitly. DSH 0.3 defaults an
  // undeclared route to `"required"`, which a browser fetch from the panel does
  // not satisfy with its bare same-origin request: it answered 401 and the
  // switchboard looked broken. The route only reads and writes one session's
  // disabled-tool list inside the profile, so it needs the same reach the panel
  // already has. `anonymous` is therefore the honest declaration — the page is
  // still behind whatever authentication the carrier applies to the app itself.
  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: ROUTE,
      handler: asNodeHandler(handler),
      auth: 'anonymous',
    }),
  )

  // Sessions already live when this plugin loads never receive `agent/created`.
  for (const agent of ctx.agents.list()) applyAgent(agent)

  ctx.effect(() => () => {
    for (const sessionId of [...lifters.keys()]) dropRestriction(sessionId)
  })
}
