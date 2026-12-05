import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createRescanner } from '../lib/rescan.js'

test('a rescan reconciles every live agent', () => {
  const seen = []
  const rescan = createRescanner({ list: () => ['a', 'b'], apply: (agent) => seen.push(agent) })
  assert.equal(rescan.run(), true)
  assert.deepEqual(seen, ['a', 'b'])
})

test('a rescan with no live agents is a no-op that still reports a pass', () => {
  const rescan = createRescanner({ list: () => [], apply: () => assert.fail('must not be called') })
  assert.equal(rescan.run(), true)
})

test('a nested rescan is refused, so a tool change cannot start another', () => {
  // The real hazard: apply() installs a restriction, which emits tools/change,
  // which would call run() again. Without this guard the plugin spins.
  let depth = 0
  let refused = 0
  const rescan = createRescanner({ list: () => [1], apply: () => {
    depth += 1
    assert.ok(depth < 50, 'rescan recursed without bound')
    if (!rescan.run()) refused += 1
    depth -= 1
  } })
  rescan.run()
  assert.equal(refused, 1)
})

test('the reentrancy flag clears, so a later pass still runs', () => {
  let runs = 0
  const rescan = createRescanner({ list: () => [1], apply: () => { runs += 1 } })
  rescan.run()
  rescan.run()
  assert.equal(runs, 2)
  assert.equal(rescan.isRunning(), false)
})

test('one failing agent does not stop the rest', () => {
  const seen = []
  const errors = []
  const rescan = createRescanner({
    list: () => ['a', 'b', 'c'],
    apply: (agent) => {
      if (agent === 'b') throw new Error('inactive context')
      seen.push(agent)
    },
    onError: (message, error) => errors.push([message, error.message]),
  })
  rescan.run()
  assert.deepEqual(seen, ['a', 'c'])
  assert.equal(errors.length, 1)
  assert.match(errors[0][1], /inactive context/)
})

test('a failing agent list is reported rather than thrown', () => {
  const errors = []
  const rescan = createRescanner({
    list: () => {
      throw new Error('no registry')
    },
    apply: () => {},
    onError: (message) => errors.push(message),
  })
  assert.equal(rescan.run(), false)
  assert.equal(errors.length, 1)
  assert.equal(rescan.isRunning(), false)
})

test('a rescan without an error sink still survives failures', () => {
  const rescan = createRescanner({
    list: () => ['a'],
    apply: () => {
      throw new Error('boom')
    },
  })
  assert.doesNotThrow(() => rescan.run())
  assert.equal(rescan.isRunning(), false)
})
