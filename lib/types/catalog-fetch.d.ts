/**
 * Read the model catalog the gateway grants this account.
 *
 * GET /models describes the gateway directory visible to the supplied key.
 * Visibility is not proof of remaining credits or a successful inference call.
 *
 * The shape is the gateway's own, so several plausible envelopes are accepted.
 * An unrecognised or malformed nonempty list is not an entitlement result.
 *
 * One field matters beyond the id: whether the entry produces text. The catalog
 * mixes chat models and image-generation models, and the two need different
 * endpoints, so an id list alone cannot say which request to send.
 *
 * @module dsh-opendesign-go/catalog-fetch
 */
import type { GatewayModelMetadata } from './model-params.ts';
/** One catalog entry as the gateway described it. */
export interface GatewayModelEntry {
    /** Exact model id. */
    readonly id: string;
    /**
     * Output modalities the entry declared, or undefined when it declared none.
     *
     * Forwarded rather than interpreted here: the catalog module owns the rule
     * that decides what counts as an image model, so the fetch stays a parser.
     */
    readonly outputModalities?: readonly string[];
    readonly metadata?: GatewayModelMetadata;
}
/**
 * Ask the gateway which models this account may use.
 *
 * Never throws: this runs while the plugin is activating, and an unreachable or
 * unhappy gateway must degrade to the bundled list rather than fail the start.
 * @param baseURL - inference base URL, with or without a trailing slash.
 * @param apiKey - the selected account's key.
 * @param fetchImpl - fetch implementation, injected for tests.
 * @param timeoutMs - request deadline.
 * @returns the entries, or undefined when the catalog could not be read.
 */
export type GatewayCatalogResult = {
    readonly ok: true;
    readonly entries: GatewayModelEntry[];
} | {
    readonly ok: false;
    readonly reason: 'auth' | 'http' | 'invalid' | 'network';
    readonly status?: number;
};
export declare function readGatewayModels(baseURL: string, apiKey: string, fetchImpl?: typeof fetch, timeoutMs?: number, workspaceId?: string, signal?: AbortSignal): Promise<GatewayCatalogResult>;
/** Compatibility wrapper for callers that only need the model list. */
export declare function fetchGatewayModels(baseURL: string, apiKey: string, fetchImpl?: typeof fetch, timeoutMs?: number): Promise<GatewayModelEntry[] | undefined>;
