import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'

import { asNodeHandler, toRequest } from '../lib/node-adapter.js'

/**
 * The narrow slice of `IncomingMessage` the adapter reads, as a readable stream.
 *
 * @param {{ method?: string, url?: string, headers?: object, body?: string }} [spec]
 */
function fakeRequest(spec = {}) {
  const stream = Readable.from(spec.body === undefined ? [] : [Buffer.from(spec.body)])
  return Object.assign(stream, {
    method: spec.method ?? 'GET',
    url: spec.url ?? '/',
    headers: spec.headers ?? {},
  })
}

/** The narrow slice of `ServerResponse` the adapter writes. */
function fakeResponse() {
  return {
    statusCode: 0,
    headers: {},
    body: undefined,
    headersSent: false,
    destroyed: false,
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value
    },
    end(payload) {
      this.headersSent = true
      this.body = payload === undefined ? undefined : Buffer.from(payload)
    },
    destroy() {
      this.destroyed = true
    },
  }
}

function makeHandler(fn) {
  return asNodeHandler(async (request) => fn(request))
}

test('a GET becomes a Request with the query string intact', async () => {
  const request = await toRequest(fakeRequest({ url: '/capability-toggle/state?sessionId=s1' }))
  assert.equal(request.method, 'GET')
  assert.equal(new URL(request.url).searchParams.get('sessionId'), 's1')
})

test('a POST carries its body through to the handler', async () => {
  let seen
  await makeHandler(async (request) => {
    seen = await request.text()
    return new Response('{}')
  })(fakeRequest({ method: 'POST', url: '/x', body: '{"a":1}' }), fakeResponse())
  assert.equal(seen, '{"a":1}')
})

test('a handler response is written back with its status, headers and body', async () => {
  const res = fakeResponse()
  await makeHandler(
    async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      }),
  )(fakeRequest({ url: '/x' }), res)

  assert.equal(res.statusCode, 201)
  assert.equal(res.headers['content-type'], 'application/json')
  assert.deepEqual(JSON.parse(res.body.toString()), { ok: true })
})

test('a handler rejection becomes a 500 response instead of a hung socket', async () => {
  const res = fakeResponse()
  await makeHandler(async () => {
    throw new Error('boom')
  })(fakeRequest({ url: '/x' }), res)

  assert.equal(res.statusCode, 500)
  assert.deepEqual(JSON.parse(res.body.toString()), { error: 'boom' })
})

test('an oversized body is refused with 413', async () => {
  const res = fakeResponse()
  await makeHandler(async () => new Response('{}'))(
    fakeRequest({ method: 'POST', url: '/x', body: 'x'.repeat(65 * 1024) }),
    res,
  )
  assert.equal(res.statusCode, 413)
})
