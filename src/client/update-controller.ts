/**
 * Page → host channel for updating this plugin.
 *
 * DSH exposes no plugin-wide "update" action to a third-party page, but the
 * Host already publishes `remote.pluginManager`, the same namespace the desktop
 * plugin manager itself calls. This module wraps the two routes that namespace
 * supports and turns every answer into one sentence the page can show:
 *
 * - **npm** (`listVersions` + `updateBundle`): the normal path. The Host only
 *   accepts it for a bundle installed from a registry under its own name, which
 *   is how this plugin is installed, and it restores the previous version
 *   itself when the install fails.
 * - **GitHub** (`removeBundle` + `installBundle('github:…#vX')`): the fallback
 *   for a release published before it reached the registry, or for a version
 *   the registry cannot serve. The Host refuses to install a package name the
 *   profile already holds, so this route has to remove first — and therefore has
 *   to put the old version back if the install does not land. That restore is
 *   attempted here, and its outcome is reported rather than hidden.
 *
 * A failure is always returned as a message, never thrown: every one of these
 * calls can refuse for reasons the user needs to read (a release still inside
 * pnpm's minimum-release-age window, an incompatible DSH version, a network
 * fault), and a thrown error would surface as a broken settings page instead of
 * a sentence.
 *
 * @module dsh-opendesign-go/client/update-controller
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
// Type-only: pulls the client Remote Context merge (ctx.remote).
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import { PACKAGE_NAME, FORK_REPOSITORY, compareVersions, fetchForkInstallRelease } from '../update-check.ts'

/** One sentence describing what happened, plus whether it succeeded. */
export type UpdateOutcome =
  | { readonly ok: true, readonly message: string }
  | { readonly ok: false, readonly message: string }

/** Executes one update route. */
export type RunUpdate = (version: string) => Promise<UpdateOutcome>

/** Which step the channel reached, for diagnostics. */
export type UpdateChannelState = () => string

/** Every Remote call resolves to this envelope, never to a bare value. */
type RemoteResult<T> = { readonly ok: true, readonly value: T } | { readonly ok: false, readonly error: unknown }

/** One version row as `listVersions` reports it. */
interface VersionRow {
  readonly version: string
  readonly prerelease?: boolean
  readonly deprecated?: unknown
  readonly incompatible?: readonly unknown[]
}

/** The `listVersions` answer, in both of its shapes. */
type VersionList =
  | {
    readonly status: 'listed'
    readonly installed: string
    readonly registry: string
    readonly versions: readonly VersionRow[]
  }
  | {
    readonly status: 'refused'
    readonly problem: 'network' | 'unknown' | 'not-found' | 'not-updatable'
    readonly reason: string
  }

/** How the Host applied one change. */
type Application = 'cancelled' | 'failed' | 'applied' | 'restart-required' | 'overridden'

/** The `updateBundle` answer. */
interface UpdateResult {
  readonly from: string
  readonly to: string
  readonly step: 'check' | 'remove' | 'install' | 'enable' | 'restore'
  readonly result: ChangeResult
  readonly restore?: ChangeResult
}

/** The fields of `PluginChangeResult` this page reads. */
interface ChangeResult {
  readonly application?: Application
  readonly error?: { readonly code?: string, readonly diagnostic?: string }
  readonly version?: string
  readonly packageResult?: { readonly kind?: string, readonly output?: string }
  readonly restartReason?: string
}

/**
 * The subset of `remote.pluginManager` this page calls.
 *
 * Every optional parameter is declared **required but nullable** on purpose.
 * The Host gateway counts the parameters a method declares and rejects a call
 * whose argument count differs:
 *
 * ```
 * const expected = descriptor.parameters.length - (projection ? 1 : 0)
 * if (values.length !== expected && !hasCallerSignal) throw new Error(
 *   `client api: ${endpoint} expected ${expected} business argument(s) …, got ${values.length}`,
 * )
 * ```
 *
 * `parameters` includes the ones the Host's TypeScript signature marks
 * optional — `acceptsUndefined` relaxes the *value* check, not the count — so
 * `listVersions(name)` fails with "expected 2 business argument(s) …, got 1".
 * Passing `undefined` explicitly satisfies the count and the codec accepts it.
 * TypeScript's `options?:` syntax is what made this invisible at compile time,
 * which is why the signatures below spell the slots out.
 */
interface PluginManagerRemote {
  listBundles(): Promise<RemoteResult<readonly { name: string; source?: string; version?: string; update?: string }[]>>
  listVersions(
    name: string,
    options: { registry?: string | null } | undefined,
  ): Promise<RemoteResult<VersionList>>
  updateBundle(
    name: string,
    version: string,
    options: { registry?: string | null, requestId?: string, spec?: string } | undefined,
  ): Promise<RemoteResult<UpdateResult>>
  removeBundle(name: string): Promise<RemoteResult<ChangeResult>>
  installBundle(
    spec: string,
    options: { enabled?: boolean, requestId?: string } | undefined,
  ): Promise<RemoteResult<ChangeResult>>
}

/**
 * Unwrap one Remote result.
 * @param result - the envelope the Host answered with.
 * @returns the value.
 * @throws {Error} when the Host reported a failure.
 */
function unwrap<T>(result: RemoteResult<T>): T {
  if (result.ok) return result.value
  throw new Error(result.error instanceof Error ? result.error.message : String(result.error))
}

/** Read one refused change into the most specific sentence available. */
function refusalText(change: ChangeResult): string {
  const detail = change.error?.diagnostic
  if (detail !== undefined && detail.length > 0) return detail
  const code = change.error?.code
  if (code === 'incompatible-version') return '该版本要求的 DSH 版本高于当前运行版本'
  if (code === 'management-required') return '宿主不允许本页面管理这个包'
  if (code === 'not-removable') return '宿主认为这个包不能移除'
  // pnpm's own refusal lands here: the supply-chain gate rejects a release
  // published inside the minimum-release-age window, and its message is the only
  // place that says so.
  const output = change.packageResult?.output
  const gate = output?.includes('ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION') === true
  if (gate) return '这个版本刚发布，尚未通过 pnpm 的最短发布时长检查；等几小时后再试'
  if (code !== undefined) return `宿主拒绝：${code}`
  return '宿主未说明原因'
}

/** Describe one applied change. */
function appliedText(change: ChangeResult, version: string | undefined): UpdateOutcome {
  const landed = version ?? change.version
  if (change.application === 'restart-required') {
    return { ok: true, message: `已装好 ${landed ?? ''}，重启 DSH 后生效`.replace('  ', ' ') }
  }
  return { ok: true, message: `已更新到 ${landed ?? ''}`.replace('  ', ' ') }
}

/**
 * Turn one `PluginChangeResult` into an outcome.
 * @param change - the result the Host answered with.
 * @param version - the version the change was for, when known.
 * @returns the outcome.
 */
export function changeOutcome(change: ChangeResult, version?: string): UpdateOutcome {
  if (change.application !== 'applied' && change.application !== 'restart-required') {
    return { ok: false, message: refusalText(change) }
  }
  return appliedText(change, version)
}

/**
 * Turn one `updateBundle` answer into an outcome.
 *
 * The step matters: a refusal during `check` means the version was never
 * touched, while one during `restore` means the new version landed and the old
 * one could not be put back — a state the user must not read as success.
 * @param update - the answer.
 * @returns the outcome.
 */
export function updateBundleOutcome(update: UpdateResult): UpdateOutcome {
  const change = update.result
  if (change.application === 'applied' || change.application === 'restart-required') {
    return appliedText(change, update.to)
  }
  const reason = refusalText(change)
  if (update.step === 'check') return { ok: false, message: `装不上 ${update.to}：${reason}` }
  if (update.step === 'remove') return { ok: false, message: `卸载 ${update.from} 失败，未做改动：${reason}` }
  const restored = update.restore?.application === 'applied' || update.restore?.application === 'restart-required'
  return { ok: false, message: restored ? `更新到 ${update.to} 失败，已恢复 ${update.from}：${reason}` : `更新到 ${update.to} 失败，未确认旧版恢复，请在 DSH 插件管理中检查：${reason}` }
}

/**
 * Build the two executors over the Host's plugin manager.
 *
 * The namespace is injected after mounting rather than required at activation:
 * declaring it in `inject` would park the whole settings page on a service the
 * shell may not have published yet, and the page is the only way to fix a
 * broken configuration.
 * @param ctx - client root context that has already been granted `remote`.
 * @returns the executors, a stage reader, and a promise settling when injected.
 */
export function updateCommands(ctx: ClientContext, fetchImpl: typeof fetch = fetch): {
  updateFromNpm: RunUpdate
  installFromGithub: RunUpdate
  state: UpdateChannelState
  ready: PromiseLike<unknown>
} {
  let manager: PluginManagerRemote | undefined
  let stage = '等待宿主'
  let busy = false
  const ready = ctx.inject(['remote.pluginManager'], scope => {
    manager = scope.remote.pluginManager as unknown as PluginManagerRemote
    stage = 'GitHub 独立更新'
    scope.effect?.(() => () => { manager = undefined; stage = '等待宿主' })
  })
  const manual: RunUpdate = async () => ({ ok:false, message:'Fork 不使用上游 npm 更新。' })
  const installFromGithub: RunUpdate = async version => {
    if (busy) return {ok:false,message:'已有升级操作正在进行'}
    if (!manager || typeof manager.listBundles !== 'function') return {ok:false,message:'宿主不支持安全 Git 升级，请使用独立发布页安装包。'}
    busy = true
    try {
      stage = '检查独立发布'
      const release = await fetchForkInstallRelease(fetchImpl)
      if (!release || release.version !== version) return {ok:false,message:'发布版本已变更或无法验证，请重新检查。'}
      const bundles = unwrap(await manager.listBundles())
      const bundle = bundles.find(b => b.name === PACKAGE_NAME)
      // DSH 0.2.2-rc.1+ advertises git replacement; local archives and registry
      // installs must be migrated explicitly, never removed by this page.
      const source = bundle?.source ?? ''
      const prefixes = ['github:', 'git+https://github.com/', 'https://github.com/', 'git+ssh://git@github.com/', 'git@github.com:']
      const pinned = prefixes.some(prefix => ['', '.git'].some(suffix => {
        const base = prefix + FORK_REPOSITORY + suffix + '#'
        return source.startsWith(base) && /^[a-f0-9]{40}$/u.test(source.slice(base.length))
      }))
      if (bundle?.update !== 'git' || !pinned || !bundle.version || !/^\d+\.\d+\.\d+$/u.test(bundle.version)) {
        return {ok:false,message:'当前安装不是支持原生升级的 Fork 固定 Git 版本。请先备份配置，按发布页迁移；不会自动卸载。'}
      }
      if (compareVersions(release.version,bundle.version) <= 0) return {ok:false,message:'目标版本不比当前安装更新。'}
      stage = '宿主执行升级'
      const result = unwrap(await manager.updateBundle(PACKAGE_NAME, release.version, {spec:release.spec}))
      if (result.to !== release.version || result.from !== bundle.version) return {ok:false,message:'宿主返回版本不一致，请在插件管理中核对。'}
      return updateBundleOutcome(result)
    } catch {
      return {ok:false,message:'升级结果未确认，请在插件管理中核对当前版本；不要重复卸载。'}
    } finally { busy = false; stage = 'GitHub 独立更新' }
  }
  return {updateFromNpm:manual,installFromGithub,state:()=>stage,ready}
}
