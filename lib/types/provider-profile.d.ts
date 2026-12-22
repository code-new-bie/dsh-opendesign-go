import type { CoverageSnapshot } from './model-coverage.ts';
import type { CatalogSnapshot } from './catalog.ts';
import type { OpenDesignConfig } from './config-contract.ts';
export interface NativeModelProfile {
    id: string;
    name: string;
    contextWindow?: number;
    maxTokens?: number;
    input?: ('text' | 'image')[];
    reasoningEfforts?: false | Record<string, string | null>;
}
export interface NativeProviderProfile {
    displayName: string;
    apiKeyEnv: string;
    baseURL: string;
    api: string;
    models: NativeModelProfile[];
    headers?: Record<string, string>;
    connectionManaged?: true;
    compat?: {
        maxTokensField: 'max_tokens';
    };
}
/** Only current, successfully discovered text models can enter a native provider. */
export declare function nativeDirectoryModels(config: OpenDesignConfig | undefined): import("./catalog.ts").CatalogModel[];
export declare function manualModelIds(config: OpenDesignConfig | undefined): string[];
/** Keep prior defaults on inconclusive billing results, not on confirmed non-coverage or identity invalidation. */
export declare function retainedDefaultIds(previous: CatalogSnapshot | undefined, coverage: CoverageSnapshot, ids: readonly string[]): string[];
export declare function eligibleNativeModels(config: OpenDesignConfig | undefined): import("./catalog.ts").CatalogModel[];
export declare function selectedNativeModels(config: OpenDesignConfig | undefined): import("./catalog.ts").CatalogModel[];
/** A manual opt-in never modifies the official entitlement result or enables other models. */
export declare function toggleNativeModel(config: OpenDesignConfig, id: string): {
    enabledModelsJson: string;
    manualEnabledModelsJson: string;
    on: boolean;
} | undefined;
/** A registry profile belongs to exactly the selected account and one wire protocol.
 * An absent live catalog never creates an inferred or seed model route.
 */
export declare function nativeProfileOf(config: OpenDesignConfig, ref: string, binding?: string): NativeProviderProfile | undefined;
