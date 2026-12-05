import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DATA_DIR, resolveDataDir } from '../lib/paths.js'

test('DATA_DIR stays the documented directory name', () => {
  assert.equal(DATA_DIR, '.session-capability-toggle')
})

test('an explicit config.dir wins over every environment variable', () => {
  const dir = resolveDataDir({ dir: 'D:\\explicit' }, {
    DSH_PROFILE_DIR: 'C:\\profiles\\desktop',
    DSH_HOME: 'C:\\home',
  })
  assert.equal(dir, 'D:\\explicit')
})

test('DSH_PROFILE_DIR is used when the config is silent', () => {
  const dir = resolveDataDir({}, { DSH_PROFILE_DIR: 'C:\\profiles\\desktop', DSH_HOME: 'C:\\home' })
  assert.equal(dir, 'C:\\profiles\\desktop\\.session-capability-toggle')
})

test('DSH_HOME plus DSH_PROFILE is the fallback the Host actually needs', () => {
  const dir = resolveDataDir(undefined, { DSH_HOME: 'C:\\Users\\me\\.dsh', DSH_PROFILE: 'desktop' })
  assert.equal(dir, 'C:\\Users\\me\\.dsh\\profiles\\desktop\\.session-capability-toggle')
})

test('a missing DSH_PROFILE falls back to the desktop profile', () => {
  const dir = resolveDataDir({}, { DSH_HOME: 'C:\\Users\\me\\.dsh' })
  assert.equal(dir, 'C:\\Users\\me\\.dsh\\profiles\\desktop\\.session-capability-toggle')
})

test('POSIX separators are preserved', () => {
  const dir = resolveDataDir({}, { DSH_HOME: '/home/me/.dsh', DSH_PROFILE: 'web' })
  assert.equal(dir, '/home/me/.dsh/profiles/web/.session-capability-toggle')
})

test('a trailing separator on DSH_HOME does not double up', () => {
  const dir = resolveDataDir({}, { DSH_HOME: 'C:\\Users\\me\\.dsh\\', DSH_PROFILE: 'desktop' })
  assert.equal(dir, 'C:\\Users\\me\\.dsh\\profiles\\desktop\\.session-capability-toggle')
})

test('no usable directory resolves to null so the store degrades to memory', () => {
  assert.equal(resolveDataDir({}, {}), null)
  assert.equal(resolveDataDir(undefined, undefined), null)
})

test('the home directory is the last resort when the Host exposes no env vars', () => {
  const dir = resolveDataDir({}, {}, 'C:\\Users\\me')
  assert.equal(dir, 'C:\\Users\\me\\.dsh\\profiles\\desktop\\.session-capability-toggle')
})

test('the home fallback honours DSH_PROFILE', () => {
  const dir = resolveDataDir({}, { DSH_PROFILE: 'web' }, 'C:\\Users\\me')
  assert.equal(dir, 'C:\\Users\\me\\.dsh\\profiles\\web\\.session-capability-toggle')
})

test('DSH_HOME wins over the home directory', () => {
  const dir = resolveDataDir({}, { DSH_HOME: 'D:\\elsewhere' }, 'C:\\Users\\me')
  assert.equal(dir, 'D:\\elsewhere\\profiles\\desktop\\.session-capability-toggle')
})

test('empty strings are treated as absent', () => {
  assert.equal(resolveDataDir({ dir: '' }, { DSH_PROFILE_DIR: '', DSH_HOME: '' }), null)
})

test('a non-string config.dir is ignored', () => {
  const dir = resolveDataDir({ dir: 42 }, { DSH_PROFILE_DIR: 'C:\\profiles\\desktop' })
  assert.equal(dir, 'C:\\profiles\\desktop\\.session-capability-toggle')
})
