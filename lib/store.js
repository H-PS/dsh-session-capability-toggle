/**
 * Durable per-session policy storage: one JSON document under the profile
 * directory, read once at load and rewritten atomically on every change.
 *
 * A plugin installed by linking a workspace directory cannot resolve the Host's
 * bundled packages, so this module deliberately imports nothing from DSH and
 * uses only Node built-ins.
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { normalizePolicy } from './policy.js'

const FILE = 'policies.json'

/**
 * @param {{ dir: string | null }} options directory to hold `policies.json`,
 *   or null to keep policies in memory only.
 */
export function createFileStore(options) {
  const { dir } = options
  /** sessionId -> disabled tool names */
  const memory = new Map()
  let file = null

  if (typeof dir === 'string' && dir !== '') {
    file = join(dir, FILE)
    try {
      mkdirSync(dir, { recursive: true })
      const parsed = JSON.parse(readFileSync(file, 'utf8'))
      if (parsed !== null && typeof parsed === 'object') {
        for (const [sessionId, value] of Object.entries(parsed)) {
          const policy = normalizePolicy(value)
          if (policy.disabled.length > 0) memory.set(sessionId, policy.disabled)
        }
      }
    } catch {
      // A missing or unreadable file simply means no session has a policy yet;
      // a damaged one must never stop the plugin from loading.
    }
  }

  /** Serialises writes so overlapping saves cannot interleave. */
  let tail = Promise.resolve()

  function persist() {
    const snapshot = {}
    for (const [sessionId, disabled] of memory) snapshot[sessionId] = { disabled }
    const body = JSON.stringify(snapshot, null, 2)

    tail = tail
      .then(() => {
        if (file === null) return
        const temporary = `${file}.tmp`
        writeFileSync(temporary, body, 'utf8')
        renameSync(temporary, file)
      })
      .catch(() => {
        // Losing a write costs persistence, not correctness: the in-memory
        // value still governs this Host's behaviour.
      })

    return tail
  }

  return {
    get(sessionId) {
      const disabled = memory.get(sessionId)
      return { disabled: disabled === undefined ? [] : [...disabled] }
    },

    async set(sessionId, disabled) {
      const policy = normalizePolicy({ disabled })
      if (policy.disabled.length === 0) memory.delete(sessionId)
      else memory.set(sessionId, policy.disabled)
      await persist()
    },
  }
}
