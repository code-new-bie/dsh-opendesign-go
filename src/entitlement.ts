import { DEFAULT_API_KEY_ENV, DEFAULT_BASE_URL } from './config-contract.ts'
import type { OpenDesignConfig } from './config-contract.ts'
import type { PlanTier } from './plans.ts'
import { isPublishedTier, publishedModelsOf } from './subscription-models.ts'
import { catalogForConfig } from './catalog.ts'
import { browserAccount, BROWSER_LOGIN_REF } from './browser-account.ts'
import { coverageOf } from './model-coverage.ts'

/** An operator-confirmed console model list, not a server-issued entitlement. */
export interface ConfirmedModels {
  readonly scope: string
  readonly ids: readonly string[]
  readonly confirmedAt: string
  readonly tier?: PlanTier
}

/** Bind the confirmation to the selected credential reference, endpoint and explicit workspace. */
export function entitlementScope(config: OpenDesignConfig): string | undefined {
  const ref = config.apiKeyEnv ?? DEFAULT_API_KEY_ENV
  const baseURL = config.baseURL ?? DEFAULT_BASE_URL
  const workspace = config.accounts?.find(a => a.apiKeyEnv === ref)?.workspaceId ?? config.workspaceId
  if (!workspace?.trim() || !ref.trim() || !baseURL.trim()) return undefined
  return JSON.stringify([ref, baseURL.trim().replace(/\/+$/u, ''), workspace.trim()])
}

/** The public-tier filter is local policy, so it may be used without console workspace ID. */
function planScope(config: OpenDesignConfig): string {
  const ref = config.apiKeyEnv ?? DEFAULT_API_KEY_ENV
  const workspace = config.accounts?.find(a => a.apiKeyEnv === ref)?.workspaceId ?? config.workspaceId ?? ''
  return JSON.stringify([ref, (config.baseURL ?? DEFAULT_BASE_URL).trim().replace(/\/+$/u, ''), workspace.trim()])
}

export function makePlanConfirmation(config: OpenDesignConfig, tier: PlanTier, now = new Date()): ConfirmedModels {
  return { scope: planScope(config), ids: publishedModelsOf(tier), tier, confirmedAt: now.toISOString() }
}

/** An empty field is deliberately unfiltered. A nonempty malformed/stale field fails closed. */
export function strictEntitlements(config: Pick<OpenDesignConfig, 'verifiedModelsJson'> & Partial<Pick<OpenDesignConfig, 'apiKeyEnv'>>): boolean {
  return config.apiKeyEnv === BROWSER_LOGIN_REF || (config.verifiedModelsJson ?? '').trim() !== ''
}

export function confirmedModels(config: OpenDesignConfig): ConfirmedModels | undefined {
  if (!strictEntitlements(config)) return undefined
  try {
    const raw: unknown = JSON.parse(config.verifiedModelsJson ?? '')
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
    const row = raw as Record<string, unknown>
    if (row.tier !== undefined) {
      if (!isPublishedTier(row.tier) || row.scope !== planScope(config) || typeof row.confirmedAt !== 'string') return undefined
      return { scope: row.scope, ids: publishedModelsOf(row.tier), tier: row.tier, confirmedAt: row.confirmedAt }
    }
    const scope = entitlementScope(config)
    if (scope === undefined || row.scope !== scope || typeof row.confirmedAt !== 'string'
      || !Array.isArray(row.ids) || row.ids.length > 1000
      || row.ids.some(id => typeof id !== 'string' || !id.trim() || id.length > 200)) return undefined
    return { scope, ids: [...new Set(row.ids as string[])], confirmedAt: row.confirmedAt }
  } catch { return undefined }
}

/** IDs entered from the console, one per line or a JSON array. No guessing or normalization of model IDs. */
export function parseConfirmedIds(raw: string): string[] | undefined {
  try {
    const text = raw.trim()
    const ids: unknown = text.startsWith('[') ? JSON.parse(text) : text.split(/\r?\n/u).map(s => s.trim()).filter(Boolean)
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 1000
      || ids.some(id => typeof id !== 'string' || !id.trim() || id.length > 200 || /\s/u.test(id))) return undefined
    return [...new Set(ids as string[])]
  } catch { return undefined }
}

export function makeConfirmation(config: OpenDesignConfig, ids: readonly string[], now = new Date()): ConfirmedModels | undefined {
  const scope = entitlementScope(config)
  const validated = parseConfirmedIds(JSON.stringify(ids))
  return scope === undefined || validated === undefined ? undefined : { scope, ids: validated, confirmedAt: now.toISOString() }
}

/** Strict mode requires both the confirmed workspace list and a successful current directory. */
export function permitsModel(config: OpenDesignConfig, id: string): boolean {
  if (browserAccount(config)) {
    const catalog = catalogForConfig(config)
    return catalog?.source === 'gateway' && catalog.accountRef === BROWSER_LOGIN_REF && catalog.ids.includes(id) && coverageOf(catalog.coverage,id) === 'included'
  }
  if (!strictEntitlements(config)) return true
  const confirmed = confirmedModels(config)
  const catalog = catalogForConfig(config)
  return confirmed !== undefined && catalog?.source === 'gateway'
    && catalog.accountRef === (config.apiKeyEnv ?? DEFAULT_API_KEY_ENV) && confirmed.ids.includes(id) && catalog.ids.includes(id)
}
