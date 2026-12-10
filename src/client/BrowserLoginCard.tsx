import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { OpenDesignConfig } from '../config-contract.ts'
import type { BrowserLoginCaller, BrowserPublicStatus } from '../browser-login-contract.ts'
import { BROWSER_LOGIN_REF, officialBrowserGateway } from '../browser-account.ts'
import { DEFAULT_BASE_URL, DEFAULT_API_KEY_ENV } from '../config-contract.ts'
import { validateActivationUrl } from '../device-auth.ts'
import { MAX_ACCOUNTS } from '../accounts.ts'
import { Badge, Button, Card, Hint } from './ui/primitives.tsx'

export function BrowserLoginCard({ form, config, editable, active, call }: {
  readonly form: ConfigForm<OpenDesignConfig>
  readonly config: OpenDesignConfig | undefined
  readonly editable: boolean
  readonly active: boolean
  readonly call?: BrowserLoginCaller | undefined
}): ReactElement {
  const [status, setStatus] = useState<BrowserPublicStatus | undefined>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [statusError, setStatusError] = useState('')
  const [action, setAction] = useState<'startLogin' | 'cancelLogin' | 'logout' | undefined>()
  const [confirmLogout, setConfirmLogout] = useState(false)
  const autoJob = useRef<string | null>(null)
  const requestedLogin = useRef(false)
  const waiting = status?.state === 'launching' || status?.state === 'waiting' || status?.state === 'verifying'
  const official = officialBrowserGateway(config?.baseURL ?? DEFAULT_BASE_URL)
  const selected = config?.apiKeyEnv === BROWSER_LOGIN_REF
  useEffect(() => {
    if ((!active && !requestedLogin.current) || call === undefined || busy) return
    let disposed = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = async () => {
      try {
        const next = await call('loginStatus')
        if (!disposed) { setStatus(next); setStatusError('') }
      } catch (failure) {
        if (!disposed) setStatusError(failure instanceof Error ? failure.message : '浏览器授权服务未就绪')
      } finally {
        if (!disposed && waiting) timer = setTimeout(() => { void read() },1500)
      }
    }
    void read()
    return () => { disposed = true; if (timer !== undefined) clearTimeout(timer) }
  }, [active, call, waiting, busy])
  const run = async (action: 'startLogin' | 'cancelLogin' | 'logout'): Promise<void> => {
    if (call === undefined || busy) return
    setBusy(true); setAction(action); setNotice(''); setError(''); setStatusError('')
    if (action === 'startLogin') { requestedLogin.current = true; autoJob.current = null }
    else requestedLogin.current = false
    try { setStatus(await call(action)); setConfirmLogout(false) }
    catch (failure) { if (action === 'startLogin') requestedLogin.current = false; setError(failure instanceof Error ? failure.message : '授权操作未完成，请重新尝试。') }
    finally { setBusy(false); setAction(undefined) }
  }
  const select = async (): Promise<void> => {
    if (config === undefined || !status?.configured || !status.workspaceId || !official || busy) return
    const previous = config.apiKeyEnv || DEFAULT_API_KEY_ENV
    const accounts = [...(config.accounts ?? [])].filter(row => row.apiKeyEnv !== BROWSER_LOGIN_REF)
    if (previous !== BROWSER_LOGIN_REF && !accounts.some(row => row.apiKeyEnv === previous)) {
      accounts.push({ id: `legacy:${previous}`, name: '', apiKeyEnv: previous, ...(config.workspaceId ? { workspaceId: config.workspaceId } : {}) })
    }
    // Store the verified workspace on its own account row, not the global manual fallback.
    if (accounts.length >= MAX_ACCOUNTS) { setError('账号列表已满，请先移除一个不再使用的账号。'); return }
    accounts.unshift({ id: 'browser-login', name: '浏览器授权账号', apiKeyEnv: BROWSER_LOGIN_REF, workspaceId: status.workspaceId })
    setBusy(true); setError(''); setNotice('')
    try {
      const accepted = await form.mutate([
        { op: 'set', path: ['accounts'], value: accounts.map(row => ({ id: row.id, name: row.name, apiKeyEnv: row.apiKeyEnv, ...(row.workspaceId === undefined ? {} : { workspaceId: row.workspaceId }) })) },
        { op: 'set', path: ['apiKeyEnv'], value: BROWSER_LOGIN_REF },
        { op: 'set', path: ['autoSwitch'], value: false },
        { op: 'set', path: ['useVelaCredential'], value: false },
        { op: 'set', path: ['usageJson'], value: '' },
        { op: 'set', path: ['catalogJson'], value: '' },
        { op: 'set', path: ['alignBaselineJson'], value: '' },
        { op: 'set', path: ['refreshNonce'], value: String(Date.now()) },
      ])
      if (accepted === false) setError('宿主拒绝修改，请重新读取配置。')
      else setNotice('已切换浏览器账号，正在刷新额度及模型权益。')
    } catch { setError('未能确认账号切换，请刷新后检查。') }
    finally { setBusy(false) }
  }
  useEffect(() => {
    if (!requestedLogin.current || status?.state !== 'success' || !status.jobId || busy || !editable || !official || !config) return
    if (autoJob.current === status.jobId) return
    autoJob.current = status.jobId
    requestedLogin.current = false
    void select()
  }, [status, busy, editable, official, config])
  const activation = status?.state === 'waiting' && status.expiresAt && Date.parse(status.expiresAt) > Date.now()
    ? validateActivationUrl(status.activationUrl, status.userCode) : null
  return (
    <Card title="浏览器登录" description="通过 OpenDesign 官方设备授权登录，自动保存推理和额度凭据；无需手填 API Key。"
      badge={<Badge tone={status?.configured ? 'ok' : 'neutral'}>{status?.configured ? (selected ? '已授权 · 当前' : '已授权 · 未启用') : '未授权'}</Badge>}
      actions={<Button variant="primary" disabled={!editable || !official || busy || waiting || call === undefined} onClick={() => { void run('startLogin') }}>{action === 'startLogin' ? '正在连接…' : waiting ? '授权进行中…' : status?.configured ? '重新授权' : '开始浏览器登录'}</Button>}>
      {!official && <Hint>浏览器授权仅用于官方推理网关，请先恢复官方 Base URL。</Hint>}
      {call === undefined && <Hint>当前宿主未提供浏览器授权接口，请更新 DSH 或重启插件。</Hint>}
      {action === 'startLogin' && <p role="status">正在连接宿主授权服务并申请设备授权，请稍候。</p>}
      {status?.message && <Hint>{status.message}</Hint>}
      {status?.state === 'launching' && <Hint>授权码生成后将显示官方授权页面入口。</Hint>}
      {status?.errorCode && <Hint>错误代码：{status.errorCode}</Hint>}
      {activation && <div>
        <Hint>设备授权码：<strong>{status?.userCode}</strong> · 到期 {status?.expiresAt}</Hint>
        <a href={activation} target="_blank" rel="noopener noreferrer">打开官方授权页面</a>
        <Button onClick={() => { if (!navigator.clipboard) { setNotice(activation); return } void navigator.clipboard.writeText(activation).then(() => setNotice('已复制授权链接')).catch(() => setNotice(activation)) }}>复制授权链接</Button>
      </div>}
      {waiting && <Button disabled={busy} onClick={() => { void run('cancelLogin') }}>取消登录</Button>}
      {status?.configured && <div>
        <Hint>已核验工作空间：{status.workspaceId}。推理和额度使用同一授权身份。</Hint>
        <Button disabled={!editable || busy || waiting || !official} onClick={() => { void select() }}>{selected ? '重新绑定当前工作空间' : '使用浏览器登录账号'}</Button>
        {confirmLogout ? <><Hint>清除本插件保存的授权，不影响已有 API Key 和官方浏览器登录。</Hint><Button variant="danger" disabled={busy} onClick={() => { void run('logout') }}>确认清除授权</Button><Button onClick={() => setConfirmLogout(false)}>取消</Button></> : <Button disabled={!editable || busy || waiting} onClick={() => setConfirmLogout(true)}>清除授权</Button>}
      </div>}
      {(error || statusError) && <p role="alert">{error || statusError}</p>}
      {notice && <p role="status">{notice}</p>}
    </Card>
  )
}
