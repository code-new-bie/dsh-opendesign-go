/** Write the same provider configuration as DSH's native Models settings.
 * No private file edits, custom adapter, local proxy or shadow configuration.
 */
import { PROVIDER_ID } from './config-contract.ts'
import type { NativeProviderProfile } from './provider-profile.ts'

type Row = Record<string, unknown>
type Descriptor = { ns: string; revision: number; value?: unknown; user?: unknown; base?: unknown }
export interface NativeSettings {
  readonly writable?: boolean
  describe(): readonly Descriptor[]
  mutate(ns: string, ops: readonly ({op:'set';path:string[];value:unknown}|{op:'unset';path:string[]})[], revision:number): Promise<void>
}
export interface NativeDirectoryEntry { provider:string; settingsNs:string; settingsPath:readonly string[] }
function record(value: unknown): Row | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Row : undefined
}
const providerOf = (value:unknown): Row|undefined => record(record(record(value)?.providers)?.[PROVIDER_ID])
function canonical(value:unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  const row=record(value)
  return row === undefined ? value : Object.fromEntries(Object.keys(row).sort().map(k=>[k,canonical(row[k])]))
}
const equal = (a:unknown,b:unknown):boolean => JSON.stringify(canonical(a))===JSON.stringify(canonical(b))

/** Retain native tuning for models that remain authorized. Provider identity, endpoint,
 * runtime credential, workspace header and model membership are subscription-owned.
 * New models get the discovered defaults; existing user edits stay in the native row.
 */
export function mergeNativeProfile(previous:Row|undefined, profile:NativeProviderProfile): Row {
  const {connectionManaged, ...desired}=profile
  if (previous===undefined) return {...desired}
  const endpointChanged=previous.baseURL!==desired.baseURL
  const sameAccount=previous.apiKeyEnv===desired.apiKeyEnv && (!endpointChanged||connectionManaged===true)
    && record(previous.headers)?.['x-vela-workspace-id']===desired.headers?.['x-vela-workspace-id']
  if (!sameAccount) return {...desired}
  const changed=connectionManaged===true && (previous.api!==desired.api||endpointChanged)
  const rows=Array.isArray(previous.models)?previous.models.map(record).filter((r):r is Row=>r!==undefined):[]
  const ids=new Set(desired.models.map(m=>m.id))
  const modelOverrides=record(previous.modelOverrides)
  // Protocol-specific knobs cannot carry over to another wire format or endpoint.
  const preserve=(row:Row|undefined):Row=>{
    if(!row||!changed)return row??{}
    const {compat:_compat,reasoningEfforts:_efforts,headers:_headers,...rest}=row
    return rest
  }
  const headers=changed?{}:{...record(previous.headers)}
  delete headers['x-vela-workspace-id']
  Object.assign(headers,desired.headers)
  const result:Row={...preserve(previous),...desired,api:connectionManaged?desired.api:previous.api??desired.api,
    models:desired.models.map(model=>{
      const prior=rows.find(r=>r.id===model.id)
      return {...model,...preserve(prior),id:model.id,name:model.name}
    }),
    headers,
  }
  if(!changed){
    if(previous.api!==undefined&&previous.api!==desired.api){
      if(previous.compat===undefined) delete result.compat
      else result.compat=previous.compat
    }else if(previous.compat!==undefined) result.compat={...desired.compat,...record(previous.compat)}
  }
  if (modelOverrides!==undefined) result.modelOverrides=Object.fromEntries(Object.entries(modelOverrides).filter(([id])=>ids.has(id)).map(([id,value])=>[id,preserve(record(value))]))
  if (!Object.keys(headers).length) delete result.headers
  return result
}

/** Compare-and-set one reserved provider path, never the entire providers dictionary.
 * The host validates and hot-applies the change. The inherited layer is not ours.
 */
export async function syncNativeSettings(settings:NativeSettings, directory:readonly NativeDirectoryEntry[],
  desired:NativeProviderProfile|undefined, current:()=>boolean):Promise<string|undefined> {
  if (!current()) return
  if (settings.writable!==true) throw new Error('DSH 原生模型配置不可写')
  const rows=settings.describe()
  const namespaces=[...new Set(directory.filter(d=>d.settingsPath.length===2&&d.settingsPath[0]==='providers').map(d=>d.settingsNs))]
  const own=directory.find(d=>d.provider===PROVIDER_ID&&d.settingsPath.length===2&&d.settingsPath[0]==='providers')
  const ns=own?.settingsNs??(namespaces.includes('llm-pi-ai')?'llm-pi-ai':namespaces.length===1?namespaces[0]:undefined)
  const row=rows.find(r=>r.ns===ns)
  if (row===undefined) throw new Error('未找到 DSH 原生 llm-pi-ai 厂商配置')
  const inherited=providerOf(row.base)
  if (inherited!==undefined) throw new Error('原生厂商 ID 已在基础配置中定义，请先解除同名冲突')
  const existing=providerOf(row.user)??providerOf(row.value)
  const path=['providers',PROVIDER_ID]
  if (desired===undefined) {
    if (existing!==undefined&&current()) await settings.mutate(row.ns,[{op:'unset',path}],row.revision)
    return
  }
  const next=mergeNativeProfile(existing,desired)
  if (!current()) return
  if (!equal(existing,next)) await settings.mutate(row.ns,[{op:'set',path,value:next}],row.revision)
  if(!current()||!desired.connectionManaged)return
  const observed=settings.describe().find(r=>r.ns===row.ns)
  const configured=providerOf(observed?.user)??providerOf(observed?.value)
  if(configured?.api===desired.api&&configured?.baseURL===desired.baseURL)return JSON.stringify([desired.api,desired.baseURL])
}
