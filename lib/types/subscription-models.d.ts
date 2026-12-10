/**
 * Published plan catalog, checked 2026-12-09.
 * https://open-design.ai/zh/pricing/
 * https://open-design.ai/zh/model-credits/
 * This is a dated policy reference, not an account entitlement API.
 * Only explicit names mapped to observed or previously established exact IDs
 * are included. Unknown aliases and promotions are not inferred.
 */
import type { PlanTier } from './plans.ts';
export declare const PLAN_CATALOG_DATE = "2026-12-09";
export declare const PLAN_CATALOG_URL = "https://open-design.ai/zh/pricing/";
export declare function isPublishedTier(value: unknown): value is PlanTier;
export declare function publishedModelsOf(tier: PlanTier): readonly string[];
export declare function subscriptionModelOf(id: string): {
    kind: 'coding';
    multiplier: number;
} | {
    kind: 'flagship' | 'media';
    minimumTier: 'plus' | 'pro';
} | {
    kind: 'unconfirmed';
};
/** Hypothetical normal-rate Coding Plan usage, never the account's actual deduction. */
export declare function estimateCodingDebit(model: string, rawUsd: number): number | undefined;
