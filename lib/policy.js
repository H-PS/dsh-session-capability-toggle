/**
 * Pure policy helpers for the session capability toggle.
 *
 * This module imports nothing from DSH: every rule the plugin enforces is
 * decided here, so the whole decision surface is testable with `node --test`
 * and never needs a live host.
 */

/** Stored names are capped so a corrupted record cannot bloat every read. */
const MAX_NAMES = 2000

/**
 * Names the Host reserves and refuses to accept in `tools.restrict()`.
 *
 * DSH 0.4 reserves `run_code` for the PTC program entry: `tools.restrict()`
 * throws when a deny (or allow) list names it, and one rejected name fails the
 * whole visibility mask. Such a name is therefore kept out of the mask — the
 * execution-time guard still denies it when a session switches it off, which is
 * the same second layer that already covers agent-scope registrations.
 */
export const RESTRICT_EXEMPT = new Set(['run_code'])

/** Whether `name` must stay out of a `tools.restrict()` deny list. */
export function isRestrictExempt(name) {
  return typeof name === 'string' && RESTRICT_EXEMPT.has(name)
}

/**
 * Coerce a stored record into the one policy shape the plugin understands.
 *
 * Anything unrecognised collapses to "no tools disabled", which is the
 * fail-open default: a missing or damaged record must never lock a session
 * out of its tools.
 */
export function normalizePolicy(raw) {
  const list = raw !== null && typeof raw === 'object' ? raw.disabled : undefined
  if (!Array.isArray(list)) return { disabled: [] }

  const names = new Set()
  for (const entry of list) {
    if (typeof entry !== 'string') continue
    const name = entry.trim()
    if (name === '') continue
    names.add(name)
  }

  return { disabled: [...names].sort().slice(0, MAX_NAMES) }
}

/**
 * Keep only the disabled names the agent can actually offer right now.
 *
 * `tools.restrict()` throws on a name it cannot see, so the mask must be
 * intersected with the live catalogue before it is applied. Ordering follows
 * `known`, which keeps the applied mask stable across reads.
 */
export function resolveDeny(disabled, known) {
  if (!Array.isArray(disabled) || !Array.isArray(known)) return []
  const wanted = new Set(disabled)
  const result = []
  for (const name of known) {
    if (wanted.has(name) && !isRestrictExempt(name) && !result.includes(name)) result.push(name)
  }
  return result
}

/**
 * Presets this plugin must leave alone.
 *
 * A preset that ships its own tool policy (for example a personality preset
 * whose guard installs a whitelist) owns the tool surface of every session
 * bound to it. Layering a second `restrict()` on top can only narrow that
 * surface, and the panel would then advertise tools the session can never use.
 * Staying out of those sessions keeps the two policies independent instead of
 * merely compatible. Which presets are like this is installation-specific, so
 * it is a config value rather than a hardcoded rule.
 */
export const DEFAULT_EXCLUDED_PRESETS = ['heart']

/** Whether a session bound to `preset` is out of this plugin's reach. */
export function skipsPreset(preset, excluded = DEFAULT_EXCLUDED_PRESETS) {
  if (typeof preset !== 'string' || preset === '') return false
  if (!Array.isArray(excluded)) return false
  return excluded.includes(preset)
}

/** Compare two name lists as sets, so an unchanged mask is not re-applied. */
export function sameNames(left, right) {
  const a = Array.isArray(left) ? left : []
  const b = Array.isArray(right) ? right : []
  if (a.length !== b.length) return false
  const set = new Set(a)
  if (set.size !== b.length) return false
  return b.every((name) => set.has(name))
}

/**
 * Rules that are always off, whatever the session stored.
 *
 * A stored policy answers "what did the user switch off here?". This answers a
 * different question: "what must never be offered in a session this plugin
 * manages?". They are separate on purpose — a tool kept out by configuration
 * cannot be switched back on from the panel, and it stays out even for a
 * brand-new session whose policy is still empty.
 *
 * Each rule is either an exact tool name or a `prefix*` pattern.
 */
export function normalizeRules(rules) {
  if (!Array.isArray(rules)) return []
  const result = []
  for (const entry of rules) {
    if (typeof entry !== 'string') continue
    const rule = entry.trim()
    if (rule === '' || result.includes(rule)) continue
    result.push(rule)
  }
  return result
}

/** Whether `name` is excluded by any rule. */
export function matchesRule(name, rules) {
  if (typeof name !== 'string' || name === '') return false
  if (!Array.isArray(rules)) return false
  for (const rule of rules) {
    if (typeof rule !== 'string' || rule === '') continue
    if (rule.endsWith('*')) {
      if (name.startsWith(rule.slice(0, -1))) return true
    } else if (name === rule) {
      return true
    }
  }
  return false
}

/**
 * The names in `known` that the rules keep off, in catalogue order.
 *
 * Kept separate from `resolveDeny` so the panel can tell the two reasons apart:
 * the user switched it off, or configuration never offers it.
 */
export function forcedOff(known, rules) {
  if (!Array.isArray(known)) return []
  const result = []
  for (const name of known) {
    if (matchesRule(name, rules) && !result.includes(name)) result.push(name)
  }
  return result
}

/** Union of two deny lists, catalogue-ordered and de-duplicated. */
export function mergeDeny(known, ...lists) {
  if (!Array.isArray(known)) return []
  const wanted = new Set()
  for (const list of lists) {
    if (!Array.isArray(list)) continue
    for (const name of list) if (typeof name === 'string') wanted.add(name)
  }
  const result = []
  for (const name of known) {
    if (wanted.has(name) && !isRestrictExempt(name) && !result.includes(name)) result.push(name)
  }
  return result
}
