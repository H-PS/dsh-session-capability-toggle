import { test } from 'node:test'
import assert from 'node:assert/strict'

import { DEFAULT_EXCLUDED_PRESETS, forcedOff, matchesRule, mergeDeny, normalizePolicy, normalizeRules, resolveDeny, sameNames, skipsPreset } from '../lib/policy.js'

test('normalizePolicy returns an empty policy for null', () => {
  assert.deepEqual(normalizePolicy(null), { disabled: [] })
})

test('normalizePolicy returns an empty policy for undefined', () => {
  assert.deepEqual(normalizePolicy(undefined), { disabled: [] })
})

test('normalizePolicy drops non-string, blank, and duplicate names and sorts the rest', () => {
  const policy = normalizePolicy({ disabled: ['b', 'a', 'a', '', '   ', 3, null, undefined, ' a '] })
  assert.deepEqual(policy, { disabled: ['a', 'b'] })
})

test('normalizePolicy ignores a non-array disabled field', () => {
  assert.deepEqual(normalizePolicy({ disabled: 'web_search' }), { disabled: [] })
})

test('normalizePolicy caps the number of stored names', () => {
  const many = Array.from({ length: 5000 }, (_, i) => `tool-${i}`)
  const policy = normalizePolicy({ disabled: many })
  assert.equal(policy.disabled.length, 2000)
})

test('resolveDeny keeps only names the agent actually has', () => {
  assert.deepEqual(resolveDeny(['a', 'b'], ['b', 'c']), ['b'])
})

test('resolveDeny returns nothing when no stored name is known', () => {
  assert.deepEqual(resolveDeny(['gone'], ['b', 'c']), [])
})

test('resolveDeny returns nothing when the known set is empty', () => {
  assert.deepEqual(resolveDeny(['a'], []), [])
})

test('resolveDeny tolerates missing policy and known inputs', () => {
  assert.deepEqual(resolveDeny(undefined, ['a']), [])
  assert.deepEqual(resolveDeny(['a'], undefined), [])
})

test('resolveDeny removes duplicates and keeps a deterministic order', () => {
  assert.deepEqual(resolveDeny(['b', 'a', 'b'], ['a', 'b']), ['a', 'b'])
})

test('sameNames treats a different order as the same mask', () => {
  assert.equal(sameNames(['a', 'b'], ['b', 'a']), true)
})

test('sameNames detects an added name', () => {
  assert.equal(sameNames(['a'], ['a', 'b']), false)
})

test('sameNames detects a removed name', () => {
  assert.equal(sameNames(['a', 'b'], ['a']), false)
})

test('sameNames treats two empty masks as equal', () => {
  assert.equal(sameNames([], []), true)
})

test('skipsPreset leaves the heart preset alone by default', () => {
  assert.deepEqual(DEFAULT_EXCLUDED_PRESETS, ['heart'])
  assert.equal(skipsPreset('heart'), true)
})

test('skipsPreset leaves every other preset eligible', () => {
  assert.equal(skipsPreset('coding'), false)
  assert.equal(skipsPreset('standard'), false)
})

test('skipsPreset treats a missing preset as eligible', () => {
  assert.equal(skipsPreset(undefined), false)
  assert.equal(skipsPreset(null), false)
  assert.equal(skipsPreset(''), false)
})

test('skipsPreset honours a custom exclusion list', () => {
  assert.equal(skipsPreset('heart', ['chat']), false)
  assert.equal(skipsPreset('chat', ['chat']), true)
})

test('skipsPreset tolerates a malformed exclusion list', () => {
  assert.equal(skipsPreset('heart', null), false)
  assert.equal(skipsPreset('heart', 'heart'), false)
})

test('matchesRule matches an exact name', () => {
  assert.equal(matchesRule('web_search', ['web_search']), true)
  assert.equal(matchesRule('web_search', ['web_fetch']), false)
})

test('matchesRule matches a prefix pattern and nothing longer', () => {
  assert.equal(matchesRule('memory_recall', ['memory_*']), true)
  assert.equal(matchesRule('memory_', ['memory_*']), true)
  // A bare prefix must not swallow a name that merely starts with the stem.
  assert.equal(matchesRule('memories', ['memory_*']), false)
})

test('matchesRule degrades on junk input', () => {
  assert.equal(matchesRule('', ['x']), false)
  assert.equal(matchesRule(undefined, ['x']), false)
  assert.equal(matchesRule(42, ['x']), false)
  assert.equal(matchesRule('x', null), false)
  assert.equal(matchesRule('x', 'x'), false)
  assert.equal(matchesRule('x', ['', null, 3]), false)
})

test('normalizeRules trims, drops blanks, and de-duplicates', () => {
  assert.deepEqual(normalizeRules([' memory_* ', 'memory_*', '', '   ', 3, null, 'pco_*']), ['memory_*', 'pco_*'])
})

test('normalizeRules returns nothing for a non-array', () => {
  for (const bad of [null, undefined, 'memory_*', 42, { 0: 'x' }]) {
    assert.deepEqual(normalizeRules(bad), [])
  }
})

test('forcedOff lists matched catalogue names in catalogue order', () => {
  const known = ['read', 'memory_recall', 'memory_navigate', 'web_search']
  assert.deepEqual(forcedOff(known, ['memory_*']), ['memory_recall', 'memory_navigate'])
})

test('forcedOff reports nothing when the rules match nothing here', () => {
  assert.deepEqual(forcedOff(['read', 'write'], ['memory_*']), [])
  assert.deepEqual(forcedOff(['read'], []), [])
  assert.deepEqual(forcedOff(null, ['memory_*']), [])
})

test('mergeDeny unions the lists in catalogue order without duplicates', () => {
  const known = ['a', 'b', 'c', 'd']
  assert.deepEqual(mergeDeny(known, ['c'], ['a', 'c']), ['a', 'c'])
})

test('mergeDeny ignores names the session cannot reach', () => {
  assert.deepEqual(mergeDeny(['a'], ['a', 'gone']), ['a'])
})

test('mergeDeny tolerates missing lists', () => {
  assert.deepEqual(mergeDeny(['a', 'b'], null, undefined, ['b']), ['b'])
  assert.deepEqual(mergeDeny(null, ['a']), [])
})

