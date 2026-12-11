import { describe, expect, it, vi } from 'vitest'
import { parsePreflight, preflightIssue, readModelCoverage } from '../src/billing-preflight.ts'
import { schemaOnlyFailures, coverageOf, coverageDueIds, coverageTime, retryDelay, COVERAGE_MAX_AGE_MS, COVERAGE_REFRESH_MS, parseCoverage } from '../src/model-coverage.ts'
import { catalogScope } from '../src/catalog.ts'
import { permitsModel, strictEntitlements } from '../src/entitlement.ts'
import type { BrowserGrant } from '../src/browser-grant.ts'
import type { OpenDesignConfig } from '../src/config-contract.ts'
import { BROWSER_LOGIN_REF } from '../src/browser-account.ts'

const grant: BrowserGrant = {controlKey:'control-test',runtimeKey:'runtime-test',workspaceId:'workspace-a',memberId:'member-a',binding:'binding-a'}
const preflight = (id: string, covered=true, tier='go') => ({
  schemaVersion:1, workspaceId:grant.workspaceId,workspaceMemberId:grant.memberId,modelId:id,generatedAt:new Date().toISOString(),
  codingPlan:{workspaceId:grant.workspaceId,eligible:true,tier},modelCovered:covered,funding:covered?'coding_plan':'gateway',
})
const reply = (value:unknown) => new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}})
const scopeReply = () => reply({activeWorkspaceId:grant.workspaceId,workspaceMemberId:grant.memberId,memberStatus:'active'})
const base = {apiKeyEnv:BROWSER_LOGIN_REF,baseURL:'https://amr-link.open-design.ai/v1',workspaceId:grant.workspaceId,accounts:[],autoSwitch:false} as unknown as OpenDesignConfig

describe('account-specific billing preflight',()=>{
  it('validates workspace, member, model and subscription consistency',()=>{
    const value=preflight('a')
    expect(parsePreflight(value,grant,'a')).toEqual({coverage:'included',tier:'go'})
    expect(parsePreflight(preflight('a',false),grant,'a')).toEqual({coverage:'not-included',tier:'go'})
    for (const row of [{...value,workspaceId:'other'},{...value,workspaceMemberId:'other'},{...value,modelId:'other'},{...value,schemaVersion:2},{...value,modelCovered:false}])
      expect(parsePreflight(row,grant,'a')).toBeUndefined()
    expect(parsePreflight({...value,funding:'wallet'},grant,'a')).toEqual({coverage:'included',tier:'go'})
  })
  it('keeps failed models unknown and never transmits the inference key to the control plane',async()=>{
    const fetcher=vi.fn(async(url:string,init?:RequestInit)=>{
      expect(url.startsWith('https://amr-api.open-design.ai/api/v1/')).toBe(true)
      expect(init?.redirect).toBe('error')
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer control-test')
      if(url.endsWith('/workspaces/current'))return scopeReply()
      const id=new URL(url).searchParams.get('modelId')!
      return id==='failure'?new Response(null,{status:503}):reply(preflight(id,id==='included'))
    })
    const result=await readModelCoverage(grant,['included','excluded','failure'],new AbortController().signal,fetcher as unknown as typeof fetch)
    expect(result.models).toEqual({included:'included',excluded:'not-included',failure:'unknown'})
    expect(result.tier).toBe('go')
    expect(result.binding).toBe(grant.binding)
    expect(fetcher).toHaveBeenCalledTimes(4)
  })
  it('rejects all rows if the active member changes or the tiers conflict',async()=>{
    const wrong=vi.fn(async()=>reply({activeWorkspaceId:grant.workspaceId,workspaceMemberId:'other'}))
    expect((await readModelCoverage(grant,['a'],new AbortController().signal,wrong as unknown as typeof fetch)).models).toEqual({a:'unknown'})
    expect(wrong).toHaveBeenCalledTimes(1)
    const mixed=async(url:string)=>url.endsWith('/workspaces/current')?scopeReply():reply(preflight(new URL(url).searchParams.get('modelId')!,true,url.endsWith('a')?'go':'plus'))
    expect((await readModelCoverage(grant,['a','b'],new AbortController().signal,mixed as unknown as typeof fetch)).models).toEqual({a:'unknown',b:'unknown'})
  })
  it('fails closed for browser accounts without fresh coverage, including when a static list is present',()=>{
    const ids=['a','b','c'], now=Date.now()
    const coverage={checkedAt:new Date(now).toISOString(),binding:grant.binding,models:{a:'included',b:'not-included',c:'unknown'}}
    const config=(value:unknown,source='gateway')=>({...base,catalogJson:JSON.stringify({scope:catalogScope(base),accountRef:BROWSER_LOGIN_REF,source,ids,coverage:value})})
    expect(strictEntitlements(base)).toBe(true)
    expect(permitsModel(config(coverage),'a')).toBe(true)
    expect(permitsModel(config(coverage),'b')).toBe(false)
    expect(permitsModel(config(coverage),'c')).toBe(false)
    expect(permitsModel(config(coverage,'fallback'),'a')).toBe(false)
    expect(permitsModel(config({...coverage,checkedAt:new Date(now-COVERAGE_MAX_AGE_MS).toISOString()}),'a')).toBe(false)
    expect(permitsModel(config(undefined),'a')).toBe(false)
    expect(coverageOf(parseCoverage(coverage,ids),'a',now+COVERAGE_MAX_AGE_MS)).toBe('unknown')
  })
})

describe('incremental durable entitlement cache',()=>{
  const now=Date.now()
  const old=new Date(now-COVERAGE_REFRESH_MS-1000).toISOString()
  const recent=new Date(now-1000).toISOString()
  const previous={checkedAt:recent,binding:grant.binding,tier:'go',models:{a:'included' as const,b:'included' as const,c:'not-included' as const},verifiedAt:{a:old,b:recent,c:old}}
  it('queries only due rows; a temporary failure preserves its original verification time',async()=>{
    const requests:string[]=[]
    const fetcher=vi.fn(async(url:string)=>{
      if(url.endsWith('/workspaces/current')) return scopeReply()
      const id=new URL(url).searchParams.get('modelId')!
      requests.push(id)
      return id==='a'?new Response(null,{status:503}):reply(preflight(id,true))
    })
    const result=await readModelCoverage(grant,['a','b','c'],new AbortController().signal,fetcher as unknown as typeof fetch,{previous})
    expect(requests.sort()).toEqual(['a','c'])
    expect(result.models).toEqual({a:'included',b:'included',c:'included'})
    expect(result.retryIds).toEqual(['a'])
    expect(result.status).toBe('partial')
    expect(coverageTime(result,'a')).toBe(old)
    expect(coverageTime(result,'b')).toBe(recent)
    expect(coverageDueIds(result,['a','b','c'],grant.binding)).toEqual(['a'])
    expect(coverageOf(result,'a',Date.parse(old)+COVERAGE_MAX_AGE_MS)).toBe('unknown')
    expect(coverageOf(result,'c',Date.parse(old)+COVERAGE_MAX_AGE_MS)).toBe('included')
    const calls=vi.fn(async(url:string)=>url.endsWith('/workspaces/current')?scopeReply():reply(preflight('a',false)))
    const next=await readModelCoverage(grant,['a','b','c'],new AbortController().signal,calls as unknown as typeof fetch,{previous:result})
    expect(calls).toHaveBeenCalledTimes(2)
    expect(next.status).toBe('complete')
    expect(next.models.a).toBe('not-included')
  })
  it('does not make any preflight requests for fresh verified rows',async()=>{
    const fetcher=vi.fn(async()=>scopeReply())
    const next=await readModelCoverage(grant,['b'],new AbortController().signal,fetcher as unknown as typeof fetch,{previous})
    expect(fetcher).not.toHaveBeenCalled()
    expect(next.models).toEqual({b:'included'})
    expect(coverageTime(next,'b')).toBe(recent)
  })
  it('allows only transient errors to preserve cache, invalidates auth and identity failures',async()=>{
    for(const status of [401]){
      const f=vi.fn(async(url:string)=>url.endsWith('/workspaces/current')?scopeReply():new Response(null,{status}))
      const next=await readModelCoverage(grant,['a','b','c'],new AbortController().signal,f as unknown as typeof fetch,{previous})
      expect(next.status).toBe('invalid')
      expect(next.models).toEqual({a:'unknown',b:'unknown',c:'unknown'})
    }
    const offline=vi.fn(async()=>{throw new Error('offline')})
    const kept=await readModelCoverage(grant,['a','b','c'],new AbortController().signal,offline as unknown as typeof fetch,{previous})
    expect(kept.status).toBe('partial')
    expect(coverageTime(kept,'a')).toBe(old)
    const changed={...grant,binding:'binding-b'}
    const other=await readModelCoverage(changed,['a','b'],new AbortController().signal,offline as unknown as typeof fetch,{previous})
    expect(other.models).toEqual({a:'unknown',b:'unknown'})
  })
  it('clears unrefreshed cached rows when the reported tier changes',async()=>{
    const f=vi.fn(async(url:string)=>url.endsWith('/workspaces/current')?scopeReply():reply(preflight(new URL(url).searchParams.get('modelId')!,true,'plus')))
    const next=await readModelCoverage(grant,['a','b','c'],new AbortController().signal,f as unknown as typeof fetch,{previous})
    expect(next.tier).toBe('plus')
    expect(next.models.b).toBe('unknown')
    expect(next.retryIds).toContain('b')
  })
  it('does not reuse expired timestamps or advance them when persisting a failed refresh',()=>{
    const expired=new Date(now-COVERAGE_MAX_AGE_MS-1).toISOString()
    const snap=parseCoverage({...previous,verifiedAt:{a:expired,b:recent,c:old}},['a','b','c'])
    expect(coverageOf(snap,'a',now)).toBe('unknown')
    expect(coverageOf(snap,'b',now)).toBe('included')
    expect([0,1,2,3,4].map(retryDelay)).toEqual([30000,120000,300000,1800000,1800000])
  })
})

it('prioritizes unknown due models and preserves sanitized failure categories',async()=>{
  const now=Date.now(),old=new Date(now-COVERAGE_REFRESH_MS-1000).toISOString()
  const previous={checkedAt:old,binding:grant.binding,models:{a:'included' as const,b:'unknown' as const},verifiedAt:{a:old}}
  expect(coverageDueIds(previous,['a','b'],grant.binding)).toEqual(['b','a'])
  const fetcher=async(url:string)=>url.endsWith('/workspaces/current')?scopeReply():new Response(null,{status:429})
  const result=await readModelCoverage(grant,['a','b'],new AbortController().signal,fetcher as typeof fetch,{previous})
  expect(result.failures).toEqual({a:'http-429',b:'http-429'})
  expect(parseCoverage(result,['a','b'])?.failures).toEqual(result.failures)
  expect(coverageOf(result,'a')).toBe('included')
  expect(coverageOf(result,'b')).toBe('unknown')
})

it('classifies unsupported image preflight fields without inferring entitlement or retrying rapidly',async()=>{
  const f=async(url:string)=>url.endsWith('/workspaces/current')?scopeReply():reply({...preflight('gpt-image-2'),modelCovered:undefined})
  const result=await readModelCoverage(grant,['gpt-image-2'],new AbortController().signal,f as typeof fetch)
  expect(result.models['gpt-image-2']).toBe('unknown')
  expect(result.failures?.['gpt-image-2']).toBe('schema-model-covered')
  expect(schemaOnlyFailures(result)).toBe(true)
  expect(schemaOnlyFailures({...result,failures:{'gpt-image-2':'http-429'}})).toBe(false)
  expect(preflightIssue({...preflight('gpt-image-2'),funding:'unrecognized'},grant,'gpt-image-2')).toBe('schema-funding')
})

describe('bounded concurrent sync',()=>{
  it('uses six workers for a 59 model cold directory without guessing coverage',async()=>{
    let active=0,peak=0
    const ids=Array.from({length:59},(_,i)=>'model-'+i)
    const fetcher=vi.fn(async(url:string)=>{
      if(url.endsWith('/workspaces/current'))return scopeReply()
      active++;peak=Math.max(peak,active)
      await new Promise(resolve=>setTimeout(resolve,2))
      active--
      return reply(preflight(new URL(url).searchParams.get('modelId')!,true))
    })
    const result=await readModelCoverage(grant,ids,new AbortController().signal,fetcher as unknown as typeof fetch)
    expect(peak).toBe(6)
    expect(fetcher).toHaveBeenCalledTimes(60)
    expect(result.status).toBe('complete')
    expect(ids.every(id=>result.models[id]==='included')).toBe(true)
    fetcher.mockClear()
    const cached=await readModelCoverage(grant,ids,new AbortController().signal,fetcher as unknown as typeof fetch,{previous:result})
    expect(fetcher).not.toHaveBeenCalled()
    expect(cached.models).toEqual(result.models)
    await readModelCoverage(grant,ids,new AbortController().signal,fetcher as unknown as typeof fetch,{previous:cached,force:true})
    expect(fetcher).toHaveBeenCalledTimes(60)
  })
  it('stops dispatching new rows after a rate limit and keeps them unknown',async()=>{
    const ids=Array.from({length:59},(_,i)=>'limited-'+i)
    const fetcher=vi.fn(async(url:string)=>url.endsWith('/workspaces/current')?scopeReply():new Response(null,{status:429}))
    const result=await readModelCoverage(grant,ids,new AbortController().signal,fetcher as unknown as typeof fetch)
    expect(fetcher).toHaveBeenCalledTimes(7)
    expect(result.retryIds).toHaveLength(59)
    expect(result.status).toBe('partial')
    expect(ids.every(id=>result.models[id]==='unknown')).toBe(true)
  })
})

it('a model-level 403 does not invalidate other rows',async()=>{
  const f=async(url:string)=>url.endsWith('/workspaces/current')?scopeReply():url.endsWith('denied')?new Response(null,{status:403}):reply(preflight('allowed'))
  const result=await readModelCoverage(grant,['allowed','denied'],new AbortController().signal,f as typeof fetch)
  expect(result.status).toBe('partial')
  expect(result.models).toEqual({allowed:'included',denied:'unknown'})
  expect(result.failures?.denied).toBe('http-403')
})
