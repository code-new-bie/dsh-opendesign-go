import type { Context } from '@deepseek-ai/cordis'
import type { CredentialProvider } from '@deepseek-ai/dsh-credentials'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { BrowserLoginManager } from './browser-grant.ts'
import type { OpenDesignConfig } from './config-contract.ts'
import type { BrowserPublicStatus } from './browser-login-contract.ts'
import { browserStatusSchema } from './browser-login-contract.ts'

declare module '@deepseek-ai/cordis' {
  interface Context { openDesignGoLogin: BrowserLoginService }
}

export class BrowserLoginService extends TypertRemoteService {
  private readonly manager: BrowserLoginManager
  constructor(ctx: Context, store: CredentialProvider, config: () => OpenDesignConfig, private readonly pulse:()=>void=()=>{}) {
    super(ctx, 'openDesignGoLogin')
    this.manager = new BrowserLoginManager(store, config)
    ctx.effect(() => () => this.manager.dispose())
  }
  @Remote('syncRuntime')
  syncRuntime(): boolean { this.pulse(); return true }
  @Remote('startLogin')
  async startLogin(): Promise<BrowserPublicStatus> { return browserStatusSchema.parse(await this.manager.start()) }
  @Remote('loginStatus')
  async loginStatus(): Promise<BrowserPublicStatus> { return browserStatusSchema.parse(await this.manager.status()) }
  @Remote('cancelLogin')
  async cancelLogin(): Promise<BrowserPublicStatus> { return browserStatusSchema.parse(await this.manager.cancel()) }
  @Remote('logout')
  async logout(): Promise<BrowserPublicStatus> { return browserStatusSchema.parse(await this.manager.logout()) }
}
