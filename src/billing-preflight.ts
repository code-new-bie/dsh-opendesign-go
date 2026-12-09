/** Read-only official control-plane queries. No inference, no reservation. */
import type { BrowserGrant } from './browser-grant.ts'
import { verifyDeviceWorkspace } from './browser-grant.ts'
import type { CoverageSnapshot, ModelCoverage } from './model-coverage.ts'
const BASE = 'https://amr-api.open-design.ai/api/v1'
const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

export function parsePreflight(value: unknown, grant: Pick<BrowserGrant,'workspaceId'|'memberId'>, id: string): { coverage: ModelCoverage; tier?: string } | undefined {
  if (!object(value) || value.schemaVersion !== 1 || value.workspaceId !== grant.workspaceId ||
    value.workspaceMemberId !== grant.memberId || value.modelId !== id ||
    typeof value.generatedAt !== 'string' || !Number.isFinite(Date.parse(value.generatedAt)) ||
    typeof value.modelCovered !== 'boolean' || !object(value.codingPlan) ||
    value.codingPlan.workspaceId !== grant.workspaceId || typeof value.codingPlan.eligible !== 'boolean' ||
    !['coding_plan','wallet','gateway'].includes(String(value.funding))) return undefined
  const included = value.modelCovered && value.codingPlan.eligible
  if (value.funding === 'coding_plan' && !included) return undefined
  const tier = typeof value.codingPlan.tier === 'string' && ['go','plus','pro','max'].includes(value.codingPlan.tier) ? value.codingPlan.tier : undefined
  return {coverage: included ? 'included' : 'not-included', ...(tier === undefined ? {} : {tier})}
}

export async function readModelCoverage(grant: BrowserGrant, ids: readonly string[], signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<CoverageSnapshot> {
  const checkedAt = new Date().toISOString()
  const models: Record<string, ModelCoverage> = Object.create(null)
  const unique = [...new Set(ids)].slice(0,1000)
  for (const id of unique) models[id] = 'unknown'
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(60_000)])
  // Reconfirm the active workspace and member before trusting preflight results.
  try {
    const scope = await verifyDeviceWorkspace(grant, deadline, fetcher)
    if (scope.workspaceId !== grant.workspaceId || scope.memberId !== grant.memberId) return {checkedAt,binding:grant.binding,models}
  } catch { return {checkedAt,binding:grant.binding,models} }
  let next = 0
  const tiers = new Set<string>()
  await Promise.all(Array.from({length:Math.min(3,unique.length)}, async () => {
    while (!deadline.aborted && next < unique.length) {
      const id = unique[next++]
      if (id === undefined) break
      const url = `${BASE}/workspaces/${encodeURIComponent(grant.workspaceId)}/billing/preflight?modelId=${encodeURIComponent(id)}`
      try {
        const response = await fetcher(url, {method:'GET',redirect:'error',credentials:'omit',headers:{authorization:`Bearer ${grant.controlKey}`,accept:'application/json'},signal:AbortSignal.any([deadline,AbortSignal.timeout(12_000)])})
        if (!response.ok || response.redirected || (response.url && response.url !== url)) continue
        const row = parsePreflight(await response.json(),grant,id)
        if (row === undefined) continue
        models[id] = row.coverage
        if (row.tier) tiers.add(row.tier)
      } catch { /* unknown, never promote a failed check */ }
    }
  }))
  if (signal.aborted || tiers.size > 1) for (const id of unique) models[id] = 'unknown'
  const tier = !signal.aborted && tiers.size === 1 ? [...tiers][0] : undefined
  return {checkedAt,binding:grant.binding,models,...(tier === undefined ? {} : {tier})}
}
