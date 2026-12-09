import { describe, expect, it } from 'vitest'
import { catalogScope } from '../src/catalog.ts'
import type { OpenDesignConfig } from '../src/config-contract.ts'
import { confirmedModels, makeConfirmation, parseConfirmedIds, permitsModel, strictEntitlements } from '../src/entitlement.ts'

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
