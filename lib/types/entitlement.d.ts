import type { OpenDesignConfig } from './config-contract.ts';
import type { PlanTier } from './plans.ts';
/** An operator-confirmed console model list, not a server-issued entitlement. */
export interface ConfirmedModels {
    readonly scope: string;
    readonly ids: readonly string[];
    readonly confirmedAt: string;
    readonly tier?: PlanTier;
}
/** Bind the confirmation to the selected credential reference, endpoint and explicit workspace. */
export declare function entitlementScope(config: OpenDesignConfig): string | undefined;
export declare function makePlanConfirmation(config: OpenDesignConfig, tier: PlanTier, now?: Date): ConfirmedModels;
/** An empty field is deliberately unfiltered. A nonempty malformed/stale field fails closed. */
export declare function strictEntitlements(config: Pick<OpenDesignConfig, 'verifiedModelsJson'> & Partial<Pick<OpenDesignConfig, 'apiKeyEnv'>>): boolean;
export declare function confirmedModels(config: OpenDesignConfig): ConfirmedModels | undefined;
/** IDs entered from the console, one per line or a JSON array. No guessing or normalization of model IDs. */
export declare function parseConfirmedIds(raw: string): string[] | undefined;
export declare function makeConfirmation(config: OpenDesignConfig, ids: readonly string[], now?: Date): ConfirmedModels | undefined;
/** Strict mode requires both the confirmed workspace list and a successful current directory. */
export declare function permitsModel(config: OpenDesignConfig, id: string): boolean;
