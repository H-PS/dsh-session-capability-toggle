/**
 * One rescan pass over every live agent.
 *
 * `tools/change` fires whenever any tool set changes — including from our own
 * `tools.restrict()`, which is called from the pass itself. Without a
 * reentrancy flag one pass would start the next one and the plugin would spin.
 *
 * Errors are reported and swallowed: a rescan runs from an event listener where
 * a rejection would surface as a broken tool change, and one bad agent must not
 * stop the rest from being reconciled.
 */

/**
 * @param {object} options
 * @param {() => Iterable<object>} options.list live agents
 * @param {(agent: object) => void} options.apply reconcile one agent
 * @param {(message: string, error?: unknown) => void} [options.onError]
 * @returns {{ run: () => boolean, isRunning: () => boolean }}
 *   `run()` reports whether the pass actually executed.
 */
export function createRescanner(options) {
  const { list, apply, onError } = options
  let running = false

  return {
    isRunning: () => running,

    run() {
      if (running) return false
      running = true
      try {
        for (const agent of list()) {
          try {
            apply(agent)
          } catch (error) {
            onError?.('could not reconcile an agent during a rescan', error)
          }
        }
        return true
      } catch (error) {
        onError?.('could not list the live agents', error)
        return false
      } finally {
        running = false
      }
    },
  }
}
