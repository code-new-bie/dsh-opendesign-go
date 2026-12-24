import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol';
import type { BrowserPublicStatus } from './browser-login-contract.ts';
export type BrowserLoginRemote = {
    syncRuntime(): Promise<RemoteResult<boolean>>;
    startLogin(): Promise<RemoteResult<BrowserPublicStatus>>;
    loginStatus(): Promise<RemoteResult<BrowserPublicStatus>>;
    cancelLogin(): Promise<RemoteResult<BrowserPublicStatus>>;
    logout(): Promise<RemoteResult<BrowserPublicStatus>>;
};
declare module '@deepseek-ai/dsh-typert-protocol' {
    interface TypertRemoteNamespaceMap {
        openDesignGoLogin: BrowserLoginRemote;
    }
}
export declare const BROWSER_REMOTE: import("@deepseek-ai/dsh-typert-protocol").TypertRemoteInfo<Readonly<Record<string, import("@deepseek-ai/dsh-typert-protocol").TypertRemoteMethod<object, unknown, "unary", never, unknown> | import("@deepseek-ai/dsh-typert-protocol").TypertRemoteMethod<object, unknown, "stream", unknown, unknown>>>>;
export default BROWSER_REMOTE;
