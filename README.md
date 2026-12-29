# dsh-session-capability-toggle

Choose which tools one conversation may use, from a switch under the message
composer. Per session, persisted to disk, enforced twice: the model cannot see a
switched-off tool, and cannot call it even if it tries.

- **Two-tier catalogue** — tools shipped by the Host are curated by name
  ("原生能力"); everything else is grouped by its own name prefix ("插件能力").
  Only the native tier is curated, so an installation nobody anticipated still
  gets honest English headings instead of wrong translations. A curated
  third-party tool (for example `analyzeImage` from `dsh-providers-hub`) keeps its
  Chinese label but stays in the plugin tier — a bundle anyone can install is
  not a Host capability.
- **Conditional tools explained** — `read_image` only registers when the
  composition has an attachment store and an image-capable route. When it is
  absent, the panel says so instead of showing an unexplained gap.
- **Two enforcement layers** — `tools.restrict()` hides a tool from the model's
  tool list and schema; one root-context `tools.guard()` denies execution, which
  also covers tools a plugin registered on the agent's own scope (those cannot be
  masked).
- **Survives restarts** — one JSON document under the profile directory, keyed by
  session. Not a session event: `Session.append()` cannot mark an unknown event
  type `ignorable`, and a session carrying one refuses to reopen.
- **Stays out of the way** — a session bound to a preset in `excludePresets`
  (default: `heart`) keeps its own tool policy: no restriction, guard allows,
  the panel is not rendered, writes answer `409`.

## Install

The bundle registers itself through `cordis.patch.yml`:

```yaml
- insert:
    - id: session-capability-toggle
      name: 'dsh-session-capability-toggle'
      config:
        excludePresets: [heart]
```

An ESM plugin is cached, so a change to `index.js` or `client.js` needs a Host
restart. Data lands in `<profile>/.session-capability-toggle/policies.json`.

## Configuration

```yaml
config:
  excludePresets: [heart]     # presets that own their own tool surface

  alwaysDeny:                 # forced off everywhere, in every session
    - 'memory_*'
    - 'personality_*'

  groups:                     # rename a bucket (native or derived)
    chatgpt: ChatGPT 连接器
  labels:                     # rename one tool
    chatgpt_connectors_call: 调用连接器
```

`alwaysDeny` differs from switching a tool off by hand in three ways: it applies
to a session with no stored policy at all, the checkbox is locked in the panel,
and it is never written to `policies.json` — so removing the entry brings the
tool back with no leftover state.

Both `groups` and `labels` are optional and ignore unknown keys.

## The two tiers

| tier | what belongs to it | headings |
|---|---|---|
| 原生能力 | tools the Host itself ships (file, shell, network, subagent, schedule, job, goal, interaction, image, environment, skill, workflow, session, document, runtime) | curated Chinese names |
| 插件能力 | every other tool — plugins, MCP servers, third-party bundles | the tool's own name prefix, verbatim |

A derived bucket with a single member folds into 其它, so one stray tool does not
get a heading of its own. The Host resolves both the label and the bucket and
sends them with the snapshot; the browser bundle holds no tool table at all, and
a test fails if one creeps back in.

## Coexistence with another guard

Two guards on one session intersect their masks: the narrower one wins, silently.
When `heart` is excluded this plugin installs nothing there, so the other guard's
policy is the only one in force. Setting `excludePresets: []` makes this plugin
manage `heart` too — stop the other guard first, or they will fight.

## Comparison

Same primitive underneath. Every implementation on this list calls
`tools.restrict()` and/or `tools.guard()`; nobody bypasses the Host.

| | dsh-gadget | dsh-quarantine | dsh-plugin-classes | this plugin |
|---|---|---|---|---|
| scope | per session | per directory ("zone") | per plugin composition | per session |
| storage | sidecar JSON | sidecar JSON | official preset registry | sidecar JSON |
| hides tool | yes (`restrict`) | yes (`restrict` + guard) | yes — plugins do not load | yes (`restrict` + guard) |
| covers agent-scope tools | no (states so) | yes (global guard) | n/a | yes (global guard) |
| catalogue model | one flat list | one flat list | n/a | two tiers + conditional-tool hints |
| forced-off list | no | no | n/a | yes |
| yields to another guard | no | no | n/a | yes (`excludePresets`) |
| real plugin isolation | no | no | **yes** | no (by design) |

Two more published plugins target this same feature — `xiafan68/dsh-capability-toggles`
and `lifeopsgo/dsh-capability-toggle-plugin`. Their listings describe a session
switchboard; one advertises session/project/global scopes. **Not verified against
their source**, so they are not in the table.

## What is worth copying from them

- **dsh-gadget** — store the *disabled* set, not the allowed set, so a tool that
  appears later is usable by default; and reinstall the mask only when it really
  changed, because every reinstall invalidates the prompt prefix. Both are here.
- **dsh-quarantine** — one root-context guard keyed on the calling agent, rather
  than one guard per agent. That is what covers agent-scope tools, and it is here.
- **dsh-plugin-classes** — the only honest route to "those plugins do not load at
  all" is `agentPresets.register()`, i.e. a separate composition per set. It is
  a real answer to a different question, and it locks the session to preset
  semantics.
- **dsh-tiered-plugin-menu** — per-session plugin *instances* is the deepest
  isolation available. It is also a much larger machine; not attempted here.

## Known limits

- **No real plugin isolation.** A plugin still loads, still runs, still writes to
  disk, and its UI is not hidden per session. Only the tool surface is governed.
  For "not loaded at all", use a separate profile / DSH_HOME.
- **Cannot mask agent-scope registrations.** `restrict()` exempts the viewing
  scope's own tools; the root guard denies them instead, so they stay visible
  while being uncallable. They are not marked in the panel.
- **Session scope only.** No project-level or global-level policy.
- **No audit trail.** Who switched what off, and when, is not recorded.
- **Rescan is a full sweep.** Every `tools/change` walks all live agents. The
  mask comparison keeps it cheap, but it is O(sessions) per change.

## Compatibility

Verified on DSH `0.2.2-rc.5`, `0.3.0-rc.1`, `0.3.0-rc.2` and `0.4.0-rc.1` (desktop
profile, Windows). Uses only public seams: `tools.restrict()`, `tools.guard()`,
`webServer.register()`, `slots`, and a profile-local JSON file. No private
loader or preset APIs, no session events.

`0.3.0-rc.1` broke two things this plugin relied on; both are handled here:

| change | effect on this plugin | handling |
|---|---|---|
| `tools.schemas()` removed | the catalogue read threw, the panel silently fell back to the global list | `lib/catalogue.js` prefers `tools.getAll()` and keeps `schemas()` as the older path; having neither is a loud error, not an empty list |
| `WebRoute.auth` defaults to `"required"` | the panel's `fetch` was answered `401` | the route declares `auth: 'anonymous'` — it only reads and writes one session's disabled-tool list, behind the Host's own application-level auth |

`0.3.0-rc.2` changes only the Computer use build cleanup (`cua-native-cleanup`);
none of it touches this plugin's seams, so no further change was needed.

`0.4.0-rc.1` was re-audited against the Host's packaged sources and API
catalogue. Every seam kept its shape — `tools.getAll(scope)` (the scope is the
agent itself), `tools.restrict(deny)`, the monotonic `tools.guard(reason)`,
`tools/change`, `agents.get/list`, `agent/created` / `agent/disposed`,
`agentPresets.composedPreset(agent.ctx)`, `webServer.register({ kind, path,
handler, auth })` and the `conversation.composer.dock` session slot with its
`sessionId` prop. One seam grew a restriction and the native inventory grew:

| change | effect on this plugin | handling |
|---|---|---|
| `tools.restrict()` reserves the PTC program entry `run_code` and throws if a deny list names it | a stored `run_code` switch would fail the whole visibility mask | `lib/policy.js` exports `RESTRICT_EXEMPT` / `isRestrictExempt` and keeps the name out of `resolveDeny` / `mergeDeny`; the execution-time guard still denies it, the same second layer that covers agent-scope tools |
| new Host tools: `apply_patch`, `str_replace_editor`, `bash`, `terminal_*`, `interrupt_agent`, `team_task_*`, `session_*`, `document_*`, `change_host`/`list_host`, `cordis_inspect` | without labels they fell into the 插件能力 tier under raw prefixes | added to `lib/catalog.js` with curated Chinese labels, plus two new native groups 会话 and 文档 |

`engines.dsh` now declares `^0.2.2-rc.5 || ^0.3.0-rc.1 || ^0.4.0-rc.1`, and
`./package.json` is exported for the 0.4 client module reader.

## Tests

```bash
npm test
```

154 cases, none needing a Host: the policy engine, the catalogue, path
resolution, the JSON store, the HTTP handler, the Node adapter and the rescan
loop are all plain functions. A few of them read `index.js` / `client.js` as
text to guard against regressions a unit test cannot see — that the route keeps
declaring its `auth`, that the catalogue goes through `lib/catalogue.js` instead
of calling a removed API directly, that the deny mask stays composed through
the helpers applying the `run_code` exemption, and that the client keeps its
0.4 slot registration. The one thing a unit test cannot prove is that a
restriction actually reaches the model — that is the verification in
`docs/DETAIL.md`.
