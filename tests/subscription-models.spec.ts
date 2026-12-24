import { describe, expect, it } from 'vitest'
import { estimateCodingDebit, subscriptionModelOf, publishedModelsOf } from '../src/subscription-models.ts'

describe('subscription billing references', () => {
  it('applies known normal multipliers only', () => {
    expect(estimateCodingDebit('deepseek-v4.1-flash', 2)).toBe(1)
    expect(estimateCodingDebit('deepseek-v4.1-flash-eco', 10)).toBe(2.7)
    expect(estimateCodingDebit('mimo-v2.6-pro', 2)).toBe(8)
    expect(estimateCodingDebit('deepseek-v4.1-flash', -1)).toBeUndefined()
  })
  it('does not infer entitlement from conflicting or absent reference data', () => {
    for (const id of ['unknown-model', '__proto__']) {
      expect(subscriptionModelOf(id)).toEqual({ kind: 'unconfirmed' })
      expect(estimateCodingDebit(id, 2)).toBeUndefined()
    }
  })
  it('classifies the current official Go models and excludes flagship and media', () => {
    const go = publishedModelsOf('go')
    expect(go).toHaveLength(17)
    for (const id of ['minimax-m4', 'hy4-flash']) {
      expect(go).toContain(id)
      expect(subscriptionModelOf(id)).toEqual({ kind: 'coding', multiplier: 1 })
    }
    for (const id of ['gpt-6-luna', 'claude-haiku-5.5']) expect(subscriptionModelOf(id)).toEqual({ kind: 'coding', multiplier: 4 })
    for (const id of ['glm-5.3-flashx', 'claude-sonnet-5.5', 'nano-banana-3', 'gpt-6.2-astra']) expect(go).not.toContain(id)
    expect(publishedModelsOf('plus')).toContain('nano-banana-3')
    expect(publishedModelsOf('plus')).not.toContain('gpt-6.2-astra')
    expect(publishedModelsOf('pro')).toContain('gpt-6.2-astra')
    expect(publishedModelsOf('max')).toEqual(publishedModelsOf('pro'))
  })
})

it('matches all locally recorded Coding Plan model references',()=>{
 const expected:Record<string,number>={'deepseek-v4.1-flash-eco':0.27,'deepseek-v4.1-flash':0.5,'deepseek-v4.1-flash-1214':0.5,'minimax-m4':1,'minimax-m3.1-flash':1,'hy4-flash':1,'hy4-preview':1,'deepseek-v4-flash':1,'deepseek-v4-flash-vision-exp':1,'deepseek-v4-pro':1,'glm-5.3-flash':1,'kimi-k2.7-code':1,'kimi-k3.2-flash':0.75,'claude-haiku-5.5':4,'gpt-6-luna':4,'mimo-v2.6-flash':4,'mimo-v2.6-pro':4}
 expect(Object.fromEntries(publishedModelsOf('go').map(id=>[id,estimateCodingDebit(id,1)]))).toEqual(expected)
 for(const id of ['glm-5.4','hy4','muse-ember-1.1']) expect(estimateCodingDebit(id,1)).toBeUndefined()
})
