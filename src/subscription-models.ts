/**
 * Published plan catalog, with Kimi K3.2 Flash checked 2026-12-24.
 * https://open-design.ai/zh/pricing/
 * https://open-design.ai/zh/model-credits/
 * This is a dated policy reference, not an account entitlement API.
 * Only explicit names mapped to observed or previously established exact IDs
 * are included. Unknown aliases and promotions are not inferred.
 */
import type { PlanTier } from './plans.ts'

export const PLAN_CATALOG_DATE = '2026-12-24'
export const PLAN_CATALOG_URL = 'https://open-design.ai/zh/pricing/'
/** Official normal Coding Plan debit rules; promotions are not baked in. */
export const MODEL_CREDITS_URL = 'https://open-design.ai/zh/model-credits/'
const CODING_MULTIPLIERS: Readonly<Record<string, number>> = Object.freeze({
  'deepseek-v4.1-flash-eco': 0.27,
  'deepseek-v4.1-flash': 0.5,
  'deepseek-v4.1-flash-1214': 0.5,
  'deepseek-v4-flash': 1,
  'deepseek-v4-flash-vision-exp': 1,
  'deepseek-v4-pro': 1,
  'glm-5.3-flash': 1,
  'kimi-k2.7-code': 1,
  'kimi-k3.2-flash': 0.75,
  'minimax-m3.1-flash': 1,
  'minimax-m4': 1,
  'hy4-preview': 1,
  'hy4-flash': 1,
  'mimo-v2.6-flash': 4,
  'mimo-v2.6-pro': 4,
  'claude-haiku-5.5': 4,
  'gpt-6-luna': 4,
})
const PLUS_FLAGSHIPS = [
  'gpt-6-sol', 'gpt-6.1-terra', 'kimi-k3.1-pro', 'muse-spark-1.3',
  'gemini-4-neon', 'gemini-4-hydrogen', 'gemini-4-argon', 'kimi-k3',
  'grok-4.7', 'gemini-3.8-flash', 'claude-sonnet-5.5', 'muse-wonder',
  'glm-5.3-flashx', 'gpt-6.2-sol', 'gemini-4-carbon',
] as const
// Exact IDs seen in the directory and explicitly named in the pricing rules.
// Ambiguous Muse Ember variants and unlisted older aliases remain unconfirmed.
const PRO_ONLY = ['gpt-6.2-astra'] as const
const IMAGE_MODELS = ['seedream-5.0', 'seedream-5.5', 'nano-banana-2', 'nano-banana-3', 'gpt-image-2', 'gpt-image-2.6-flare', 'gpt-image-2.6-sunburst'] as const

export function isPublishedTier(value: unknown): value is PlanTier {
  return value === 'go' || value === 'plus' || value === 'pro' || value === 'max'
}
export function publishedModelsOf(tier: PlanTier): readonly string[] {
  const coding = Object.keys(CODING_MULTIPLIERS)
  if (tier === 'go') return coding
  return [...coding, ...PLUS_FLAGSHIPS, ...IMAGE_MODELS, ...(tier === 'plus' ? [] : PRO_ONLY)]
}
export function subscriptionModelOf(id: string): { kind: 'coding'; multiplier: number } | { kind: 'flagship' | 'media'; minimumTier: 'plus' | 'pro' } | { kind: 'unconfirmed' } {
  if (Object.hasOwn(CODING_MULTIPLIERS, id)) {
    const multiplier = CODING_MULTIPLIERS[id]
    if (multiplier !== undefined) return { kind: 'coding', multiplier }
  }
  if ((PLUS_FLAGSHIPS as readonly string[]).includes(id)) return { kind: 'flagship', minimumTier: 'plus' }
  if ((PRO_ONLY as readonly string[]).includes(id)) return { kind: 'flagship', minimumTier: 'pro' }
  if ((IMAGE_MODELS as readonly string[]).includes(id)) return { kind: 'media', minimumTier: 'plus' }
  return { kind: 'unconfirmed' }
}

/** Hypothetical normal-rate Coding Plan usage, never the account's actual deduction. */
export function estimateCodingDebit(model: string, rawUsd: number): number | undefined {
  const rule = subscriptionModelOf(model)
  return rule.kind === 'coding' && Number.isFinite(rawUsd) && rawUsd >= 0 ? rawUsd * rule.multiplier : undefined
}
