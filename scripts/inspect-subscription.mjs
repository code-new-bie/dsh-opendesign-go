/**
 * Run from the source checkout with Node 22.19+ or Node 24.
 * The key is read only from the local environment and never printed.
 * GET /models only; no inference requests, billing changes or account mutation.
 */
import { readFileSync } from 'node:fs'
import { readGatewayModels } from '../src/catalog-fetch.ts'
import { isImageModel, isSupportedOutput } from '../src/catalog.ts'
import { subscriptionModelOf } from '../src/subscription-models.ts'

const key = process.env.OPENDESIGN_API_KEY?.trim()
if (!key) {
  console.error('Set OPENDESIGN_API_KEY in your local environment before running this diagnostic.')
  process.exit(2)
}
const base = 'https://amr-link.open-design.ai/v1'
let expected
if (process.argv.length > 2) {
  if (process.argv.length !== 4 || process.argv[2] !== '--expected') {
    console.error('Usage: node --experimental-strip-types scripts/inspect-subscription.mjs [--expected model-ids.json]')
    process.exit(2)
  }
  try {
    const raw = JSON.parse(readFileSync(process.argv[3], 'utf8'))
    if (!Array.isArray(raw) || raw.some(id => typeof id !== 'string' || !id.trim())) throw new Error('expected array')
    expected = [...new Set(raw)]
  } catch {
    console.error('Expected file must contain a JSON array of nonempty model IDs.')
    process.exit(2)
  }
}
const result = await readGatewayModels(base, key)
if (!result.ok) {
  console.log(JSON.stringify({ ok: false, reason: result.reason, status: result.status }, null, 2))
  process.exit(1)
}
const rows = result.entries.map(entry => ({
  id: entry.id,
  route: !isSupportedOutput(entry.outputModalities) ? 'unsupported' : isImageModel(entry.id, entry.outputModalities) ? 'image' : 'text',
  metadata: entry.metadata,
  billingReference: subscriptionModelOf(entry.id),
}))
const ids = new Set(rows.map(row => row.id))
const comparison = expected === undefined ? undefined : {
  missingFromGateway: expected.filter(id => !ids.has(id)),
  extraInGateway: rows.map(row => row.id).filter(id => !expected.includes(id)),
}
console.log(JSON.stringify({
  ok: true,
  directoryOnly: true,
  endpoint: base + '/models',
  count: rows.length,
  models: rows,
  comparison,
}, null, 2))
if (comparison && (comparison.missingFromGateway.length || comparison.extraInGateway.length)) process.exitCode = 3
