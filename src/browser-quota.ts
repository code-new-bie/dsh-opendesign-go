/** Read device-authorized quota from the control plane, not legacy console sessions. */
import type { BrowserGrant } from './browser-grant.ts'
import { parsePreflight } from './billing-preflight.ts'
import { percentUsedOf } from './usage-contract.ts'
import type { UsageSnapshot, QuotaWindow, WalletSnapshot } from './usage-contract.ts'
const BASE = 'https://amr-api.open-design.ai/api/v1'
const obj = (v: unknown): v is Record<string,unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const decimal = (v: unknown, signed=false): string | undefined => {
  const s = typeof v === 'number' && Number.isFinite(v) ? String(v) : typeof v === 'string' ? v.trim() : ''
  return (signed ? /^-?\d+(\.\d+)?$/u : /^\d+(\.\d+)?$/u).test(s) && Number.isFinite(Number(s)) ? s : undefined
}
const iso = (v: unknown): string | undefined => typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : undefined
class QuotaReadError extends Error {
  constructor(readonly kind: 'auth'|'permission'|'network'|'response'|'identity', stage?:string, status?:number) {
    super({auth:'设备授权被额度接口拒绝（401），请检查授权',permission:'设备授权无权读取该额度层（403）',network:'额度查询超时或服务暂不可用',response:'额度接口响应格式不兼容',identity:'额度工作空间或成员不匹配'}[kind]+(stage?' · '+stage:'')+(status!==undefined?' · HTTP '+status:''))
  }
}
async function get(url: string, grant: BrowserGrant, signal: AbortSignal, fetcher: typeof fetch): Promise<unknown> {
  const deadline = AbortSignal.any([signal,AbortSignal.timeout(15_000)])
  const stage=url.endsWith('/workspaces/current')?'工作空间':url.endsWith('/billing/summary')?'钱包':url.includes('?modelId=')?'模型额度':'套餐额度'
  try {
    const r = await fetcher(url,{headers:{authorization:`Bearer ${grant.controlKey}`,accept:'application/json'},credentials:'omit',redirect:'error',signal:deadline})
    if (r.redirected || (r.url && r.url !== url)) throw new QuotaReadError('response',stage)
    if (r.status === 401 || r.status === 403) throw new QuotaReadError(r.status === 401 ? 'auth' : 'permission',stage)
    if (!r.ok) throw new QuotaReadError(r.status===408||r.status===429||r.status>=500?'network':'response',stage,r.status)
    let v:unknown
    try {v=await r.json()} catch {throw new QuotaReadError(deadline.aborted?'network':'response',stage)}
    if (deadline.aborted) throw new QuotaReadError('network',stage)
    if (obj(v) && ['401','403'].includes(String(v.code))) throw new QuotaReadError(String(v.code)==='401'?'auth':'permission',stage)
    return v
  } catch (e) { throw e instanceof QuotaReadError ? e : new QuotaReadError('network',stage) }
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
      (current.workspaceId!==undefined&&current.workspaceId!==grant.workspaceId)||
      current.workspaceMemberId!==grant.memberId || (current.memberStatus!==undefined && current.memberStatus!=='active')) throw new QuotaReadError('identity')
    const personal = current.workspaceType==='personal'
    const [flight,billing] = await Promise.allSettled([
      get(BASE+'/workspaces/'+encodeURIComponent(grant.workspaceId)+'/billing/preflight',grant,signal,fetcher),
      personal ? get(BASE+'/billing/summary',grant,signal,fetcher) : Promise.resolve(undefined),
    ])
    if (flight.status==='rejected' && flight.reason instanceof QuotaReadError && flight.reason.kind==='auth') throw flight.reason
    if (billing.status==='rejected' && billing.reason instanceof QuotaReadError && billing.reason.kind==='auth') throw billing.reason
    let data = flight.status==='fulfilled' ? flight.value : undefined
    // The model-less endpoint is already scoped by the verified current member
    // and requested workspace. Optional identity/schema fields need not be echoed;
    // explicitly contradictory values must never be accepted.
    const mismatch = (v:unknown):boolean => obj(v) &&
      ((v.workspaceId!==undefined&&v.workspaceId!==grant.workspaceId)||
       (v.workspaceMemberId!==undefined&&v.workspaceMemberId!==grant.memberId)||
       (obj(v.codingPlan)&&v.codingPlan.workspaceId!==undefined&&v.codingPlan.workspaceId!==grant.workspaceId))
    const planOf=(v:unknown):Record<string,unknown>|undefined => obj(v)&&obj(v.codingPlan)&&
      (v.schemaVersion===undefined||v.schemaVersion===1)&&
      (typeof v.codingPlan.eligible==='boolean'||typeof v.codingPlan.tier==='string'||v.codingPlan.tier===null||Array.isArray(v.codingPlan.windows))?v.codingPlan:undefined
    if (mismatch(data)) throw new QuotaReadError('identity','套餐额度')
    let plan=planOf(data)
    if (verifiedModel && (!plan || (plan.eligible!==false && windowsOf(plan).length===0))) {
      try {
        const scoped=await get(BASE+'/workspaces/'+encodeURIComponent(grant.workspaceId)+'/billing/preflight?modelId='+encodeURIComponent(verifiedModel),grant,signal,fetcher)
        if (mismatch(scoped)) throw new QuotaReadError('identity','模型额度')
        const candidate=planOf(scoped)
        if (parsePreflight(scoped,grant,verifiedModel)?.coverage==='included' && candidate && windowsOf(candidate).length) {data=scoped;plan=candidate}
      } catch(e) {if(e instanceof QuotaReadError&&(e.kind==='auth'||e.kind==='identity'))throw e}
    }
    const aggregateError = !plan ? flight.status==='rejected' && flight.reason instanceof QuotaReadError
      ? flight.reason : new QuotaReadError('response','套餐额度') : undefined
    const windows = plan ? windowsOf(plan) : []
    const summary = personal && billing.status==='fulfilled' && obj(billing.value) && !mismatch(billing.value) ? billing.value : undefined
    const rate = Number(decimal(summary?.creditsPerUsd) ?? decimal(plan?.creditsPerUsd))
    const balances = obj(summary?.balances) ? summary.balances : undefined
    const total = decimal(balances?.totalAvailableCredits,true)
    const balance = personal ? decimal(obj(data)?data.balanceUsd:undefined,true) ?? decimal(summary?.balanceUsd,true) ?? decimal(summary?.totalAvailableCreditsUsd,true) ?? (total !== undefined && Number.isFinite(rate) && rate>0 ? String(Number(total)/rate) : undefined) : undefined
    const end = iso(summary?.subscriptionCurrentPeriodEnd)
    const wallet: WalletSnapshot | undefined = balance===undefined ? undefined : {balanceUsd:balance,...(end?{subscriptionPeriodEnd:end}:{})}
    if (aggregateError && !wallet) throw aggregateError
    const note = !personal ? '团队或未知工作空间，钱包余额暂不显示' : billing.status==='rejected' || !wallet ? '钱包暂不可确认；套餐额度独立读取' : undefined
    return {asOf,deviceBinding:grant.binding,tier:typeof plan?.tier==='string'?plan.tier:'',eligible:typeof plan?.eligible==='boolean'?plan.eligible:windows.length>0,windows,
      ...(Number.isFinite(rate)&&rate>0?{creditsPerUsd:rate}:{}),...(wallet?{wallet}:{}),
      ...(note?{note}:{}),...(aggregateError?{error:aggregateError.message,errorKind:aggregateError.kind}:plan?.eligible!==false&&plan?.tier!==null&&!windows.length?{error:'套餐额度窗口暂不可确认',errorKind:'response' as const}:{})}
  } catch (e) {
    const err = e instanceof QuotaReadError ? e : new QuotaReadError('network')
    return {...empty,error:err.message,errorKind:err.kind}
  }
}
