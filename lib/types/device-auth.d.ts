export interface DeviceTokens {
    controlKey: string;
    runtimeKey: string;
}
export declare const DEVICE_AUTH_ENDPOINT = "https://amr-api.open-design.ai/api/v1/cli/device-authorizations";
/** Must equal package.json `version`; test/device-auth.test.ts enforces the match. */
export { PLUGIN_VERSION as DEVICE_AUTH_PLUGIN_VERSION } from './config-contract.ts';
export declare const DEVICE_REQUEST_TIMEOUT_MS = 20000;
/** One bounded launch step of the temporary activation window. */
export declare const DEVICE_OPEN_TIMEOUT_MS = 30000;
export declare const DEVICE_RESPONSE_MAX_BYTES = 65536;
export declare const DEVICE_POLL_MIN_MS = 1000;
export declare const DEVICE_POLL_MAX_MS = 300000;
export declare class DeviceAuthError extends Error {
    readonly code: string;
    constructor(code: string);
}
/** Strict public-link allowlist: a legacy code or the public deviceId/userCode pair. */
export declare function validateActivationUrl(value: unknown, userCode?: string, deviceId?: string): string | null;
export interface DeviceAuthorization {
    deviceId: string;
    deviceSecret: string;
    userCode: string;
    activationUrl: string;
    pollMs: number;
    expiresAt: number;
}
export declare function parseDeviceAuthorization(value: unknown): DeviceAuthorization;
export type DevicePollResult = {
    state: 'pending';
} | {
    state: 'success';
    tokens: DeviceTokens;
};
export declare function parseDevicePoll(value: unknown): DevicePollResult;
/** Bound fetch *and body consumption*, even if an injected transport ignores abort. */
export declare function postDeviceJson(fetcher: typeof fetch, url: string, body: unknown, signal: AbortSignal, timeoutMs?: number): Promise<unknown>;
