import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createFileStore } from '../lib/store.js'

async function tempDir() {
  return mkdtemp(join(tmpdir(), 'cap-toggle-'))
}

test('an unknown session reads as an empty policy', async (t) => {
  const dir = await tempDir()
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createFileStore({ dir })
  assert.deepEqual(store.get('s1'), { disabled: [] })
})

test('a stored policy is read back', async (t) => {
  const dir = await tempDir()
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createFileStore({ dir })
  await store.set('s1', ['web_search'])
  assert.deepEqual(store.get('s1'), { disabled: ['web_search'] })
})

test('a written policy survives a new store instance', async (t) => {
  const dir = await tempDir()
  t.after(() => rm(dir, { recursive: true, force: true }))
  await createFileStore({ dir }).set('s1', ['read'])
  const reopened = createFileStore({ dir })
  assert.deepEqual(reopened.get('s1'), { disabled: ['read'] })
})

test('stored junk is normalised rather than trusted', async (t) => {
  const dir = await tempDir()
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createFileStore({ dir })
  await store.set('s1', ['b', 'a', 'a', '', 5])
  assert.deepEqual(store.get('s1'), { disabled: ['a', 'b'] })
})

test('a corrupt policy file degrades to empty instead of throwing', async (t) => {
  const dir = await tempDir()
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, 'policies.json'), '{ this is not json', 'utf8')
  const store = createFileStore({ dir })
  assert.deepEqual(store.get('s1'), { disabled: [] })
})

test('a session entry with the wrong shape is ignored', async (t) => {
  const dir = await tempDir()
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, 'policies.json'), JSON.stringify({ s1: 'nope', s2: { disabled: ['read'] } }), 'utf8')
  const store = createFileStore({ dir })
  assert.deepEqual(store.get('s1'), { disabled: [] })
  assert.deepEqual(store.get('s2'), { disabled: ['read'] })
})

test('without a directory the store still works in memory', async (t) => {
  const store = createFileStore({ dir: null })
  await store.set('s1', ['read'])
  assert.deepEqual(store.get('s1'), { disabled: ['read'] })
})

test('the file on disk holds every session', async (t) => {
  const dir = await tempDir()
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createFileStore({ dir })
  await store.set('s1', ['read'])
  await store.set('s2', ['grep'])
  const raw = JSON.parse(await readFile(join(dir, 'policies.json'), 'utf8'))
  assert.deepEqual(raw, { s1: { disabled: ['read'] }, s2: { disabled: ['grep'] } })
})

test('the store creates its directory when missing', async (t) => {
  const root = await tempDir()
  t.after(() => rm(root, { recursive: true, force: true }))
  const dir = join(root, 'nested', 'deeper')
  const store = createFileStore({ dir })
  await store.set('s1', ['read'])
  assert.deepEqual(JSON.parse(await readFile(join(dir, 'policies.json'), 'utf8')), {
    s1: { disabled: ['read'] },
  })
})

test('concurrent writes all land', async (t) => {
  const dir = await tempDir()
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createFileStore({ dir })
  await Promise.all([
    store.set('s1', ['a']),
    store.set('s2', ['b']),
    store.set('s3', ['c']),
  ])
  const raw = JSON.parse(await readFile(join(dir, 'policies.json'), 'utf8'))
  assert.deepEqual(raw, {
    s1: { disabled: ['a'] },
    s2: { disabled: ['b'] },
    s3: { disabled: ['c'] },
  })
})
