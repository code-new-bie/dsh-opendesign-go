/** Browser-safe, credential-free snapshot of account-specific billing preflight. */
export type ModelCoverage = 'included' | 'not-included' | 'unknown'
export type CoverageStatus = 'complete' | 'partial' | 'invalid'
export interface CoverageSnapshot {
  /** Latest attempt, not the age of every model's authorization. */
  readonly checkedAt: string
  readonly binding: string
  readonly tier?: string
  readonly models: Readonly<Record<string, ModelCoverage>>
  readonly verifiedAt?: Readonly<Record<string, string>>
  readonly retryIds?: readonly string[]
  readonly status?: CoverageStatus
  readonly error?: string
  readonly failures?: Readonly<Record<string,string>>
}
export const COVERAGE_REFRESH_MS = 30 * 60_000
export const COVERAGE_MAX_AGE_MS = 24 * 60 * 60_000
export const COVERAGE_BACKOFF_MS = [30_000, 120_000, 300_000] as const
const validTime = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v))
const ageValid = (v: unknown, limit: number, now: number): v is string => validTime(v) && now - Date.parse(v) >= 0 && now - Date.parse(v) < limit
const record = (v: unknown): v is Record<string,unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
export function parseCoverage(value: unknown, ids: readonly string[]): CoverageSnapshot | undefined {
  if (!record(value)) return undefined
  const v = value
  if (!validTime(v.checkedAt) || typeof v.binding !== 'string' || !/^[a-zA-Z0-9-]{1,128}$/u.test(v.binding) || !record(v.models)) return undefined
  const models: Record<string, ModelCoverage> = Object.create(null)
  const verifiedAt: Record<string,string> = Object.create(null)
  for (const id of ids) {
    const state = Object.hasOwn(v.models,id) ? v.models[id] : undefined
    models[id] = state === 'included' || state === 'not-included' ? state : 'unknown'
    if (models[id] === 'unknown') continue
    // Legacy snapshots retain their original verification time, never the new attempt time.
    const time = record(v.verifiedAt) ? (Object.hasOwn(v.verifiedAt,id) ? v.verifiedAt[id] : undefined) : v.checkedAt
    if (validTime(time) && Date.parse(time) <= Date.parse(v.checkedAt)) verifiedAt[id] = time
    else models[id] = 'unknown'
  }
  const tier = typeof v.tier === 'string' && ['go','plus','pro','max'].includes(v.tier) ? v.tier : undefined
  const status = v.status === 'complete' || v.status === 'partial' || v.status === 'invalid' ? v.status : undefined
  const retryIds = Array.isArray(v.retryIds) ? ids.filter(id => (v.retryIds as unknown[]).includes(id)) : undefined
  const failures = record(v.failures) ? Object.fromEntries(ids.flatMap(id => { const reason = (v.failures as Record<string,unknown>)[id]; return typeof reason === 'string' && /^[a-z0-9-]{1,40}$/u.test(reason) ? [[id,reason]] : [] })) : undefined
  return { checkedAt: v.checkedAt, binding: v.binding, models, verifiedAt, ...(tier === undefined ? {} : { tier }), ...(status === undefined ? {} : {status}), ...(retryIds === undefined ? {} : {retryIds}), ...(typeof v.error === 'string' ? {error:v.error.slice(0,300)} : {}), ...(failures === undefined ? {} : {failures}) }
}
export function coverageTime(value: CoverageSnapshot | undefined, id: string): string | undefined {
  if (!value || value.status === 'invalid' || !Object.hasOwn(value.models,id) || value.models[id] === 'unknown') return undefined
  return value.verifiedAt === undefined ? value.checkedAt : Object.hasOwn(value.verifiedAt,id) ? value.verifiedAt[id] : undefined
}
export function coverageFresh(value: CoverageSnapshot | undefined, now = Date.now()): value is CoverageSnapshot {
  return value !== undefined && value.status !== 'invalid' && Object.keys(value.models).some(id => ageValid(coverageTime(value,id),COVERAGE_MAX_AGE_MS,now))
}
export function coverageOf(value: CoverageSnapshot | undefined, id: string, now = Date.now()): ModelCoverage {
  return value && ageValid(coverageTime(value,id),COVERAGE_MAX_AGE_MS,now) ? value.models[id] ?? 'unknown' : 'unknown'
}
export function coverageDueIds(value: CoverageSnapshot | undefined, ids: readonly string[], binding: string, force = false, now = Date.now()): string[] {
  const same = value?.binding === binding && value.status !== 'invalid'
  const due = ids.filter(id => force || !same || value?.retryIds?.includes(id) || !ageValid(coverageTime(value,id),COVERAGE_REFRESH_MS,now))
  // Clear the backlog before revisiting already-known models. Without this,
  // a deadline can repeatedly starve models near the end of the directory.
  return !same ? due : [...due.filter(id => coverageOf(value,id,now)==='unknown'), ...due.filter(id => coverageOf(value,id,now)!=='unknown')]
}
/** Failed attempts never extend the last successful per-model verification time. */
export function reuseCoverage(previous: CoverageSnapshot | undefined, ids: readonly string[], binding: string, now = Date.now()): {models: Record<string,ModelCoverage>; verifiedAt: Record<string,string>; tier?: string} {
  const models: Record<string,ModelCoverage> = Object.create(null)
  const verifiedAt: Record<string,string> = Object.create(null)
  for (const id of ids) {
    const state = previous?.binding === binding ? coverageOf(previous,id,now) : 'unknown'
    models[id] = state
    const time = coverageTime(previous,id)
    if (state !== 'unknown' && time !== undefined) verifiedAt[id] = time
  }
  const tier = Object.keys(verifiedAt).length && previous?.binding === binding ? previous.tier : undefined
  return {models,verifiedAt,...(tier === undefined ? {} : {tier})}
}
/** Schema incompatibility should use the regular interval, not rapid retries. */
export function schemaOnlyFailures(snapshot:CoverageSnapshot|undefined):boolean {
  const pending=snapshot?.retryIds??[]
  return pending.length>0 && pending.every(id=>snapshot?.failures?.[id]?.startsWith('schema-')||snapshot?.failures?.[id]==='incompatible-response')
}
export function retryDelay(attempt: number): number {
  return COVERAGE_BACKOFF_MS[attempt] ?? COVERAGE_REFRESH_MS
}
