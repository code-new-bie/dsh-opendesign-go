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
    compat?: {
        maxTokensField: 'max_tokens';
    };
}
/** Same population for UI and native profile; never count image-generation rows. */
export declare function eligibleNativeModels(config: OpenDesignConfig | undefined): import("./catalog.ts").CatalogModel[];
export declare function selectedNativeModels(config: OpenDesignConfig | undefined): import("./catalog.ts").CatalogModel[];
/** A registry profile belongs to exactly the selected account and one wire protocol.
 * An absent live catalog never creates an inferred or seed model route.
 */
export declare function nativeProfileOf(config: OpenDesignConfig, ref: string, binding?: string): NativeProviderProfile | undefined;
