/**
 * Read the tool catalogue across DSH versions.
 *
 * DSH 0.3 replaced `tools.schemas(scope)` with `tools.getAll(scope)`: the old
 * method returned projected JSON schemas, the new one returns the tool
 * definitions themselves. Both carry `name` and `description`, so one reader
 * covers both instead of the plugin silently reporting an empty catalogue after
 * an upgrade — which is exactly what happened at 0.3.0-rc.1, where every
 * `schemas()` call threw and the panel fell back to the global list.
 *
 * `getAll` is preferred: it is the supported surface, and a Host that exposes
 * both should be read the new way.
 *
 * Pure apart from the injected service, so the version matrix is unit-tested.
 */

/**
 * @typedef {object} ToolCatalogue
 * @property {(scope?: unknown) => Array<{ name?: string, description?: string }>} list
 *   List the tools visible to `scope`, or the unscoped catalogue when omitted.
 * @property {'getAll' | 'schemas'} read
 *   Which Host method answered, for diagnostics.
 */

/**
 * Build a catalogue reader over a `ctx.tools` service.
 *
 * @param {{ getAll?: Function, schemas?: Function } | undefined} service
 * @returns {ToolCatalogue}
 * @throws Error when the service exposes neither method, so a future rename
 *   fails loudly instead of degrading to an empty panel.
 */
export function createCatalogue(service) {
  if (service !== null && typeof service === 'object') {
    if (typeof service.getAll === 'function') {
      return { read: 'getAll', list: (scope) => (scope === undefined ? service.getAll() : service.getAll(scope)) }
    }
    if (typeof service.schemas === 'function') {
      return { read: 'schemas', list: (scope) => (scope === undefined ? service.schemas() : service.schemas(scope)) }
    }
  }
  throw new Error('this Host exposes neither ctx.tools.getAll() nor ctx.tools.schemas()')
}

/**
 * Reduce tool definitions or projected schemas to the fields the panel needs.
 *
 * A definition may omit `description`; a projected schema always has one. Both
 * shapes are accepted so the reader does not care which method answered.
 *
 * @param {Iterable<{ name?: unknown, description?: unknown }>} entries
 * @returns {Array<{ name: string, description: string | undefined }>}
 */
export function collectTools(entries) {
  const collected = new Map()
  for (const entry of entries ?? []) {
    const name = entry?.name
    if (typeof name !== 'string' || name === '' || collected.has(name)) continue
    collected.set(name, {
      name,
      description: typeof entry.description === 'string' ? entry.description : undefined,
    })
  }
  return [...collected.values()]
}
