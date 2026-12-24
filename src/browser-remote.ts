import { z } from 'zod'
import { createTypertRemoteInfo } from '@deepseek-ai/dsh-typert-protocol/remote-info'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import { browserStatusSchema } from './browser-login-contract.ts'
import type { BrowserPublicStatus } from './browser-login-contract.ts'

const result = { mode: 'strict' as const, typeSymbol: 'dsh-opendesign-go#BrowserPublicStatus', create: () => browserStatusSchema }
const method = () => ({ service: 'openDesignGoLogin', invocation: { kind: 'direct' as const }, parameters: [], result })
export type BrowserLoginRemote = {
  syncRuntime(): Promise<RemoteResult<boolean>>
  startLogin(): Promise<RemoteResult<BrowserPublicStatus>>
  loginStatus(): Promise<RemoteResult<BrowserPublicStatus>>
  cancelLogin(): Promise<RemoteResult<BrowserPublicStatus>>
  logout(): Promise<RemoteResult<BrowserPublicStatus>>
}
declare module '@deepseek-ai/dsh-typert-protocol' {
  interface TypertRemoteNamespaceMap { openDesignGoLogin: BrowserLoginRemote }
}
export const BROWSER_REMOTE = createTypertRemoteInfo({
  package: 'dsh-opendesign-go',
  methods: {
    'openDesignGoLogin/syncRuntime': {...method(),result:{mode:'strict' as const,typeSymbol:'dsh-opendesign-go#RuntimeSyncAccepted',create:()=>z.boolean()}},
    'openDesignGoLogin/startLogin': method(),
    'openDesignGoLogin/loginStatus': method(),
    'openDesignGoLogin/cancelLogin': method(),
    'openDesignGoLogin/logout': method(),
  },
}, z)
export default BROWSER_REMOTE
