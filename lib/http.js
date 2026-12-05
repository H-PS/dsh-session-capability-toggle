/**
 * The plugin's small HTTP surface, expressed as a pure `Request`/`Response`
 * handler with its storage and catalogue injected.
 *
 * Keeping the transport independent of Cordis means the whole request contract
 * runs under `node --test`; the host half only has to register this function on
 * one route.
 */

import { normalizePolicy } from './policy.js'

function json(status, value, headers = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  })
}

/**
 * Build the route handler.
 *
 * @param {object} options
 * @param {{ get(sessionId: string): { disabled: string[] }, set(sessionId: string, disabled: string[]): Promise<void> }} options.store
 * @param {(sessionId: string) => Array<{ name: string, description: string }>} options.listTools
 * @param {string} options.basePath
 * @param {(sessionId: string) => { outOfScope: boolean, preset: string | null } | undefined} [options.ownershipOf]
 * @param {(sessionId: string) => boolean} [options.liveOf]
 * @param {(sessionId: string) => string[]} [options.forcedOf]
 *   Names configuration keeps off. Reported separately from `disabled` so the
 *   panel can show them as locked instead of merely unchecked.
 * @param {(sessionId: string) => Array<{ name: string, label: string, hint: string }>} [options.missing]
 *   Conditional native tools this session does not have, so the panel can say
 *   why one expected row is absent.
 */
export function createHttpHandler(options) {
  const { store, listTools, basePath, ownershipOf, liveOf, forcedOf, missing } = options

  function ownership(sessionId) {
    if (typeof ownershipOf !== 'function') return {}
    try {
      const value = ownershipOf(sessionId)
      if (value === undefined || value === null) return {}
      return { outOfScope: value.outOfScope === true, preset: value.preset ?? null }
    } catch {
      return {}
    }
  }

  function isLive(sessionId) {
    if (typeof liveOf !== 'function') return undefined
    try {
      return liveOf(sessionId) === true
    } catch {
      return undefined
    }
  }

  function forced(sessionId) {
    if (typeof forcedOf !== 'function') return []
    try {
      const value = forcedOf(sessionId)
      return Array.isArray(value) ? value.filter((name) => typeof name === 'string') : []
    } catch {
      return []
    }
  }

  function absent(sessionId) {
    if (typeof missing !== 'function') return []
    try {
      const value = missing(sessionId)
      return Array.isArray(value)
        ? value.filter((entry) => entry !== null && typeof entry === 'object' && typeof entry.name === 'string')
        : []
    } catch {
      return []
    }
  }

  async function snapshot(sessionId) {
    const policy = normalizePolicy(store.get(sessionId))
    const live = isLive(sessionId)
    const locked = forced(sessionId)
    // A forced-off tool is off either way; report it once, in `disabled`, so a
    // caller that only reads that field still sees the truth.
    const disabled = [...new Set([...policy.disabled, ...locked])].sort()
    return {
      sessionId,
      disabled,
      forced: locked,
      tools: listTools(sessionId),
      missing: absent(sessionId),
      ...(live === undefined ? {} : { live }),
      ...ownership(sessionId),
    }
  }

  return async function handle(request) {
    const url = new URL(request.url, 'http://localhost')
    const sub = url.pathname.slice(basePath.length)

    if (sub !== '/state') return json(404, { error: 'not found' })

    try {
      if (request.method === 'GET') {
        const sessionId = url.searchParams.get('sessionId')
        if (!sessionId) return json(400, { error: 'sessionId is required' })
        return json(200, await snapshot(sessionId))
      }

      if (request.method === 'POST') {
        let body
        try {
          body = JSON.parse(await request.text())
        } catch {
          return json(400, { error: 'invalid JSON body' })
        }
        if (body === null || typeof body !== 'object') {
          return json(400, { error: 'invalid JSON body' })
        }
        const sessionId = body.sessionId
        if (typeof sessionId !== 'string' || sessionId === '') {
          return json(400, { error: 'sessionId is required' })
        }

        // A session another preset owns would ignore this write, so refuse it
        // instead of storing a policy that can never take effect.
        const owner = ownership(sessionId)
        if (owner.outOfScope === true) {
          return json(409, {
            error: `this session belongs to the "${owner.preset}" preset, which owns its tool policy`,
            ...owner,
          })
        }

        const policy = normalizePolicy({ disabled: body.disabled })
        // Never store a forced-off name as a user choice: it is not one, and
        // keeping it out of the record means a later config change shows the
        // tool again instead of leaving a stale switch behind.
        const locked = new Set(forced(sessionId))
        await store.set(
          sessionId,
          policy.disabled.filter((name) => !locked.has(name)),
        )
        return json(200, await snapshot(sessionId))
      }

      return json(405, { error: 'method not allowed' }, { allow: 'GET, POST' })
    } catch (error) {
      return json(500, { error: error instanceof Error ? error.message : String(error) })
    }
  }
}
