/**
 * Quota, wallet and account vocabulary shared by the host and the page.
 *
 * The console reports credits as decimal strings, not numbers: they are
 * authoritative upstream values and rounding them here would make the bars
 * disagree with the console the user checks. Percentages are derived once, on
 * the host, from those exact strings.
 *
 * @module dsh-opendesign-go/usage-contract
 */
import type { OpenDesignConfig } from './config-contract.ts'
import { browserAccount, workspaceFor } from './browser-account.ts'
import type { ModelTotals, UsageReport, UsageBreakdown, UsagePerformance } from './usage-ledger.ts'

// The label is shared with the page's billing view, which renders the same
// windows; keeping one implementation keeps both panels describing a window
// identically. Re-exported here so every existing host and page import path
// stays valid.
export { windowLabel } from './client/usage-format.ts'

/** How one quota window stands right now. */
export interface QuotaWindow {
  /** `ok` when the console answered; `unknown` when it could not be read. */
  readonly status: 'ok' | 'unknown'
  /** Window length in seconds, exactly as the policy declares it. */
  readonly durationSeconds: number
  /** Used credits as a decimal string. */
  readonly usedCredits: string
  /** Window limit as a decimal string; `"0"` when the plan declares none. */
  readonly limitCredits: string
  /** Remaining credits as a decimal string. */
  readonly remainingCredits: string
  /** Percentage already consumed, 0–100, or null when the limit is unusable. */
  readonly percentUsed: number | null
  /** ISO timestamp the window resets. */
  readonly resetsAt: string
}

/** Wallet balance alongside the plan, which pays overage after quota runs out. */
export interface WalletSnapshot {
  /** Available balance in USD, as the console reports it. */
  readonly balanceUsd: string
  /** End of the current billing period, when the console reports one. */
  readonly subscriptionPeriodEnd?: string
}

/** One read of the console's quota channel. */
export interface UsageSnapshot {
  /** When this reading was taken, ISO timestamp. */
  readonly asOf: string
  /** Plan tier the console reports; `go` for this plugin's target. */
  readonly tier: string
  /** Whether the plan grants quota at all. */
  readonly eligible: boolean
  /** Windows in console order, longest last. */
  readonly windows: readonly QuotaWindow[]
  /** Wallet, when the summary endpoint answered. */
  readonly wallet?: WalletSnapshot
  /**
   * Credits per US dollar, as the service reports it (10000 today).
   *
   * Windows are denominated in credits, which mean nothing to a user; the
   * dollar figure is what makes a quota bar legible. The rate comes from the
   * service rather than being hardcoded, so a change in scale shows up instead
   * of silently misreporting every number.
   */
  readonly creditsPerUsd?: number
  /** Set when the quota channel is configured but the last read failed. */
  readonly error?: string
  readonly errorKind?: 'auth' | 'permission' | 'network' | 'response' | 'identity'
  readonly note?: string
  /** Identifies a device reading without storing credentials. */
  readonly deviceBinding?: string
  /** Public account/source/workspace identity, never a credential value. */
  readonly quotaScope?: string
  /**
   * When the last read was *attempted*, ISO timestamp.
   *
   * Separate from `asOf` because they answer different questions once a failure
   * keeps the previous numbers: `asOf` is how old the figures are, `attemptedAt`
   * is whether the page is still waiting on a read it asked for. The page uses
   * `attemptedAt` to settle the refresh button, so a failed attempt ends the
   * wait instead of leaving it to time out.
   */
  readonly attemptedAt?: string
}

/**
 * Parse a decimal credits string without losing precision or inventing a value.
 * @param value - decimal string from the console.
 * @returns the number, or null when it is not a finite numeric string.
 */
export function creditsToNumber(value: string): number | null {
  if (!/^\d+(\.\d+)?$/.test(value)) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

/**
 * Percentage consumed, from the two exact strings.
 * @param usedCredits - used credits as reported.
 * @param limitCredits - limit credits as reported.
 * @returns 0–100, or null when the limit is zero or unparseable.
 */
export function percentUsedOf(usedCredits: string, limitCredits: string): number | null {
  const used = creditsToNumber(usedCredits)
  const limit = creditsToNumber(limitCredits)
  if (used === null || limit === null || limit <= 0) return null
  return Math.min(100, Math.max(0, Math.round((used / limit) * 100)))
}

/**
 * Read the cached local usage report.
 *
 * The report is produced by this plugin, but it crosses an editable document,
 * so it is validated the same way a quota reading is: a malformed value means
 * "no report", never a fabricated one.
 * @param raw - serialized report, or empty string.
 * @returns the report, or undefined when absent or unusable.
 */
export function parseReport(raw: string | undefined): UsageReport | undefined {
  if (raw === undefined || raw.length === 0) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return undefined
  }
  if (parsed === null || typeof parsed !== 'object') return undefined
  const row = parsed as Record<string, unknown>
  if (typeof row.since !== 'number' || typeof row.until !== 'number' || typeof row.calls !== 'number') return undefined
  if (!Array.isArray(row.models)) return undefined
  const models: ModelTotals[] = []
  for (const entry of row.models) {
    if (entry === null || typeof entry !== 'object') continue
    const model = entry as Record<string, unknown>
    if (typeof model.model !== 'string' || typeof model.calls !== 'number'
      || typeof model.inputTokens !== 'number' || typeof model.outputTokens !== 'number'
      || typeof model.costUsd !== 'number') continue
    models.push({
      model: model.model,
      calls: model.calls,
      inputTokens: model.inputTokens,
      outputTokens: model.outputTokens,
      cacheReadTokens: typeof model.cacheReadTokens === 'number' ? model.cacheReadTokens : 0,
      cacheWriteTokens: typeof model.cacheWriteTokens === 'number' ? model.cacheWriteTokens : 0,
      costUsd: model.costUsd,
      unpricedCalls: typeof model.unpricedCalls === 'number' ? model.unpricedCalls : 0,
    })
  }
  const count = (v:unknown):number|undefined => typeof v==='number'&&Number.isFinite(v)&&v>=0?v:undefined
  const breakdown = (v:unknown):UsageBreakdown[]|undefined => {
    if(!Array.isArray(v))return undefined
    return v.flatMap(item=>{
      if(!item||typeof item!=='object'||typeof item.key!=='string')return []
      const keys=['calls','inputTokens','outputTokens','cacheReadTokens','cacheWriteTokens','costUsd'] as const
      if(keys.some(key=>count(item[key])===undefined))return []
      return [{key:item.key,calls:item.calls,inputTokens:item.inputTokens,outputTokens:item.outputTokens,cacheReadTokens:item.cacheReadTokens,cacheWriteTokens:item.cacheWriteTokens,costUsd:item.costUsd}]
    })
  }
  const p=row.performance
  const metricKeys=['successes','failures','cancelled','latencySamples','elapsedMs','ttftSamples','ttftMs','decodeMs','decodeTokens'] as const
  const performance=p!==null&&typeof p==='object'&&metricKeys.every(key=>count((p as Record<string,unknown>)[key])!==undefined)
    ? Object.fromEntries(metricKeys.map(key=>[key,(p as Record<string,unknown>)[key]])) as unknown as UsagePerformance : undefined
  const accounts=breakdown(row.accounts), days=breakdown(row.days), missingUsageCalls=count(row.missingUsageCalls)
  return {
    ...(performance===undefined?{}:{performance}),
    ...(accounts===undefined?{}:{accounts}),
    ...(days===undefined?{}:{days}),
    ...(missingUsageCalls===undefined?{}:{missingUsageCalls}),
    since: row.since,
    until: row.until,
    calls: row.calls,
    inputTokens: typeof row.inputTokens === 'number' ? row.inputTokens : 0,
    outputTokens: typeof row.outputTokens === 'number' ? row.outputTokens : 0,
    cacheReadTokens: typeof row.cacheReadTokens === 'number' ? row.cacheReadTokens : 0,
    cacheWriteTokens: typeof row.cacheWriteTokens === 'number' ? row.cacheWriteTokens : 0,
    costUsd: typeof row.costUsd === 'number' ? row.costUsd : 0,
    unpricedCalls: typeof row.unpricedCalls === 'number' ? row.unpricedCalls : 0,
    models,
    pricedAs: 'base-tier',
  }
}

/**
 * Read a cached reading back from the config document.
 *
 * The value crosses a document the user can edit, so every field is validated
 * and a malformed cache degrades to "no reading" rather than rendering
 * nonsense. An absent or empty string is the normal "never read" state.
 * @param raw - serialized snapshot, or empty string.
 * @returns the snapshot, or undefined when absent or unusable.
 */
export function parseUsage(raw: string | undefined): UsageSnapshot | undefined {
  if (raw === undefined || raw.length === 0) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return undefined
  }
  if (parsed === null || typeof parsed !== 'object') return undefined
  const row = parsed as Record<string, unknown>
  if (typeof row.asOf !== 'string' || typeof row.tier !== 'string' || typeof row.eligible !== 'boolean') return undefined
  if (!Array.isArray(row.windows)) return undefined
  const windows: QuotaWindow[] = []
  for (const entry of row.windows) {
    if (entry === null || typeof entry !== 'object') continue
    const window = entry as Record<string, unknown>
    if (typeof window.durationSeconds !== 'number' || typeof window.usedCredits !== 'string'
      || typeof window.limitCredits !== 'string' || typeof window.remainingCredits !== 'string'
      || typeof window.resetsAt !== 'string') continue
    windows.push({
      status: window.status === 'unknown' ? 'unknown' : 'ok',
      durationSeconds: window.durationSeconds,
      usedCredits: window.usedCredits,
      limitCredits: window.limitCredits,
      remainingCredits: window.remainingCredits,
      percentUsed: typeof window.percentUsed === 'number' ? window.percentUsed : null,
      resetsAt: window.resetsAt,
    })
  }
  let result: UsageSnapshot = {
    asOf: row.asOf,
    tier: row.tier,
    eligible: row.eligible,
    windows,
    ...(typeof row.error === 'string' ? { error: row.error } : {}),
    ...(typeof row.note === 'string' ? { note: row.note } : {}),
    ...(typeof row.quotaScope === 'string' ? {quotaScope:row.quotaScope} : {}),
    ...(typeof row.deviceBinding === 'string' && /^[a-zA-Z0-9-]{1,128}$/u.test(row.deviceBinding) ? {deviceBinding:row.deviceBinding} : {}),
    ...(['auth','permission','network','response','identity'].includes(String(row.errorKind)) ? { errorKind: row.errorKind as NonNullable<UsageSnapshot['errorKind']> } : {}),
    ...(typeof row.attemptedAt === 'string' ? { attemptedAt: row.attemptedAt } : {}),
  }
  if (typeof row.creditsPerUsd === 'number' && row.creditsPerUsd > 0) {
    result = { ...result, creditsPerUsd: row.creditsPerUsd }
  }
  const wallet = row.wallet
  if (wallet !== null && typeof wallet === 'object') {
    const walletRow = wallet as Record<string, unknown>
    if (typeof walletRow.balanceUsd === 'string') {
      return {
        ...result,
        wallet: typeof walletRow.subscriptionPeriodEnd === 'string'
          ? { balanceUsd: walletRow.balanceUsd, subscriptionPeriodEnd: walletRow.subscriptionPeriodEnd }
          : { balanceUsd: walletRow.balanceUsd },
      }
    }
  }
  return result
}

/**
 * Keep the last usable reading across a failed one.
 *
 * A failed read has no quota to report, and publishing it as-is replaces a good
 * reading with an empty one: one flaky minute — an upstream 503, a CLI that
 * timed out — then reads as a broken setup and drops bars the page could still
 * show. The kept numbers carry the `asOf` they were actually read at, and the
 * failure's `error` rides along, so the page can say they are older than they
 * look instead of presenting them as current.
 * @param lastGood - the most recent reading that carried windows.
 * @param failed - the reading that could not produce numbers.
 * @returns the last usable numbers, plus the failure that interrupted them.
 */
export function retainedReading(lastGood: UsageSnapshot, failed: UsageSnapshot): UsageSnapshot {
  // A failure without a message would be the worst outcome: stale figures with
  // no sign that they are stale, so the fallback keeps the page honest.
  return { ...lastGood, error: failed.error ?? '额度读取失败', ...(failed.errorKind ? {errorKind:failed.errorKind}: {}) }
}

/** Shared scope for settings, composer and host. Excludes unrelated accounts. */
export function quotaScopeOf(config: OpenDesignConfig): string {
  const device=browserAccount(config)
  return JSON.stringify([config.apiKeyEnv,workspaceFor(config,config.apiKeyEnv),device?'device':config.useVelaCredential?'vela':'console',device?config.baseURL:config.useVelaCredential?'':config.sessionRef])
}
/** Old device readings without a binding are never current account data. */
export function usageForConfig(config:OpenDesignConfig|undefined,binding?:string): UsageSnapshot|undefined {
  if (!config) return undefined
  const s=parseUsage(config.usageJson)
  if (!s || (s.quotaScope!==undefined && s.quotaScope!==quotaScopeOf(config))) return undefined
  if (browserAccount(config)) {
    if (!s.deviceBinding) return s.quotaScope===quotaScopeOf(config)&&s.error&&s.windows.length===0&&!s.wallet?s:undefined
    if (binding && binding!==s.deviceBinding) return undefined
  } else if (s.deviceBinding) return undefined
  return s
}
