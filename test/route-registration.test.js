import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

/**
 * DSH 0.3 changed the default route admission policy to `required`: a route
 * that does not declare `auth` is refused with 401 before its handler runs.
 * The panel's fetch is a plain same-origin request, so the switchboard stopped
 * answering — a silent break that no amount of handler tests could catch,
 * because the handler never ran.
 *
 * These tests pin the declaration at the registration site.
 */

const ENTRY = new URL('../index.js', import.meta.url)

async function registrationSource() {
  const source = await readFile(ENTRY, 'utf8')
  const start = source.indexOf('ctx.webServer.register(')
  assert.ok(start >= 0, 'index.js must register the panel route')
  // Take the balanced call, not just one line.
  let depth = 0
  let end = start
  for (let index = source.indexOf('(', start); index < source.length; index += 1) {
    if (source[index] === '(') depth += 1
    else if (source[index] === ')') {
      depth -= 1
      if (depth === 0) {
        end = index
        break
      }
    }
  }
  return source.slice(start, end + 1)
}

test('the panel route declares an explicit admission policy', async () => {
  // The regression: leaving `auth` out means "required" on 0.3+, and the panel
  // receives 401 instead of its tool list.
  const call = await registrationSource()
  assert.match(call, /auth\s*:/, 'the route must declare `auth` instead of inheriting the 0.3 default')
})

test('the panel route is reachable without a per-request credential', async () => {
  // `anonymous` is the honest declaration: the page itself is still behind the
  // carrier's own app authentication, and this route only touches one session's
  // disabled-tool list inside the profile.
  const call = await registrationSource()
  assert.match(call, /auth\s*:\s*['"]anonymous['"]/)
})

test('the route keeps its exact path and handler shape', async () => {
  const call = await registrationSource()
  assert.match(call, /kind\s*:\s*['"]exact['"]/)
  assert.match(call, /path\s*:\s*ROUTE/)
  assert.match(call, /handler\s*:\s*asNodeHandler\(handler\)/)
})

/** Strip comments and string literals so a message cannot satisfy a check. */
function codeOnly(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/'(?:[^'\\\n]|\\.)*'/g, "''")
    .replace(/"(?:[^"\\\n]|\\.)*"/g, '""')
    .replace(/`(?:[^`\\]|\\.)*`/g, '``')
}

test('the catalogue is read through the version-neutral helper', async () => {
  // The other half of the 0.3 break: `tools.schemas()` no longer exists. Reading
  // it directly again would empty the panel on the current Host.
  const code = codeOnly(await readFile(ENTRY, 'utf8'))
  assert.equal(
    /\bctx\.tools\.schemas\s*\(/.test(code),
    false,
    'index.js must not call ctx.tools.schemas() directly; use lib/catalogue.js',
  )
  assert.match(code, /createCatalogue\(ctx\.tools\)/)
})

test('the 0.3 replacement, getAll, is never called directly either', async () => {
  // Both Host methods belong behind the helper: a future rename then touches one
  // file, and test/catalogue.test.js keeps the matrix covered.
  const code = codeOnly(await readFile(ENTRY, 'utf8'))
  assert.equal(
    /\bctx\.tools\.getAll\s*\(/.test(code),
    false,
    'index.js must not call ctx.tools.getAll() directly; use lib/catalogue.js',
  )
})
