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
