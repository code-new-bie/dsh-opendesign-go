/**
 * Public Coding Plan reference, not an entitlement or billing API.
 * Sources (2026-12-09):
 * https://open-design.ai/help/billing/
 * https://open-design.ai/help/faq/
 * The FAQ and billing table disagree on certain models. Do not infer a paid
 * route, promotion, or account entitlement from these static reference values.
 */
const CODING_MULTIPLIERS: Readonly<Record<string, number>> = Object.freeze({
  'deepseek-v4.1-flash-eco': 0.27,
  'deepseek-v4.1-flash': 0.5,
  'deepseek-v4-flash': 1,
  'deepseek-v4-flash-vision-exp': 1,
  'deepseek-v4-pro': 1,
  'glm-5.3-flash': 1,
  'kimi-k2.7-code': 1,
  'minimax-m3.1-flash': 1,
  'hy4-preview': 1,
  'mimo-v2.6-flash': 4,
  'mimo-v2.6-pro': 4,
})
const CONFLICTING = new Set(['gpt-6-luna', 'claude-haiku-5.5', 'glm-5.3-flashx'])

export function subscriptionModelOf(id: string): { kind: 'coding'; multiplier: number } | { kind: 'unconfirmed' } {
  if (CONFLICTING.has(id) || !Object.hasOwn(CODING_MULTIPLIERS, id)) return { kind: 'unconfirmed' }
  const multiplier = CODING_MULTIPLIERS[id]
  return multiplier === undefined ? { kind: 'unconfirmed' } : { kind: 'coding', multiplier }
}

/** Hypothetical normal-rate Coding Plan usage, never the account's actual deduction. */
export function estimateCodingDebit(model: string, rawUsd: number): number | undefined {
  const rule = subscriptionModelOf(model)
  return rule.kind === 'coding' && Number.isFinite(rawUsd) && rawUsd >= 0 ? rawUsd * rule.multiplier : undefined
}
