import { describe, expect, it, vi } from 'vitest'
import { ConsoleLogin } from '../src/device-login.ts'
import { BROWSER_LOGIN_REF, deviceWorkspaceHeader, officialBrowserGateway } from '../src/browser-account.ts'
import { browserGrantFor, grantMatches, parseBrowserGrant, verifyDeviceWorkspace } from '../src/browser-grant.ts'
import { browserStatusSchema } from '../src/browser-login-contract.ts'
import { parseDeviceAuthorization, parseDevicePoll, validateActivationUrl } from '../src/device-auth.ts'
import type { OpenDesignConfig } from '../src/config-contract.ts'
import type { CredentialProvider } from '@deepseek-ai/dsh-credentials'
const endpoint = 'https://amr-link.open-design.ai/v1'
const base = { apiKeyEnv: BROWSER_LOGIN_REF, baseURL: endpoint, workspaceId: 'workspace-a', accounts: [] } as unknown as OpenDesignConfig
const pair = { controlKey: 'control-test', runtimeKey: 'runtime-test' }
const grant = { ...pair, workspaceId: 'workspace-a', memberId: 'member-a', binding: 'binding-a' }
const saved = { kind: 'grant' as const, payload: { kind: 'device', ...grant } }
const link = 'https://open-design.ai/cloud/cli/activate?deviceId=device-a&userCode=ABCD-1234'

describe('browser device login', () => {
  it('accepts only the official bound activation link and never exposes the polling secret', () => {
    const value = { deviceId: 'device-a', deviceSecret: 'private-device-secret', userCode: 'ABCD-1234', activationUrl: link, expiresAt: new Date(Date.now()+60000).toISOString(), pollIntervalSeconds: 2 }
    expect(parseDeviceAuthorization(value).pollMs).toBe(2000)
    expect(validateActivationUrl(link, value.userCode, value.deviceId)).toBe(link)
    expect(validateActivationUrl(link.replace('open-design.ai','other.example'))).toBeNull()
    expect(validateActivationUrl(link, 'DIFF-1234')).toBeNull()
    expect(() => parseDeviceAuthorization({...value,deviceSecret:'ABCD-1234'})).toThrow()
  })
  it('requires a complete same-response pair', () => {
    expect(parseDevicePoll({ status:'pending', controlKey:null,runtimeKey:null })).toEqual({state:'pending'})
    expect(parseDevicePoll({ status:'approved',...pair })).toEqual({state:'success',tokens:pair})
    expect(() => parseDevicePoll({ status:'approved', controlKey:pair.controlKey,user:{runtimeKey:pair.runtimeKey} })).toThrow()
  })
  it('rejects nonofficial gateways and foreign workspaces', async () => {
    expect(officialBrowserGateway(endpoint+'/')).toBe(true)
    expect(officialBrowserGateway('https://amr-link.open-design.ai.other.example/v1')).toBe(false)
    expect(parseBrowserGrant(saved)).toEqual(grant)
    expect(grantMatches(base,grant)).toBe(true)
    expect(grantMatches({...base,workspaceId:'workspace-b'},grant)).toBe(false)
    expect(grantMatches({...base,apiKeyEnv:'MANUAL'},grant)).toBe(false)
    const readRecord = vi.fn(async () => saved)
    const store = { readRecord } as unknown as CredentialProvider
    await expect(browserGrantFor(store,{...base,baseURL:'https://other.example/v1'})).resolves.toBeUndefined()
    expect(readRecord).not.toHaveBeenCalled()
    await expect(browserGrantFor(store,base)).resolves.toEqual(grant)
    expect(deviceWorkspaceHeader(base)).toEqual({'x-vela-workspace-id':'workspace-a'})
  })
  it('sends the control key only to the official workspace endpoint and checks member identity', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({activeWorkspaceId:'workspace-a',workspaceMemberId:'member-a',memberStatus:'active'})))
    await expect(verifyDeviceWorkspace(pair,new AbortController().signal,fetcher as unknown as typeof fetch)).resolves.toEqual({...grant,binding:expect.any(String)})
    expect(fetcher).toHaveBeenCalledWith('https://amr-api.open-design.ai/api/v1/workspaces/current',expect.objectContaining({redirect:'error',headers:{authorization:'Bearer control-test',accept:'application/json'}}))
    const invalid = async () => new Response(JSON.stringify({activeWorkspaceId:'workspace-a',workspaceId:'workspace-b',workspaceMemberId:'member-a'}))
    await expect(verifyDeviceWorkspace(pair,new AbortController().signal,invalid as typeof fetch)).rejects.toThrow()
  })
  it('allows only public status and rejects leaked credentials', () => {
    expect(browserStatusSchema.parse({jobId:null,state:'idle',configured:false})).toEqual({jobId:null,state:'idle',configured:false})
    expect(() => browserStatusSchema.parse({jobId:null,state:'idle',configured:false,controlKey:'secret'})).toThrow()
    expect(() => browserStatusSchema.parse({jobId:'a',state:'success',configured:true,workspaceId:'workspace-a',activationUrl:link})).toThrow()
    expect(() => browserStatusSchema.parse({jobId:'a',state:'waiting',configured:false,activationUrl:'https://other.example/',userCode:'ABCD-1234',expiresAt:new Date().toISOString()})).toThrow()
  })
})

it('completes device authorization without placing either token in the public state', async () => {
  const authorization = { deviceId:'device-a', deviceSecret:'private-device-secret', userCode:'ABCD-1234', activationUrl:link, expiresAt:new Date(Date.now()+60_000).toISOString(), pollIntervalSeconds:1 }
  const requests: string[] = []
  const fetcher = vi.fn(async (url: string) => {
    requests.push(url)
    return new Response(JSON.stringify(requests.length === 1 ? authorization : {status:'approved', ...pair}))
  })
  const commit = vi.fn(async () => {})
  const login = new ConsoleLogin({capture:()=> 'revision-a',commit}, {fetcher:fetcher as unknown as typeof fetch,delay:async()=>{}})
  try {
    login.start({expectedRevision:'revision-a'})
    await vi.waitFor(() => expect(login.status().state).toBe('success'))
    expect(commit).toHaveBeenCalledWith(pair,'revision-a',expect.any(AbortSignal))
    expect(requests).toEqual([
      'https://amr-api.open-design.ai/api/v1/cli/device-authorizations',
      'https://amr-api.open-design.ai/api/v1/cli/device-authorizations/device-a/token',
    ])
    expect(JSON.stringify(login.status())).not.toMatch(/private-device-secret|control-test|runtime-test|activationUrl|userCode/)
  } finally {login.dispose()}
})

it('cancels an in-flight request without committing credentials', async () => {
  const commit = vi.fn(async()=>{})
  const login = new ConsoleLogin({capture:()=> 'revision-a',commit},{fetcher:async()=>new Promise<Response>(()=>{})})
  const job = login.start({expectedRevision:'revision-a'})
  try {
    await Promise.resolve()
    login.cancel({jobId:job.jobId!})
    expect(login.status().state).toBe('cancelled')
    expect(commit).not.toHaveBeenCalled()
  } finally {login.dispose()}
})
