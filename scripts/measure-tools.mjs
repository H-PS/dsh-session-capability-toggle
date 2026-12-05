/**
 * Measure how many bytes the tool schemas cost, split by catalogue tier.
 *
 * Reads one `Tool.listTools` dump and prints, per tool, the compact JSON size of
 * exactly what the Host sends the model: name + description + parameter schema.
 * Byte counts are exact; the token figure is a labelled estimate.
 */

import { readFile } from 'node:fs/promises'

import { describeTool } from '../lib/catalog.js'

const source = process.argv[2]
if (source === undefined) {
  console.error('usage: node scripts/measure-tools.mjs <listTools.json>')
  process.exit(2)
}

/** Rough tokens-per-byte for a mixed English/CJK tool catalogue. */
const TOKENS_PER_BYTE = 0.28

const bytes = (value) => Buffer.byteLength(JSON.stringify(value), 'utf8')

const raw = JSON.parse(await readFile(source, 'utf8'))
const tools = raw?.data?.tools ?? raw?.tools ?? []
if (!Array.isArray(tools) || tools.length === 0) {
  console.error('no tools found in that dump')
  process.exit(2)
}

const rows = tools.map((tool) => {
  const { group } = describeTool(tool?.name)
  const wire = { name: tool.name, description: tool.description, parameters: tool.parameters }
  return {
    name: tool.name,
    tier: group.tier,
    group: group.id,
    bytes: bytes(wire),
    descriptionBytes: Buffer.byteLength(String(tool?.description ?? ''), 'utf8'),
  }
})

const total = rows.reduce((sum, row) => sum + row.bytes, 0)
const byTier = new Map()
for (const row of rows) {
  const bucket = byTier.get(row.tier) ?? { count: 0, bytes: 0 }
  bucket.count += 1
  bucket.bytes += row.bytes
  byTier.set(row.tier, bucket)
}

const pct = (part) => `${((part / total) * 100).toFixed(1)}%`
const tokens = (n) => Math.round(n * TOKENS_PER_BYTE)

console.log(`dumped tools : ${rows.length}`)
console.log(`total wire   : ${total} bytes  (~${tokens(total)} tokens)`)
console.log('')
for (const [tier, bucket] of [...byTier.entries()].sort((a, b) => b[1].bytes - a[1].bytes)) {
  console.log(
    `${tier.padEnd(7)} ${String(bucket.count).padStart(3)} tools  ${String(bucket.bytes).padStart(7)} bytes  ${pct(bucket.bytes).padStart(6)}  (~${tokens(bucket.bytes)} tokens)`,
  )
}

console.log('')
console.log('heaviest single tools:')
for (const row of [...rows].sort((a, b) => b.bytes - a.bytes).slice(0, 12)) {
  console.log(
    `  ${String(row.bytes).padStart(6)} bytes  ${pct(row.bytes).padStart(6)}  ${row.tier.padEnd(6)} ${row.name}`,
  )
}

const plugin = rows.filter((row) => row.tier === 'plugin')
console.log('')
console.log(`switching off the plugin tier drops ${plugin.length} tools,`)
console.log(`  ${plugin.reduce((sum, row) => sum + row.bytes, 0)} bytes (~${tokens(plugin.reduce((sum, row) => sum + row.bytes, 0))} tokens) per request`)
