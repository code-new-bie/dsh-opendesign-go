/**
 * The "OpenDesign Go" settings page body.
 *
 * One page covers the whole route: the enable switch and interface protocol,
 * the accounts that bill inference, the model list the Go plan grants, the quota
 * windows and their reconciliation, local usage, and the update card.
 *
 * Every reading arrives through the same config document — quota, ledger,
 * diagnostics, update notice — because the host already publishes them there.
 * Only mutations reach for a Remote namespace, and only two of them: account
 * writes (`remote.settings` / `remote.credentials`) and plugin updates
 * (`remote.pluginManager`).
 *
 * @module dsh-opendesign-go/client/Section
 */
import { useId, useMemo, useState, useEffect, useSyncExternalStore } from 'react'
import type { ReactElement } from 'react'
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
import { PROFILE_ENTRY_ID, PLUGIN_VERSION, PROTOCOL_IDS, PROTOCOL_LABELS } from '../config-contract.ts'
import type { OpenDesignConfig, ProtocolId } from '../config-contract.ts'
import type { UsageSnapshot } from '../usage-contract.ts'
import { usageForConfig } from '../usage-contract.ts'
import { parseRouteDiagnostics } from '../diagnostics.ts'
import { catalogForConfig } from '../catalog.ts'
import { coverageOf } from '../model-coverage.ts'
import { QuotaCard } from './QuotaCard.tsx'
import { explainRouteProblem, modelCountOf } from './route-explanation.ts'
import { AccountsCard } from './AccountsCard.tsx'
import { BrowserLoginCard } from './BrowserLoginCard.tsx'
import type { BrowserLoginCaller } from '../browser-login-contract.ts'
import { BROWSER_LOGIN_REF } from '../browser-account.ts'
import { ModelsCard } from './ModelsCard.tsx'
import { EntitlementCard } from './EntitlementCard.tsx'
import type { ChannelState, ExecuteAccountCommand } from './accounts-controller.ts'
import { Badge, Button, Card, Row, Switch, cx } from './ui/primitives.tsx'
import tokens from './ui/tokens.module.css'
import styles from './Section.module.css'

/** Props injected into the section by the registering plugin. */
export interface OpenDesignSectionInjected {
  /** Live config form bound to this plugin's profile entry. */
  readonly form: ConfigForm<OpenDesignConfig>
  /** Sends account mutations to the host, which owns credential storage. */
  readonly execute: ExecuteAccountCommand
  readonly browserLogin?: BrowserLoginCaller | undefined
  /** Reads which step the command channel reached, for diagnostics. */
  readonly channelState: ChannelState

}

/**
 * Render the settings page.
 * @param props - injected config form and optional quota reader.
 * @returns the page body.
 */
export function OpenDesignSection({
  form,
  execute,
  channelState,
  browserLogin,
}: OpenDesignSectionInjected): ReactElement {
  const tabs = [{ id: 'overview', label: '概览' }, { id: 'models', label: '模型' }, { id: 'connection', label: '连接与账号' }] as const
  type Tab = typeof tabs[number]['id']
  const [tab, setTab] = useState<Tab>('overview')
  const tabId = useId()
  const snapshot = useSyncExternalStore(
    (listener) => form.subscribe(listener),
    () => form.getSnapshot(),
    // The same reading for a render that has no client store, so the page can
    // still be rendered to markup outside the app (tests, snapshots).
    () => form.getSnapshot(),
  )
  const value = snapshot.value
  const enabled = value?.enabled ?? true
  const isBrowser = value?.apiKeyEnv === BROWSER_LOGIN_REF
  const editable = snapshot.status === 'ready' && snapshot.writable
  const useVela = value?.useVelaCredential ?? false
  // The host publishes each quota reading into the config document, which this
  // page already receives; parsing it here needs no second transport and keeps
  // one source of truth.
  const usage = useMemo(() => usageForConfig(value,catalogForConfig(value)?.coverage?.binding),[value])
  const cachedRouteState = useMemo(() => parseRouteDiagnostics(value?.diagnosticsJson), [value?.diagnosticsJson])
  const staleRouteState = cachedRouteState !== undefined && value !== undefined && (
    cachedRouteState.enabled !== enabled || cachedRouteState.triedRef !== value.apiKeyEnv
  )
  const routeState = staleRouteState ? undefined : cachedRouteState
  const [copyNotice,setCopyNotice] = useState('')
  // Explains an empty model picker where the status line alone was not enough:
  // "未注册" states the symptom, not the cause or the fix.
  const routeProblem = useMemo(() => explainRouteProblem(routeState), [routeState])
  const modelCount = useMemo(
    () => modelCountOf(routeState, catalogForConfig(value)?.ids.length ?? 0),
    [routeState, value],
  )

  /**
   * Ask the host for a reading now.
   *
   * The page has no direct line to the quota reader, but the host already watches
   * this configuration for changes, so writing a fresh nonce both expresses the
   * request and carries it. `refreshing` is cleared when the host reports that a
   * read finished — not on the write resolving, because the write succeeds long
   * before the CLI answers.
   */
  const [refreshingSince, setRefreshingSince] = useState<number | undefined>(undefined)
  const [refreshError, setRefreshError] = useState('')
  const refreshQuota = (): void => {
    const at = Date.now()
    setRefreshingSince(at)
    setRefreshError('')
    void form.mutate([{ op: 'set', path: ['refreshNonce'], value: 'quota:' + at }])
      .then(accepted => { if (accepted === false) { setRefreshingSince(undefined); setRefreshError('宿主拒绝了刷新请求') } })
      .catch((error: unknown) => {
        setRefreshingSince(undefined)
        setRefreshError('额度刷新请求失败，请重试')
        console.error('llm-opendesign-go: could not request a quota refresh', error)
      })
  }
  // `attemptedAt` moves on every finished read; `asOf` only moves when the read
  // produced numbers, and a failure now keeps the previous ones, so the reading's
  // own timestamp would leave this button spinning after a failed refresh.
  const usageAt = usage === undefined ? undefined : Date.parse(usage.attemptedAt ?? usage.asOf)
  const refreshing = refreshingSince !== undefined
    && (usageAt === undefined || usageAt < refreshingSince)
  useEffect(() => {
    // A read that never lands would leave the button stuck on "读取中…", so the
    // wait is bounded: the request is one CLI call, not a state to hold forever.
    if (!refreshing) return undefined
    const timer = setTimeout(() => { setRefreshingSince(undefined); setRefreshError('暂未收到额度刷新结果，请检查连接后重试') }, 40_000)
    return () => { clearTimeout(timer) }
  }, [refreshing])

  /**
   * Flip the route switch. A refusal is surfaced instead of swallowed: the
   * Host validates the write, so silence would read as success.
   * @param next - the value the user selected.
   */
  const toggle = (next: boolean): void => {
    void form.set('enabled', next).catch((error: unknown) => {
      // The store owns the message; keep the page responsive and honest.
      console.error('llm-opendesign-go: could not save the enable switch', error)
    })
  }

  /**
   * Switch this route's inference surface.
   *
   * Written through the same form as every other field, so the Host validates
   * it; a refused write is logged rather than silently reverted, because the
   * switch would otherwise snap back with no explanation.
   * @param next - the surface the user picked.
   */
  const pickProtocol = (next: ProtocolId): void => {
    void form.set('protocol', next).catch((error: unknown) => {
      console.error('llm-opendesign-go: could not save the protocol choice', error)
    })
  }

  /**
   * Force the settings mirror to reload. The mirror is populated on its own
   * schedule; a page opened before the first describe lands would otherwise sit
   * on `loading` with no way out, so the user gets an explicit retry.
   */
  const retry = (): void => {
    form.getSnapshot()
    window.location.reload()
  }

  return (
    <div className={cx(tokens.scope, styles.page)}>
      <header className={styles.header}>
        <h1 className={styles.title}>OpenDesign Go</h1>
        <p className={styles.subtitle}>管理订阅、模型与连接</p>
      </header>

      <div className={styles.dashboardHeader}>
        <div className={styles.dashboardIdentity}>
          <span className={styles.subtitle}>当前账号</span>
          <strong>{value?.apiKeyEnv === BROWSER_LOGIN_REF ? '浏览器授权账号' : value?.accounts?.find(a => a.apiKeyEnv === value.apiKeyEnv)?.name ?? value?.apiKeyEnv ?? '未配置'}</strong>
        </div>
        <Badge tone={enabled && routeState?.registered ? 'ok' : 'warn'}>{!enabled ? '已停用' : routeState?.registered ? '已注册' : '待验证'}</Badge>
        <Switch checked={enabled} disabled={!editable} label="启用 OpenDesign Go" onChange={toggle} />
      </div>
      <div role="tablist" aria-label="OpenDesign 设置" className={styles.tabs}>
        {tabs.map((item, index) => (
          <button key={item.id} type="button" role="tab" id={`${tabId}-${item.id}`} aria-controls={`${tabId}-panel-${item.id}`} aria-selected={tab === item.id}
            tabIndex={tab === item.id ? 0 : -1} className={cx(styles.tab, tab === item.id && styles.tabActive)} onClick={() => setTab(item.id)}
            onKeyDown={event => {
              const target = event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : undefined
              if (target === undefined) return
              event.preventDefault()
              const next = tabs[target]
              if (next !== undefined) { setTab(next.id); document.getElementById(`${tabId}-${next.id}`)?.focus() }
            }}>{item.label}</button>
        ))}
      </div>

      {snapshot.status === 'loading' && (
        <div className={styles.inlineActions}>
          <span className={styles.subtitle}>正在读取配置…</span>
          <Button onClick={retry}>重新加载</Button>
        </div>
      )}

      {snapshot.status === 'unavailable' && (
        <div className={cx(styles.notice, styles.noticeWarn)}>
          <div className={styles.noticeTitle}>⚠ 宿主没有注册本插件的配置项</div>
          <ul className={styles.noticeList}>
            <li>
              最可能是<b>插件没有激活</b>：配置值与已装版本不匹配时，宿主会拒绝加载整条配置，
              并在日志留下 <code>ValidationError: invalid config</code>。
              本版本支持的协议值是 <code>{PROTOCOL_IDS.join(' / ')}</code>，可与 profile 里的
              <code>protocol</code> 比对。
            </li>
            <li>插件刚装完还没重启桌面端——刷新界面不生效。</li>
            <li>profile 的 <code>dsh.profile.bundles</code> 缺少 <code>dsh-opendesign-go</code>，或该条目被禁用。</li>
          </ul>
          <span className={styles.noticeFoot}>
            确认方法：在宿主日志（<code>~/.dsh/logs/desktop-next.log</code>）里搜
            <code>opendesign-go</code> 与 <code>invalid config</code>。
            诊断：{snapshot.status} / namespace={PROFILE_ENTRY_ID} / revision={String(snapshot.revision)} / writable={String(snapshot.writable)}
          </span>
          <div className={styles.inlineActions}><Button onClick={retry}>重新加载</Button></div>
        </div>
      )}

      {routeProblem !== undefined && (
        <div className={cx(styles.notice, styles.noticeWarn)}>
          <div className={styles.noticeTitle}>⚠ {routeProblem.title}</div>
          <ul className={styles.noticeList}>
            {routeProblem.causes.map((cause) => <li key={cause.text}>{cause.text}</li>)}
          </ul>
          <div className={styles.noticeFoot}>详情见「概览 → 路由状态」。</div>
        </div>
      )}

      <div role="tabpanel" id={`${tabId}-panel-connection`} aria-labelledby={`${tabId}-connection`} hidden={tab !== 'connection'} className={styles.tabPanel}>
      <BrowserLoginCard form={form} config={value} editable={editable} active={tab === 'connection'} call={browserLogin} />
      <AccountsCard form={form} config={value} editable={editable} execute={execute} channelState={channelState} />
      {isBrowser ? <Card title="额度来源" description="使用当前浏览器授权读取实际套餐额度，不混用本机登录或其他账号。" badge={<Badge tone="ok">设备授权</Badge>} /> : <Card
        title="额度来源"
        description="决定当前套餐额度从哪里读取。"
        badge={useVela ? <Badge tone="ok">本机登录</Badge> : <Badge>会话凭据</Badge>}
      >
        <Row
          label="使用本机 OpenDesign 的登录凭证"
          hint="装过并登录过 OpenDesign 桌面端时，勾选即可读到真实额度，无需再填凭据。只用 API Key 就保持关闭。"
        >
          <Switch
            checked={useVela && value?.apiKeyEnv !== BROWSER_LOGIN_REF}
            disabled={!editable || value?.apiKeyEnv === BROWSER_LOGIN_REF}
            label="使用本机 OpenDesign 的登录凭证"
            onChange={(next) => { void form.set('useVelaCredential', next) }}
          />
        </Row>
        {useVela && (
          <p className={styles.routeLine}>
            读取方式：调用 OpenDesign 桌面端自带的 vela 命令行。该命令是官方私有接口，
            若 OpenDesign 升级后格式变化，这里会显示失败原因而不是给出错误数字。
          </p>
        )}
      </Card>}

      </div>
      <div role="tabpanel" id={`${tabId}-panel-models`} aria-labelledby={`${tabId}-models`} hidden={tab !== 'models'} className={styles.tabPanel}>
      <EntitlementCard form={form} config={value} editable={editable} />
      <ModelsCard form={form} config={value} editable={editable} />

      </div>
      <div role="tabpanel" id={`${tabId}-panel-overview`} aria-labelledby={`${tabId}-overview`} hidden={tab !== 'overview'} className={styles.tabPanel}>
      <QuotaCard
        snapshot={usage}
        loading={false}
        onRefresh={editable ? refreshQuota : undefined}
        refreshing={refreshing}
      />

      {refreshError && <p role="alert" className={styles.routeLine}>{refreshError}</p>}
      <p className={styles.routeLine}>v{PLUGIN_VERSION} · 模型交互及用量统计由 DSH 原生提供；请在 DSH 插件页面更新。卸载前请先停用插件并确认原生厂商已移除，浏览器账号请先退出授权。</p>
      <Card title="厂商配置与额度显示" description="首次配置及同步到 DSH 原生自定义厂商">
        <Row
          label="在输入框下方显示额度"
          hint="在原生状态栏显示实际额度窗口和钱包余额，点击查看详情。"
        >
          <Switch
            checked={value?.composerUsage ?? true}
            disabled={!editable}
            label="在输入框旁显示额度"
            onChange={(next) => { void form.set('composerUsage', next) }}
          />
        </Row>
        {!routeState?.registered && <Row
          label="首次注入协议"
          hint="首次注入时采用此协议；已有厂商的实际协议和通用参数请在 DSH 设置 → 模型中编辑。"
        >
          <div className={styles.protocolPicker}>
            {PROTOCOL_IDS.map((id) => (
              <Button
                key={id}
                variant={(value?.protocol ?? 'chat') === id ? 'primary' : 'ghost'}
                disabled={!editable}
                onClick={() => { pickProtocol(id) }}
              >
                {PROTOCOL_LABELS[id]}
              </Button>
            ))}
          </div>
        </Row>}
      </Card>


      <Card
        title="路由状态"
        description="本插件在宿主里的注册结果，与额度无关。"
        actions={<Button onClick={()=>{
          const catalog=catalogForConfig(value)
          const diagnostic={version:PLUGIN_VERSION,protocol:value?.protocol,route:{registered:routeState?.registered,credentialResolved:routeState?.credentialResolved},quota:{asOf:usage?.asOf,tier:usage?.tier,errorKind:usage?.errorKind,windows:usage?.windows.map(w=>({durationSeconds:w.durationSeconds,status:w.status})),walletAvailable:usage?.wallet!==undefined},coverage:{checkedAt:catalog?.coverage?.checkedAt,status:catalog?.coverage?.status,modelCount:catalog?.ids.length,failures:catalog?.coverage?.failures}}
          // Explicit allowlist: no raw config, authorization headers, keys, account identifiers or response values.
          void (async()=>{try{await navigator.clipboard.writeText(JSON.stringify(diagnostic,null,2));setCopyNotice('已复制脱敏诊断')}catch{setCopyNotice('复制失败，请检查剪贴板权限')}})()
        }}>复制诊断</Button>}
        badge={routeState === undefined
          ? <Badge>未知</Badge>
          : routeState.registered ? <Badge tone="ok">已注册</Badge> : <Badge tone="warn">未注册</Badge>}
      >
        {copyNotice && <p role="status" className={styles.routeLine}>{copyNotice}</p>}
        {routeState === undefined ? (
          <p className={styles.routeLine}>{staleRouteState ? '旧路由诊断与当前开关或账号不一致，等待宿主重新上报；请刷新模型或完整重启 DSH。' : '宿主尚未上报路由状态。重启后若仍为空，说明插件未完成激活。'}</p>
        ) : (
          <>
            <p className={styles.routeLine}>
              <span>启用={String(routeState.enabled)}</span>
              <span className={styles.footerSep}>·</span>
              <span>凭据={routeState.credentialResolved ? '已解析' : '未解析'}（{routeState.triedRef || '无'}）</span>
              <span className={styles.footerSep}>·</span>
              <span>已注入 {routeState.modelCount} 个 · 网关目录 {modelCount.count} 个</span>
              {isBrowser && <span> · 已核实套餐覆盖 {catalogForConfig(value)?.ids.filter(id => coverageOf(catalogForConfig(value)?.coverage,id)==='included').length ?? 0} 个</span>}
              {routeState.lastError !== undefined && (
                <>
                  <span className={styles.footerSep}>·</span>
                  <span>失败：{routeState.lastError}</span>
                </>
              )}
            </p>
            {modelCount.stale && (
              <p className={styles.routeLine}>
                宿主缓存的是 {routeState.modelCount} 个，与当前目录的 {modelCount.count} 个不一致。
                缓存只在写回成功时刷新，而写回要抢 profile 的写锁；上面的数字以本版本目录为准。
              </p>
            )}
          </>
        )}
      </Card>

      <div className={styles.footer}>
        <a className={styles.link} href="https://github.com/code-new-bie/dsh-opendesign-go" target="_blank" rel="noreferrer noopener">
          GitHub 仓库 · 欢迎 Star ★
        </a>
        <span className={styles.footerSep}>|</span>
        <a className={styles.link} href="https://github.com/code-new-bie/dsh-opendesign-go#readme" target="_blank" rel="noreferrer noopener">
          文档
        </a>
        <span className={styles.footerSep}>|</span>
        <a className={styles.link} href="https://github.com/code-new-bie/dsh-opendesign-go/issues" target="_blank" rel="noreferrer noopener">
          反馈问题
        </a>
      </div>
      </div>
    </div>
  )
}
