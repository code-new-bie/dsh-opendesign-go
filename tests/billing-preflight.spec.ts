import { describe, expect, it, vi } from 'vitest'
import { parsePreflight, readModelCoverage } from '../src/billing-preflight.ts'
import { coverageOf, COVERAGE_MAX_AGE_MS, parseCoverage } from '../src/model-coverage.ts'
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
