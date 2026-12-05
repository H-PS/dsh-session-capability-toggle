import assert from 'node:assert/strict'
import { test } from 'node:test'

import { CORE, OTHER, TIERS, describeTool, describeTools, missingConditional } from '../lib/catalog.js'

const byName = (tools) => Object.fromEntries(tools.map((tool) => [tool.name, tool]))

test('a Host tool lands in the native tier with a curated label', () => {
  const { label, group } = describeTool('read')
  assert.equal(label, '读取文件')
  assert.equal(group.id, 'native:fs')
  assert.equal(group.title, '文件')
  assert.equal(group.native, true)
})

test('the two tiers are named and ordered 原生能力 then 插件能力', () => {
  assert.equal(TIERS.native.title, '原生能力')
  assert.equal(TIERS.plugin.title, '插件能力')
  assert.ok(TIERS.native.order < TIERS.plugin.order)
})

test('native tools carry the native tier on their bucket', () => {
  const { group } = describeTool('subagent')
  assert.equal(group.tier, TIERS.native.id)
  assert.equal(group.tierTitle, '原生能力')
  assert.equal(group.tierOrder, TIERS.native.order)
})

test('an installed plugin tool lands in the plugin tier, titled by its prefix', () => {
  // The point of the derived tier: a plugin nobody anticipated still lands in a
  // bucket, and its title is its own prefix rather than a guess.
  const { label, group } = describeTool('acme_widget_deploy')
  assert.equal(label, 'acme_widget_deploy')
  assert.equal(group.id, 'plugin:acme')
  assert.equal(group.title, 'acme')
  assert.equal(group.native, false)
  assert.equal(group.tier, TIERS.plugin.id)
  assert.equal(group.tierTitle, '插件能力')
})

test('no Chinese name is invented for an unrecognised tool', () => {
  // A wrong translation is worse than the identifier: it hides what the tool is.
  for (const name of ['acme_widget_deploy', 'foo_bar', 'zeta']) {
    assert.equal(describeTool(name).label, name)
  }
})

test('plugin buckets sort after every native bucket', () => {
  const tools = describeTools([{ name: 'zzz_tool_a' }, { name: 'zzz_tool_b' }, { name: 'read' }])
  assert.deepEqual(tools.map((tool) => tool.group.id), ['native:fs', 'plugin:zzz', 'plugin:zzz'])
  assert.deepEqual(
    tools.map((tool) => tool.group.tier),
    ['native', 'plugin', 'plugin'],
  )
})

test('single-member plugin buckets fold into 其它, still inside the plugin tier', () => {
  const tools = describeTools([{ name: 'read' }, { name: 'lonely_tool' }])
  const lonely = byName(tools).lonely_tool
  assert.equal(lonely.group.id, `plugin:${OTHER.id}`)
  assert.equal(lonely.group.title, '其它')
  assert.equal(lonely.group.tier, 'plugin')
})

test('multi-member plugin buckets keep their own heading', () => {
  const tools = describeTools([{ name: 'gm_search' }, { name: 'gm_record' }])
  assert.deepEqual(tools.map((tool) => tool.group.id), ['plugin:gm', 'plugin:gm'])
  assert.equal(tools[0].group.title, 'gm')
})

test('a native tool is never folded away, even alone in its bucket', () => {
  const tools = describeTools([{ name: 'read' }, { name: 'gm_search' }, { name: 'gm_record' }])
  assert.equal(byName(tools).read.group.id, 'native:fs')
})

test('a plugin tool with no namespace falls back to the plugin core bucket', () => {
  const { group, label } = describeTool('totallyunknown')
  assert.equal(group.id, `plugin:${CORE.id}`)
  assert.equal(group.tier, 'plugin')
  assert.equal(group.native, false)
  assert.equal(label, 'totallyunknown')
})

test('describeTool degrades on junk input', () => {
  for (const bad of [undefined, null, 42, '']) {
    const { group, label } = describeTool(bad)
    assert.equal(group.id, `plugin:${CORE.id}`)
    assert.equal(label, '')
  }
})

test('config overrides rename a plugin group without touching code', () => {
  const { group } = describeTool('gm_search', { groups: { gm: '记忆插件' } })
  assert.equal(group.title, '记忆插件')
  assert.equal(group.id, 'plugin:gm')
})

test('config overrides rename a native group too', () => {
  const { group } = describeTool('read', { groups: { fs: '我的文件' } })
  assert.equal(group.title, '我的文件')
  assert.equal(group.id, 'native:fs')
})

test('config overrides rename a single tool', () => {
  assert.equal(describeTool('read', { labels: { read: '读' } }).label, '读')
  assert.equal(describeTool('acme_x', { labels: { acme_x: '部署' } }).label, '部署')
})

test('overrides only apply to the names they list', () => {
  assert.equal(describeTool('write', { labels: { read: '读' } }).label, '写入文件')
  assert.equal(describeTool('acme_x', { groups: { other: 'x' } }).group.title, 'acme')
})

test('malformed overrides are ignored rather than thrown on', () => {
  for (const bad of [null, undefined, 'nope', 42, { labels: null, groups: 'x' }]) {
    assert.doesNotThrow(() => describeTool('read', bad))
    assert.equal(describeTool('read', bad).label, '读取文件')
  }
})

test('describeTools keeps native buckets ordered by the curated order', () => {
  const tools = describeTools([{ name: 'skill' }, { name: 'read' }, { name: 'subagent' }])
  assert.deepEqual(
    tools.map((tool) => tool.group.id),
    ['native:fs', 'native:agent', 'native:skill'],
  )
})

test('describeTools preserves every other field of the tool', () => {
  const [tool] = describeTools([{ name: 'read', description: 'read a file' }])
  assert.equal(tool.description, 'read a file')
  assert.equal(tool.label, '读取文件')
})

test('describeTools tolerates a non-array input', () => {
  assert.deepEqual(describeTools(undefined), [])
  assert.deepEqual(describeTools(null), [])
})

test('every tool carries a complete bucket descriptor', () => {
  const tools = describeTools([{ name: 'read' }, { name: 'gm_search' }, { name: 'gm_record' }])
  for (const tool of tools) {
    for (const field of ['id', 'title', 'tier', 'tierTitle']) {
      assert.equal(typeof tool.group[field], 'string', `${tool.name} is missing group.${field}`)
    }
    for (const field of ['order', 'tierOrder']) {
      assert.equal(Number.isFinite(tool.group[field]), true, `${tool.name} is missing group.${field}`)
    }
  }
})

test('a published bundle tool is curated but still a plugin capability', () => {
  // analyzeImage arrives with dsh-providers-hub, not with the Host, so it must
  // not sit in the native tier even though its label is known.
  const { label, group } = describeTool('analyzeImage')
  assert.equal(label, '分析图片')
  assert.equal(group.tier, TIERS.plugin.id)
  assert.equal(group.id, 'plugin:image')
  assert.equal(group.native, false)
})

test('a curated plugin bucket is never folded into 其它', () => {
  const tools = describeTools([{ name: 'read' }, { name: 'analyzeImage' }])
  assert.equal(byName(tools).analyzeImage.group.id, 'plugin:image')
})

test('an uncurated single-member plugin bucket still folds into 其它', () => {
  const tools = describeTools([{ name: 'read' }, { name: 'acme_only_one' }])
  assert.equal(byName(tools).acme_only_one.group.id, `plugin:${OTHER.id}`)
})

test('a conditional native tool is reported missing with its label and reason', () => {
  const [entry] = missingConditional(new Set(['read', 'grep']))
  assert.equal(entry.name, 'read_image')
  assert.equal(entry.label, '读取图片')
  assert.equal(typeof entry.hint, 'string')
  assert.ok(entry.hint.length > 0)
})

test('a conditional native tool that is registered is not reported', () => {
  assert.deepEqual(missingConditional(new Set(['read_image'])), [])
})

test('missingConditional honours label overrides and tolerance', () => {
  const [overridden] = missingConditional(new Set(), { labels: { read_image: '看图' } })
  assert.equal(overridden.label, '看图')
  assert.equal(missingConditional(undefined).length, 1)
  assert.equal(missingConditional(new Set()).length, 1)
})
