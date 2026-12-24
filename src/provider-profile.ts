/** Translate subscription facts into the host's ordinary custom-provider profile.
 * No transport, streaming, retry, token accounting or protocol implementation.
 */
import { catalogForConfig, catalogRowsOf } from './catalog.ts'
import { browserAccount, deviceWorkspaceHeader } from './browser-account.ts'
import { coverageOf } from './model-coverage.ts'
import type { CoverageSnapshot } from './model-coverage.ts'
import type { CatalogSnapshot } from './catalog.ts'
import { permitsModel } from './entitlement.ts'
import { MODEL_DEFAULTS, officialEffortsOf, parseEnabledModels, parseModelParams, protocolForModel } from './model-params.ts'
import { connectionFor, NATIVE_PROTOCOL, assertConnectionOrigin } from './connection-profile.ts'
import { DISPLAY_NAME } from './config-contract.ts'
import type { OpenDesignConfig } from './config-contract.ts'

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
  connectionManaged?: true
  compat?: { maxTokensField: 'max_tokens' }
}
/** Only current, successfully discovered text models can enter a native provider. */
export function nativeDirectoryModels(config: OpenDesignConfig | undefined) {
  const catalog=catalogForConfig(config)
  if(config===undefined||catalog?.source!=='gateway'||catalog.accountRef!==config.apiKeyEnv)return []
  if(browserAccount(config)&&(!catalog.coverage?.binding||catalog.coverage.status==='invalid'))return []
  return catalogRowsOf(catalog).filter(row=>!row.imageGeneration)
}

/** Manual opt-ins are scoped to the account directory and browser grant, not to model IDs globally. */
function manualScope(config: OpenDesignConfig | undefined): string | undefined {
  if(!config||!nativeDirectoryModels(config).length)return undefined
  const catalog=catalogForConfig(config)!
  return JSON.stringify([catalog.scope,browserAccount(config)?catalog.coverage?.binding:null])
}

function manualSelections(config: OpenDesignConfig | undefined): Record<string,string[]> {
  try {
    const value:unknown=JSON.parse(config?.manualEnabledModelsJson??'{}')
    if(!value||typeof value!=='object'||Array.isArray(value))return {}
    return Object.fromEntries(Object.entries(value).filter(([,ids])=>Array.isArray(ids)&&ids.every(id=>typeof id==='string')))
  } catch {return {}}
}

export function manualModelIds(config: OpenDesignConfig | undefined): string[] {
  const scope=manualScope(config)
  return scope===undefined?[]:manualSelections(config)[scope]??[]
}

/** Keep prior defaults on inconclusive billing results, not on confirmed non-coverage or identity invalidation. */
export function retainedDefaultIds(previous:CatalogSnapshot|undefined, coverage:CoverageSnapshot, ids:readonly string[]):string[] {
  if(previous?.coverage?.binding!==coverage.binding||previous.coverage.status==='invalid'||coverage.status==='invalid')return []
  return ids.filter(id=>previous.ids.includes(id)&&coverageOf(coverage,id)==='unknown'&&
    (previous.coverage!.models[id]==='included'||previous.retainedIds?.includes(id)))
}

function defaultNativeModels(config:OpenDesignConfig) {
  const catalog=catalogForConfig(config)
  return nativeDirectoryModels(config).filter(row=>permitsModel(config,row.id)||
    (browserAccount(config)&&coverageOf(catalog?.coverage,row.id)==='unknown'&&
      (catalog?.retainedIds?.includes(row.id)||catalog?.coverage?.models[row.id]==='included')))
}

export function eligibleNativeModels(config: OpenDesignConfig | undefined) {
  if(!config)return []
  const manual=new Set(manualModelIds(config))
  const defaults=new Set(defaultNativeModels(config).map(row=>row.id))
  return nativeDirectoryModels(config).filter(row=>defaults.has(row.id)||manual.has(row.id))
}

export function selectedNativeModels(config: OpenDesignConfig | undefined) {
  const enabled=config?.enabledModels??parseEnabledModels(config?.enabledModelsJson)
  const manual=new Set(manualModelIds(config))
  return eligibleNativeModels(config).filter(row=>manual.has(row.id)||!enabled.length||enabled.includes(row.id))
}

/** A manual opt-in never modifies the official entitlement result or enables other models. */
export function toggleNativeModel(config: OpenDesignConfig, id: string): {enabledModelsJson:string;manualEnabledModelsJson:string;on:boolean}|undefined {
  const directory=nativeDirectoryModels(config)
  if(!directory.some(row=>row.id===id))return undefined
  const scope=manualScope(config)
  if(scope===undefined)return undefined
  const saved=manualSelections(config)
  const manual=new Set(saved[scope]??[])
  const stored=config.enabledModels??parseEnabledModels(config.enabledModelsJson)
  const automatic=defaultNativeModels(config)
  const defaultOn=automatic.some(row=>row.id===id)
  const selected=new Set(stored.length?stored:automatic.map(row=>row.id))
  const on=!selectedNativeModels(config).some(row=>row.id===id)
  if(on){
    if(defaultOn)selected.add(id)
    else manual.add(id)
  }else{
    selected.delete(id)
    manual.delete(id)
  }
  // Empty enabledModelsJson means all covered models, not none. Preserve an explicit
  // nonempty selection when the last automatic model is disabled but manual models remain.
  const ids=directory.filter(row=>selected.has(row.id)||manual.has(row.id)).map(row=>row.id)
  // A non-covered opt-in does not turn the automatic covered-model default into a fixed list.
  const keepDefault=!stored.length&&!defaultOn
  const next={...saved,[scope]:[...manual]}
  if(!manual.size)delete next[scope]
  const result={enabledModelsJson:keepDefault?'':JSON.stringify(ids),manualEnabledModelsJson:JSON.stringify(next),on}
  if(!selectedNativeModels({...config,...result,enabledModels:keepDefault?[]:ids}).length)return undefined
  return result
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
  const managed = Boolean(config.protocolBaseURLsJson)
  const protocols = new Set(rows.map(row => managed ? config.protocol : protocolForModel(config.protocol,overrides[row.id],row.metadata)))
  if (protocols.size !== 1) throw new Error('当前模型使用不同的协议；DSH 原生厂商仅支持同一显式协议，请统一协议后同步')
  const protocol = [...protocols][0]!
  const models: NativeModelProfile[] = rows.map(row => {
    const known = Object.hasOwn(MODEL_DEFAULTS,row.id) ? MODEL_DEFAULTS[row.id] : undefined
    const override = overrides[row.id]
    const contextWindow = override?.contextWindow ?? row.metadata?.contextWindow ?? known?.contextWindow
    const maxTokens = override?.maxTokens ?? row.metadata?.maxTokens ?? known?.maxTokens
    const input = row.metadata?.inputModalities ?? known?.inputModalities ?? (row.id==='kimi-k3.2-flash'?['text'] as const:undefined)
    const efforts = ((row.id==='kimi-k3.2-flash'?row.metadata?.reasoningEfforts:undefined) ?? officialEffortsOf(row.id) ?? row.metadata?.reasoningEfforts)?.filter(level=>level!=='ultra')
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
  const baseURL=managed?connectionFor(config,protocol):config.baseURL
  if(managed)assertConnectionOrigin(baseURL,browserAccount(config))
  const headers = deviceWorkspaceHeader(config)
  return {displayName:DISPLAY_NAME,apiKeyEnv:ref,baseURL,api:NATIVE_PROTOCOL[protocol],models,
    ...(managed?{connectionManaged:true as const}:{}),
    ...(Object.keys(headers).length ? {headers} : {}),
    ...(protocol==='chat'?{compat:{maxTokensField:'max_tokens'}}:{})}
}
