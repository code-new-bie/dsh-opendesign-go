/** OpenDesign subscription control plane; inference is owned by DSH llm-pi-ai. */
import type { Context } from '@deepseek-ai/cordis'
import { launchEnvironmentOf } from '@deepseek-ai/dsh-launch-environment'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import type { CredentialProvider } from '@deepseek-ai/dsh-credentials'
import { BROWSER_LOGIN_REF, browserAccount, workspaceFor } from './browser-account.ts'
import { BROWSER_GRANT_KEY, browserGrantFor, transientHttp, runtimeCredentialRef } from './browser-grant.ts'
import { BrowserLoginService } from './browser-login-service.ts'
import { readModelCoverage } from './billing-preflight.ts'
import { COVERAGE_REFRESH_MS, coverageOf, coverageTime, retryDelay, schemaOnlyFailures, reuseCoverage } from './model-coverage.ts'
import type { CoverageSnapshot } from './model-coverage.ts'
import { assertUsableApiKey } from './credential-key.ts'
import { nativeProfileOf, retainedDefaultIds, selectedNativeModels } from './provider-profile.ts'
import type { NativeProviderProfile } from './provider-profile.ts'
import { syncNativeSettings } from './provider-settings.ts'
import type { NativeSettings } from './provider-settings.ts'
import { Config, assertApiKeyEnv, assertBaseURL, readConfig } from './config.ts'
import type { LiveConfig } from './config.ts'
import { DISPLAY_NAME, PROVIDER_ID, SETTINGS_NAMESPACE } from './config-contract.ts'
import type { OpenDesignConfig } from './config-contract.ts'
import { catalogScope, catalogForConfig, isImageModel, isSupportedOutput, listSeedModels } from './catalog.ts'
import { readGatewayModels } from './catalog-fetch.ts'
import { strictEntitlements } from './entitlement.ts'
import type { GatewayModelMetadata } from './model-params.ts'
import { assertAccounts } from './accounts.ts'
import { locateVela } from './vela-locate.ts'
import { readVelaUsage } from './vela-billing.ts'
import { readBrowserQuota } from './browser-quota.ts'
import type { RouteDiagnostics } from './diagnostics.ts'
import {safeModelIds,modelRefreshNonce} from './diagnostics.ts'
import { nextRetries, readDue } from './quota-cadence.ts'
import { homedir } from 'node:os'
import { retainedReading, quotaScopeOf } from './usage-contract.ts'
import type { UsageSnapshot } from './usage-contract.ts'

/** How often a failed quota read is retried before giving up for the session. */
const MAX_USAGE_RETRIES = 6


/** How often a configuration change is noticed, in milliseconds.
 *
 * The config document has no change event, so this is a poll of an in-memory
 * object — cheap, but not free on a host that stays open for days. One second
 * still reads as instant when a user flips a switch. */
const FAST_WATCH_MS = 1_000
// Directory and billing preflight have 15s and 60s deadlines. Recover if the
// entire refresh (including credential resolution) outlives both.
const CATALOG_STALL_MS = 90_000

/** Steady-state quota read interval, in milliseconds.
 *
 * A read spawns the OpenDesign CLI twice and costs about 2.1s of wall time, so a
 * five-second cadence would keep a process running roughly 43% of the day for a
 * number nobody watches. The manual refresh covers the moment the user does care.
 */
const SLOW_POLL_MS = 60_000


/**
 * How often one cached field may be written into the profile.
 *
 * Every `settings.update` makes the host lock the profile directory and rewrite
 * the whole composition document, which recomposes this plugin tree. At one
 * write per model call that is thousands of file locks a day, and a plugin
 * install that needs the same lock then waits — the failure this constant
 * exists to prevent. Five minutes still publishes the first change of any quiet
 * period immediately; a user watching the page never sees a stale number for
 * more than one poll.
 *
 * The alternative the report deserves — publish only while the page is open —
 * is not reachable here: the only channel from the client to the host is the
 * config document itself, so asking "is the page open?" would cost the very
 * write being avoided.
 */
const PUBLISH_MIN_INTERVAL_MS = 5 * 60 * 1000

/**
 * How long to wait before republishing a cached field the host refused.
 *
 * A refusal is nearly always the profile's writer lock being held by someone
 * else — the App rewriting its own composition, or a plugin install — and the
 * host gives up on the lock after two seconds. Waiting longer than that lets the
 * other writer finish; three attempts over roughly 45 seconds covers a slow
 * install while keeping a profile that genuinely cannot be written to three log
 * lines instead of a spin.
 */
const CACHE_RETRY_MS = [3_000, 12_000, 30_000] as const

import { fieldWriterOf, installHostSettings } from './host-settings.ts'
import { createCacheRetry } from './cache-retry.ts'
import type { CacheSnapshot } from './cache-retry.ts'
import { createThrottle, systemClock } from './throttle.ts'
import { OpenDesignUsageService, sessionResolverOf } from './usage.ts'
import { DEFAULT_SESSION_REF } from './config-contract.ts'

/** Plugin module name; stable, and declared in dsh-plugin.naming.json. */
export const name = 'llm-opendesign-go'

/** The adapter needs the LLM registry to exist before it can register a route. */
export const inject = ['llm']

/** Settings namespace this plugin will install from M4. */
export const NS = SETTINGS_NAMESPACE

export { DEFAULT_API_KEY_ENV, DEFAULT_BASE_URL, DISPLAY_NAME, PROVIDER_ID, SETTINGS_NAMESPACE } from './config-contract.ts'
export type { OpenDesignAccount, OpenDesignConfig } from './config-contract.ts'
export { GO_DESIGN_PLAN_MODELS, listSeedModels } from './catalog.ts'
export { OpenDesignUsageService, CONSOLE_BASE_URL } from './usage.ts'
export { percentUsedOf, windowLabel } from './usage-contract.ts'
export type { QuotaWindow, UsageSnapshot, WalletSnapshot } from './usage-contract.ts'
export { Config, PlainConfig, assertApiKeyEnv, assertBaseURL, readConfig } from './config.ts'

/**
 * Mount the plugin for one composition entry.
 * @param ctx - Cordis context carrying the LLM registry.
 * @param raw - composition-entry config, or the Loader's live references.
 */
export function apply(ctx: Context, raw?: Partial<OpenDesignConfig> | LiveConfig): void {
  const config = raw !== undefined && typeof (raw as LiveConfig).enabled === 'object'
    ? (raw as LiveConfig)
    : Config(raw as Partial<OpenDesignConfig> | undefined)
  const current = (): OpenDesignConfig => readConfig(config as LiveConfig)

  // A self-contained misconfiguration fails at load, naming the field that is
  // wrong, instead of surfacing as a confusing failure at first request.
  const initial = current()
  assertBaseURL(initial.baseURL)
  assertApiKeyEnv(initial.apiKeyEnv)
  // A malformed account list would resolve to a surprising reference at
  // request time, so it fails here with a message naming the problem.
  assertAccounts(initial.accounts, initial.apiKeyEnv)
  ctx.logger.info('llm-opendesign-go: mounted')
  installHostSettings(ctx)
  let browserStore: CredentialProvider | undefined
  let browserGeneration = 0
  // A plugin hot-loaded inside DSH's HMR transaction can inherit its nested-write guard.
  // Use ordinary client RPCs as a clean execution boundary, not private HMR fields.
  let clientDriven=false
  let pendingExternalRoute=false
  const noteWriteError=(error:unknown):void=>{
    if(error instanceof Error&&error.message.includes('HMR transactions cannot be nested'))clientDriven=true
  }
  const writer=()=>fieldWriterOf(ctx,noteWriteError)

  /**
   * Retries for the two cached fields that are written once per change.
   *
   * The other two cached fields — the quota reading and the usage report — are
   * republished by a timer, so a refused write heals on the next poll. These two
   * are not: nothing touches them again until the facts move, so a refusal has
   * to be retried here or the page keeps the value it happened to see at boot.
   */
  const diagnosticsRetry = createCacheRetry({
    delays: CACHE_RETRY_MS,
    onRetry: (delayMs, attempt) => {
      ctx.logger.info(`llm-opendesign-go: retrying diagnosticsJson in ${delayMs}ms (attempt ${attempt})`)
    },
    onGiveUp: (attempts) => {
      ctx.logger.warn(`llm-opendesign-go: diagnosticsJson is still not cached after ${attempts} attempts`)
    },
  })
  const usageRetry = createCacheRetry({ delays: CACHE_RETRY_MS, onGiveUp: () => ctx.logger.warn('llm-opendesign-go: quota cache write not confirmed') })
  const catalogRetry = createCacheRetry({
    delays: CACHE_RETRY_MS,
    onRetry: (delayMs, attempt) => {
      ctx.logger.info(`llm-opendesign-go: retrying catalogJson in ${delayMs}ms (attempt ${attempt})`)
    },
    onGiveUp: (attempts) => {
      ctx.logger.warn(`llm-opendesign-go: catalogJson is still not cached after ${attempts} attempts`)
    },
  })
  ctx.effect(() => () => {
    diagnosticsRetry.dispose()
    usageRetry.dispose()
    catalogRetry.dispose()
  })

  // The quota channel is off until the user stores a console session reference:
  // it reads account state far beyond inference, so it is opt-in by design.
  const usage = new OpenDesignUsageService({
    resolveSession: async () => {
      const ref = current().sessionRef
      if (ref.length === 0) return undefined
      const resolve = sessionResolverOf(ctx)
      return await resolve()
    },
    workspaceOf: (accountRef) => {
      const config = current()
      const account = config.accounts?.find((row) => row.apiKeyEnv === accountRef)
      const workspace = account?.workspaceId ?? (accountRef === config.apiKeyEnv ? config.workspaceId : undefined)
      return workspace !== undefined && workspace.length > 0 ? workspace : undefined
    },
    activeRef: () => current().apiKeyEnv,
  })
  // Publish the service for other plugins and the page. `provide` must come
  // first: `ctx.set` throws without it, and a throw inside `apply` aborts this
  // entry's activation — which silently removes the plugin from the settings
  // service's `describe()` and leaves its page stuck on "unavailable".
  ctx.provide('openDesignGoUsage')
  ctx.set('openDesignGoUsage', usage)

  /**
   * Publish a quota reading at most once per throttle interval.
   *
   * Two mechanisms cooperate. The throttle bounds how often a *reading* costs a
   * profile write; the writer's own value check skips the write when the reading
   * is identical anyway. Readings carry a fresh `asOf`, so the value check alone
   * would never fire — the throttle is what keeps a 60-second poll from becoming
   * 1,440 profile-level file locks a day.
   */
  let pendingUsage: { source: string; snapshot: UsageSnapshot; read: number } | undefined
  /** Most recent reading that carried numbers, and the source it belongs to. */
  let lastGoodUsage: { readonly source: string, readonly snapshot: UsageSnapshot } | undefined

  /**
   * Which subscription a reading describes.
   *
   * A failure keeps the previous numbers, and those numbers belong to one
   * account's plan: after switching account, console session or workspace, the
   * retained bars would be somebody else's. This key is what the merge checks,
   * so a configuration change starts from an empty card rather than a stale one
   * that looks current.
   * @param config - configuration the read was taken under.
   * @returns a stable string for the account inputs that decide the read.
   */
  const usageSource = (config: OpenDesignConfig): string => JSON.stringify([quotaScopeOf(config),browserAccount(config)?browserGeneration:0])

  let latestUsageRead = 0
  let latestUsageResult = 0
  const usageThrottle = createThrottle({
    intervalMs: PUBLISH_MIN_INTERVAL_MS,
    clock: systemClock,
    publish: () => {
      const pending = pendingUsage
      if (pending === undefined) return
      pendingUsage = undefined
      if (pending.source !== usageSource(current())) return
      const snapshot = pending.snapshot
      const write = writer()
      if (write === undefined) return
      // Refusals are left to the next poll: this field is republished by the
      // quota timer, so a missed write costs one interval rather than sticking.
      const json = JSON.stringify(snapshot)
      const reading = pending.read
      void usageRetry.publish(() => ({fingerprint:json,json}), value =>
        reading === latestUsageResult && pending.source === usageSource(current()) ? write('usageJson',value) : Promise.resolve(false))
    },
  })
  ctx.effect(() => () => { usageThrottle.dispose() })

  /** A reading that answered with numbers is final; anything else may recover. */
  const usable = (snapshot: UsageSnapshot | undefined): boolean =>
    snapshot !== undefined && snapshot.error === undefined && snapshot.windows.length > 0

  /**
   * Read the quota channel and publish the result into the config document,
   * which is the channel the page already receives.
   *
   * Two sources, chosen by configuration. The `vela` path reuses the OpenDesign
   * app's own login and needs nothing from the user; the console-session path is
   * the older one and stays available for anyone who prefers it.
   *
   * A failure is published too, so the page can say why the numbers stopped
   * moving. It keeps the last usable reading instead of replacing it: one failed
   * attempt should cost the user a stale timestamp and an explanation, not the
   * bars themselves.
   * @param options - `force` publishes this reading regardless of the throttle,
   * used when the user pressed refresh and is waiting on the result.
   * @returns the reading, published or not.
   */
  const refreshUsage = async (options: { force?: boolean } = {}): Promise<UsageSnapshot | undefined> => {
    const config = current()
    const source = usageSource(config)
    const read = ++latestUsageRead
    let snapshot: UsageSnapshot
    if (browserAccount(config)) {
      // Both reads use the same captured grant; never borrow desktop quota.
      const grant = await browserGrantFor(browserStore, config)
      const cached = catalogForConfig(liveCatalog?.scope===catalogScope(config)?{...config,catalogJson:liveCatalog.json}:config)?.coverage
      const model = grant && cached?.binding === grant.binding ? Object.keys(cached.models).find(id => coverageOf(cached,id)==='included') : undefined
      snapshot = await readBrowserQuota(grant,undefined,model)
      if ((await browserGrantFor(browserStore,current()))?.binding !== grant?.binding) return undefined
      if (grant) snapshot = {...snapshot, deviceBinding:grant.binding}
    } else if (config.useVelaCredential) {
      const vela = locateVela()
      if (vela === undefined) {
        snapshot = {
          asOf: new Date().toISOString(),
          tier: '',
          eligible: false,
          windows: [],
          error: '未找到 vela 命令行。'
            + `（home=${homedir()} LOCALAPPDATA=${process.env.LOCALAPPDATA ?? 'unset'}）`
            + '安装并登录 OpenDesign 桌面端后即可自动读取。',
        }
      } else {
        ctx.logger.info(`llm-opendesign-go: reading quota via vela (${vela.via}) ${vela.path}`)
        const workspace = config.accounts?.find(account => account.apiKeyEnv === config.apiKeyEnv)?.workspaceId ?? config.workspaceId
        snapshot = await readVelaUsage(vela.path, workspace)
      }
    } else {
      snapshot = await usage.read()
    }
    if (read !== latestUsageRead || source !== usageSource(current())) return undefined
    if (snapshot.errorKind === 'auth' || snapshot.errorKind === 'identity' || snapshot.errorKind === 'permission') {
      lastGoodUsage = undefined
    } else if (usable(snapshot)) {
      lastGoodUsage = { source, snapshot }
    } else if (lastGoodUsage !== undefined && lastGoodUsage.source === source && (!browserAccount(config) || (snapshot.errorKind === 'network' && !snapshot.wallet && snapshot.windows.length===0))) {
      // Publish what was last known to be true. The page renders this as
      // "部分数据缺失" with the older `asOf`, and the composer pill adds that the
      // figures predate the failure — both states exist in the page for exactly
      // this case, which the empty replacement used to skip.
      snapshot = retainedReading(lastGoodUsage.snapshot, snapshot)
    }
    // `asOf` says when the numbers were read; this says when a read last
    // finished. They differ when a failure kept the previous numbers, and the
    // page settles its refresh button on this one.
    snapshot = { ...snapshot, quotaScope:quotaScopeOf(config), attemptedAt: new Date().toISOString() }
    latestUsageResult = read
    usageRetry.dispose()
    pendingUsage = { source, snapshot, read }
    usageThrottle.request(options.force === true || snapshot.errorKind==='auth' || snapshot.errorKind==='identity' || snapshot.errorKind==='permission')
    ctx.logger.info(`llm-opendesign-go: quota ${usage.describe(snapshot)}`)
    return snapshot
  }

  /** Whether this configuration asks for a quota read at all. */
  const wantsUsage = (): boolean => {
    const config = current()
    if (browserAccount(config) || config.useVelaCredential) return true
    if (config.sessionRef.length === 0) return false
    return config.workspaceId.length > 0 || config.accounts?.some((row) => row.workspaceId) === true
  }

  /**
   * Refresh the quota reading, replacing what is stored.
   *
   * The outcome is returned so the caller can tell a usable reading from a
   * failed one: a startup attempt can lose a race against the settings service
   * or the CLI probe, and treating that as success would leave the bar empty
   * for the whole session.
   * @param options - `force` publishes immediately instead of waiting out the
   * publish throttle.
   * @returns the reading, when one was attempted.
   */
  const refreshIfConfigured = async (options: { force?: boolean } = {}): Promise<UsageSnapshot | undefined> => {
    if (!wantsUsage() || (browserAccount(current()) && browserStore === undefined)) return undefined
    try {
      return await refreshUsage(options)
    } catch (error) {
      ctx.logger.warn(`llm-opendesign-go: quota refresh failed (${String(error)})`)
      return undefined
    }
  }

  if (!browserAccount(current())) void refreshIfConfigured()

  /**
   * Read which models this account may use and publish the answer.
   *
   * `GET {baseURL}/models` answers per entitlement, which is the only way a Plus
   * or Pro subscriber sees the models their tier pays for without this plugin
   * shipping a table per tier. Failed reads must not grant unverified models.
   * @param ref - credential reference of the account to ask as.
   * @param key - resolved key from the same credential scope as route registration.
   * @param check - generation of the route check that owns this read.
   */
  let lastCatalog: { ref: string, scope: string, key: string, asOf: string, ids: string[], imageIds: string[], metadata: Record<string, GatewayModelMetadata> } | undefined
  let liveCatalog: { scope: string, json: string } | undefined
  let coverageAbort: AbortController | undefined
  let catalogInFlight = false
  let catalogStartedAt = 0
  let wakeRoute: ((external?:boolean)=>void)|undefined
  let browserRetry = 0
  let nextBrowserRefreshAt = 0
  const scheduleBrowserRefresh = (state: 'complete' | 'partial' | 'invalid', snapshot?: CoverageSnapshot): void => {
    const now = Date.now()
    if (state === 'partial') {
      nextBrowserRefreshAt = now + (schemaOnlyFailures(snapshot) ? COVERAGE_REFRESH_MS : retryDelay(browserRetry))
      browserRetry = Math.min(browserRetry + 1, 3)
      return
    }
    browserRetry = 0
    const times = snapshot === undefined ? [] : Object.keys(snapshot.models).flatMap(id => {
      const time = coverageTime(snapshot,id)
      return time === undefined ? [] : [Date.parse(time) + COVERAGE_REFRESH_MS]
    })
    nextBrowserRefreshAt = state === 'invalid' ? now + COVERAGE_REFRESH_MS
      : Math.max(now + FAST_WATCH_MS, Math.min(now + COVERAGE_REFRESH_MS, ...times))
  }
  ctx.effect(() => () => coverageAbort?.abort())
  const configForRoute = (): OpenDesignConfig => {
    const c = current()
    return { ...c, catalogJson: liveCatalog?.scope === catalogScope(c) ? liveCatalog.json : '{"source":"fallback","ids":[],"imageIds":[]}' }
  }
  const publishCatalog = async (ref: string, key: string, check: number, signal: AbortSignal, forceCoverage = false): Promise<void> => {
    const write = writer()
    const config = current()
    const baseURL = config.baseURL
    const scope = catalogScope(config)
    // Persisted catalogs are restored only after reading the current private
    // device grant. A new grant or workspace never borrows the previous list.
    const grant = ref === BROWSER_LOGIN_REF ? await browserGrantFor(browserStore,config) : undefined
    if (check !== routeCheck || scope !== catalogScope(current()) || !current().enabled) return
    if (ref === BROWSER_LOGIN_REF && grant?.runtimeKey !== key) {
      liveCatalog = undefined
      scheduleBrowserRefresh('invalid')
      announceModelChanges()
      return
    }
    const prior = grant === undefined ? undefined : catalogForConfig(
      liveCatalog?.scope === scope ? { ...config, catalogJson: liveCatalog.json } : config,
    )
    const cached = prior?.source === 'gateway' && prior.accountRef === ref &&
      prior.coverage?.binding === grant?.binding ? prior : undefined
    if (grant !== undefined) {
      liveCatalog = cached === undefined ? undefined : {scope,json:JSON.stringify(cached)}
      announceModelChanges()
    }
    ctx.logger.info(`llm-opendesign-go: requesting model directory for ${ref}`)
    const result = await readGatewayModels(baseURL, key, undefined, undefined, ref === BROWSER_LOGIN_REF ? workspaceFor(config, ref) : undefined, signal)
    if (check !== routeCheck || scope !== catalogScope(current()) || !current().enabled) return
    const entries = result.ok ? result.entries.filter(entry => isSupportedOutput(entry.outputModalities)) : undefined
    const transientDirectory = !result.ok && (result.reason === 'network' || result.reason === 'invalid' ||
      (result.reason === 'http' && result.status !== undefined && transientHttp(result.status)))
    // After a temporary directory failure, keep only the same previously
    // verified gateway directory, with its original per-model expiration.
    if (grant !== undefined && transientDirectory && cached !== undefined && cached.coverage !== undefined) {
      const after = await browserGrantFor(browserStore,current())
      if (check !== routeCheck || scope !== catalogScope(current()) || !current().enabled) return
      if (after?.binding !== grant.binding) {
        liveCatalog = undefined
        scheduleBrowserRefresh('invalid')
        announceModelChanges()
        return
      }
      const payload = {...cached,retainedIds:[...new Set([...(cached.retainedIds??[]),...cached.ids.filter(id=>cached.coverage?.models[id]==='included')])],error:'网关目录暂不可用，保留同身份模型；权益按原核验时间失效'}
      const json = JSON.stringify(payload)
      liveCatalog = {scope,json}
      scheduleBrowserRefresh('partial')
      announceModelChanges()
      if (write !== undefined) void catalogRetry.publish(() => ({fingerprint:json,json}),
        value => check === routeCheck && scope === catalogScope(current()) ? write('catalogJson',value) : Promise.resolve(false))
      return
    }
    const asOf = new Date().toISOString()
    // The gateway mixes chat models with image-generation models, and the two
    // are served by different endpoints, so the snapshot records which is which.
    // An id the gateway did not describe is classified from the known-id table;
    // a declared modality always wins.
    const previous = transientDirectory && lastCatalog?.ref === ref && lastCatalog.scope === scope && lastCatalog.key === key
      ? lastCatalog : undefined
    const split = entries === undefined
      ? { ids: previous?.ids ?? [], imageIds: previous?.imageIds ?? [], metadata: previous?.metadata ?? {} }
      : {
        ids: entries.map((entry) => entry.id),
        metadata: Object.fromEntries(entries.flatMap(entry => entry.metadata === undefined ? [] : [[entry.id, entry.metadata] as const])),
        imageIds: entries
          .filter((entry) => isImageModel(entry.id, entry.outputModalities))
          .map((entry) => entry.id),
      }
    let coverage: CoverageSnapshot | undefined
    if (grant !== undefined) {
      if (entries !== undefined) {
        // The newly read directory is authoritative immediately; removed models
        // must not remain callable while the slower preflight batch is running.
        if (cached?.coverage !== undefined) {
          const trimmed = reuseCoverage(cached.coverage,split.ids,grant.binding)
          liveCatalog = {scope,json:JSON.stringify({asOf,scope,accountRef:ref,source:'gateway',...split,
            coverage:{...cached.coverage,...trimmed,models:trimmed.models,verifiedAt:trimmed.verifiedAt},
            retainedIds:retainedDefaultIds(cached,{...cached.coverage,...trimmed},split.ids)})}
          announceModelChanges()
        }
        coverage = await readModelCoverage(grant,split.ids,signal,undefined,{previous:cached?.coverage,force:forceCoverage})
        const after = await browserGrantFor(browserStore,current())
        if (signal.aborted || check !== routeCheck || scope !== catalogScope(current()) || !current().enabled) return
        if (after?.binding !== grant.binding) {
          liveCatalog = undefined
          scheduleBrowserRefresh('invalid')
          announceModelChanges()
          return
        }
        scheduleBrowserRefresh(coverage.status ?? 'complete',coverage)
      } else {
        // Explicit directory rejection or incompatible response invalidates the
        // old authorization instead of treating it as a network outage.
        scheduleBrowserRefresh(transientDirectory ? 'partial' : 'invalid')
      }
    }
    if (entries !== undefined) lastCatalog = { ref, scope, key, asOf, ...split }
    else if (previous === undefined) lastCatalog = undefined
    const payload = entries === undefined
      ? {
        asOf: previous?.asOf ?? asOf,
        scope, accountRef: ref,
        source: previous !== undefined && grant===undefined ? 'gateway' : 'fallback',
        ...split,
        error: result.ok ? '目录读取失败' : (result.reason === 'auth' ? `模型目录鉴权失败（HTTP ${result.status}）` : result.reason === 'http' ? `模型目录请求失败（HTTP ${result.status}）` : result.reason === 'invalid' ? '模型目录响应格式不兼容' : '模型目录网络连接失败或超时') + (previous === undefined ? '，暂无已确认模型' : '，显示本次运行中同一凭据的上次目录'),
      }
      : { asOf, scope, accountRef: ref, source: 'gateway', ...split, ...(coverage === undefined ? {} : { coverage, retainedIds:retainedDefaultIds(cached,coverage,split.ids) }) }
    ctx.logger.info(
      `llm-opendesign-go: catalog ${payload.source} (${split.ids.length} models, ${split.imageIds.length} image)${result.ok ? '' : ` reason=${result.reason} status=${result.status ?? 'n/a'}`}`,
    )
    const json = JSON.stringify(payload)
    liveCatalog = { scope, json }
    announceModelChanges()
    if (write !== undefined) void catalogRetry.publish(
      () => ({ fingerprint: json, json }),
      (value) => check === routeCheck && scope === catalogScope(current()) ? write('catalogJson', value) : Promise.resolve(false),
    ).then(stored => { if (check === routeCheck) ctx.logger.info(`llm-opendesign-go: catalog cache ${stored ? 'stored' : 'not stored'}`) })
  }

  /** Configuration inputs that call for a fresh reading. */
  const quotaKey = (config: OpenDesignConfig): string => usageSource(config)
  let lastQuotaNonce = current().refreshNonce
  const quotaRequested = (nonce: string): boolean => !/^(version|coverage|models):/u.test(nonce)
  let lastUsageKey = quotaKey(current())
  let retries = 0
  let nextQuotaRecovery = 0
  /** Read once, recording whether the result was usable. */
  const tick = (force: boolean, external=false): void => {
    if(clientDriven&&!external)return
    const config = current()
    const key = quotaKey(config)
    const changed = key !== lastUsageKey || (config.refreshNonce !== lastQuotaNonce && quotaRequested(config.refreshNonce))
    lastQuotaNonce = config.refreshNonce
    if (changed) {
      lastUsageKey = key
      retries = 0
    }
    if (!force && !browserAccount(config) && !readDue({
      changed,
      retries,
      maxRetries: MAX_USAGE_RETRIES,
      wantsUsage: wantsUsage(),
    })) return
    if (!changed && browserAccount(config) && retries >= MAX_USAGE_RETRIES && Date.now() < nextQuotaRecovery) return
    if (!changed) retries += 1
    // A configuration change — including the refresh button's nonce — means
    // someone is waiting on this number, so it is published at once instead of
    // waiting out the publish throttle.
    void refreshIfConfigured({ force: changed }).then((snapshot) => {
      if (key !== quotaKey(current())) return
      retries = nextRetries(retries, usable(snapshot))
      if (retries >= MAX_USAGE_RETRIES) nextQuotaRecovery = Date.now() + 5 * 60_000
    })
  }

  ctx.effect(() => {
    // The config document has no change event on this host, so the same values
    // are compared on a timer. The watch polls an in-memory object while the
    // read spawns a CLI process, so watching faster than reading is what keeps a
    // flipped switch from feeling dead; steady-state reads stay once a minute.
    let timer: ReturnType<typeof setTimeout> | undefined
    const step = (): void => {
      // `tick` queues the read and returns; overlapping reads are already
      // collapsed inside refreshIfConfigured by the usage cache key.
      tick(false)
      timer = setTimeout(step, SLOW_POLL_MS)
    }
    const watch = setInterval(() => {
      const config = current()
      if (quotaKey(config) === lastUsageKey && (config.refreshNonce === lastQuotaNonce || !quotaRequested(config.refreshNonce))) { lastQuotaNonce = config.refreshNonce; return }
      // A change is the user waiting on a result: read now rather than at the
      // next scheduled tick.
      if (timer !== undefined) {
        clearTimeout(timer)
        timer = undefined
      }
      step()
    }, FAST_WATCH_MS)
    timer = setTimeout(step, SLOW_POLL_MS)
    return () => {
      if (timer !== undefined) clearTimeout(timer)
      clearInterval(watch)
    }
  })

  /**
   * Resolve one account's key through the credentials seam, falling back to the
   * launch environment when the seam is not mounted yet.
   * @param ref - credential reference of the account to resolve.
   * @returns the usable key, or undefined when nothing is configured for it.
   */
  let injectedResolver: ((ref: string) => Promise<string | undefined>) | undefined
  const resolveApiKey = async (ref: string): Promise<string | undefined> => {
    if (ref === BROWSER_LOGIN_REF) return (await browserGrantFor(browserStore,current()))?.runtimeKey
    if (injectedResolver !== undefined) return injectedResolver(ref)
    const hit = launchEnvironmentOf(ctx).get(ref)?.value
    return hit ? assertUsableApiKey(hit,name,ref) : undefined
  }

  let nativeSettings: NativeSettings | undefined
  let routeCheck = 0
  let registeredModelCount = 0
  let actualModelIds:string[]|undefined
  let observedDesiredModelIds:string[]|undefined
  let observedRefreshNonce:string|undefined
  let registered = false
  let appliedConnection: string | undefined
  let activeCredential: { scope: string, ref: string, binding?: string } | undefined
  let pendingCatalog = true
  let lastScope = catalogScope(current())
  let stopped = false
  let desiredProfile: NativeProviderProfile | undefined
  let desiredError: string | undefined
  let desiredFingerprint = ''
  let writeGeneration = 0
  let writing = false
  let lastAttempt = 0

  // Coalesce directory changes; the host owns the actual settings transaction.
  // A new account or an explicit disable supersedes an in-flight update.
  const reconcile = (): void => {
    if (stopped || writing || nativeSettings === undefined) return
    const settings = nativeSettings
    const generation = writeGeneration
    const profile = desiredProfile
    const nonce=modelRefreshNonce(current().refreshNonce)
    const valid = (): boolean => !stopped && generation === writeGeneration
    writing = true
    lastAttempt = Date.now()
    void (async () => {
      const observedConnection=await syncNativeSettings(settings,ctx.llm.listConfigurableProviders(),profile,valid)
      if (!valid()) return
      appliedConnection=observedConnection
      registered = profile !== undefined && ctx.llm.listProviders().some(p=>p.id===PROVIDER_ID)
      const models=registered?await ctx.llm.listModels(PROVIDER_ID):[]
      if(!valid())return
      registeredModelCount=models.length
      actualModelIds=safeModelIds(models.map(m=>m.id))
      observedDesiredModelIds=safeModelIds(profile?.models.map(m=>m.id)??[])
      observedRefreshNonce=nonce
      if (valid()) publishDiagnostics(activeCredential!==undefined,current().apiKeyEnv,desiredError??(profile!==undefined&&!registered?'等待 DSH 原生厂商热更新':undefined))
    })().catch(async(error:unknown)=>{
      if (!valid()) return
      appliedConnection=undefined
      registered=ctx.llm.listProviders().some(p=>p.id===PROVIDER_ID)
      if(!registered){registeredModelCount=0;actualModelIds=[]}
      else try {const models=await ctx.llm.listModels(PROVIDER_ID);registeredModelCount=models.length;actualModelIds=safeModelIds(models.map(m=>m.id))} catch {/* Keep last observed count. */}
      if(!valid())return
      observedDesiredModelIds=safeModelIds(profile?.models.map(m=>m.id)??[])
      observedRefreshNonce=nonce
      // Settings conflicts are retried by the existing watcher; never overwrite
      // a concurrent native settings edit with an unconditional write.
      publishDiagnostics(activeCredential!==undefined,current().apiKeyEnv,error instanceof Error?error.message:'原生厂商配置同步失败')
    }).finally(()=>{
      writing=false
      if (!stopped&&generation!==writeGeneration) reconcile()
    })
  }
  const requestProfile = (profile:NativeProviderProfile|undefined,error?:string):void => {
    const fingerprint=JSON.stringify([profile,error])
    if(fingerprint!==desiredFingerprint){
      desiredFingerprint=fingerprint
      desiredProfile=profile
      desiredError=error
      writeGeneration+=1
      reconcile()
    } else if(Date.now()-lastAttempt>=5000||modelRefreshNonce(current().refreshNonce)!==observedRefreshNonce) reconcile()
  }
  const withdraw = ():void => { requestProfile(undefined) }
  const announceModelChanges = (): void => {
    if(stopped) return
    const c=configForRoute()
    const active=activeCredential?.scope===catalogScope(c)?activeCredential:undefined
    if(!c.enabled){withdraw();return}
    try {
      const profile=active===undefined?undefined:nativeProfileOf(c,active.ref,active.binding)
      if(profile===undefined&&pendingCatalog) return
      if(nativeSettings===undefined){
        publishDiagnostics(active!==undefined,c.apiKeyEnv,'宿主尚未提供可写的原生模型配置')
      }
      const catalog=catalogForConfig(c)
      const warning=profile===undefined&&!pendingCatalog?(catalog?.error??catalog?.coverage?.error??(active?'当前目录没有已选文本模型，请同步模型或手动启用':'当前账号凭据不可用')):catalog?.error
      requestProfile(profile,warning)
    } catch(error:unknown){
      const message=error instanceof Error?error.message:'原生厂商配置生成失败'
      const selected=new Set(selectedNativeModels(c).map(row=>row.id))
      const previous=active&&desiredProfile?.apiKeyEnv===active.ref&&desiredProfile.baseURL===c.baseURL?desiredProfile:undefined
      const models=previous?.models.filter(row=>selected.has(row.id))??[]
      requestProfile(previous&&models.length?{...previous,models}:undefined,message)
    }
  }

  /**
   * Publish what the routing layer currently believes.
   *
   * The model picker shows nothing when the route is absent, and the reason can
   * be any of "disabled", "no credential", or "registration refused" — all of
   * which look identical in the UI. This makes the state visible instead.
   *
   * Only a change in what is being *said* is published. `syncRoute` runs on
   * every credential event and on every configuration change, so an
   * unconditional write here would mean a profile-level file lock — and a plugin
   * tree recomposition — for each of them, while the answer almost never moves.
   * The timestamp therefore follows the last real change rather than the last
   * call.
   *
   * Because nothing calls this again until the facts move, a refused write has
   * to be retried here: with the watermark advancing on the attempt rather than
   * on the result, one refusal at boot left the page reporting twelve declared
   * models while fourteen were registered, and no later event could repair it.
   * @param configured - whether the selected account's credential resolved.
   * @param triedRef - the reference that was resolved.
   * @param lastError - registration failure, when one occurred.
   */
  const publishDiagnostics = (configured: boolean, triedRef: string, lastError?: string): void => {
    const write = writer()
    if (write === undefined) return
    const snapshot = (): CacheSnapshot => {
      const payload: RouteDiagnostics = {
        registered,
        enabled: current().enabled,
        credentialResolved: configured,
        triedRef,
        ...(lastError === undefined ? {} : { lastError }),
        modelCount: registeredModelCount,
        ...(actualModelIds===undefined?{}:{actualModelIds}),
        ...(observedDesiredModelIds===undefined?{}:{desiredModelIds:observedDesiredModelIds}),
        ...(observedRefreshNonce===undefined?{}:{observedRefreshNonce}),
        ...(appliedConnection===undefined?{}:{appliedConnection}),
        asOf: new Date().toISOString(),
      }
      const { asOf: _asOf, ...facts } = payload
      return { fingerprint: JSON.stringify(facts), json: JSON.stringify(payload) }
    }
    void diagnosticsRetry.publish(snapshot, (json) => write('diagnosticsJson', json))
  }

  const syncRoute = (
    resolve: (ref: string) => Promise<string | undefined> = resolveApiKey,
    forceCoverage = false,
    external = false,
  ): void => {
    if(clientDriven&&!external){pendingExternalRoute=true;return}
    pendingExternalRoute=false
    coverageAbort?.abort()
    const controller = new AbortController()
    coverageAbort = controller
    const check = ++routeCheck
    catalogRetry.dispose()
    const config = current()
    const scope = catalogScope(config)
    const ref = config.apiKeyEnv
    if (lastScope !== scope || !config.enabled) {
      lastScope=scope
      activeCredential = undefined
      liveCatalog=undefined
      withdraw()
    }
    pendingCatalog=liveCatalog===undefined
    if (!config.enabled) { catalogInFlight=false; pendingCatalog=false; announceModelChanges(); return }
    catalogInFlight=true
    catalogStartedAt=Date.now()
    if (browserAccount(config)) {
      if (forceCoverage) browserRetry = 0
      nextBrowserRefreshAt = Number.POSITIVE_INFINITY
    }
    const isCurrent = () => check === routeCheck && scope === catalogScope(current()) && current().enabled
    void (async () => {
      const key = await resolve(ref)
      if (!isCurrent()) return
      if (key === undefined) {
        // Credential service injection may follow initial plugin activation.
        if(injectedResolver===undefined){pendingCatalog=true;return}
        activeCredential = undefined
        liveCatalog = undefined
        lastCatalog = undefined
        if (browserAccount(config)) scheduleBrowserRefresh('invalid')
        pendingCatalog=false
        announceModelChanges()
        return
      }
      if (browserAccount(config)) {
        const store = browserStore
        const grant = await browserGrantFor(store,config)
        if (!isCurrent()) return
        if (store === undefined || grant?.runtimeKey !== key) throw new Error('浏览器运行时授权不可用')
        const nativeRef = runtimeCredentialRef(grant)
        // Different grants use different references, so an old request never borrows a new key.
        if ((await store.resolve(nativeRef))?.value !== key) await store.set(nativeRef,key)
        const after = await browserGrantFor(store,current())
        if (after?.binding !== grant.binding) {
          await store.unset(nativeRef)
          if (isCurrent()) throw new Error('授权已变化')
          return
        }
        if (!isCurrent()) return
        activeCredential = {scope,ref:nativeRef,binding:grant.binding}
      } else {
        if (lastCatalog?.ref !== ref || lastCatalog.scope !== scope || lastCatalog.key !== key) liveCatalog = undefined
        activeCredential = {scope,ref}
      }
      announceModelChanges()
      await publishCatalog(ref,key,check,controller.signal,forceCoverage)
      if (isCurrent()) {pendingCatalog=false;announceModelChanges()}
    })().catch(() => {
      if (!isCurrent()) return
      activeCredential = undefined
      liveCatalog = undefined
      lastCatalog = undefined
      if (browserAccount(config)) scheduleBrowserRefresh('partial')
      pendingCatalog=false
      requestProfile(undefined,'原生凭据或模型同步失败，请检查宿主日志及授权状态')
    }).finally(()=>{if(check===routeCheck){catalogInFlight=false;wakeRoute?.(external)}})
  }

  // A registered route still needs a fresh catalog when account or gateway
  // settings change. Poll the existing in-memory config, not the network.
  const routeKey = (): string => {
    const c = current()
    return JSON.stringify([c.enabled, catalogScope(c), strictEntitlements(c)])
  }
  ctx.effect(() => {
    let previous = routeKey()
    let routeNonce = current().refreshNonce
    let refreshedAt = Date.now()
    const watch = (external=false):void => {
      if(stopped||clientDriven&&!external)return
      announceModelChanges()
      const next = routeKey()
      const now = Date.now()
      const config = current()
      const identityChanged = next !== previous
      const requested = pendingExternalRoute || routeNonce !== config.refreshNonce && !/^(quota|version):/u.test(config.refreshNonce)
      const forceCoverage = routeNonce!==config.refreshNonce && config.refreshNonce.startsWith('coverage:')
      const stalled = catalogInFlight && now-catalogStartedAt>=CATALOG_STALL_MS
      // Keep a newer manual request pending until this flight finishes. A
      // stalled flight can be superseded; the generation fence rejects late results.
      if (!identityChanged && !forceCoverage && catalogInFlight && !stalled) return
      routeNonce = config.refreshNonce
      if (!identityChanged && !requested && !stalled && (!config.enabled || (browserAccount(config) ? now < nextBrowserRefreshAt : now - refreshedAt < 300_000))) return
      previous = next
      refreshedAt = now
      syncRoute(undefined,forceCoverage,external)
    }
    wakeRoute=(external=false)=>queueMicrotask(()=>watch(external))
    const timer = setInterval(()=>watch(), FAST_WATCH_MS)
    return () => {
      wakeRoute=undefined
      clearInterval(timer)
      coverageAbort?.abort()
      routeCheck += 1
      stopped=true
      writeGeneration+=1
      // The native profile is persistent, just like a manually added vendor.
      // Explicit disable/logout removes it; ordinary host shutdown must not.
    }
  })

  let recoveredFromHotLoad=false
  let clientQuotaAt=0
  const clientPulse=():void=>{
    if(stopped)return
    if(clientDriven&&!recoveredFromHotLoad){
      recoveredFromHotLoad=true
      // Republish data whose previous writes were rejected; no new account or
      // model is inferred, and all mutations still go through DSH Settings.
      diagnosticsRetry.dispose();catalogRetry.dispose();usageRetry.dispose();usageThrottle.dispose()
      lastAttempt=0
      syncRoute(undefined,false,true)
      clientQuotaAt=Date.now()
      void refreshIfConfigured({force:true})
    }else{
      wakeRoute?.(true)
      if(clientDriven&&(Date.now()-clientQuotaAt>=SLOW_POLL_MS||current().refreshNonce!==lastQuotaNonce&&quotaRequested(current().refreshNonce))){
        clientQuotaAt=Date.now()
        tick(false,true)
      }
    }
  }
  ctx.inject(['credentials'], (credentialsCtx) => {
    // Resolve through the injected context, not the outer one: a service is only
    // readable on a context that declared it, and `ctx.get` on the outer context
    // answers `undefined` even while the credential is stored. That reads as
    // "credential unresolved" and leaves the route unregistered for good — the
    // model list then looks absent rather than broken.
    const resolveVia = async (ref: string): Promise<string | undefined> => {
      const hit = (await credentialsCtx.credentials.resolve(credentialRef(ref)))?.value
      if (hit === undefined || hit.length === 0) return undefined
      return assertUsableApiKey(hit, name, ref)
    }
    injectedResolver = resolveVia
    const store = credentialsCtx.credentials
    browserStore = store
    if (typeof store?.readRecord === 'function' && typeof store?.modifyRecord === 'function' && typeof store?.deleteRecord === 'function') {
      try { new BrowserLoginService(credentialsCtx, store, current, clientPulse) }
      catch { ctx.logger.warn('llm-opendesign-go: browser login service unavailable; manual API Key remains supported') }
      credentialsCtx.on('credentials/record-updated', (key) => {
        if (key !== BROWSER_GRANT_KEY) return
        browserGeneration += 1
        browserRetry = 0
        if (!browserAccount(current())) return
        lastGoodUsage = undefined
        pendingUsage = undefined
        activeCredential = undefined
        withdraw()
        liveCatalog = undefined
        lastCatalog = undefined
        syncRoute()
        void refreshIfConfigured({ force: true })
      })
      credentialsCtx.effect(() => () => { if (browserStore === store) browserStore = undefined })
    }
    credentialsCtx.on('credentials/reference-updated', (ref) => {
      const c = current()
      if (ref === c.apiKeyEnv) {
        activeCredential = undefined
        withdraw()
        liveCatalog = undefined
        lastCatalog = undefined
        syncRoute()
      }
    })
    syncRoute()
    if (browserAccount(current())) void refreshIfConfigured({force:true})
  })
  // Use the original custom-provider settings path on both RC and Alpha hosts.
  ctx.inject(['settings'],(child)=>{
    const settings=child.get('settings') as NativeSettings | undefined
    if(settings===undefined||typeof settings.describe!=='function'||typeof settings.mutate!=='function') return
    nativeSettings=settings
    if(!pendingCatalog||!current().enabled) announceModelChanges()
    child.effect(()=>()=>{if(nativeSettings===settings)nativeSettings=undefined})
  })
  // An environment-backed key can be available before the credentials service
  // mounts. Start immediately; a later injection supersedes this generation.
  if (injectedResolver === undefined) syncRoute()
}

/** Re-exported so composition patches can list the seed without importing internals. */
export { listSeedModels as seedCatalog }
