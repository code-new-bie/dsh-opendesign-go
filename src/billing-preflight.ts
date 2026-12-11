/** Read-only official control-plane queries. No inference, no reservation. */
import type { BrowserGrant } from './browser-grant.ts'
import { verifyDeviceWorkspace, WorkspaceVerificationError, transientHttp } from './browser-grant.ts'
import type { CoverageSnapshot, ModelCoverage } from './model-coverage.ts'
import { coverageDueIds, reuseCoverage } from './model-coverage.ts'
const PREFLIGHT_CONCURRENCY = 6
const BASE = 'https://amr-api.open-design.ai/api/v1'
const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/** Report only fixed field categories, never response values or credentials. */
export function preflightIssue(value:unknown,grant:Pick<BrowserGrant,'workspaceId'|'memberId'>,id:string):string {
  if (!object(value)) return 'schema-body'
  if (value.schemaVersion!==1) return 'schema-version'
  if (value.workspaceId!==grant.workspaceId||value.workspaceMemberId!==grant.memberId) return 'schema-identity'
  if (value.modelId!==id) return 'schema-model'
  if (typeof value.generatedAt!=='string'||!Number.isFinite(Date.parse(value.generatedAt))) return 'schema-time'
  if (typeof value.modelCovered!=='boolean') return 'schema-model-covered'
  if (!object(value.codingPlan)) return 'schema-coding-plan'
  if (value.codingPlan.workspaceId!==grant.workspaceId||typeof value.codingPlan.eligible!=='boolean') return 'schema-plan'
  if (!['coding_plan','wallet','gateway'].includes(String(value.funding))) return 'schema-funding'
  return 'schema-consistency'
}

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

export async function readModelCoverage(
  grant: BrowserGrant,
  ids: readonly string[],
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
  options: { previous?: CoverageSnapshot | undefined; force?: boolean } = {},
): Promise<CoverageSnapshot> {
  const now = Date.now()
  const checkedAt = new Date(now).toISOString()
  const unique = [...new Set(ids)].slice(0,1000)
  const previous = options.previous?.binding === grant.binding ? options.previous : undefined
  const targets = coverageDueIds(previous,unique,grant.binding,options.force,now)
  const cache = reuseCoverage(previous,unique,grant.binding,now)
  const {models,verifiedAt} = cache
  const pending = new Set(targets)
  const failures: Record<string,string> = Object.create(null)
  for (const id of targets) failures[id]='not-started'
  const invalid = (error: string): CoverageSnapshot => ({
    checkedAt,binding:grant.binding,models:Object.fromEntries(unique.map(id=>[id,'unknown' as const])),
    verifiedAt:{},retryIds:unique,status:'invalid',error,
  })
  const snapshot = (tier: string | undefined, error?: string): CoverageSnapshot => ({
    checkedAt,binding:grant.binding,models,verifiedAt,retryIds:[...pending],
    status: pending.size > 0 ? 'partial' : 'complete', failures,
    ...(tier === undefined ? {} : {tier}),
    ...(error === undefined ? {} : {error}),
  })
  if (signal.aborted) return invalid('权益核验已取消')
  if (targets.length === 0) return { ...snapshot(cache.tier), checkedAt: previous?.checkedAt ?? checkedAt }
  const deadline = AbortSignal.any([signal,AbortSignal.timeout(60_000)])
  try {
    const scope = await verifyDeviceWorkspace(grant,deadline,fetcher)
    if (scope.workspaceId !== grant.workspaceId || scope.memberId !== grant.memberId) return invalid('工作空间或成员已变化')
  } catch (error) {
    if (signal.aborted) return invalid('权益核验已取消')
    return error instanceof WorkspaceVerificationError && error.kind === 'transient'
      ? snapshot(cache.tier,'工作空间查询超时或暂时不可用，保留未过期的同身份缓存')
      : invalid('工作空间或授权无效，已清除权益')
  }
  let next = 0
  let fatal = false
  let rateLimited = false
  const tiers = new Set<string>()
  let tierConflict=false
  const confirmed = new Set<string>()
  const clear = (id: string) => { models[id] = 'unknown'; delete verifiedAt[id] }
  await Promise.all(Array.from({length:Math.min(PREFLIGHT_CONCURRENCY,targets.length)},async()=>{
    while (!deadline.aborted && !fatal && !rateLimited && next < targets.length) {
      const id = targets[next++]
      if (id === undefined) break
      const url = `${BASE}/workspaces/${encodeURIComponent(grant.workspaceId)}/billing/preflight?modelId=${encodeURIComponent(id)}`
      const requestSignal = AbortSignal.any([deadline,AbortSignal.timeout(10_000)])
      failures[id]='timeout'
      try {
        const response = await fetcher(url,{method:'GET',redirect:'error',credentials:'omit',headers:{authorization:`Bearer ${grant.controlKey}`,accept:'application/json'},signal:requestSignal})
        if (response.status === 401 || response.redirected || (response.url && response.url !== url)) { fatal = true; break }
        if (!response.ok) {
          failures[id]=`http-${response.status}`
          if (!transientHttp(response.status)) clear(id)
          // Finish already-started requests, but do not send another wave into a rate limit.
          if (response.status===429) rateLimited=true
          continue
        }
        let value: unknown
        try { value = await response.json() } catch { if (!requestSignal.aborted) { failures[id]='invalid-json'; clear(id) }; continue }
        // A response that explicitly belongs to a different identity invalidates the entire batch.
        if (object(value) && ((value.workspaceId !== undefined && value.workspaceId !== grant.workspaceId) ||
          (value.workspaceMemberId !== undefined && value.workspaceMemberId !== grant.memberId) ||
          (object(value.codingPlan) && value.codingPlan.workspaceId !== undefined && value.codingPlan.workspaceId !== grant.workspaceId))) { fatal = true; break }
        const row = parsePreflight(value,grant,id)
        if (!row) { failures[id]=preflightIssue(value,grant,id); clear(id); continue }
        models[id] = row.coverage
        verifiedAt[id] = checkedAt
        confirmed.add(id)
        pending.delete(id)
        delete failures[id]
        if (row.tier) tiers.add(row.tier)
        if (tiers.size > 1) tierConflict=true
      } catch { failures[id]=requestSignal.aborted?'timeout':'network' /* Only transport errors keep old verification times. */ }
    }
  }))
  if (signal.aborted || fatal) return invalid(signal.aborted ? '权益核验已取消' : '授权失效或权益身份/档位不一致，已清除权益')
  if(tierConflict){
    for(const id of unique){clear(id);pending.add(id);failures[id]='tier-conflict'}
    return snapshot(undefined,'套餐档位响应不一致，权益待重新核实')
  }
  const tier = [...tiers][0] ?? cache.tier
  // A changed plan invalidates previous unrefreshed rows, even during an incremental retry.
  if (cache.tier && tier && cache.tier !== tier) {
    for (const id of unique) if (!confirmed.has(id)) { clear(id); pending.add(id); failures[id]='tier-changed' }
  }
  return snapshot(tier,pending.size ? '部分权益未能核验；临时错误仅复用未过期的同身份缓存' : undefined)
}
