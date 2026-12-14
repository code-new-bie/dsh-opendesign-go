import { expect, it } from 'vitest'
import { catalogScope } from '../src/catalog.ts'
import { Config, readConfig } from '../src/config.ts'
import { canonicalEffort, defaultEffortOf } from '../src/model-params.ts'
import { priceOf } from '../src/pricing.ts'
import { nativeProfileOf } from '../src/provider-profile.ts'
import { estimateCodingDebit } from '../src/subscription-models.ts'

const id = 'deepseek-v4.1-flash-1214'
const old = 'deepseek-v4.1-flash'

it('adds the exact 1214 native model only after matching workspace coverage', () => {
  const config = { ...readConfig(Config({}) as never), apiKeyEnv: 'OPENDESIGN_BROWSER_LOGIN', workspaceId: 'workspace-a' }
  const native = (status: 'included' | 'unknown' | 'not-included') => nativeProfileOf({
    ...config,
    catalogJson: JSON.stringify({
      scope: catalogScope(config), accountRef: config.apiKeyEnv, source: 'gateway', ids: [old, id],
      coverage: { binding: 'grant-a', checkedAt: new Date().toISOString(), models: { [old]: 'included', [id]: status } },
    }),
  }, 'OPENDESIGN_RUNTIME_TEST', 'grant-a')
  for (const status of ['unknown', 'not-included'] as const) {
    expect(native(status)?.models.map(row => row.id)).toEqual([old])
  }
  const models = native('included')?.models
  expect(models?.map(row => row.id)).toEqual([old, id])
  expect(models?.[1]).toEqual({
    id, name: 'DeepSeek V4.1 Flash 1214', contextWindow: 1_048_576, maxTokens: 393_216, input: ['text', 'image'],
    reasoningEfforts: { low: 'low', medium: 'medium', high: 'high', max: 'max' },
  })
  expect(models?.[0]?.reasoningEfforts).toEqual({ off: 'none', low: 'low', high: 'high', max: 'max' })
  expect(canonicalEffort(id, 'medium')).toBe('medium')
  expect(canonicalEffort(old, 'medium')).toBe('high')
  expect(defaultEffortOf(id)).toBe('high')
})

it('keeps public base pricing separate from the Coding Plan multiplier', () => {
  expect(priceOf(id)).toEqual({ model: id, input: 0.3, output: 1.2, cacheRead: 0.006 })
  expect(estimateCodingDebit(id, 2)).toBe(1)
})
