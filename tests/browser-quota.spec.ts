import { describe, expect, it, vi } from 'vitest'
import { readBrowserQuota } from '../src/browser-quota.ts'
const grant={controlKey:'control-test',runtimeKey:'runtime-test',workspaceId:'workspace-a',memberId:'member-a',binding:'binding-a'}
const base='https://amr-api.open-design.ai/api/v1'
const current={workspaceId:'workspace-a',workspaceMemberId:'member-a',memberStatus:'active',workspaceType:'personal'}
const plan={workspaceId:'workspace-a',eligible:true,tier:'plus',windows:[{durationSeconds:604800,usedCredits:'500',limitCredits:'200000',remainingCredits:'199500',resetsAt:'2027-01-01T00:00:00Z'}]}
const preflight={schemaVersion:1,workspaceId:'workspace-a',workspaceMemberId:'member-a',codingPlan:plan,balanceUsd:'17.92'}
const reply=(v:unknown)=>new Response(JSON.stringify(v))
const fixture=(scope:unknown=current,flight:unknown=preflight,summary:unknown={creditsPerUsd:10000,subscriptionCurrentPeriodEnd:'2027-01-01T00:00:00Z'})=>vi.fn(async(url:string)=>{
  if(url===base+'/workspaces/current')return reply(scope)
  if(url===base+'/workspaces/workspace-a/billing/preflight')return flight instanceof Response?flight:reply(flight)
  if(url===base+'/billing/summary')return summary instanceof Response?summary:reply(summary)
  throw Error('unexpected URL')
})
describe('browser device quota',()=>{
  it('reads current identity and preflight, not legacy coding-plan-usage',async()=>{
    const f=fixture()
    const s=await readBrowserQuota(grant,f as unknown as typeof fetch)
    expect(s).toMatchObject({tier:'plus',eligible:true,creditsPerUsd:10000,wallet:{balanceUsd:'17.92'},windows:[{durationSeconds:604800,usedCredits:'500',limitCredits:'200000'}]})
    expect(s.error).toBeUndefined()
    expect(f.mock.calls.map(c=>c[0])).toEqual([base+'/workspaces/current',base+'/workspaces/workspace-a/billing/preflight',base+'/billing/summary'])
    expect(f).toHaveBeenCalledWith(base+'/workspaces/current',expect.objectContaining({headers:{authorization:'Bearer control-test',accept:'application/json'},redirect:'error',credentials:'omit'}))
  })
  it('does not borrow personal wallet on team workspaces',async()=>{
    const f=fixture({...current,workspaceType:'team'})
    const s=await readBrowserQuota(grant,f as unknown as typeof fetch)
    expect(s.wallet).toBeUndefined()
    expect(s.windows).toHaveLength(1)
    expect(f).toHaveBeenCalledTimes(2)
  })
  it('keeps valid plan windows if wallet layer fails',async()=>{
    const s=await readBrowserQuota(grant,fixture(current,preflight,new Response(null,{status:403})) as unknown as typeof fetch)
    expect(s.windows).toHaveLength(1)
    expect(s.error).toBeUndefined()
  })
  it('rejects foreign workspace or member and explicit authentication failures',async()=>{
    const wrong=fixture({...current,workspaceMemberId:'other'})
    expect(await readBrowserQuota(grant,wrong as unknown as typeof fetch)).toMatchObject({errorKind:'identity',windows:[]})
    expect(wrong).toHaveBeenCalledTimes(1)
    expect(await readBrowserQuota(grant,fixture(current,new Response(null,{status:401})) as unknown as typeof fetch)).toMatchObject({errorKind:'auth',windows:[]})
    expect(await readBrowserQuota(grant,fixture(current,{...preflight,workspaceId:'other'}) as unknown as typeof fetch)).toMatchObject({errorKind:'identity',windows:[]})
  })
})

it('uses model-scoped preflight only with a verified model when aggregate windows are missing',async()=>{
  const f=vi.fn(async(url:string)=>{
    if(url.endsWith('/workspaces/current'))return reply(current)
    if(url.endsWith('/billing/summary'))return reply({creditsPerUsd:10000})
    if(url.endsWith('/billing/preflight'))return reply({...preflight,codingPlan:{...plan,windows:[]}})
    if(url.endsWith('/billing/preflight?modelId=deepseek-v4.1-flash'))return reply({...preflight,modelId:'deepseek-v4.1-flash',modelCovered:true,funding:'coding_plan',generatedAt:new Date().toISOString()})
    throw Error('unexpected URL')
  })
  const s=await readBrowserQuota(grant,f as unknown as typeof fetch,'deepseek-v4.1-flash')
  expect(s.windows).toHaveLength(1)
  expect(s.deviceBinding).toBe(grant.binding)
  expect(s.error).toBeUndefined()
})
it('does not try a model-scoped quota query after explicit authentication refusal',async()=>{
  const f=fixture(current,new Response(null,{status:401}))
  const s=await readBrowserQuota(grant,f as unknown as typeof fetch,'deepseek-v4.1-flash')
  expect(s.errorKind).toBe('auth')
  expect(f).toHaveBeenCalledTimes(3)
})

it('accepts a model-less workspace-scoped quota response without redundant identity echoes',async()=>{
  const s=await readBrowserQuota(grant,fixture(current,{codingPlan:{tier:'plus',windows:plan.windows},balanceUsd:'-0.25'}) as unknown as typeof fetch)
  expect(s).toMatchObject({tier:'plus',eligible:true,wallet:{balanceUsd:'-0.25'},windows:[{durationSeconds:604800}]})
  expect(s.error).toBeUndefined()
})
it('retains wallet data independently when the plan endpoint refuses access',async()=>{
  const s=await readBrowserQuota(grant,fixture(current,new Response(null,{status:403}),{creditsPerUsd:10000,balances:{totalAvailableCredits:'12500'}}) as unknown as typeof fetch)
  expect(s).toMatchObject({errorKind:'permission',windows:[],wallet:{balanceUsd:'1.25'}})
  expect(s.error).toContain('套餐额度')
})
it('rejects explicit nested identity mismatches instead of borrowing a wallet',async()=>{
  const s=await readBrowserQuota(grant,fixture(current,{codingPlan:{...plan,workspaceId:'other'},balanceUsd:'100'}) as unknown as typeof fetch)
  expect(s).toMatchObject({errorKind:'identity',windows:[]})
  expect(s.wallet).toBeUndefined()
})
