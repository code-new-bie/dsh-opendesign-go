import type { OpenDesignConfig } from './config-contract.ts';
/** A reserved account reference backed by a private grant, not an env-var secret. */
export declare const BROWSER_LOGIN_REF = "OPENDESIGN_BROWSER_LOGIN";
export declare function officialBrowserGateway(baseURL: string): boolean;
export declare function workspaceFor(config: Pick<OpenDesignConfig, 'accounts' | 'workspaceId'>, ref: string): string;
export declare function browserAccount(config: Pick<OpenDesignConfig, 'apiKeyEnv'>): boolean;
export declare function deviceWorkspaceHeader(config: OpenDesignConfig): Record<string, string>;
