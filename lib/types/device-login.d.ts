import { type DeviceTokens } from './device-auth.ts';
export type { DeviceTokens } from './device-auth.ts';
/** Host operations. No quota verification: the authorization server issues the identity. */
export interface LoginCallbacks {
    capture(expectedRevision: string): unknown | Promise<unknown>;
    /** Re-check signal under the Host's atomic store mutex before accepting the write.
     * Once accepted, resolve: success is the linearization point, even after cancellation. */
    commit(tokens: DeviceTokens, captured: unknown, signal: AbortSignal): Promise<unknown>;
}
export type LoginPhase = 'idle' | 'launching' | 'waiting' | 'verifying' | 'success' | 'cancelled' | 'error';
export interface LoginStatus {
    jobId: string | null;
    state: LoginPhase;
    startedAt?: string;
    finishedAt?: string;
    message?: string;
    errorCode?: string;
    activationUrl?: string;
    userCode?: string;
    expiresAt?: string;
}
export interface LoginStartRequest {
    expectedRevision: string;
}
export interface LoginJobRequest {
    jobId: string;
}
export interface LoginOptions {
    fetcher?: typeof fetch;
    now?: () => number;
    delay?: (ms: number, signal: AbortSignal) => Promise<void>;
    /** May shorten, but cannot extend, the local five-minute maximum. */
    timeoutMs?: number;
    /**
     * Called once whenever an approval job leaves `waiting` — success, cancel, expiry or
     * failure — including on a timer with nobody polling. Resource cleanup lives here
     * instead of in a status getter, whose side effect depends on someone reading it.
     */
    onSettled?: () => void;
}
export declare class LoginError extends Error {
    readonly code: 'opendesign/login-state' | 'opendesign/login-disposed' | 'opendesign/login-capture';
    constructor(code: 'opendesign/login-state' | 'opendesign/login-disposed' | 'opendesign/login-capture');
}
export declare class ConsoleLogin {
    private readonly callbacks;
    private readonly options;
    private job;
    private disposed;
    private readonly now;
    private readonly delay;
    private readonly fetcher;
    constructor(callbacks: LoginCallbacks, options?: LoginOptions);
    /** Explicit public allowlist. Codes are never available after waiting or expiry. */
    status(): LoginStatus;
    /** Host-only: the live approval link, so the Host can open it in a bounded window. */
    activationLink(): string | undefined;
    /** Synchronous/non-blocking and idempotent while capture/network/commit is pending. */
    start(request: LoginStartRequest): LoginStatus;
    cancel(request: LoginJobRequest): LoginStatus;
    dispose(): void;
    private alive;
    private stopTimer;
    private armExpiry;
    private clearCode;
    private expire;
    private requestCancellation;
    private finish;
    /** Report one terminal transition per job, exactly once. */
    private settle;
    private run;
    private commit;
}
