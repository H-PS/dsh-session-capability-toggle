import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

/**
 * The browser bundle is served as a single file, so it carries its own copy of
 * the bucket-folding step. That copy knows no tool names — the Host resolves
 * labels, buckets and tiers (lib/catalog.js) and sends them with the snapshot —
 * so these tests feed it the Host's shape and check it only rearranges.
 */

const CLIENT = new URL('../client.js', import.meta.url)

async function loadClientGrouping() {
  const source = await readFile(CLIENT, 'utf8')
  const start = source.indexOf('// --- group:start')
  const end = source.indexOf('// --- group:end')
  assert.ok(start >= 0 && end > start, 'client.js must keep the group markers')
  const body = source.slice(source.indexOf('\n', start) + 1, end)
  const factory = new Function(`${body}\nreturn { groupTools, groupByTier }`)
  return factory()
}

const names = (group) => group.tools.map((tool) => tool.name)
const allNames = (groups) => groups.flatMap(names)

/** A tool as the Host sends it: label, bucket and tier already resolved. */
const tool = (name, bucketId, order, tier = 'plugin', tierOrder = 1, extra = {}) => ({
  name,
  label: `label:${name}`,
  group: {
    id: bucketId,
    title: `title:${bucketId}`,
    order,
    tier,
    tierTitle: `tier:${tier}`,
    tierOrder,
  },
  ...extra,
})

const TOOLS = [
  tool('read', 'native:fs', 10, 'native', 0),
  tool('write', 'native:fs', 10, 'native', 0),
  tool('gm_search', 'plugin:gm', 500),
  tool('gm_record', 'plugin:gm', 500),
  tool('lonely_tool', 'plugin:other', 999, 'plugin', 1, { description: '唯一一个' }),
]

test('groupTools buckets by the bucket the Host sent', async () => {
  const { groupTools } = await loadClientGrouping()
  const groups = groupTools(TOOLS, new Set(), '')

  assert.deepEqual(
    groups.map((group) => group.id),
    ['native:fs', 'plugin:gm', 'plugin:other'],
  )
  assert.equal(groups[0].title, 'title:native:fs')
  assert.deepEqual(allNames(groups).sort(), ['gm_record', 'gm_search', 'lonely_tool', 'read', 'write'])
})

test('groupTools keeps the Host bucket order rather than inventing one', async () => {
  const { groupTools } = await loadClientGrouping()
  const groups = groupTools(
    [tool('b_x', 'plugin:b', 500), tool('a_x', 'plugin:a', 500), tool('c_x', 'plugin:c', 10)],
    new Set(),
    '',
  )
  assert.deepEqual(
    groups.map((group) => group.id),
    ['plugin:c', 'plugin:a', 'plugin:b'],
  )
})

test('groupTools puts every native bucket before every plugin bucket', async () => {
  const { groupTools } = await loadClientGrouping()
  const groups = groupTools(
    [tool('acme_x', 'plugin:acme', 500), tool('read', 'native:fs', 10, 'native', 0)],
    new Set(),
    '',
  )
  assert.deepEqual(
    groups.map((group) => group.tier),
    ['native', 'plugin'],
  )
})

test('groupTools reports how many are switched off', async () => {
  const { groupTools } = await loadClientGrouping()
  const groups = groupTools(TOOLS, new Set(['gm_search']), '')
  assert.equal(groups.find((group) => group.id === 'plugin:gm').offCount, 1)
})

test('groupTools sorts switched-off tools to the top of their bucket', async () => {
  const { groupTools } = await loadClientGrouping()
  const groups = groupTools(TOOLS, new Set(['gm_record']), '')
  assert.deepEqual(names(groups.find((group) => group.id === 'plugin:gm')), ['gm_record', 'gm_search'])
})

test('groupTools filters on name, label and description', async () => {
  const { groupTools } = await loadClientGrouping()
  assert.deepEqual(allNames(groupTools(TOOLS, new Set(), 'gm_')).sort(), ['gm_record', 'gm_search'])
  assert.deepEqual(allNames(groupTools(TOOLS, new Set(), 'label:gm_search')), ['gm_search'])
  assert.deepEqual(allNames(groupTools(TOOLS, new Set(), '唯一')), ['lonely_tool'])
})

test('groupTools returns nothing for a query that matches nothing', async () => {
  const { groupTools } = await loadClientGrouping()
  assert.deepEqual(groupTools(TOOLS, new Set(), 'zzzz'), [])
})

test('groupTools ignores surrounding whitespace in the query', async () => {
  const { groupTools } = await loadClientGrouping()
  assert.deepEqual(allNames(groupTools(TOOLS, new Set(), '  gm_search  ')), ['gm_search'])
})

test('groupTools survives a tool the Host did not bucket', async () => {
  // A defensive path only: an unbucketed row must still render somewhere.
  const { groupTools } = await loadClientGrouping()
  const groups = groupTools([{ name: 'bare' }], new Set(), '')
  assert.equal(groups[0].id, 'plugin:other')
  assert.deepEqual(names(groups[0]), ['bare'])
})

test('groupByTier folds buckets into two sections with counts', async () => {
  const { groupTools, groupByTier } = await loadClientGrouping()
  const tiers = groupByTier(groupTools(TOOLS, new Set(['gm_search']), ''))

  assert.deepEqual(
    tiers.map((tier) => tier.id),
    ['native', 'plugin'],
  )
  assert.equal(tiers[0].title, 'tier:native')
  assert.equal(tiers[0].count, 2)
  assert.equal(tiers[1].count, 3)
  assert.equal(tiers[1].offCount, 1)
  assert.deepEqual(
    tiers[1].buckets.map((bucket) => bucket.id),
    ['plugin:gm', 'plugin:other'],
  )
})

test('groupByTier on an empty list yields no sections', async () => {
  const { groupByTier } = await loadClientGrouping()
  assert.deepEqual(groupByTier([]), [])
})

test('the client bundle carries no tool namespace table', async () => {
  // The regression this guards: an environment-specific grouping table crept
  // back into the client, which would mis-group every other installation.
  const source = await readFile(CLIENT, 'utf8')
  const start = source.indexOf('// --- group:start')
  const end = source.indexOf('// --- group:end')
  const body = source.slice(start, end)
  for (const leaked of ['gm:', 'team_task', 'workbuddy', 'codex', 'chatgpt_connectors', 'schedule_']) {
    assert.equal(body.includes(leaked), false, `client grouping must not name "${leaked}"`)
  }
})
