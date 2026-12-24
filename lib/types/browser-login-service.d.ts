import type { Context } from '@deepseek-ai/cordis';
import type { CredentialProvider } from '@deepseek-ai/dsh-credentials';
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import type { OpenDesignConfig } from './config-contract.ts';
import type { BrowserPublicStatus } from './browser-login-contract.ts';
declare module '@deepseek-ai/cordis' {
    interface Context {
        openDesignGoLogin: BrowserLoginService;
    }
}
export declare class BrowserLoginService extends TypertRemoteService {
    private readonly pulse;
    private readonly manager;
    constructor(ctx: Context, store: CredentialProvider, config: () => OpenDesignConfig, pulse?: () => void);
    syncRuntime(): boolean;
    startLogin(): Promise<BrowserPublicStatus>;
    loginStatus(): Promise<BrowserPublicStatus>;
    cancelLogin(): Promise<BrowserPublicStatus>;
    logout(): Promise<BrowserPublicStatus>;
}
