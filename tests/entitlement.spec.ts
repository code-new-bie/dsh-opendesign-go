import { describe, expect, it } from 'vitest'
import { catalogScope } from '../src/catalog.ts'
import type { OpenDesignConfig } from '../src/config-contract.ts'
import { confirmedModels, makePlanConfirmation, makeConfirmation, parseConfirmedIds, permitsModel, strictEntitlements } from '../src/entitlement.ts'

const base = { apiKeyEnv: 'ACCOUNT_A', baseURL: 'https://amr-link.open-design.ai/v1', workspaceId: 'workspace-a', accounts: [], autoSwitch: true } as unknown as OpenDesignConfig
const snapshot = (config: OpenDesignConfig, ids: string[], source = 'gateway', ref = config.apiKeyEnv) => JSON.stringify({ scope: catalogScope(config), accountRef: ref, source, ids })
const checked = { ...base, verifiedModelsJson: JSON.stringify(makeConfirmation(base, ['allowed', 'missing'])), catalogJson: snapshot(base, ['allowed', 'extra']) }

describe('operator-confirmed model policy', () => {
  it('leaves directory-only legacy routing unchanged', () => {
    expect(strictEntitlements(base)).toBe(false)
    expect(permitsModel(base, 'any')).toBe(true)
  })
  it('allows only the intersection of a successful directory and the confirmed list', () => {
    expect(strictEntitlements(checked)).toBe(true)
    expect(confirmedModels(checked)?.ids).toEqual(['allowed', 'missing'])
    expect(permitsModel(checked, 'allowed')).toBe(true)
    expect(permitsModel(checked, 'extra')).toBe(false)
    expect(permitsModel(checked, 'missing')).toBe(false)
  })
  it('fails closed on malformed lists, other accounts, endpoints, workspaces and stale reads', () => {
    for (const config of [
      { ...checked, verifiedModelsJson: '{' },
      { ...checked, apiKeyEnv: 'ACCOUNT_B' },
      { ...checked, workspaceId: 'workspace-b' },
      { ...checked, baseURL: 'https://other.example/v1' },
      { ...checked, catalogJson: snapshot(base, ['allowed'], 'fallback') },
      { ...checked, catalogJson: snapshot(base, ['allowed'], 'gateway', 'ACCOUNT_B') },
      { ...checked, catalogJson: '' },
    ]) expect(permitsModel(config, 'allowed')).toBe(false)
  })
  it('requires an explicit workspace and rejects malformed pasted data', () => {
    expect(makeConfirmation({ ...base, workspaceId: '' }, ['allowed'])).toBeUndefined()
    expect(parseConfirmedIds('a\nb\na')).toEqual(['a', 'b'])
    expect(parseConfirmedIds('["a","b"]')).toEqual(['a', 'b'])
    expect(parseConfirmedIds('["bad id"]')).toBeUndefined()
    expect(parseConfirmedIds('[]')).toBeUndefined()
  })
})

describe('official subscription tier filter', () => {
  it('requires no workspace ID and never enables directory-only or unknown models', () => {
    const config = { ...base, workspaceId: '' }
    const filtered = { ...config, verifiedModelsJson: JSON.stringify(makePlanConfirmation(config, 'go')), catalogJson: snapshot(config, ['deepseek-v4.1-flash','deepseek-v4.1-flash-1214','minimax-m4','kimi-k3.2-flash','claude-sonnet-5.5','nano-banana-3','unknown']) }
    expect(confirmedModels(filtered)?.tier).toBe('go')
    expect(confirmedModels(filtered)?.ids).toHaveLength(17)
    expect(permitsModel(filtered, 'deepseek-v4.1-flash')).toBe(true)
    expect(permitsModel(filtered, 'minimax-m4')).toBe(true)
    expect(permitsModel(filtered, 'kimi-k3.2-flash')).toBe(true)
    expect(permitsModel(filtered, 'deepseek-v4.1-flash-1214')).toBe(true)
    expect(permitsModel({ ...filtered, catalogJson: snapshot(config, ['deepseek-v4.1-flash']) }, 'deepseek-v4.1-flash-1214')).toBe(false)
    for (const id of ['claude-sonnet-5.5','nano-banana-3','unknown','gpt-6-luna']) expect(permitsModel(filtered, id)).toBe(false)
    expect(permitsModel({...filtered,apiKeyEnv:'OTHER'}, 'minimax-m4')).toBe(false)
  })
  it('recomputes official IDs rather than trusting old saved lists', () => {
    const policy = {...makePlanConfirmation(base,'plus'),ids:['gpt-6.2-astra']}
    const config = {...base,verifiedModelsJson: JSON.stringify(policy),catalogJson:snapshot(base,['nano-banana-3','gpt-6.2-astra'])}
    expect(permitsModel(config,'nano-banana-3')).toBe(true)
    expect(permitsModel(config,'gpt-6.2-astra')).toBe(false)
  })
})
