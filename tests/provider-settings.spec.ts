import { describe,expect,it,vi } from 'vitest'
import { syncNativeSettings,mergeNativeProfile } from '../src/provider-settings.ts'
import type { NativeProviderProfile } from '../src/provider-profile.ts'
const id='dsh-opendesign-go'
const p:NativeProviderProfile={displayName:'OpenDesign Go',apiKeyEnv:'KEY',baseURL:'https://example.test/v1',api:'openai-completions',models:[{id:'m',name:'M',maxTokens:4096}]}
const dir=[{provider:'openai',settingsNs:'llm-pi-ai',settingsPath:['providers','openai']}]
describe('native settings writes',()=>{
 it('changes only the reserved provider path with the host revision',async()=>{
  const mutate=vi.fn(async()=>{})
  await syncNativeSettings({writable:true,describe:()=>[{ns:'llm-pi-ai',revision:3,user:{providers:{other:{api:'openai-completions'}}}}],mutate},dir,p,()=>true)
  expect(mutate).toHaveBeenCalledWith('llm-pi-ai',[{op:'set',path:['providers',id],value:p}],3)
 })
 it('preserves user model parameters, removes unavailable models and keeps native knobs',()=>{
  const previous={...p,api:'openai-responses',temperature:0.2,models:[{id:'m',name:'M',maxTokens:1234},{id:'old'}],modelOverrides:{m:{contextWindow:20000},old:{maxTokens:22}}}
  expect(mergeNativeProfile(previous,p)).toMatchObject({api:'openai-responses',temperature:0.2,models:[{id:'m',maxTokens:1234}],modelOverrides:{m:{contextWindow:20000}}})
  expect(mergeNativeProfile(previous,{...p,apiKeyEnv:'NEW'})).toEqual({...p,apiKeyEnv:'NEW'})
 })
 it('removes the managed provider only on explicit withdrawal',async()=>{
  const mutate=vi.fn(async()=>{})
  await syncNativeSettings({writable:true,describe:()=>[{ns:'llm-pi-ai',revision:5,user:{providers:{[id]:p,other:{}}}}],mutate},dir,undefined,()=>true)
  expect(mutate).toHaveBeenCalledWith('llm-pi-ai',[{op:'unset',path:['providers',id]}],5)
 })
 it('does not overwrite inherited providers or stale generations',async()=>{
  const mutate=vi.fn(async()=>{})
  const settings={writable:true,describe:()=>[{ns:'llm-pi-ai',revision:5,base:{providers:{[id]:p}}}],mutate}
  await expect(syncNativeSettings(settings,dir,p,()=>true)).rejects.toThrow('基础配置')
  await syncNativeSettings(settings,dir,p,()=>false)
  expect(mutate).not.toHaveBeenCalled()
 })
})

it('switches the existing managed provider and removes old protocol fields without losing model tuning',()=>{
  const previous={...p,headers:{'x-vela-workspace-id':'w','authorization':'old'},compat:{forceAdaptiveThinking:true},
    models:[{id:'m',name:'M',maxTokens:1234,contextWindow:20000,compat:{forceAdaptiveThinking:true},reasoningEfforts:{off:null}}],
    modelOverrides:{m:{maxTokens:2222,compat:{forceAdaptiveThinking:true}},old:{maxTokens:22}}}
  const desired={...p,headers:{'x-vela-workspace-id':'w'},api:'openai-responses',baseURL:'https://other.example.test/v1',connectionManaged:true as const,
    models:[{id:'m',name:'M',maxTokens:4096,reasoningEfforts:{off:'none'}}]}
  const next=mergeNativeProfile(previous,desired)
  expect(next).toMatchObject({api:desired.api,baseURL:desired.baseURL,models:[{id:'m',maxTokens:1234,contextWindow:20000,reasoningEfforts:{off:'none'}}],modelOverrides:{m:{maxTokens:2222}},headers:{'x-vela-workspace-id':'w'}})
  expect(next).not.toHaveProperty('connectionManaged')
  expect(next).not.toHaveProperty('compat')
  expect(next).not.toHaveProperty('headers.authorization')
  expect(next).not.toHaveProperty('models.0.compat')
  expect(next).not.toHaveProperty('modelOverrides.m.compat')
  expect(mergeNativeProfile(next,desired)).toEqual(next)
})
