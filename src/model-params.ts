/**
 * Per-model request parameters: vendor defaults with user overrides.
 *
 * Users may override any field. Overrides live in the config document, so the
 * page can show and edit them; an override that is absent falls back to the
 * documented default rather than to zero.
 *
 * @module dsh-opendesign-go/model-params
 */
import type { ModelModality } from '@deepseek-ai/dsh-llm'
import type { ProtocolId } from './config-contract.ts'

export type ModelProtocol = ProtocolId | 'auto'

export function isModelProtocol(value:unknown): value is ModelProtocol {
  return value==='auto'||value==='chat'||value==='responses'||value==='anthropic'
}

export function protocolForModel(fallback:ProtocolId, override:ModelParamOverride|undefined, metadata?:GatewayModelMetadata):ProtocolId {
  const protocol=override?.protocol
  if (protocol==='auto') return metadata?.preferredProtocol ?? fallback
  return protocol && isModelProtocol(protocol) ? protocol : fallback
}

/** A reasoning effort id the gateway accepts for at least one model. */
export type ReasoningEffortName =
  | 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'ultra' | 'max'

/** One model's request parameters, after merging defaults with overrides. */
export interface ModelParams {
  /** Maximum combined prompt and response tokens. */
  readonly contextWindow: number
  /** Output cap applied when a caller omits `maxTokens`. */
  readonly maxTokens: number
  /** Accepted request modalities. */
  readonly inputModalities: readonly ModelModality[]
  /**
   * Reasoning efforts this model accepts, weakest first.
   *
   * Per model because the gateway rejects values a neighbouring model takes:
   * GLM accepts three, Kimi stops at `xhigh`, and only the DeepSeek family and
   * Luna take `ultra`. Offering one shared list produced 400s on some models and
   * hid the top level on others.
   */
  readonly reasoningEfforts: readonly ReasoningEffortName[]
}

/**
 * A user override. Every field is optional: an omitted field keeps the default,
 * which is what lets the page show one editable box per field without forcing a
 * value into all of them.
 */
export interface ModelParamOverride {
  readonly protocol?: ModelProtocol
  readonly contextWindow?: number
  readonly maxTokens?: number
}

/** Optional, bounded model metadata advertised by the gateway. */
export interface GatewayModelMetadata {
  readonly preferredProtocol?: ProtocolId
  /** Console-facing gateway input budget, not a measured hard context limit. */
  readonly contextBudget?: number
  readonly cost?: string
  readonly capability?: string
  readonly isDefault?: true
  readonly name?: string
  readonly contextWindow?: number
  readonly maxTokens?: number
  readonly inputModalities?: readonly ModelModality[]
  readonly reasoningEfforts?: readonly ReasoningEffortName[]
}

const EFFORT_IDS: readonly ReasoningEffortName[] = ['none','minimal','low','medium','high','xhigh','ultra','max']

/** Validate untrusted catalog fields before persisting or using them. */
export function sanitizeGatewayMetadata(raw: unknown): GatewayModelMetadata | undefined {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const r = raw as Record<string, unknown>
  const integer = (n: unknown, min: number, max: number): number | undefined =>
    typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max ? n : undefined
  const contextWindow = integer(r.contextWindow, 1_000, 10_000_000)
  const maxTokens = integer(r.maxTokens, 1, 1_000_000)
  const contextBudget = integer(r.contextBudget, 1, 10_000_000)
  const label = (v: unknown): string | undefined => typeof v === 'string' && /^[a-z_]{1,40}$/u.test(v) ? v : undefined
  const cost = label(r.cost)
  const capability = label(r.capability)
  const name = typeof r.name === 'string' && r.name.trim().length > 0 && r.name.length <= 160 ? r.name.trim() : undefined
  const input = Array.isArray(r.inputModalities)
    ? (['text', 'image'] as const).filter(v => (r.inputModalities as unknown[]).includes(v)) : []
  const efforts = Array.isArray(r.reasoningEfforts)
    ? EFFORT_IDS.filter(v => (r.reasoningEfforts as unknown[]).includes(v)) : []
  const preferredProtocol = r.preferredProtocol
  const metadata: GatewayModelMetadata = {
    ...(isModelProtocol(preferredProtocol)&&preferredProtocol!=='auto'?{preferredProtocol}:{}),
    ...(contextBudget === undefined ? {} : { contextBudget }),
    ...(cost === undefined ? {} : { cost }),
    ...(capability === undefined ? {} : { capability }),
    ...(r.isDefault === true ? { isDefault: true as const } : {}),
    ...(name === undefined ? {} : { name }),
    ...(contextWindow === undefined ? {} : { contextWindow }),
    ...(maxTokens === undefined ? {} : { maxTokens }),
    ...(input.includes('text') ? { inputModalities: input } : {}),
    ...(efforts.length ? { reasoningEfforts: efforts } : {}),
  }
  return Object.keys(metadata).length === 0 ? undefined : metadata
}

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
export const MODEL_DEFAULTS: Readonly<Record<string, ModelParams>> = {
  // Anthropic: 1M context (widened from the earlier 200K) and 128K max output.
  // The context figure is independently confirmed: overflowing the endpoint
  // reports "maximum context length is 1000000 tokens".
  'claude-haiku-5.5': { contextWindow: 1_000_000, maxTokens: 128_000, inputModalities: ['text', 'image'], reasoningEfforts: ['none','low','medium','high','xhigh','max'] },
  // https://api-docs.deepseek.com/api/list-models/: exact context and output.
  // Its footnote 1 says both retired ids (`deepseek-v4-flash` and
  // `deepseek-v4-flash-vision-exp`) are still callable but now served by
  // DeepSeek-V4.1-Flash-1017 — so both inherit V4.1-Flash's limits *and* its
  // image support. Declaring only one of them image-capable described the same
  // backend two different ways and hid the capability behind the other id.
  'deepseek-v4-flash': { contextWindow: 1_048_576, maxTokens: 393_216, inputModalities: ['text', 'image'], reasoningEfforts: ['none','low','high','max'] },
  'deepseek-v4-flash-vision-exp': { contextWindow: 1_048_576, maxTokens: 393_216, inputModalities: ['text', 'image'], reasoningEfforts: ['none','low','high','max'] },
  // The same pricing table's 功能 row marks 图像理解 as 不支持 for V4-Pro.
  'deepseek-v4-pro': { contextWindow: 1_048_576, maxTokens: 393_216, inputModalities: ['text'], reasoningEfforts: ['none','low','high','max'] },
  'deepseek-v4.1-flash-1214': { contextWindow: 1_048_576, maxTokens: 393_216, inputModalities: ['text', 'image'], reasoningEfforts: ['low','medium','high','max'] },
  'deepseek-v4.1-flash': { contextWindow: 1_048_576, maxTokens: 393_216, inputModalities: ['text', 'image'], reasoningEfforts: ['none','low','high','max'] },
  // The slow tier of the model above, so everything it inherits comes from the
  // same vendor table. DeepSeek documents neither the id nor its limits: the
  // name and the tier itself are OpenDesign's (https://open-design.ai/pricing/
  // lists "DeepSeek V4.1 Flash Eco" and https://open-design.ai/model-credits/
  // warns it "may respond more slowly at times", recommending it for batch
  // work). Everything else here was probed against the same gateway: every
  // legacy effort aliases were tested before canonical levels were introduced; `ultra` failed deterministically
  // with `[code=upstream_error]` in under a second across five rounds, so the
  // list stops at `max` without `ultra`; `max_tokens: 384000` is accepted; and
  // images are read correctly (a purple/yellow split answers "purple and
  // yellow"), making the gateway's `input_modalities: ["text"]` for this id
  // wrong in the same way its output_budget was.
  'deepseek-v4.1-flash-eco': { contextWindow: 1_048_576, maxTokens: 393_216, inputModalities: ['text', 'image'], reasoningEfforts: ['none','low','high','max'] },
  // docs.bigmodel.cn/cn/guide/models/vlm/glm-5.3-flash and its English mirror
  // docs.z.ai/guides/vlm/glm-5.3-flash both state 1M context, 128K max output.
  'glm-5.3-flash': { contextWindow: 1_000_000, maxTokens: 128_000, inputModalities: ['text', 'image'], reasoningEfforts: ['low','high','max'] },
  'glm-5.3-flashx': { contextWindow: 1_000_000, maxTokens: 128_000, inputModalities: ['text', 'image'], reasoningEfforts: ['low','high','max'] },
  // OpenAI: 1,050,000 total context, 922,000 max input, 128,000 max output.
  // The three figures are consistent — 922000 + 128000 = 1050000 — which is the
  // same shape as Hy4 Preview's 960000 + 64000. Note that a 1.5M-token prompt
  // was accepted without an error, so the endpoint does not enforce this bound
  // itself; the documented limit is the one used here.
  'gpt-6-luna': { contextWindow: 1_050_000, maxTokens: 128_000, inputModalities: ['text', 'image'], reasoningEfforts: ['none','low','medium','high','xhigh','max'] },
  // tencentcloud.com/techpedia/148044: 1M context, 960K max input, 64K output.
  'hy4-preview': { contextWindow: 1_000_000, maxTokens: 64_000, inputModalities: ['text'], reasoningEfforts: ['none','high'] },
  // platform.kimi.com/docs/guide/kimi-k2-7-code-quickstart: 256K context, and
  // the endpoint reports "Range of max_tokens should be [1, 262144]".
  'kimi-k2.7-code': { contextWindow: 262_144, maxTokens: 262_144, inputModalities: ['text', 'image'], reasoningEfforts: [] },
  // mimo.mi.com/docs/zh-CN/quick-start/summary/model: 1M context, 128K output.
  'mimo-v2.6-flash': { contextWindow: 1_000_000, maxTokens: 128_000, inputModalities: ['text', 'image'], reasoningEfforts: ['none','high'] },
  'mimo-v2.6-pro': { contextWindow: 1_000_000, maxTokens: 128_000, inputModalities: ['text', 'image'], reasoningEfforts: ['none','high'] },
  // platform.minimax.io/docs/guides/text-generation: 1M context. The model always
  // thinks, so `none` is not an option — the gateway answers 400 every time it is
  // sent, which matches the vendor note that this id "requires adaptive thinking".
  // Its effort list is the only one in this table that starts at `minimal` while
  // still reaching `max`; `ultra` is rejected the same way. The 524,288 output
  // ceiling is measured, not documented: 524,288 is accepted and 524,289 is not.
  'minimax-m3.1-flash': { contextWindow: 1_000_000, maxTokens: 524_288, inputModalities: ['text', 'image'], reasoningEfforts: ['low','medium','high','xhigh','max'] },
}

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
export const GENERIC_DEFAULTS: ModelParams = Object.freeze({
  contextWindow: 1_000_000,
  maxTokens: 128_000,
  inputModalities: Object.freeze(['text', 'image'] as const) as readonly ModelModality[],
  reasoningEfforts: Object.freeze([]) as readonly ReasoningEffortName[],
})

export const MIN_CONTEXT_WINDOW = 1_000
export const MAX_CONTEXT_WINDOW = 10_000_000
export const MIN_MAX_TOKENS = 1
export const MAX_MAX_TOKENS = 1_000_000

/**
 * Read the override table from its serialized config field.
 *
 * A malformed value yields an empty table rather than throwing: the field is
 * editable text, and losing every default because one character is wrong would
 * disable the model list for a reason the user cannot see.
 * @param raw - serialized overrides, or empty string.
 * @returns the override table, possibly empty.
 */
export function parseModelParams(raw: string | undefined): Record<string, ModelParamOverride> {
  if (raw === undefined || raw.length === 0) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return {}
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
  const out: Record<string, ModelParamOverride> = {}
  for (const [model, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (value === null || typeof value !== 'object') continue
    const row = value as Record<string, unknown>
    const entry: ModelParamOverride = {
      ...(isModelProtocol(row.protocol)?{protocol:row.protocol}:{}),
      ...(typeof row.contextWindow === 'number' ? { contextWindow: row.contextWindow } : {}),
      ...(typeof row.maxTokens === 'number' ? { maxTokens: row.maxTokens } : {}),
    }
    if (entry.contextWindow !== undefined || entry.maxTokens !== undefined || entry.protocol !== undefined) out[model] = entry
  }
  return out
}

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
export function paramsOf(
  model: string,
  overrides: Readonly<Record<string, ModelParamOverride>> | undefined,
  metadata?: GatewayModelMetadata,
): ModelParams {
  // An id the table does not carry still gets numbers: the gateway granted it,
  // so it is callable, and returning undefined here hid every parameter from the
  // picker instead of flagging them as estimates.
  // Known, measured capabilities take precedence over potentially inconsistent
  // gateway announcements. Unknown models use validated advertised fields.
  const known = Object.hasOwn(MODEL_DEFAULTS, model) ? MODEL_DEFAULTS[model] : undefined
  const base = known ?? {
    contextWindow: metadata?.contextWindow ?? GENERIC_DEFAULTS.contextWindow,
    maxTokens: metadata?.maxTokens ?? GENERIC_DEFAULTS.maxTokens,
    inputModalities: metadata?.inputModalities ?? GENERIC_DEFAULTS.inputModalities,
    reasoningEfforts: officialEffortsOf(model) ?? metadata?.reasoningEfforts ?? GENERIC_DEFAULTS.reasoningEfforts,
  }
  const override = overrides?.[model]
  if (override === undefined) return base
  return {
    contextWindow: clamp(override.contextWindow, base.contextWindow, MIN_CONTEXT_WINDOW, MAX_CONTEXT_WINDOW),
    maxTokens: clamp(override.maxTokens, base.maxTokens, MIN_MAX_TOKENS, MAX_MAX_TOKENS),
    inputModalities: base.inputModalities,
    reasoningEfforts: base.reasoningEfforts,
  }
}

/**
 * Apply one override when it is in range, else keep the default.
 * @param value - candidate override.
 * @param fallback - default to keep.
 * @param min - inclusive lower bound.
 * @param max - inclusive upper bound.
 * @returns the value to use.
 */
function clamp(value: number | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback
  if (value < min || value > max) return fallback
  return Math.round(value)
}

/** Shared labels only; capabilities come from each exact model, never this union. */
export const REASONING_EFFORTS = [
  { id: 'none', name: 'off' },
  { id: 'minimal', name: 'minimal' },
  { id: 'low', name: 'low' },
  { id: 'medium', name: 'medium' },
  { id: 'high', name: 'high' },
  { id: 'xhigh', name: 'xhigh' },
  { id: 'ultra', name: 'ultra' },
  { id: 'max', name: 'max' },
] as const

/** Reasoning effort used when a caller omits one. */
export const DEFAULT_REASONING_EFFORT = 'medium'

/** Official levels for newer exact IDs without inventing capacity defaults. */
const EXTRA_EFFORTS: Readonly<Record<string,readonly ReasoningEffortName[]>> = {
  'glm-5.4':['low','high','max'], 'glm-5.3':['low','high','max'], 'glm-5.3-flashx-legal':['low','high','max'],
  'hy4':['none','high'], 'hy4-flash':['none','high'],
  'minimax-m4':['low','medium','high','xhigh','max'],
  'muse-ember-1.1':['minimal','low','medium','high','xhigh','max'],
  'muse-ember-1.0':['minimal','low','medium','high','xhigh','max'],
  'kimi-k3.2-flash':['high'], 'kimi-k2.7-code-highspeed':[], 'kimi-k3':['low','high','max'], 'kimi-k3.1-pro':['low','high','max'], 'kimi-k3.1-pro-highspeed':['low','high','max'],
  'mimo-v2.6-pro-ultraspeed':['none','high'],
}
export function officialEffortsOf(model:string): readonly ReasoningEffortName[] | undefined {
  return Object.hasOwn(MODEL_DEFAULTS,model) ? MODEL_DEFAULTS[model]?.reasoningEfforts : Object.hasOwn(EXTRA_EFFORTS,model) ? EXTRA_EFFORTS[model] : undefined
}
export function defaultEffortOf(model:string): ReasoningEffortName | undefined {
  if (model.startsWith('deepseek-') && officialEffortsOf(model)) return 'high'
  if (['glm-5.4','glm-5.3','glm-5.3-flash','glm-5.3-flashx','glm-5.3-flashx-legal','minimax-m3.1-flash','minimax-m4','muse-ember-1.1','muse-ember-1.0','kimi-k3','kimi-k3.1-pro','kimi-k3.1-pro-highspeed'].includes(model)) return 'max'
  if (['hy4','hy4-flash','hy4-preview','kimi-k3.2-flash'].includes(model)) return 'high'
  if (['claude-haiku-5.5','gpt-6-luna'].includes(model)) return 'medium'
  return undefined
}
/** Only documented equivalent legacy choices are mapped; no invented strengths. */
export function canonicalEffort(model:string, effort:string|undefined): string|undefined {
  if (effort===undefined) return undefined
  if (model.startsWith('deepseek-') && officialEffortsOf(model)) {
    if (effort==='minimal') return 'low'
    if (effort==='xhigh' || (effort==='medium' && !officialEffortsOf(model)?.includes('medium'))) return 'high'
    if (effort==='ultra') return 'max'
  }
  if (binaryThinkingModel(model)) return effort==='none'?'none':'high'
  if (officialEffortsOf(model)?.length===0) return undefined
  return effort
}
export function binaryThinkingModel(model:string): boolean {
  return ['mimo-v2.6-flash','mimo-v2.6-pro','mimo-v2.6-pro-ultraspeed','hy4','hy4-flash','hy4-preview'].includes(model)
}


/**
 * Read the enabled-model list from its serialized config field.
 *
 * An empty list means "all models". That default matters: a fresh install has
 * an empty field, and treating it as "none enabled" would leave the picker
 * blank with no explanation.
 * @param raw - serialized array, or empty string.
 * @returns enabled ids, or an empty array meaning "all".
 */
export function parseEnabledModels(raw: string | undefined): string[] {
  if (raw === undefined || raw.length === 0) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  return parsed.filter((id): id is string => typeof id === 'string' && id.length > 0)
}

/**
 * Whether one model should appear in the picker.
 * @param model - exact model id.
 * @param enabled - enabled ids; empty means all.
 * @returns true when the model is offered.
 */
export function isModelEnabled(model: string, enabled: readonly string[]): boolean {
  return enabled.length === 0 || enabled.includes(model)
}
