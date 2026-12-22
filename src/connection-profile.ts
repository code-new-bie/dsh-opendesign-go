import { DEFAULT_BASE_URL, DEFAULT_PROTOCOL, PROTOCOL_IDS } from './config-contract.ts'
import type { OpenDesignConfig, ProtocolId } from './config-contract.ts'

export const NATIVE_PROTOCOL:Readonly<Record<ProtocolId,string>>={chat:'openai-completions',responses:'openai-responses',anthropic:'anthropic-messages'}

export type ProtocolEndpoints = Partial<Record<ProtocolId, string>>

/** DSH Anthropic SDK appends /v1/messages; OpenAI SDK appends the method path. */
export function defaultConnectionBaseURL(protocol:ProtocolId):string {
  return protocol==='anthropic'?DEFAULT_BASE_URL.replace(/\/v1$/,''):DEFAULT_BASE_URL
}

/** Directory and entitlement queries keep their original base URL. */
export function endpointChoices(config: Pick<OpenDesignConfig, 'protocol' | 'baseURL' | 'protocolBaseURLsJson'> | undefined): ProtocolEndpoints {
  if (!config?.protocolBaseURLsJson) return { [config?.protocol ?? DEFAULT_PROTOCOL]: config?.baseURL && config.baseURL!==DEFAULT_BASE_URL ? config.baseURL : defaultConnectionBaseURL(config?.protocol??DEFAULT_PROTOCOL) }
  const parsed: unknown = JSON.parse(config.protocolBaseURLsJson)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('协议地址配置无效')
  return Object.fromEntries(PROTOCOL_IDS.flatMap(id => {
    const value = (parsed as Record<string, unknown>)[id]
    if (value === undefined) return []
    if (typeof value !== 'string') throw new Error('协议地址配置无效')
    return [[id, connectionBaseURL(value)]]
  }))
}

export function connectionBaseURL(raw: string): string {
  let url: URL
  try { url = new URL(raw.trim()) } catch { throw new Error('请输入完整的 HTTP(S) Base URL') }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
    throw new Error('Base URL 必须为 HTTP(S) 地址，且不能包含凭据、查询参数或片段')
  const base = url.toString().replace(/\/+$/, '')
  if (/\/(chat\/completions|responses|messages)$/i.test(base)) throw new Error('请填写 Base URL，而不是完整请求端点')
  return base
}

export function connectionFor(config: Pick<OpenDesignConfig, 'protocol' | 'baseURL' | 'protocolBaseURLsJson'>, protocol = config.protocol): string {
  return connectionBaseURL(endpointChoices(config)[protocol] ?? defaultConnectionBaseURL(protocol))
}

/** Device authorization is bound to the official gateway origin. */
export function assertConnectionOrigin(base:string,browser:boolean):void {
  if(browser&&new URL(base).origin!==new URL(DEFAULT_BASE_URL).origin)throw new Error('浏览器授权仅支持 OpenDesign 官方域名；其他域名请使用手动 API Key')
}
