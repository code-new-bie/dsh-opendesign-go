/**
 * Dedicated OpenDesign Go adapter plugin.
 *
 * Registers one `dsh-opendesign-go` route whose catalog follows the Go plan's
 * Design Plan models, and resolves the API key per request through the
 * credentials seam, falling back to the process environment. The route
 * registers only while the plugin is enabled and its credential resolves, so a
 * keyless install never sits in a model picker pretending to be usable.
 *
 * M2 scope: one route, static catalog, Chat Completions streaming. The live
 * catalog, usage windows, accounts and the settings section arrive in later
 * milestones; nothing here is removed by them.
 *
 * @module dsh-opendesign-go
 */
import type { Context } from '@deepseek-ai/cordis'
import { launchEnvironmentOf } from '@deepseek-ai/dsh-launch-environment'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import type { CredentialProvider } from '@deepseek-ai/dsh-credentials'
import { BROWSER_LOGIN_REF, browserAccount, workspaceFor } from './browser-account.ts'
import { BROWSER_GRANT_KEY, browserGrantFor, transientHttp } from './browser-grant.ts'
import { BrowserLoginService } from './browser-login-service.ts'
import { readModelCoverage } from './billing-preflight.ts'
import { COVERAGE_REFRESH_MS, coverageFresh, coverageOf, coverageTime, retryDelay, schemaOnlyFailures, reuseCoverage } from './model-coverage.ts'
import type { CoverageSnapshot } from './model-coverage.ts'
import { LlmError, assertUsableApiKey } from '@deepseek-ai/dsh-llm'
import type { AdapterRegistrationHandle } from '@deepseek-ai/dsh-llm'
import { OpenDesignAdapter } from './adapter.ts'
import { Config, assertApiKeyEnv, assertBaseURL, readConfig } from './config.ts'
import type { LiveConfig } from './config.ts'
import { DISPLAY_NAME, PROVIDER_ID, SETTINGS_NAMESPACE } from './config-contract.ts'
import type { OpenDesignConfig } from './config-contract.ts'
import { catalogScope, catalogForConfig, isImageModel, isSupportedOutput, listSeedModels } from './catalog.ts'
import { readGatewayModels } from './catalog-fetch.ts'
import { permitsModel, strictEntitlements } from './entitlement.ts'
import type { GatewayModelMetadata } from './model-params.ts'
import { accountsOf, assertAccounts } from './accounts.ts'
import { LedgerStore } from './ledger-store.ts'
import { costOf, summarize } from './usage-ledger.ts'
import type { AttemptMetrics } from './usage-ledger.ts'
import { priceOf } from './pricing.ts'
import { locateVela } from './vela-locate.ts'
import { readVelaUsage } from './vela-billing.ts'
import { readBrowserQuota } from './browser-quota.ts'
import type { RouteDiagnostics } from './diagnostics.ts'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { join } from 'node:path'
import { parseRecoveredProviders, scanSessions } from './session-usage.ts'
import { nextRetries, readDue } from './quota-cadence.ts'
import { fetchForkRelease, forkSnapshotOf } from './update-check.ts'
import { imageResolverOf } from './image-bytes.ts'
import type { AttachmentsSeam } from './image-bytes.ts'
import { homedir } from 'node:os'
import type { TokenUsage } from '@deepseek-ai/dsh-llm'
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

/** Steady-state quota read interval, in milliseconds.
 *
 * A read spawns the OpenDesign CLI twice and costs about 2.1s of wall time, so a
 * five-second cadence would keep a process running roughly 43% of the day for a
 * number nobody watches. The manual refresh covers the moment the user does care.
 */
const SLOW_POLL_MS = 60_000

/** Local usage report window: the trailing 30 days. */
const REPORT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000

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

/**
 * How long to wait before asking both version sources a second time.
 *
 * The startup check runs while the Host is still opening its own profile. A
 * start observed on 2026-11-08 lost both requests to their deadline there, while
 * the same machine answered them in 0.4 s and 2.1 s a minute later. Retrying once
 * turns "could not check" into a real answer on exactly those starts; a second
 * miss is then taken as the truth until the next restart.
 */
const VERSION_RECHECK_MS = 60_000
import { fieldWriterOf, installHostSettings } from './host-settings.ts'
import { createCacheRetry } from './cache-retry.ts'
import type { CacheSnapshot } from './cache-retry.ts'
import { createThrottle, systemClock } from './throttle.ts'
import { OpenDesignUsageService, sessionResolverOf } from './usage.ts'
import { DEFAULT_SESSION_REF } from './config-contract.ts'
import { IMAGE_TOOL_NAME } from './image-tool.ts'
import { registerImageTool } from './image-tool-register.ts'

/** Plugin module name; stable, and declared in dsh-plugin.naming.json. */
export const name = 'llm-opendesign-go'

/** The adapter needs the LLM registry to exist before it can register a route. */
export const inject = ['llm']

/** Settings namespace this plugin will install from M4. */
export const NS = SETTINGS_NAMESPACE

export { OpenDesignAdapter } from './adapter.ts'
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
  const updateRetry = createCacheRetry({
    delays: CACHE_RETRY_MS,
    onRetry: (delayMs, attempt) => {
      ctx.logger.info(`llm-opendesign-go: retrying updateJson in ${delayMs}ms (attempt ${attempt})`)
    },
    onGiveUp: (attempts) => {
      ctx.logger.warn(`llm-opendesign-go: updateJson is still not cached after ${attempts} attempts`)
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
    updateRetry.dispose()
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
      const write = fieldWriterOf(ctx)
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
  const publishCatalog = async (ref: string, key: string, check: number, forceCoverage = false): Promise<void> => {
    const write = fieldWriterOf(ctx)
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
    const result = await readGatewayModels(baseURL, key, undefined, undefined, ref === BROWSER_LOGIN_REF ? workspaceFor(config, ref) : undefined)
    if (check !== routeCheck || scope !== catalogScope(current()) || !current().enabled) return
    const entries = result.ok ? result.entries.filter(entry => isSupportedOutput(entry.outputModalities)) : undefined
    const transientDirectory = !result.ok && (result.reason === 'network' ||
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
      const payload = {...cached,error:'网关目录查询超时或暂时不可用，保留同身份缓存；权益按原核验时间失效'}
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
    const previous = !result.ok && result.reason !== 'auth' && lastCatalog?.ref === ref && lastCatalog.scope === scope && lastCatalog.key === key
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
            coverage:{...cached.coverage,...trimmed,models:trimmed.models,verifiedAt:trimmed.verifiedAt}})}
          announceModelChanges()
        }
        const controller = new AbortController()
        coverageAbort = controller
        coverage = await readModelCoverage(grant,split.ids,controller.signal,undefined,{previous:cached?.coverage,force:forceCoverage})
        const after = await browserGrantFor(browserStore,current())
        if (controller.signal.aborted || check !== routeCheck || scope !== catalogScope(current()) || !current().enabled) return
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
        source: 'fallback',
        ...split,
        error: result.ok ? '目录读取失败' : (result.reason === 'auth' ? `模型目录鉴权失败（HTTP ${result.status}）` : result.reason === 'http' ? `模型目录请求失败（HTTP ${result.status}）` : result.reason === 'invalid' ? '模型目录响应格式不兼容' : '模型目录网络连接失败或超时') + (previous === undefined ? '，暂无已确认模型' : '，显示本次运行中同一凭据的上次目录'),
      }
      : { asOf, scope, accountRef: ref, source: 'gateway', ...split, ...(coverage === undefined ? {} : { coverage }) }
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

  // One registry read per start, and one more a minute later when the first
  // misses. Both sources are written whenever they answer, even when neither is
  // newer: the settings page shows what each source last reported, and "did not
  // answer" has to stay distinguishable from "no update".
  let versionRetryTimer: ReturnType<typeof setTimeout> | undefined
  ctx.effect(() => () => {
    if (versionRetryTimer !== undefined) clearTimeout(versionRetryTimer)
  })

  /** Read both versions, record the snapshot, and report whether both answered. */
  const checkVersions = async (): Promise<boolean> => {
    const started = Date.now()
    const tag = await fetchForkRelease()
    // Logged every time. The fetch helpers swallow failures on purpose — a miss
    // says nothing about whether inference works — but a swallowed failure in
    // the only source of this number leaves the page saying "unknown" with no way
    // to tell a deadline from an HTTP status.
    ctx.logger.info(
      `llm-opendesign-go: fork release check github=${tag ?? 'miss'} (${Date.now() - started}ms)`,
    )
    const write = fieldWriterOf(ctx)
    if (write !== undefined) {
      const json = forkSnapshotOf(tag)
      // This runs at most twice per start, so a refused write would leave the
      // page with no snapshot at all until the next restart — the one case where
      // a retry is worth more than the lock it costs.
      void updateRetry.publish(
        () => ({ fingerprint: json, json }),
        (value) => write('updateJson', value),
      )
    }
    return tag !== undefined
  }

  let versionBusy = false
  let versionQueued = false
  let versionDisposed = false
  let versionNonce = current().refreshNonce
  const versionTick = async (): Promise<void> => {
    if (versionDisposed) return
    if (versionBusy) { versionQueued = true; return }
    if (versionRetryTimer !== undefined) clearTimeout(versionRetryTimer)
    versionBusy = true
    let ok = false
    try { ok = await checkVersions() } finally {
      versionBusy = false
      if (!versionDisposed) {
        const delay = versionQueued ? 0 : ok ? 30 * 60_000 : VERSION_RECHECK_MS
        versionQueued = false
        versionRetryTimer = setTimeout(() => { void versionTick() }, delay)
      }
    }
  }
  ctx.effect(() => {
    const watch = setInterval(() => {
      const nonce = current().refreshNonce
      if (nonce === versionNonce) return
      versionNonce = nonce
      if (nonce.startsWith('version:')) void versionTick()
    }, FAST_WATCH_MS)
    return () => { versionDisposed = true; clearInterval(watch); if (versionRetryTimer !== undefined) clearTimeout(versionRetryTimer) }
  })
  void versionTick()

  /** Configuration inputs that call for a fresh reading. */
  const quotaKey = (config: OpenDesignConfig): string => usageSource(config)
  let lastQuotaNonce = current().refreshNonce
  const quotaRequested = (nonce: string): boolean => !/^(version|coverage|models):/u.test(nonce)
  let lastUsageKey = quotaKey(current())
  let retries = 0
  let nextQuotaRecovery = 0
  /** Read once, recording whether the result was usable. */
  const tick = (force: boolean): void => {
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

  // Local usage ledger: every request this plugin serves, priced with the public
  // list. It needs no credential and covers the question a user can act on —
  // which model on which key is spending what.
  const ledger = new LedgerStore(LedgerStore.pathIn(resolveDshHome()))

  /**
   * Spend from session logs that never passed this adapter.
   *
   * Computed once and cached: it walks every session log on disk (12 files and
   * several hundred megabytes of decompressed JSONL on this machine), so doing
   * it per report write would stall every request. History does not change
   * while the process runs — new calls are metered live — so one pass is enough.
   */
  let recoveredCache: { calls: number, costUsd: number, unpricedCalls: number, cacheReadTokens: number } | undefined
  let recoveredKey = ''
  const recoveredSpend = (): typeof recoveredCache => {
    // Off by default: the scan reads every session on the machine, so its total
    // includes traffic from other agents sharing the key and other workspaces.
    const config = current()
    if (!config.recoveredEnabled) return undefined
    // Re-scan when the provider list changes, since the cached total was
    // computed against the previous one.
    const key = config.recoveredProviders
    if (recoveredCache !== undefined && key === recoveredKey) return recoveredCache
    let calls = 0
    let costUsd = 0
    let unpricedCalls = 0
    let cacheReadTokens = 0
    try {
      const since = Date.now() - REPORT_WINDOW_MS
      const scan = {
        since,
        providers: parseRecoveredProviders(config.recoveredProviders),
      }
      for (const call of scanSessions(join(resolveDshHome(), 'sessions'), scan)) {
        const price = priceOf(call.model)
        if (price === undefined) {
          unpricedCalls += 1
          continue
        }
        calls += 1
        cacheReadTokens += call.cacheReadTokens
        costUsd += (call.inputTokens * price.input
          + call.outputTokens * price.output
          + call.cacheReadTokens * (price.cacheRead ?? price.input)) / 1_000_000
      }
    } catch (error) {
      ctx.logger.warn(`llm-opendesign-go: session history scan failed (${String(error)})`)
      return undefined
    }
    // Only cache a real result: caching an empty scan would hide history that a
    // later fix could recover.
    recoveredCache = { calls, costUsd, unpricedCalls, cacheReadTokens }
    recoveredKey = key
    return recoveredCache
  }

  /**
   * Publish the usage report at most once per throttle interval.
   *
   * The report is recomputed from the local ledger on every model call, but
   * writing it into the profile costs a profile-level file lock and a plugin-tree
   * recomposition — far more than a page that nobody is looking at is worth. The
   * burst behaviour still lands one write, so a single call updates the page.
   */
  const reportThrottle = createThrottle({
    intervalMs: PUBLISH_MIN_INTERVAL_MS,
    clock: systemClock,
    publish: () => {
      const write = fieldWriterOf(ctx)
      if (write === undefined) return
      const now = Date.now()
      const base = summarize(ledger.all(), now - REPORT_WINDOW_MS, now)
      const recovered = recoveredSpend()
      const report = recovered === undefined ? base : { ...base, recovered }
      void write('reportJson', JSON.stringify(report))
    },
  })
  const publishReport = (): void => { reportThrottle.request() }
  ctx.effect(() => () => { reportThrottle.dispose() })
  const recordUsage = (call: { model: string, accountRef: string, usage?: TokenUsage, timing?: AttemptMetrics }): void => {
    const price = priceOf(call.model)
    ledger.record({
      at: Date.now(),
      model: call.model,
      accountRef: call.accountRef,
      inputTokens: call.usage?.inputTokens ?? 0,
      outputTokens: call.usage?.outputTokens ?? 0,
      cacheReadTokens: call.usage?.cacheReadTokens ?? 0,
      cacheWriteTokens: call.usage?.cacheWriteTokens ?? 0,
      costUsd: call.usage === undefined ? null : costOf(price, call.usage),
      ...(call.usage===undefined?{usageReported:false}:{}),
      ...(call.timing===undefined?{}:{timing:call.timing}),
    })
    publishReport()
  }
  ctx.provide('openDesignGoUsageLedger')
  ctx.set('openDesignGoUsageLedger', { record: recordUsage, report: () => summarize(ledger.all(), Date.now() - REPORT_WINDOW_MS, Date.now()) })
  publishReport()

  /**
   * Resolve one account's key through the credentials seam, falling back to the
   * launch environment when the seam is not mounted yet.
   * @param ref - credential reference of the account to resolve.
   * @returns the usable key, or undefined when nothing is configured for it.
   */
  let injectedResolver: ((ref: string) => Promise<string | undefined>) | undefined
  const resolveApiKey = async (ref: string, requestConfig?: OpenDesignConfig, model?: string): Promise<string | undefined> => {
    const captured = requestConfig ?? current()
    if (ref === BROWSER_LOGIN_REF) {
      const grant = await browserGrantFor(browserStore, captured)
      // A request snapshot must not borrow a newer grant. Discovery resolves without a snapshot.
      if (requestConfig !== undefined) {
        const coverage = catalogForConfig(captured)?.coverage
        const live = configForRoute()
        const currentCoverage = catalogForConfig(live)?.coverage
        if (!live.enabled || catalogScope(live) !== catalogScope(captured) || !coverageFresh(coverage) ||
          coverage.binding !== grant?.binding || currentCoverage?.binding !== grant?.binding ||
          model === undefined || !permitsModel(captured,model) || !permitsModel(live,model)) return undefined
      }
      return grant?.runtimeKey
    }
    if (injectedResolver !== undefined) return injectedResolver(ref)
    const credentials = ctx.get('credentials')
    const hit = credentials !== undefined
      ? (await credentials.resolve(credentialRef(ref)))?.value
      : launchEnvironmentOf(ctx).get(ref)?.value
    if (hit === undefined || hit.length === 0) return undefined
    return assertUsableApiKey(hit, name, ref)
  }

  let registration: AdapterRegistrationHandle | undefined
  let routeCheck = 0
  let announcedModels = ''
  // The host model directory listens to adapter topology notifications, not the
  // plugin's private catalog cache. Replace the same route atomically only when
  // its model-facing facts change; no deregistration gap and no timestamp churn.
  const announceModelChanges = (): void => {
    if (registration === undefined) { announcedModels = ''; return }
    const c = configForRoute()
    const catalog = catalogForConfig(c)
    const fingerprint = JSON.stringify([catalog?.source, catalog?.accountRef, catalog?.ids, catalog?.imageIds, catalog?.metadata, catalog?.ids.map(id => coverageOf(catalog.coverage,id)), catalog?.coverage?.tier, c.protocol, c.modelParamsJson, c.enabledModelsJson, c.verifiedModelsJson])
    if (fingerprint === announcedModels) return
    try {
      if (typeof registration.replace === 'function') registration.replace([PROVIDER_ID])
      announcedModels = fingerprint
    } catch (error: unknown) {
      ctx.logger.warn(`llm-opendesign-go: model directory notification failed (${String(error)})`)
    }
  }

  /**
   * The attachment store, resolved through its own injection scope.
   *
   * A service is only readable on a context that declared it: `ctx.get` on the
   * plugin's own context answers `undefined` even while the store is mounted.
   * Reading it there would make every image resolve to no bytes, and the request
   * would carry the text-only placeholder instead of the picture — which looks
   * exactly like a model that cannot see images, so the symptom points at the
   * model rather than at this lookup. Declaring the dependency fixes the lookup
   * for the whole dispatch path.
   */
  let attachments: AttachmentsSeam | undefined

  /**
   * Read one durable image's normalized bytes as an inline data URL.
   *
   * The store owns the normalized raster; nothing else can produce it, and the
   * harness keeps no copy in the request. Bytes are read synchronously because
   * projection is synchronous — these are small normalized rasters and this runs
   * once per image per request.
   * @param attachment - durable attachment reference from an image block.
   * @returns a data URL, or undefined when this route cannot supply bytes.
   */
  const imageDataUrl = imageResolverOf(
    () => attachments,
    (message) => { ctx.logger.warn(message) },
  )

  /**
   * Mount the image-bytes seam.
   *
   * Optional on purpose: a host without an attachment store still serves text
   * requests, and vetoing activation over it would turn a missing optional
   * service into a plugin that refuses to load. When it is absent, image blocks
   * fall back to their placeholder text and the model is told an image exists
   * rather than being handed nothing.
   */
  ctx.inject(['attachments'], (attachmentCtx) => {
    attachments = attachmentCtx.get('attachments') as AttachmentsSeam | undefined
    ctx.logger.info(
      `llm-opendesign-go: attachment store ${attachments === undefined ? 'absent; images project to text' : 'mounted'}`,
    )
  })

  /**
   * Mount the generation tool.
   *
   * Optional like the store: a host with no tool registry (a one-shot embedder)
   * still needs the chat route, and refusing to activate over a missing optional
   * service would turn an unused feature into a plugin that will not load.
   *
   * Registration is what makes an image model usable at all. Those ids cannot be
   * the route of a conversation turn — they answer with a picture and no text —
   * so the tool is the only way to call one, and the adapter refuses them by name
   * rather than letting the gateway report an unknown model.
   */
  ctx.inject(['tools'], (toolCtx) => {
    if (toolCtx.get('tools') === undefined) return
    toolCtx.effect(() => registerImageTool(toolCtx, {
      config: configForRoute,
      resolveApiKey,
      attachments: () => attachments,
    }), 'dsh-opendesign-go: image tool')
    ctx.logger.info(`llm-opendesign-go: image tool "${IMAGE_TOOL_NAME}" registered`)
  })

  const adapter = new OpenDesignAdapter({
    config: configForRoute,
    resolveApiKey,
    imageDataUrl,
    attachments: () => attachments,
    onAccountSettled: (ref) => {
      // Promote a fallback account only after it produced output. The write goes
      // through the same config field the page edits, so the ordering the user
      // sees always matches what the next request resolves.
      const config = current()
      if (config.apiKeyEnv === ref) return
      ctx.logger.info(`llm-opendesign-go: account settled on ${ref}`)
    },
    onAttempt: recordUsage,
  })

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
    const write = fieldWriterOf(ctx)
    if (write === undefined) return
    const snapshot = (): CacheSnapshot => {
      const payload: RouteDiagnostics = {
        registered: registration !== undefined,
        enabled: current().enabled,
        credentialResolved: configured,
        triedRef,
        ...(lastError === undefined ? {} : { lastError }),
        modelCount: catalogForConfig(configForRoute())?.ids.length ?? 0,
        attachmentsMounted: attachments !== undefined,
        asOf: new Date().toISOString(),
      }
      const { asOf: _asOf, ...facts } = payload
      return { fingerprint: JSON.stringify(facts), json: JSON.stringify(payload) }
    }
    void diagnosticsRetry.publish(snapshot, (json) => write('diagnosticsJson', json))
  }

  /**
   * Add or withdraw the route so its presence always matches "enabled and
   * credential available". Nothing else is torn down with it: discovery and
   * (from M4) the settings section stay mounted so the page that owns the
   * switch remains reachable.
   * @param configured - whether the credential resolved.
   */
  const applyRoute = (configured: boolean, triedRef = ''): void => {
    const enabled = current().enabled
    if (configured && enabled && registration === undefined) {
      try {
        registration = ctx.llm.registerAdapter([PROVIDER_ID], adapter)
        ctx.logger.info(`llm-opendesign-go: route "${PROVIDER_ID}" registered as ${DISPLAY_NAME}`)
        publishDiagnostics(configured, triedRef)
      } catch (error: unknown) {
        ctx.logger.error(`llm-opendesign-go: not registering "${PROVIDER_ID}" (${String(error)})`)
        publishDiagnostics(configured, triedRef, String(error))
      }
      return
    }
    if ((!configured || !enabled) && registration !== undefined) {
      registration()
      registration = undefined
      announcedModels = ''
      if (!enabled) ctx.logger.info('llm-opendesign-go: disabled by configuration; the route is withdrawn')
      publishDiagnostics(configured, triedRef)
      return
    }
    publishDiagnostics(configured, triedRef)
  }

  const syncRoute = (
    resolve: (ref: string, config?: OpenDesignConfig) => Promise<string | undefined> = resolveApiKey,
    forceCoverage = false,
  ): void => {
    coverageAbort?.abort()
    const check = ++routeCheck
    catalogRetry.dispose()
    // The route's presence follows the selected account: with auto-switch on,
    // any configured account could serve a request, so any of them counts.
    const config = current()
    if (browserAccount(config)) {
      if (forceCoverage) browserRetry = 0
      nextBrowserRefreshAt = Number.POSITIVE_INFINITY
    }
    const requestedScope = catalogScope(config)
    const refs = config.autoSwitch && !strictEntitlements(config) && !browserAccount(config)
      ? accountsOf(config).map((account) => account.apiKeyEnv).filter(ref => ref !== BROWSER_LOGIN_REF)
      : [config.apiKeyEnv]
    const anyRef = refs[0] ?? config.apiKeyEnv
    void (async () => {
      for (const ref of refs) {
        let key: string | undefined
        try { key = await resolve(ref) } catch (error) {
          if (!(error instanceof LlmError) || error.code !== 'INVALID_CREDENTIAL') throw error
        }
        if (check !== routeCheck || requestedScope !== catalogScope(current())) return
        if (key === undefined) continue
        if (ref !== BROWSER_LOGIN_REF && (lastCatalog?.ref !== ref || lastCatalog.scope !== catalogScope(current()) || lastCatalog.key !== key)) liveCatalog = undefined
        applyRoute(true, ref)
        announceModelChanges()
        // Discovery is useful even if registration failed: show the real
        // directory and the separate registration error instead of an empty UI.
        if (current().enabled) {
          await publishCatalog(ref, key, check, forceCoverage)
          if (check === routeCheck && requestedScope === catalogScope(current())) publishDiagnostics(true, ref)
        }
        return
      }
      if (check === routeCheck && requestedScope === catalogScope(current())) {
        liveCatalog = undefined
        lastCatalog = undefined
        if (browserAccount(config)) scheduleBrowserRefresh('invalid')
        const scope = catalogScope(current())
        const json = JSON.stringify({ scope, accountRef: anyRef, source: 'fallback', ids: [], imageIds: [], error: '当前账号无可用凭据' })
        const write = fieldWriterOf(ctx)
        if (write !== undefined) void catalogRetry.publish(() => ({ fingerprint: json, json }), value => check === routeCheck && scope === catalogScope(current()) ? write('catalogJson', value) : Promise.resolve(false))
        applyRoute(false, anyRef)
      }
    })()
      .catch((error: unknown) => {
        if (check !== routeCheck || requestedScope !== catalogScope(current())) return
        if (error instanceof LlmError && error.code === 'INVALID_CREDENTIAL') {
          if (browserAccount(config)) { liveCatalog = undefined; scheduleBrowserRefresh('invalid') }
          ctx.logger.error(`llm-opendesign-go: ${error.message}`)
          applyRoute(false, anyRef)
          return
        }
        if (browserAccount(config)) { liveCatalog = undefined; scheduleBrowserRefresh('partial'); announceModelChanges() }
        ctx.logger.error('llm-opendesign-go: credential resolution failed')
        publishDiagnostics(false, anyRef, '凭据解析异常，请检查宿主日志')
      })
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
    const timer = setInterval(() => {
      announceModelChanges()
      const next = routeKey()
      const now = Date.now()
      const config = current()
      const changed = next !== previous || (routeNonce !== config.refreshNonce && !/^(quota|version):/u.test(config.refreshNonce))
      routeNonce = config.refreshNonce
      if (!changed && (!config.enabled || (browserAccount(config) ? now < nextBrowserRefreshAt : now - refreshedAt < 300_000))) return
      previous = next
      refreshedAt = now
      syncRoute(undefined,changed)
    }, FAST_WATCH_MS)
    return () => {
      clearInterval(timer)
      coverageAbort?.abort()
      routeCheck += 1
      registration?.()
      registration = undefined
    }
  })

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
      try { new BrowserLoginService(credentialsCtx, store, current) }
      catch { ctx.logger.warn('llm-opendesign-go: browser login service unavailable; manual API Key remains supported') }
      credentialsCtx.on('credentials/record-updated', (key) => {
        if (key !== BROWSER_GRANT_KEY) return
        browserGeneration += 1
        browserRetry = 0
        if (!browserAccount(current())) return
        lastGoodUsage = undefined
        pendingUsage = undefined
        liveCatalog = undefined
        lastCatalog = undefined
        syncRoute()
        void refreshIfConfigured({ force: true })
      })
      credentialsCtx.effect(() => () => { if (browserStore === store) browserStore = undefined })
    }
    credentialsCtx.on('credentials/reference-updated', (ref) => {
      const c = current()
      if (ref === c.apiKeyEnv || (c.autoSwitch && accountsOf(c).some((a) => a.apiKeyEnv === ref))) {
        liveCatalog = undefined
        lastCatalog = undefined
        syncRoute()
      }
    })
    syncRoute()
    if (browserAccount(current())) void refreshIfConfigured({force:true})
  })
  // An environment-backed key can be available before the credentials service
  // mounts. Start immediately; a later injection supersedes this generation.
  if (injectedResolver === undefined) syncRoute()
}

/** Re-exported so composition patches can list the seed without importing internals. */
export { listSeedModels as seedCatalog }
