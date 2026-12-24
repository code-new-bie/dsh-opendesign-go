import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type { BrowserLoginCaller } from '../browser-login-contract.ts';
export declare const BROWSER_RPC_SERVICE = "remote.openDesignGoLogin";
export declare const BROWSER_READY_TIMEOUT_MS = 4000;
export declare const BROWSER_RPC_TIMEOUT_MS = 25000;
/** The root remote only mounts descriptors. Invoke through the namespace scope. */
export declare function createBrowserLoginCaller(ctx: ClientContext): BrowserLoginCaller & {
    syncRuntime: () => Promise<boolean>;
};
