import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

import { describeTool, describeTools } from '../lib/catalog.js'
import { RESTRICT_EXEMPT, isRestrictExempt, mergeDeny, resolveDeny } from '../lib/policy.js'

/**
 * DSH 0.4.0-rc.1 re-verified seams.
 *
 * Two things changed at that release and matter to this plugin:
 *
 *  - `tools.restrict()` now rejects the PTC program entry `run_code` in a
 *    `deny` list by throwing, and one rejected name fails the whole mask. The
 *    policy helpers keep that name out of the mask while the execution guard
 *    keeps denying it.
 *  - a batch of native tools arrived (terminal, agent-team, session query,
 *    document, host switching) and must not be mislabelled as plugin tier.
 */

const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))

test('package.json accepts the 0.4.0-rc.1 runtime and still covers older ones', () => {
  const range = manifest.engines.dsh
  for (const clause of ['^0.2.2-rc.5', '^0.3.0-rc.1', '^0.4.0-rc.1']) {
    assert.ok(range.split('||').map((part) => part.trim()).includes(clause), `engines.dsh lost ${clause}`)
  }
})

test('package.json exposes package.json for the 0.4 client module reader', () => {
  assert.equal(manifest.exports['./package.json'], './package.json')
})

test('the 0.4 restrict-exempt set is exactly the reserved PTC entry', () => {
  assert.deepEqual([...RESTRICT_EXEMPT], ['run_code'])
  assert.equal(isRestrictExempt('run_code'), true)
  assert.equal(isRestrictExempt('read'), false)
  assert.equal(isRestrictExempt(undefined), false)
})

test('resolveDeny drops the reserved entry so restrict() cannot throw', () => {
  assert.deepEqual(resolveDeny(['run_code', 'read'], ['read', 'run_code']), ['read'])
})

test('resolveDeny keeps other names even when run_code is also stored', () => {
  assert.deepEqual(resolveDeny(['run_code', 'grep', 'read'], ['read', 'grep', 'run_code']), ['read', 'grep'])
})

test('mergeDeny never emits the reserved entry from any list', () => {
  assert.deepEqual(mergeDeny(['run_code', 'read'], ['run_code'], ['run_code']), [])
  assert.deepEqual(mergeDeny(['run_code', 'read'], ['run_code', 'read']), ['read'])
})

test('only run_code is exempt: an ordinary unknown name is still filtered by known', () => {
  assert.deepEqual(mergeDeny(['read'], ['read', 'not_here']), ['read'])
})

test('0.4 file and shell tools are native with curated labels', () => {
  assert.equal(describeTool('apply_patch').group.id, 'native:fs')
  assert.equal(describeTool('str_replace_editor').group.native, true)
  assert.equal(describeTool('bash').group.id, 'native:shell')
  for (const name of ['terminal_open', 'terminal_send', 'terminal_read', 'terminal_signal', 'terminal_close', 'terminal_list']) {
    const { group, label } = describeTool(name)
    assert.equal(group.id, 'native:shell', `${name} must stay in the 执行 group`)
    assert.notEqual(label, name, `${name} needs a curated label`)
  }
})

test('0.4 agent-team and subagent control tools are native', () => {
  for (const name of [
    'interrupt_agent',
    'team_task_create',
    'team_task_list',
    'team_task_get',
    'team_task_update',
  ]) {
    const { group } = describeTool(name)
    assert.equal(group.id, 'native:agent', `${name} must stay in the 子代理 group`)
    assert.equal(group.tier, 'native')
  }
})

test('0.4 session, document, env and runtime tools are native', () => {
  assert.equal(describeTool('session_search').group.id, 'native:session')
  assert.equal(describeTool('session_event_trace').group.id, 'native:session')
  assert.equal(describeTool('document_render').group.id, 'native:document')
  assert.equal(describeTool('change_host').group.id, 'native:env')
  assert.equal(describeTool('list_host').group.id, 'native:env')
  assert.equal(describeTool('cordis_inspect').group.id, 'native:runtime')
  assert.equal(describeTool('run_code').group.id, 'native:runtime')
})

test('the session and document groups sort before the runtime group', () => {
  const tools = describeTools([
    { name: 'plugin_manager' },
    { name: 'document_render' },
    { name: 'session_search' },
    { name: 'read' },
  ])
  assert.deepEqual(
    tools.map((tool) => tool.group.id),
    ['native:fs', 'native:session', 'native:document', 'native:runtime'],
  )
})

test('index.js computes the deny mask through the helpers that apply the exemption', async () => {
  // A direct `restrict({ deny })` built from stored names would reintroduce the
  // 0.4 throw for `run_code`; pin the composition that filters it.
  const source = await readFile(new URL('../index.js', import.meta.url), 'utf8')
  assert.match(source, /mergeDeny\(known,\s*resolveDeny\(policy\.disabled,\s*known\),\s*forcedOff\(known,\s*alwaysDeny\)\)/)
  assert.match(source, /isRestrictExempt\(name\)/)
})

test('client still registers into a 0.4 slot and reads props.sessionId', async () => {
  const client = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  assert.match(client, /'conversation\.composer\.dock'/)
  assert.match(client, /props\.sessionId/)
  assert.match(client, /'\/capability-toggle\/state'/)
})
