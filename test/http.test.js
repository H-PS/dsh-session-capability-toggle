import { test } from 'node:test'
import assert from 'node:assert/strict'

import { createHttpHandler } from '../lib/http.js'

const TOOLS = [
  { name: 'read', description: 'Read a file' },
  { name: 'web_search', description: 'Search the web' },
]

/** In-memory stand-in for the plugin's storage domain. */
function makeStore(initial = {}) {
  const data = new Map(Object.entries(initial))
  return {
    data,
    get: (sessionId) => data.get(sessionId) ?? { disabled: [] },
    set: async (sessionId, disabled) => {
      data.set(sessionId, { disabled })
    },
  }
}

function handler(store) {
  return createHttpHandler({ store, listTools: () => TOOLS, basePath: '/capability-toggle' })
}

/** A handler whose installation forces some tools off. */
function forcedHandler(store, forced) {
  return createHttpHandler({
    store,
    listTools: () => TOOLS,
    basePath: '/capability-toggle',
    forcedOf: () => forced,
  })
}

async function readJson(response) {
  return JSON.parse(await response.text())
}

test('GET state returns the catalogue and the stored disabled names', async () => {
  const store = makeStore({ s1: { disabled: ['web_search'] } })
  const response = await handler(store)(
    new Request('http://x/capability-toggle/state?sessionId=s1'),
  )
  assert.equal(response.status, 200)
  const body = await readJson(response)
  assert.equal(body.sessionId, 's1')
  assert.deepEqual(body.disabled, ['web_search'])
  assert.deepEqual(
    body.tools.map((tool) => tool.name),
    ['read', 'web_search'],
  )
})

test('GET state rejects a request without a sessionId', async () => {
  const response = await handler(makeStore())(
    new Request('http://x/capability-toggle/state'),
  )
  assert.equal(response.status, 400)
  assert.equal((await readJson(response)).error, 'sessionId is required')
})

test('POST state stores the submitted names and echoes the result', async () => {
  const store = makeStore()
  const response = await handler(store)(
    new Request('http://x/capability-toggle/state', {
      method: 'POST',
      body: JSON.stringify({ sessionId: 's1', disabled: ['read'] }),
    }),
  )
  assert.equal(response.status, 200)
  assert.deepEqual((await readJson(response)).disabled, ['read'])
  assert.deepEqual(store.data.get('s1'), { disabled: ['read'] })
})

test('POST state normalises junk instead of failing', async () => {
  const store = makeStore()
  const response = await handler(store)(
    new Request('http://x/capability-toggle/state', {
      method: 'POST',
      body: JSON.stringify({ sessionId: 's1', disabled: [' b ', 7, null, 'a', 'a'] }),
    }),
  )
  assert.equal(response.status, 200)
  assert.deepEqual((await readJson(response)).disabled, ['a', 'b'])
})

test('POST state rejects a body that is not JSON', async () => {
  const response = await handler(makeStore())(
    new Request('http://x/capability-toggle/state', { method: 'POST', body: 'not json' }),
  )
  assert.equal(response.status, 400)
  assert.equal((await readJson(response)).error, 'invalid JSON body')
})

test('POST state rejects a missing sessionId', async () => {
  const response = await handler(makeStore())(
    new Request('http://x/capability-toggle/state', {
      method: 'POST',
      body: JSON.stringify({ disabled: [] }),
    }),
  )
  assert.equal(response.status, 400)
  assert.equal((await readJson(response)).error, 'sessionId is required')
})

test('an unknown path is a 404', async () => {
  const response = await handler(makeStore())(
    new Request('http://x/capability-toggle/nope?sessionId=s1'),
  )
  assert.equal(response.status, 404)
})

test('an unsupported method on the state path is a 405', async () => {
  const response = await handler(makeStore())(
    new Request('http://x/capability-toggle/state?sessionId=s1', { method: 'PUT' }),
  )
  assert.equal(response.status, 405)
})

test('a storage failure is reported as a 500 rather than escaping', async () => {
  const store = makeStore()
  store.set = async () => {
    throw new Error('backend offline')
  }
  const response = await handler(store)(
    new Request('http://x/capability-toggle/state', {
      method: 'POST',
      body: JSON.stringify({ sessionId: 's1', disabled: [] }),
    }),
  )
  assert.equal(response.status, 500)
  assert.equal((await readJson(response)).error, 'backend offline')
})

test('a session owned by an excluded preset reports that ownership', async () => {
  const store = makeStore()
  const owned = createHttpHandler({
    store,
    listTools: () => TOOLS,
    basePath: '/capability-toggle',
    ownershipOf: () => ({ outOfScope: true, preset: 'heart' }),
  })

  const response = await owned(new Request('http://x/capability-toggle/state?sessionId=s1'))
  assert.equal(response.status, 200)
  const body = await readJson(response)
  assert.equal(body.outOfScope, true)
  assert.equal(body.preset, 'heart')
})

test('writing to a session owned by another preset is refused and stores nothing', async () => {
  const store = makeStore()
  const owned = createHttpHandler({
    store,
    listTools: () => TOOLS,
    basePath: '/capability-toggle',
    ownershipOf: () => ({ outOfScope: true, preset: 'heart' }),
  })

  const response = await owned(
    new Request('http://x/capability-toggle/state', {
      method: 'POST',
      body: JSON.stringify({ sessionId: 's1', disabled: ['web_search'] }),
    }),
  )

  assert.equal(response.status, 409)
  assert.match((await readJson(response)).error, /heart/)
  assert.equal(store.data.has('s1'), false, 'a refused write must not be persisted')
})

test('an ownership probe that throws does not break the route', async () => {
  const store = makeStore()
  const fragile = createHttpHandler({
    store,
    listTools: () => TOOLS,
    basePath: '/capability-toggle',
    ownershipOf: () => {
      throw new Error('registry unavailable')
    },
  })

  const response = await fragile(new Request('http://x/capability-toggle/state?sessionId=s1'))
  assert.equal(response.status, 200)
  assert.equal((await readJson(response)).outOfScope, undefined)
})

test('a live session is reported as live', async () => {
  const store = makeStore()
  const live = createHttpHandler({
    store,
    listTools: () => TOOLS,
    basePath: '/capability-toggle',
    liveOf: (sessionId) => sessionId === 's1',
  })

  const body = await readJson(await live(new Request('http://x/capability-toggle/state?sessionId=s1')))
  assert.equal(body.live, true)

  const other = await readJson(await live(new Request('http://x/capability-toggle/state?sessionId=s2')))
  assert.equal(other.live, false, 'a session with no live agent must say so')
})

test('omitting liveOf leaves the live field out entirely', async () => {
  const body = await readJson(
    await handler(makeStore())(new Request('http://x/capability-toggle/state?sessionId=s1')),
  )
  assert.equal('live' in body, false)
})

test('a liveness probe that throws does not break the route', async () => {
  const live = createHttpHandler({
    store: makeStore(),
    listTools: () => TOOLS,
    basePath: '/capability-toggle',
    liveOf: () => {
      throw new Error('registry unavailable')
    },
  })

  const response = await live(new Request('http://x/capability-toggle/state?sessionId=s1'))
  assert.equal(response.status, 200)
  assert.equal('live' in (await readJson(response)), false)
})

test('a forced-off tool is reported in both disabled and forced', async () => {
  const body = await readJson(
    await forcedHandler(makeStore(), ['web_search'])(
      new Request('http://x/capability-toggle/state?sessionId=s1'),
    ),
  )
  assert.deepEqual(body.disabled, ['web_search'])
  assert.deepEqual(body.forced, ['web_search'])
})

test('a forced-off tool is off even when the stored policy is empty', async () => {
  // The guarantee: a brand-new session, nothing switched off by hand, and the
  // tool is still not offered.
  const store = makeStore()
  const body = await readJson(
    await forcedHandler(store, ['web_search'])(
      new Request('http://x/capability-toggle/state?sessionId=fresh'),
    ),
  )
  assert.deepEqual(store.data.get('fresh'), undefined, 'reading must not write')
  assert.deepEqual(body.disabled, ['web_search'])
})

test('forced names are never persisted as a user choice', async () => {
  const store = makeStore()
  const response = await forcedHandler(store, ['web_search'])(
    new Request('http://x/capability-toggle/state', {
      method: 'POST',
      body: JSON.stringify({ sessionId: 's1', disabled: ['read', 'web_search'] }),
    }),
  )
  assert.equal(response.status, 200)
  assert.deepEqual(store.data.get('s1').disabled, ['read'], 'only the real choice is stored')
  // The reply still reports it as off, so the panel does not flicker.
  const body = await readJson(response)
  assert.deepEqual(body.disabled, ['read', 'web_search'])
})

test('a forced list that lies about the catalogue does not leak in', async () => {
  const body = await readJson(
    await forcedHandler(makeStore(), ['not_a_tool'])(
      new Request('http://x/capability-toggle/state?sessionId=s1'),
    ),
  )
  assert.deepEqual(body.forced, ['not_a_tool'])
})

test('a forcedOf probe that throws degrades to no forced names', async () => {
  const guarded = createHttpHandler({
    store: makeStore(),
    listTools: () => TOOLS,
    basePath: '/capability-toggle',
    forcedOf: () => {
      throw new Error('config unreadable')
    },
  })
  const response = await guarded(new Request('http://x/capability-toggle/state?sessionId=s1'))
  assert.equal(response.status, 200)
  const body = await readJson(response)
  assert.deepEqual(body.forced, [])
  assert.deepEqual(body.disabled, [])
})

/** A handler that reports conditional native tools this session lacks. */
function missingHandler(store, missing) {
  return createHttpHandler({
    store,
    listTools: () => TOOLS,
    basePath: '/capability-toggle',
    missing: () => missing,
  })
}

test('GET reports conditional native tools the composition did not register', async () => {
  const body = await readJson(
    await missingHandler(makeStore(), [{ name: 'read_image', label: '读取图片', hint: '不支持图片输入' }])(
      new Request('http://x/capability-toggle/state?sessionId=s1'),
    ),
  )
  assert.deepEqual(body.missing, [{ name: 'read_image', label: '读取图片', hint: '不支持图片输入' }])
})

test('a handler without a missing probe reports an empty list, never undefined', async () => {
  const body = await readJson(await handler(makeStore())(new Request('http://x/capability-toggle/state?sessionId=s1')))
  assert.deepEqual(body.missing, [])
})

test('a missing probe that throws degrades to an empty list', async () => {
  const guarded = createHttpHandler({
    store: makeStore(),
    listTools: () => TOOLS,
    basePath: '/capability-toggle',
    missing: () => {
      throw new Error('catalogue unreadable')
    },
  })
  const body = await readJson(await guarded(new Request('http://x/capability-toggle/state?sessionId=s1')))
  assert.deepEqual(body.missing, [])
})

test('malformed entries from a missing probe are dropped', async () => {
  const sloppy = createHttpHandler({
    store: makeStore(),
    listTools: () => TOOLS,
    basePath: '/capability-toggle',
    missing: () => [null, 42, { label: 'no name' }, { name: 'read_image', label: '读取图片', hint: 'x' }],
  })
  const body = await readJson(await sloppy(new Request('http://x/capability-toggle/state?sessionId=s1')))
  assert.deepEqual(body.missing.map((entry) => entry.name), ['read_image'])
})

