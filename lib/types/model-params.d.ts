/**
 * Per-model request parameters: vendor defaults with user overrides.
 *
 * Users may override any field. Overrides live in the config document, so the
 * page can show and edit them; an override that is absent falls back to the
 * documented default rather than to zero.
 *
 * @module dsh-opendesign-go/model-params
 */
import type { ModelModality } from '@deepseek-ai/dsh-llm';
import type { ProtocolId } from './config-contract.ts';
export type ModelProtocol = ProtocolId | 'auto';
export declare function isModelProtocol(value: unknown): value is ModelProtocol;
export declare function protocolForModel(fallback: ProtocolId, override: ModelParamOverride | undefined, metadata?: GatewayModelMetadata): ProtocolId;
/** A reasoning effort id the gateway accepts for at least one model. */
export type ReasoningEffortName = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'ultra' | 'max';
/** One model's request parameters, after merging defaults with overrides. */
export interface ModelParams {
    /** Maximum combined prompt and response tokens. */
    readonly contextWindow: number;
    /** Output cap applied when a caller omits `maxTokens`. */
    readonly maxTokens: number;
    /** Accepted request modalities. */
    readonly inputModalities: readonly ModelModality[];
    /**
     * Reasoning efforts this model accepts, weakest first.
     *
     * Per model because the gateway rejects values a neighbouring model takes:
     * GLM accepts three, Kimi stops at `xhigh`, and only the DeepSeek family and
     * Luna take `ultra`. Offering one shared list produced 400s on some models and
     * hid the top level on others.
     */
    readonly reasoningEfforts: readonly ReasoningEffortName[];
}
/**
 * A user override. Every field is optional: an omitted field keeps the default,
 * which is what lets the page show one editable box per field without forcing a
 * value into all of them.
 */
export interface ModelParamOverride {
    readonly protocol?: ModelProtocol;
    readonly contextWindow?: number;
    readonly maxTokens?: number;
}
/** Optional, bounded model metadata advertised by the gateway. */
export interface GatewayModelMetadata {
    readonly preferredProtocol?: ProtocolId;
    /** Console-facing gateway input budget, not a measured hard context limit. */
    readonly contextBudget?: number;
    readonly cost?: string;
    readonly capability?: string;
    readonly isDefault?: true;
    readonly name?: string;
    readonly contextWindow?: number;
    readonly maxTokens?: number;
    readonly inputModalities?: readonly ModelModality[];
    readonly reasoningEfforts?: readonly ReasoningEffortName[];
}
/** Validate untrusted catalog fields before persisting or using them. */
export declare function sanitizeGatewayMetadata(raw: unknown): GatewayModelMetadata | undefined;
/**
 * Model limits, taken from each vendor's own documentation.
 *
 * These are pass-through models, not a re-implementation: the gateway serves
 * `deepseek-v4.1-flash` as `deepseek-flash`. It also used to return DeepSeek's
 * own `system_fingerprint`, which is what pinned the pass-through; that field is
 * now an empty string on both ids, so the standing evidence is behavioural — a
 * request with `max_tokens: 384000` is accepted, which makes the 128000 in the
 * gateway's `metadata.output_budget` broadcast metadata rather than an enforced
 * limit. Using it would under-report what the model can do.
 *
 * DeepSeek's official /models example gives exact 1,048,576 context and
 * 393,216 output; do not round these capacities down to decimal shorthand. DeepSeek's docs also note that `deepseek-v4-flash` and
 * `deepseek-v4-flash-vision-exp` are retired ids still routed to V4.1-Flash, so
 * they keep V4.1-Flash's limits.
 */
export declare const MODEL_DEFAULTS: Readonly<Record<string, ModelParams>>;
/**
 * Parameters for a model this build has no documented numbers for.
 *
 * The gateway already grants the model, so it is callable; withholding the
 * metadata hid it from the picker and dropped the reasoning selector. These are
 * deliberately conservative and deliberately visible: the model row says the
 * numbers are generic, because a wrong context window changes truncation
 * behaviour and a wrong output cap changes `max_tokens`.
 *
 * Unknown effort capabilities are not guessed. A gateway declaration can supply them.
 */
export declare const GENERIC_DEFAULTS: ModelParams;
export declare const MIN_CONTEXT_WINDOW = 1000;
export declare const MAX_CONTEXT_WINDOW = 10000000;
export declare const MIN_MAX_TOKENS = 1;
export declare const MAX_MAX_TOKENS = 1000000;
/**
 * Read the override table from its serialized config field.
 *
 * A malformed value yields an empty table rather than throwing: the field is
 * editable text, and losing every default because one character is wrong would
 * disable the model list for a reason the user cannot see.
 * @param raw - serialized overrides, or empty string.
 * @returns the override table, possibly empty.
 */
export declare function parseModelParams(raw: string | undefined): Record<string, ModelParamOverride>;
/**
 * Fill one override over its default.
 *
 * An override is only applied when it is a usable number: a zero or negative
 * value would otherwise turn a working default into a request that cannot
 * succeed, and the page has no way to tell "disabled" from "mistyped".
 * @param model - exact model id.
 * @param overrides - per-model overrides from configuration.
 * @returns the effective parameters; an id the table does not carry gets
 * {@link GENERIC_DEFAULTS}, because the gateway granted it and it is callable.
 */
export declare function paramsOf(model: string, overrides: Readonly<Record<string, ModelParamOverride>> | undefined, metadata?: GatewayModelMetadata): ModelParams;
/** Shared labels only; capabilities come from each exact model, never this union. */
export declare const REASONING_EFFORTS: readonly [{
    readonly id: "none";
    readonly name: "none";
}, {
    readonly id: "minimal";
    readonly name: "minimal";
}, {
    readonly id: "low";
    readonly name: "low";
}, {
    readonly id: "medium";
    readonly name: "medium";
}, {
    readonly id: "high";
    readonly name: "high";
}, {
    readonly id: "xhigh";
    readonly name: "xhigh";
}, {
    readonly id: "ultra";
    readonly name: "ultra";
}, {
    readonly id: "max";
    readonly name: "max";
}];
/** Reasoning effort used when a caller omits one. */
export declare const DEFAULT_REASONING_EFFORT = "medium";
export declare function officialEffortsOf(model: string): readonly ReasoningEffortName[] | undefined;
export declare function defaultEffortOf(model: string): ReasoningEffortName | undefined;
/** Only documented equivalent legacy choices are mapped; no invented strengths. */
export declare function canonicalEffort(model: string, effort: string | undefined): string | undefined;
export declare function binaryThinkingModel(model: string): boolean;
/**
 * Read the enabled-model list from its serialized config field.
 *
 * An empty list means "all models". That default matters: a fresh install has
 * an empty field, and treating it as "none enabled" would leave the picker
 * blank with no explanation.
 * @param raw - serialized array, or empty string.
 * @returns enabled ids, or an empty array meaning "all".
 */
export declare function parseEnabledModels(raw: string | undefined): string[];
/**
 * Whether one model should appear in the picker.
 * @param model - exact model id.
 * @param enabled - enabled ids; empty means all.
 * @returns true when the model is offered.
 */
export declare function isModelEnabled(model: string, enabled: readonly string[]): boolean;
