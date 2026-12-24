import { describe, expect, it } from 'vitest'
import { nativeProfileOf, selectedNativeModels, toggleNativeModel, retainedDefaultIds } from '../src/provider-profile.ts'
import { catalogScope, catalogForConfig } from '../src/catalog.ts'
import { Config, readConfig } from '../src/config.ts'
import type { OpenDesignConfig } from '../src/config-contract.ts'

function configured(overrides: Partial<OpenDesignConfig> = {}) {
  const c = {...readConfig(Config({}) as never), ...overrides}
  return {...c,catalogJson:JSON.stringify({scope:catalogScope(c),accountRef:c.apiKeyEnv,source:'gateway',ids:['deepseek-v4.1-flash','glm-5.4','image-only'],imageIds:['image-only']})}
}
describe('native provider configuration',()=>{
  it('uses the DSH custom provider contract, not a stream adapter',()=>{
    const p=nativeProfileOf(configured(),'OPENDESIGN_API_KEY')
    expect(p?.api).toBe('openai-completions')
    expect(p?.compat).toEqual({maxTokensField:'max_tokens'})
    expect(p?.apiKeyEnv).toBe('OPENDESIGN_API_KEY')
    expect(p?.models.map(m=>m.id)).toEqual(['deepseek-v4.1-flash','glm-5.4'])
    expect(p?.models[0]?.reasoningEfforts).toMatchObject({off:'none',low:'low',high:'high',max:'max'})
    expect(p?.models[1]?.reasoningEfforts).toEqual({low:'low',high:'high',max:'max'})
  })
  it('never registers a disabled or missing scoped directory',()=>{
    expect(nativeProfileOf(configured({enabled:false}),'OPENDESIGN_API_KEY')).toBeUndefined()
    expect(nativeProfileOf({...configured(),catalogJson:''},'OPENDESIGN_API_KEY')).toBeUndefined()
  })
  it('does not silently change a mixed-protocol profile',()=>{
    const c=configured({modelParams:{'glm-5.4':{protocol:'responses'}}})
    expect(()=>nativeProfileOf(c,'OPENDESIGN_API_KEY')).toThrow('不同的协议')
  })
  it('does not register browser models without a matching grant binding',()=>{
    expect(nativeProfileOf(configured({apiKeyEnv:'OPENDESIGN_BROWSER_LOGIN'}),'OPENDESIGN_RUNTIME_TEST','other')).toBeUndefined()
  })
})

describe('explicit directory model selection',()=>{
  const browser=()=> {
    const c=configured({apiKeyEnv:'OPENDESIGN_BROWSER_LOGIN',workspaceId:'workspace-a'})
    return {...c,catalogJson:JSON.stringify({...JSON.parse(c.catalogJson),coverage:{binding:'grant-a',checkedAt:new Date().toISOString(),models:{'deepseek-v4.1-flash':'included','glm-5.4':'not-included','image-only':'unknown'}}})}
  }
  const apply=(c:OpenDesignConfig,id:string)=>{
    const next=toggleNativeModel(c,id)!
    expect(next).toBeDefined()
    const {enabledModels:_enabled,...rest}=c
    return {...rest,...next}
  }
  it('defaults to covered models and adds only the explicit non-covered model',()=>{
    const c=browser()
    expect(selectedNativeModels(c).map(m=>m.id)).toEqual(['deepseek-v4.1-flash'])
    const next=apply(c,'glm-5.4')
    expect(next.enabledModelsJson).toBe('')
    expect(nativeProfileOf(next,'runtime','grant-a')?.models.map(m=>m.id)).toEqual(['deepseek-v4.1-flash','glm-5.4'])
    expect(JSON.parse(next.catalogJson).coverage.models['glm-5.4']).toBe('not-included')
    expect(selectedNativeModels(apply(next,'glm-5.4')).map(m=>m.id)).toEqual(['deepseek-v4.1-flash'])
    expect(toggleNativeModel(c,'image-only')).toBeUndefined()
    expect(toggleNativeModel(c,'not-in-directory')).toBeUndefined()
  })
  it('allows unknown models while keeping the grant and directory checks',()=>{
    const c=browser()
    const catalog=JSON.parse(c.catalogJson)
    catalog.coverage.models['glm-5.4']='unknown'
    const next=apply({...c,catalogJson:JSON.stringify(catalog)},'glm-5.4')
    expect(nativeProfileOf(next,'runtime','grant-a')?.models).toHaveLength(2)
    expect(nativeProfileOf(next,'runtime','grant-b')).toBeUndefined()
    catalog.coverage.binding='grant-b'
    expect(selectedNativeModels({...next,catalogJson:JSON.stringify(catalog)}).map(m=>m.id)).toEqual(['deepseek-v4.1-flash'])
    catalog.coverage.status='invalid'
    expect(nativeProfileOf({...next,catalogJson:JSON.stringify(catalog)},'runtime','grant-b')).toBeUndefined()
  })
  it('keeps a manual-only selection when the last covered model is disabled',()=>{
    const next=apply(apply(browser(),'glm-5.4'),'deepseek-v4.1-flash')
    expect(selectedNativeModels(next).map(m=>m.id)).toEqual(['glm-5.4'])
  })
})

it('never treats old enabled IDs or a changed account as explicit paid-model opt-ins',()=>{
  const c=configured({apiKeyEnv:'OPENDESIGN_BROWSER_LOGIN',workspaceId:'workspace-a',enabledModelsJson:'["deepseek-v4.1-flash","glm-5.4"]',enabledModels:['deepseek-v4.1-flash','glm-5.4']})
  const snapshot={...JSON.parse(c.catalogJson),coverage:{binding:'grant-a',checkedAt:new Date().toISOString(),models:{'deepseek-v4.1-flash':'included','glm-5.4':'not-included'}}}
  const current={...c,catalogJson:JSON.stringify(snapshot)}
  expect(selectedNativeModels(current).map(m=>m.id)).toEqual(['deepseek-v4.1-flash'])
  const next=toggleNativeModel(current,'glm-5.4')!
  const other={...current,...next,workspaceId:'workspace-b'}
  expect(nativeProfileOf(other,'runtime','grant-a')).toBeUndefined()
  const removed={...current,...next,catalogJson:JSON.stringify({...snapshot,ids:['deepseek-v4.1-flash']})}
  expect(selectedNativeModels(removed).map(m=>m.id)).toEqual(['deepseek-v4.1-flash'])
})

it('retains previously covered directory models during inconclusive refresh, not explicit exclusion or identity change',()=>{
  const c=configured({apiKeyEnv:'OPENDESIGN_BROWSER_LOGIN',workspaceId:'workspace-a'})
  const raw=JSON.parse(c.catalogJson)
  const coverage={binding:'grant-a',checkedAt:new Date().toISOString(),models:{'deepseek-v4.1-flash':'included' as const,'glm-5.4':'not-included' as const}}
  const prior=catalogForConfig({...c,catalogJson:JSON.stringify({...raw,coverage})})
  const unknown={...coverage,status:'partial' as const,models:{'deepseek-v4.1-flash':'unknown' as const,'glm-5.4':'unknown' as const}}
  const retainedIds=retainedDefaultIds(prior,unknown,raw.ids)
  expect(retainedIds).toEqual(['deepseek-v4.1-flash'])
  const next={...c,catalogJson:JSON.stringify({...raw,coverage:unknown,retainedIds})}
  expect(nativeProfileOf(next,'runtime','grant-a')?.models.map(row=>row.id)).toEqual(retainedIds)
  expect(retainedDefaultIds(prior,{...unknown,binding:'grant-b'},raw.ids)).toEqual([])
  expect(retainedDefaultIds(prior,{...unknown,status:'invalid'},raw.ids)).toEqual([])
  expect(retainedDefaultIds(prior,{...unknown,models:{...unknown.models,'deepseek-v4.1-flash':'not-included'}},raw.ids)).toEqual([])
  expect(retainedDefaultIds(prior,unknown,['glm-5.4'])).toEqual([])
})

it('does not unregister previous defaults when a billing cache expires between refreshes',()=>{
  const c=configured({apiKeyEnv:'OPENDESIGN_BROWSER_LOGIN',workspaceId:'workspace-a'})
  const raw=JSON.parse(c.catalogJson)
  const coverage={binding:'grant-a',checkedAt:new Date(Date.now()-25*60*60*1000).toISOString(),models:{'deepseek-v4.1-flash':'included','glm-5.4':'not-included'}}
  const next={...c,catalogJson:JSON.stringify({...raw,coverage})}
  expect(nativeProfileOf(next,'runtime','grant-a')?.models.map(row=>row.id)).toEqual(['deepseek-v4.1-flash'])
})

it('explicit connection selection overrides legacy per-model protocols without changing directory or membership',()=>{
  const base=configured({modelParams:{'glm-5.4':{protocol:'responses',maxTokens:1234}}})
  const c={...base,protocol:'anthropic' as const,protocolBaseURLsJson:JSON.stringify({anthropic:'https://messages.example.test'})}
  const profile=nativeProfileOf(c,'KEY')!
  expect(catalogScope(c)).toBe(catalogScope(base))
  expect(profile).toMatchObject({connectionManaged:true,api:'anthropic-messages',baseURL:'https://messages.example.test'})
  expect(profile.models.map(m=>m.id)).toEqual(['deepseek-v4.1-flash','glm-5.4'])
  expect(profile.models[1]?.maxTokens).toBe(1234)
  expect(profile.models[0]?.reasoningEfforts).toMatchObject({off:null})
})


it('uses the official Kimi K3.2 Flash effort and text modality, without inventing an output limit',()=>{
  const c=configured({protocol:'anthropic',protocolBaseURLsJson:JSON.stringify({anthropic:'https://messages.example.test'})})
  const raw={...JSON.parse(c.catalogJson),ids:['kimi-k3.2-flash'],imageIds:[]}
  const model=nativeProfileOf({...c,catalogJson:JSON.stringify(raw)},'KEY')?.models[0]
  expect(model).toEqual({id:'kimi-k3.2-flash',name:'Kimi K3.2 Flash',input:['text'],reasoningEfforts:{high:'high'}})
  const directory={...raw,metadata:{'kimi-k3.2-flash':{contextWindow:1048000,maxTokens:32000,reasoningEfforts:['low','high']}}}
  expect(nativeProfileOf({...c,catalogJson:JSON.stringify(directory)},'KEY')?.models[0]).toMatchObject({contextWindow:1048000,maxTokens:32000,reasoningEfforts:{low:'low',high:'high'}})
})
