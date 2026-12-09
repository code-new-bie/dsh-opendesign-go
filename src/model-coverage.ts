/** Browser-safe, credential-free snapshot of account-specific billing preflight. */
export type ModelCoverage = 'included' | 'not-included' | 'unknown'
export interface CoverageSnapshot {
  readonly checkedAt: string
  readonly binding: string
  readonly tier?: string
  readonly models: Readonly<Record<string, ModelCoverage>>
}
export const COVERAGE_MAX_AGE_MS = 600_000
export function parseCoverage(value: unknown, ids: readonly string[]): CoverageSnapshot | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const v = value as Record<string, unknown>
  if (typeof v.checkedAt !== 'string' || !Number.isFinite(Date.parse(v.checkedAt)) ||
    typeof v.binding !== 'string' || !/^[a-zA-Z0-9-]{1,128}$/u.test(v.binding) ||
    !v.models || typeof v.models !== 'object' || Array.isArray(v.models)) return undefined
  const models: Record<string, ModelCoverage> = Object.create(null)
  const raw = v.models as Record<string, unknown>
  for (const id of ids) {
    const state = Object.hasOwn(raw, id) ? raw[id] : undefined
    models[id] = state === 'included' || state === 'not-included' ? state : 'unknown'
  }
  const tier = typeof v.tier === 'string' && ['go','plus','pro','max'].includes(v.tier) ? v.tier : undefined
  return { checkedAt: v.checkedAt, binding: v.binding, models, ...(tier === undefined ? {} : { tier }) }
}
export function coverageFresh(value: CoverageSnapshot | undefined, now = Date.now()): value is CoverageSnapshot {
  if (value === undefined) return false
  const age = now - Date.parse(value.checkedAt)
  return Number.isFinite(age) && age >= 0 && age < COVERAGE_MAX_AGE_MS
}
export function coverageOf(value: CoverageSnapshot | undefined, id: string, now = Date.now()): ModelCoverage {
  return coverageFresh(value, now) && Object.hasOwn(value.models,id) ? value.models[id] ?? 'unknown' : 'unknown'
}
