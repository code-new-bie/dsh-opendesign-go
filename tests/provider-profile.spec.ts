import { describe, expect, it } from 'vitest'
import { nativeProfileOf } from '../src/provider-profile.ts'
import { catalogScope } from '../src/catalog.ts'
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
