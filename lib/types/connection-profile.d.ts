import type { OpenDesignConfig, ProtocolId } from './config-contract.ts';
export declare const NATIVE_PROTOCOL: Readonly<Record<ProtocolId, string>>;
export type ProtocolEndpoints = Partial<Record<ProtocolId, string>>;
/** DSH Anthropic SDK appends /v1/messages; OpenAI SDK appends the method path. */
export declare function defaultConnectionBaseURL(protocol: ProtocolId): string;
/** Directory and entitlement queries keep their original base URL. */
export declare function endpointChoices(config: Pick<OpenDesignConfig, 'protocol' | 'baseURL' | 'protocolBaseURLsJson'> | undefined): ProtocolEndpoints;
export declare function connectionBaseURL(raw: string): string;
export declare function connectionFor(config: Pick<OpenDesignConfig, 'protocol' | 'baseURL' | 'protocolBaseURLsJson'>, protocol?: ProtocolId): string;
/** Device authorization is bound to the official gateway origin. */
export declare function assertConnectionOrigin(base: string, browser: boolean): void;
