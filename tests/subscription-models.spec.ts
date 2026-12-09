import { describe, expect, it } from 'vitest'
import { estimateCodingDebit, subscriptionModelOf } from '../src/subscription-models.ts'

describe('subscription billing references', () => {
  it('applies known normal multipliers only', () => {
    expect(estimateCodingDebit('deepseek-v4.1-flash', 2)).toBe(1)
    expect(estimateCodingDebit('deepseek-v4.1-flash-eco', 10)).toBe(2.7)
    expect(estimateCodingDebit('mimo-v2.6-pro', 2)).toBe(8)
    expect(estimateCodingDebit('deepseek-v4.1-flash', -1)).toBeUndefined()
  })
  it('does not infer entitlement from conflicting or absent reference data', () => {
    for (const id of ['gpt-6-luna', 'claude-haiku-5.5', 'glm-5.3-flashx', 'unknown-model', '__proto__']) {
      expect(subscriptionModelOf(id)).toEqual({ kind: 'unconfirmed' })
      expect(estimateCodingDebit(id, 2)).toBeUndefined()
    }
  })
})
