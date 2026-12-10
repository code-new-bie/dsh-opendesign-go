import type { CredentialRecord, CredentialProvider } from '@deepseek-ai/dsh-credentials';
import type { OpenDesignConfig } from './config-contract.ts';
import type { DeviceTokens } from './device-auth.ts';
import type { LoginStatus } from './device-login.ts';
export declare const BROWSER_GRANT_KEY: import("@deepseek-ai/dsh-credentials").CredentialKey;
export interface BrowserGrant extends DeviceTokens {
    readonly workspaceId: string;
    readonly memberId: string;
    readonly binding: string;
}
export interface BrowserLoginStatus extends LoginStatus {
    readonly workspaceId?: string;
    readonly configured: boolean;
}
export declare function parseBrowserGrant(value: CredentialRecord | undefined): BrowserGrant | undefined;
/** Grant-bound native credential reference; never contains the secret itself. */
export declare function runtimeCredentialRef(grant: Pick<BrowserGrant, 'binding'>): import("@deepseek-ai/dsh-credentials").CredentialRef;
export declare function readBrowserGrant(store: CredentialProvider | undefined): Promise<BrowserGrant | undefined>;
/** Never return a grant for a different endpoint or workspace, even after config changes. */
export declare function grantMatches(config: OpenDesignConfig, grant: BrowserGrant | undefined): grant is BrowserGrant;
export declare function browserGrantFor(store: CredentialProvider | undefined, config: OpenDesignConfig): Promise<BrowserGrant | undefined>;
/** Only network, rate-limit and server errors can preserve previously verified coverage. */
export declare class WorkspaceVerificationError extends Error {
    readonly kind: 'transient' | 'invalid';
    constructor(kind: 'transient' | 'invalid');
}
export declare function transientHttp(status: number): boolean;
/** Verify the control identity with the actual official workspace endpoint. */
export declare function verifyDeviceWorkspace(tokens: DeviceTokens, signal: AbortSignal, fetcher?: typeof fetch): Promise<BrowserGrant>;
/** Only the credential provider receives the private pair. Settings and RPC see public status. */
export declare class BrowserLoginManager {
    private readonly store;
    private readonly config;
    private readonly login;
    constructor(store: CredentialProvider, config: () => OpenDesignConfig);
    status(): Promise<BrowserLoginStatus>;
    start(): Promise<BrowserLoginStatus>;
    cancel(): Promise<BrowserLoginStatus>;
    logout(): Promise<BrowserLoginStatus>;
    dispose(): void;
}
