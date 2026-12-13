import assert from 'node:assert/strict'
import { test } from 'node:test'

import { collectTools, createCatalogue } from '../lib/catalogue.js'

/** A Host that exposes only the pre-0.3 surface. */
const legacyService = (calls) => ({
  schemas: (scope) => {
    calls.push(scope)
    return [{ name: 'read', description: 'Read a file' }]
  },
})

/** A Host that exposes only the 0.3+ surface. */
const modernService = (calls) => ({
  getAll: (scope) => {
    calls.push(scope)
    return [{ name: 'read', description: 'Read a file' }]
  },
})

test('the 0.3 surface is preferred when a Host exposes both', () => {
  const calls = []
  const both = {
    getAll: (scope) => {
      calls.push(['getAll', scope])
      return [{ name: 'new' }]
    },
    schemas: (scope) => {
      calls.push(['schemas', scope])
      return [{ name: 'old' }]
    },
  }
  const catalogue = createCatalogue(both)
  assert.equal(catalogue.read, 'getAll')
  assert.equal(catalogue.list()[0].name, 'new')
  assert.deepEqual(calls, [['getAll', undefined]])
})

test('a 0.3 Host is read through getAll', () => {
  const calls = []
  const catalogue = createCatalogue(modernService(calls))
  assert.equal(catalogue.read, 'getAll')
  assert.equal(catalogue.list('agent')[0].name, 'read')
  assert.deepEqual(calls, ['agent'])
})

test('a pre-0.3 Host still works through schemas', () => {
  // The regression that broke the plugin at 0.3.0-rc.1: only `schemas` was read,
  // so an upgraded Host threw on every call.
  const calls = []
  const catalogue = createCatalogue(legacyService(calls))
  assert.equal(catalogue.read, 'schemas')
  assert.equal(catalogue.list('agent')[0].name, 'read')
  assert.deepEqual(calls, ['agent'])
})

test('an unscoped read passes no argument, not an explicit undefined', () => {
  // `getAll(undefined)` and `getAll()` are the same call in JS, but a Host that
  // counts arguments would see a difference; keep the unscoped path clean.
  let received = 'unset'
  const catalogue = createCatalogue({
    getAll: (...args) => {
      received = args.length
      return []
    },
  })
  catalogue.list()
  assert.equal(received, 0)
})

test('a Host with neither method fails loudly instead of panel becoming empty', () => {
  for (const broken of [{}, null, undefined, { getAll: 'not a function' }]) {
    assert.throws(() => createCatalogue(broken), /neither ctx\.tools\.getAll\(\) nor ctx\.tools\.schemas\(\)/)
  }
})

test('collectTools keeps name and description from definitions', () => {
  assert.deepEqual(collectTools([{ name: 'read', description: 'Read a file' }]), [
    { name: 'read', description: 'Read a file' },
  ])
})

test('collectTools tolerates a missing description', () => {
  assert.deepEqual(collectTools([{ name: 'x' }]), [{ name: 'x', description: undefined }])
})

test('collectTools drops nameless and empty entries', () => {
  assert.deepEqual(collectTools([null, 42, {}, { name: '' }, { name: 'ok' }]), [
    { name: 'ok', description: undefined },
  ])
})

test('collectTools deduplicates by name, keeping the first', () => {
  const tools = collectTools([
    { name: 'read', description: 'first' },
    { name: 'read', description: 'second' },
  ])
  assert.equal(tools.length, 1)
  assert.equal(tools[0].description, 'first')
})

test('collectTools survives a non-iterable input', () => {
  assert.deepEqual(collectTools(undefined), [])
  assert.deepEqual(collectTools(null), [])
})
