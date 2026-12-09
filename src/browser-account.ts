import { DEFAULT_BASE_URL } from './config-contract.ts'
import type { OpenDesignConfig } from './config-contract.ts'

/** A reserved account reference backed by a private grant, not an env-var secret. */
export const BROWSER_LOGIN_REF = 'OPENDESIGN_BROWSER_LOGIN'

export function officialBrowserGateway(baseURL: string): boolean {
  return baseURL.replace(/\/+$/u, '') === DEFAULT_BASE_URL
}
export function workspaceFor(config: Pick<OpenDesignConfig, 'accounts' | 'workspaceId'>, ref: string): string {
  return config.accounts?.find(account => account.apiKeyEnv === ref)?.workspaceId ?? config.workspaceId ?? ''
}
export function browserAccount(config: Pick<OpenDesignConfig, 'apiKeyEnv'>): boolean {
  return config.apiKeyEnv === BROWSER_LOGIN_REF
}
export function deviceWorkspaceHeader(config: OpenDesignConfig): Record<string, string> {
  return browserAccount(config) && officialBrowserGateway(config.baseURL) && workspaceFor(config, BROWSER_LOGIN_REF)
    ? { 'x-vela-workspace-id': workspaceFor(config, BROWSER_LOGIN_REF) } : {}
}
