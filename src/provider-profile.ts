/** Translate subscription facts into the host's ordinary custom-provider profile.
 * No transport, streaming, retry, token accounting or protocol implementation.
 */
import { catalogForConfig, catalogRowsOf } from './catalog.ts'
import { browserAccount, deviceWorkspaceHeader } from './browser-account.ts'
import { permitsModel } from './entitlement.ts'
import { MODEL_DEFAULTS, officialEffortsOf, parseEnabledModels, parseModelParams, protocolForModel } from './model-params.ts'
import { DISPLAY_NAME } from './config-contract.ts'
import type { OpenDesignConfig, ProtocolId } from './config-contract.ts'

export interface NativeModelProfile {
  id: string
  name: string
  contextWindow?: number
  maxTokens?: number
  input?: ('text' | 'image')[]
  reasoningEfforts?: false | Record<string, string | null>
}
export interface NativeProviderProfile {
  displayName: string
  apiKeyEnv: string
  baseURL: string
  api: string
  models: NativeModelProfile[]
  headers?: Record<string, string>
  compat?: { maxTokensField: 'max_tokens' }
}
const PROTOCOL: Record<ProtocolId, string> = {
  chat: 'openai-completions', responses: 'openai-responses', anthropic: 'anthropic-messages',
}

/** Same population for UI and native profile; never count image-generation rows. */
export function eligibleNativeModels(config: OpenDesignConfig | undefined) {
  const catalog=catalogForConfig(config)
  if(config===undefined||catalog?.source!=='gateway'||catalog.accountRef!==config.apiKeyEnv)return []
  return catalogRowsOf(catalog).filter(row=>!row.imageGeneration&&permitsModel(config,row.id))
}
export function selectedNativeModels(config: OpenDesignConfig | undefined) {
  const enabled=config?.enabledModels??parseEnabledModels(config?.enabledModelsJson)
  return eligibleNativeModels(config).filter(row=>!enabled.length||enabled.includes(row.id))
}

/** A registry profile belongs to exactly the selected account and one wire protocol.
 * An absent live catalog never creates an inferred or seed model route.
 */
export function nativeProfileOf(config: OpenDesignConfig, ref: string, binding?: string): NativeProviderProfile | undefined {
  const catalog = catalogForConfig(config)
  if (!config.enabled || catalog?.source !== 'gateway' || catalog.accountRef !== config.apiKeyEnv) return undefined
  if (browserAccount(config) && (binding === undefined || catalog.coverage?.binding !== binding)) return undefined
  const overrides = config.modelParams ?? parseModelParams(config.modelParamsJson)
  const rows = selectedNativeModels(config)
  if (!rows.length) return undefined
  const protocols = new Set(rows.map(row => protocolForModel(config.protocol,overrides[row.id],row.metadata)))
  if (protocols.size !== 1) throw new Error('当前模型使用不同的协议；DSH 原生厂商仅支持同一显式协议，请统一协议后同步')
  const protocol = [...protocols][0]!
  const models: NativeModelProfile[] = rows.map(row => {
    const known = Object.hasOwn(MODEL_DEFAULTS,row.id) ? MODEL_DEFAULTS[row.id] : undefined
    const override = overrides[row.id]
    const contextWindow = override?.contextWindow ?? row.metadata?.contextWindow ?? known?.contextWindow
    const maxTokens = override?.maxTokens ?? row.metadata?.maxTokens ?? known?.maxTokens
    const input = row.metadata?.inputModalities ?? known?.inputModalities
    const efforts = (officialEffortsOf(row.id) ?? row.metadata?.reasoningEfforts)?.filter(level=>level!=='ultra')
    const reasoningEfforts = efforts === undefined ? undefined : efforts.some(level => level !== 'none')
      ? Object.fromEntries(efforts.map(level => level === 'none' ? ['off',protocol==='anthropic'?null:'none'] : [level,level]))
      : false as const
    return {
      id: row.id, name: row.name,
      ...(contextWindow === undefined ? {} : {contextWindow}),
      ...(maxTokens === undefined ? {} : {maxTokens}),
      ...(input === undefined ? {} : {input: [...input]}),
      ...(reasoningEfforts === undefined ? {} : {reasoningEfforts}),
    }
  })
  const headers = deviceWorkspaceHeader(config)
  return {displayName:DISPLAY_NAME,apiKeyEnv:ref,baseURL:config.baseURL,api:PROTOCOL[protocol],models,
    ...(Object.keys(headers).length ? {headers} : {}),
    ...(protocol==='chat'?{compat:{maxTokensField:'max_tokens'}}:{})}
}
