import { createHash, randomUUID } from 'node:crypto'
import { credentialKey, credentialRef } from '@deepseek-ai/dsh-credentials'
import type { CredentialRecord, CredentialProvider } from '@deepseek-ai/dsh-credentials'
import type { OpenDesignConfig } from './config-contract.ts'
import { BROWSER_LOGIN_REF, browserAccount, officialBrowserGateway, workspaceFor } from './browser-account.ts'
import { ConsoleLogin } from './device-login.ts'
import type { DeviceTokens } from './device-auth.ts'
import type { LoginStatus } from './device-login.ts'

export const BROWSER_GRANT_KEY = credentialKey('llm-opendesign-go', 'browser-login')
const CURRENT_WORKSPACE_URL = 'https://amr-api.open-design.ai/api/v1/workspaces/current'
const ID = /^[A-Za-z0-9_-]{1,128}$/u
const isSecret = (value: unknown): value is string => typeof value === 'string' && /^[\x21-\x7e]{1,8192}$/u.test(value)
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
export interface BrowserGrant extends DeviceTokens {
  readonly workspaceId: string
  readonly memberId: string
  readonly binding: string
}
export interface BrowserLoginStatus extends LoginStatus {
  readonly workspaceId?: string
  readonly configured: boolean
}

export function parseBrowserGrant(value: CredentialRecord | undefined): BrowserGrant | undefined {
  if (value?.kind !== 'grant' || !record(value.payload)) return undefined
  const p = value.payload
  if (p.kind !== 'device' || !isSecret(p.controlKey) || !isSecret(p.runtimeKey) ||
    typeof p.workspaceId !== 'string' || !ID.test(p.workspaceId) ||
    typeof p.memberId !== 'string' || !ID.test(p.memberId)) return undefined
  // Older v0.1.30 records may lack binding; derive a stable non-secret identifier from their high-entropy paired tokens.
  const binding = typeof p.binding === 'string' && /^[a-zA-Z0-9-]{1,128}$/u.test(p.binding) ? p.binding : createHash('sha256').update(JSON.stringify([p.runtimeKey,p.controlKey,p.workspaceId,p.memberId])).digest('hex')
  return { controlKey: p.controlKey, runtimeKey: p.runtimeKey, workspaceId: p.workspaceId, memberId: p.memberId, binding }
}

/** Grant-bound native credential reference; never contains the secret itself. */
export function runtimeCredentialRef(grant: Pick<BrowserGrant,'binding'>) {
  return credentialRef('OPENDESIGN_RUNTIME_' + createHash('sha256').update(grant.binding).digest('hex').toUpperCase())
}

export async function readBrowserGrant(store: CredentialProvider | undefined): Promise<BrowserGrant | undefined> {
  if (!store || typeof store.readRecord !== 'function') return undefined
  return parseBrowserGrant(await store.readRecord(BROWSER_GRANT_KEY))
}

/** Never return a grant for a different endpoint or workspace, even after config changes. */
export function grantMatches(config: OpenDesignConfig, grant: BrowserGrant | undefined): grant is BrowserGrant {
  return grant !== undefined && browserAccount(config) && officialBrowserGateway(config.baseURL)
    && workspaceFor(config, BROWSER_LOGIN_REF) === grant.workspaceId
}
export async function browserGrantFor(store: CredentialProvider | undefined, config: OpenDesignConfig): Promise<BrowserGrant | undefined> {
  if (!browserAccount(config) || !officialBrowserGateway(config.baseURL)) return undefined
  const grant = await readBrowserGrant(store)
  return grantMatches(config, grant) ? grant : undefined
}

/** Only network, rate-limit and server errors can preserve previously verified coverage. */
export class WorkspaceVerificationError extends Error {
  constructor(readonly kind: 'transient' | 'invalid') {
    super(kind === 'transient' ? '工作空间服务暂时不可用' : '工作空间或授权无效')
  }
}
export function transientHttp(status: number): boolean {
  return status === 408 || status === 429 || status >= 500
}

/** Verify the control identity with the actual official workspace endpoint. */
export async function verifyDeviceWorkspace(tokens: DeviceTokens, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<BrowserGrant> {
  if (!isSecret(tokens.controlKey) || !isSecret(tokens.runtimeKey)) throw new WorkspaceVerificationError('invalid')
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(15_000)])
  let response: Response
  try {
    response = await fetcher(CURRENT_WORKSPACE_URL, {
      headers: { authorization: `Bearer ${tokens.controlKey}`, accept: 'application/json' },
      redirect: 'error', credentials: 'omit', signal: deadline,
    })
  } catch { throw new WorkspaceVerificationError('transient') }
  if (response.redirected || (response.url && response.url !== CURRENT_WORKSPACE_URL)) throw new WorkspaceVerificationError('invalid')
  if (!response.ok) throw new WorkspaceVerificationError(transientHttp(response.status) ? 'transient' : 'invalid')
  let value: unknown
  try { value = await response.json() } catch { throw new WorkspaceVerificationError(deadline.aborted ? 'transient' : 'invalid') }
  if (!record(value)) throw new WorkspaceVerificationError('invalid')
  const workspace = value.activeWorkspaceId ?? value.workspaceId
  if (typeof workspace !== 'string' || !ID.test(workspace) || typeof value.workspaceMemberId !== 'string' ||
    !ID.test(value.workspaceMemberId) || (value.workspaceId !== undefined && value.workspaceId !== workspace) ||
    (value.memberStatus !== undefined && value.memberStatus !== 'active')) throw new WorkspaceVerificationError('invalid')
  return { controlKey: tokens.controlKey, runtimeKey: tokens.runtimeKey, workspaceId: workspace, memberId: value.workspaceMemberId, binding: randomUUID() }
}

/** Only the credential provider receives the private pair. Settings and RPC see public status. */
export class BrowserLoginManager {
  private readonly login: ConsoleLogin
  constructor(private readonly store: CredentialProvider, private readonly config: () => OpenDesignConfig) {
    this.login = new ConsoleLogin({
      capture: async () => {
        if (!officialBrowserGateway(this.config().baseURL)) throw new Error('浏览器授权仅支持官方网关')
        return JSON.stringify(await store.readRecord(BROWSER_GRANT_KEY))
      },
      commit: async (tokens, captured, signal) => {
        const grant = await verifyDeviceWorkspace(tokens, signal)
        let written = false
        let prior: BrowserGrant | undefined
        await store.modifyRecord(BROWSER_GRANT_KEY, async previous => {
          signal.throwIfAborted()
          if (!officialBrowserGateway(this.config().baseURL) || JSON.stringify(previous) !== captured) throw new Error('配置或授权已改变')
          prior = parseBrowserGrant(previous)
          written = true
          return { kind: 'grant', payload: { kind: 'device', ...grant } }
        })
        if (!written) throw new Error('凭据未保存')
        if (prior !== undefined && prior.binding !== grant.binding && typeof store.unset === 'function') await store.unset(runtimeCredentialRef(prior))
      },
    })
  }
  async status(): Promise<BrowserLoginStatus> {
    const grant = await readBrowserGrant(this.store)
    return { ...this.login.status(), configured: grant !== undefined, ...(grant === undefined ? {} : { workspaceId: grant.workspaceId }) }
  }
  async start(): Promise<BrowserLoginStatus> {
    this.login.start({ expectedRevision: 'browser-login' })
    return this.status()
  }
  async cancel(): Promise<BrowserLoginStatus> {
    const id = this.login.status().jobId
    if (id !== null) this.login.cancel({ jobId: id })
    return this.status()
  }
  async logout(): Promise<BrowserLoginStatus> {
    const phase = this.login.status().state
    if (['launching', 'waiting', 'verifying'].includes(phase)) throw new Error('请先取消当前登录')
    const prior = await readBrowserGrant(this.store)
    await this.store.deleteRecord(BROWSER_GRANT_KEY)
    if (prior !== undefined && typeof this.store.unset === 'function') await this.store.unset(runtimeCredentialRef(prior))
    return this.status()
  }
  dispose(): void { this.login.dispose() }
}
