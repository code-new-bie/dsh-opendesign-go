/** Read device-authorized quota from the control plane, not legacy console sessions. */
import type { BrowserGrant } from './browser-grant.ts'
import { parsePreflight } from './billing-preflight.ts'
import { percentUsedOf } from './usage-contract.ts'
import type { UsageSnapshot, QuotaWindow, WalletSnapshot } from './usage-contract.ts'
const BASE = 'https://amr-api.open-design.ai/api/v1'
const obj = (v: unknown): v is Record<string,unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const decimal = (v: unknown): string | undefined => {
  const s = typeof v === 'number' && Number.isFinite(v) ? String(v) : typeof v === 'string' ? v.trim() : ''
  return /^\d+(\.\d+)?$/u.test(s) && Number.isFinite(Number(s)) ? s : undefined
}
const iso = (v: unknown): string | undefined => typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : undefined
class QuotaReadError extends Error {
  constructor(readonly kind: 'auth'|'permission'|'network'|'response'|'identity') {
    super({auth:'设备授权被额度接口拒绝（401），请检查授权',permission:'设备授权无权读取该额度层（403）',network:'额度查询超时或服务暂不可用',response:'额度接口响应格式不兼容',identity:'额度工作空间或成员不匹配'}[kind])
  }
}
async function get(url: string, grant: BrowserGrant, signal: AbortSignal, fetcher: typeof fetch): Promise<unknown> {
  const deadline = AbortSignal.any([signal,AbortSignal.timeout(15_000)])
  try {
    const r = await fetcher(url,{headers:{authorization:`Bearer ${grant.controlKey}`,accept:'application/json'},credentials:'omit',redirect:'error',signal:deadline})
    if (r.redirected || (r.url && r.url !== url)) throw new QuotaReadError('response')
    if (r.status === 401 || r.status === 403) throw new QuotaReadError(r.status === 401 ? 'auth' : 'permission')
    if (!r.ok) throw new QuotaReadError('network')
    const v: unknown = await r.json()
    if (deadline.aborted) throw new QuotaReadError('network')
    if (obj(v) && ['401','403'].includes(String(v.code))) throw new QuotaReadError(String(v.code)==='401'?'auth':'permission')
    return v
  } catch (e) { throw e instanceof QuotaReadError ? e : new QuotaReadError('network') }
}
function windowsOf(plan: Record<string,unknown>): QuotaWindow[] {
  const windows: QuotaWindow[] = []
  const seen = new Set<number>()
  for (const row of Array.isArray(plan.windows) ? plan.windows : []) {
    if (!obj(row)) continue
    const seconds = Number(decimal(row.durationSeconds))
    const used = decimal(row.usedCredits), limit = decimal(row.limitCredits)
    if (!Number.isSafeInteger(seconds) || seconds <= 0 || seen.has(seconds) || used === undefined || limit === undefined || Number(limit)<=0) continue
    const remaining = decimal(row.remainingCredits) ?? String(Math.max(0,Number(limit)-Number(used)))
    seen.add(seconds)
    windows.push({status:'ok',durationSeconds:seconds,usedCredits:used,limitCredits:limit,remainingCredits:remaining,percentUsed:percentUsedOf(used,limit),resetsAt:iso(row.resetsAt)??''})
  }
  return windows.sort((a,b)=>a.durationSeconds-b.durationSeconds)
}
export async function readBrowserQuota(grant: BrowserGrant | undefined, fetcher: typeof fetch = fetch, verifiedModel?: string): Promise<UsageSnapshot> {
  const asOf = new Date().toISOString()
  const empty = {asOf,tier:'',eligible:false,windows:[],...(grant ? {deviceBinding:grant.binding} : {})}
  if (!grant) return {...empty,error:'未找到当前浏览器授权，请重新绑定账号',errorKind:'auth'}
  const signal = AbortSignal.timeout(35_000)
  try {
    const current = await get(BASE+'/workspaces/current',grant,signal,fetcher)
    if (!obj(current) || (current.activeWorkspaceId??current.workspaceId)!==grant.workspaceId ||
      current.workspaceMemberId!==grant.memberId || (current.memberStatus!==undefined && current.memberStatus!=='active')) throw new QuotaReadError('identity')
    const personal = current.workspaceType==='personal'
    const [flight,billing] = await Promise.allSettled([
      get(BASE+'/workspaces/'+encodeURIComponent(grant.workspaceId)+'/billing/preflight',grant,signal,fetcher),
      personal ? get(BASE+'/billing/summary',grant,signal,fetcher) : Promise.resolve(undefined),
    ])
    if (flight.status==='rejected' && flight.reason instanceof QuotaReadError && flight.reason.kind==='auth') throw flight.reason
    if (billing.status==='rejected' && billing.reason instanceof QuotaReadError && billing.reason.kind==='auth') throw billing.reason
    let data = flight.status==='fulfilled' ? flight.value : undefined
    // The model-scoped read-only endpoint is also used for entitlement checks.
    // If the aggregate endpoint lacks windows, try a previously verified model
    // on the same grant, never inference and never a different account.
    const valid = (v:unknown): v is Record<string,unknown> => obj(v) && v.schemaVersion===1 && v.workspaceId===grant.workspaceId && v.workspaceMemberId===grant.memberId && obj(v.codingPlan) && v.codingPlan.workspaceId===grant.workspaceId && typeof v.codingPlan.eligible==='boolean'
    if (obj(data) && ((data.workspaceId!==undefined && data.workspaceId!==grant.workspaceId) || (data.workspaceMemberId!==undefined && data.workspaceMemberId!==grant.memberId))) throw new QuotaReadError('response')
    if (verifiedModel && (!valid(data) || (obj(data.codingPlan) && data.codingPlan.eligible===true && windowsOf(data.codingPlan).length===0))) {
      try {
        const scoped=await get(BASE+'/workspaces/'+encodeURIComponent(grant.workspaceId)+'/billing/preflight?modelId='+encodeURIComponent(verifiedModel),grant,signal,fetcher)
        if (valid(scoped) && parsePreflight(scoped,grant,verifiedModel)?.coverage==='included' && obj(scoped.codingPlan) && windowsOf(scoped.codingPlan).length) data=scoped
      } catch (e) { if (e instanceof QuotaReadError && e.kind==='auth') throw e }
    }
    if (!valid(data) && flight.status==='rejected') throw flight.reason
    if (!obj(data) || data.schemaVersion!==1 || data.workspaceId!==grant.workspaceId ||
      data.workspaceMemberId!==grant.memberId || !obj(data.codingPlan) ||
      data.codingPlan.workspaceId!==grant.workspaceId || typeof data.codingPlan.eligible!=='boolean') throw new QuotaReadError('response')
    const plan = data.codingPlan
    const windows = windowsOf(plan)
    const summary = personal && billing.status==='fulfilled' && obj(billing.value) ? billing.value : undefined
    const rate = Number(decimal(summary?.creditsPerUsd) ?? decimal(plan.creditsPerUsd))
    const balances = obj(summary?.balances) ? summary.balances : undefined
    const total = decimal(balances?.totalAvailableCredits)
    const balance = personal ? decimal(data.balanceUsd) ?? decimal(summary?.balanceUsd) ?? decimal(summary?.totalAvailableCreditsUsd) ?? (total !== undefined && Number.isFinite(rate) && rate>0 ? String(Number(total)/rate) : undefined) : undefined
    const end = iso(summary?.subscriptionCurrentPeriodEnd)
    const wallet: WalletSnapshot | undefined = balance===undefined ? undefined : {balanceUsd:balance,...(end?{subscriptionPeriodEnd:end}:{})}
    const note = !personal ? '团队或未知工作空间，钱包余额暂不显示' : billing.status==='rejected' || !wallet ? '钱包暂不可确认；套餐额度独立读取' : undefined
    return {asOf,deviceBinding:grant.binding,tier:typeof plan.tier==='string'?plan.tier:'',eligible:plan.eligible===true,windows,
      ...(Number.isFinite(rate)&&rate>0?{creditsPerUsd:rate}:{}),...(wallet?{wallet}:{}),
      ...(note?{note}:{}),...(plan.eligible===true&&!windows.length?{error:'套餐额度窗口暂不可确认',errorKind:'response' as const}:{})}
  } catch (e) {
    const err = e instanceof QuotaReadError ? e : new QuotaReadError('network')
    return {...empty,error:err.message,errorKind:err.kind}
  }
}
