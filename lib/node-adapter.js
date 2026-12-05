/**
 * Adapt a Node request/response pair to the Fetch `Request`/`Response` pair the
 * pure handler speaks.
 *
 * `webServer.register({ resource })` answers GET and HEAD only: the carrier
 * rejects every other method with 405 *before* routing, so a resource cannot
 * receive a POST. A `handler` route owns the raw socket lifecycle instead, and
 * this module is the whole translation cost of that choice.
 */

/** Cap the body a single request may carry; the panel sends a name list. */
const MAX_BODY_BYTES = 64 * 1024

async function readBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new Error('request body is too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

function toHeaders(raw) {
  const headers = new Headers()
  for (const [name, value] of Object.entries(raw)) {
    if (value === undefined) continue
    if (Array.isArray(value)) for (const item of value) headers.append(name, item)
    else headers.set(name, value)
  }
  return headers
}

/**
 * Build the `Request` a handler route received.
 *
 * @param {import('node:http').IncomingMessage} req
 * @returns {Promise<Request>}
 */
export async function toRequest(req) {
  const method = (req.method ?? 'GET').toUpperCase()
  const url = new URL(req.url ?? '/', 'http://localhost')
  const headers = toHeaders(req.headers)
  const bodiless = method === 'GET' || method === 'HEAD'
  const body = bodiless ? undefined : await readBody(req)
  return new Request(url, { method, headers, body: body !== undefined && body.length > 0 ? body : undefined })
}

/**
 * Write a `Response` back to the socket.
 *
 * @param {import('node:http').ServerResponse} res
 * @param {Response} response
 */
export async function writeResponse(res, response) {
  res.statusCode = response.status
  for (const [name, value] of response.headers) res.setHeader(name, value)
  const payload = Buffer.from(await response.arrayBuffer())
  res.end(payload.length > 0 ? payload : undefined)
}

/**
 * Wrap the pure Fetch handler as a `WebRoute.handler`.
 *
 * A rejection inside the handler still owes the caller a response, otherwise the
 * socket hangs until the client times out.
 *
 * @param {(request: Request) => Promise<Response>} handle
 */
export function asNodeHandler(handle) {
  return async function nodeHandler(req, res) {
    try {
      await writeResponse(res, await handle(await toRequest(req)))
    } catch (error) {
      if (res.headersSent) {
        res.destroy()
        return
      }
      const message = error instanceof Error ? error.message : String(error)
      res.statusCode = message === 'request body is too large' ? 413 : 500
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ error: message }))
    }
  }
}
