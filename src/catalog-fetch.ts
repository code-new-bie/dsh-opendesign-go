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

/** Deadline for the catalog request; the endpoint answers well under this. */
import { sanitizeGatewayMetadata } from './model-params.ts'
import type { GatewayModelMetadata } from './model-params.ts'

const MODELS_TIMEOUT_MS = 15_000

/** One catalog entry as the gateway described it. */
export interface GatewayModelEntry {
  /** Exact model id. */
  readonly id: string
  /**
   * Output modalities the entry declared, or undefined when it declared none.
   *
   * Forwarded rather than interpreted here: the catalog module owns the rule
   * that decides what counts as an image model, so the fetch stays a parser.
   */
  readonly outputModalities?: readonly string[]
  readonly metadata?: GatewayModelMetadata
}

/**
 * Read the output modalities out of one entry.
 *
 * Two shapes appear in the wild: a top-level `output_modalities` array, and the
 * Anthropic-style `architecture.output_modalities` nested under `architecture`.
 * Both are tried, and anything else reads as "not declared".
 * @param row - one catalog entry.
 * @returns declared modalities, or undefined.
 */
function outputModalitiesOf(row: Record<string, unknown>): string[] | undefined {
  const direct = row.output_modalities
  if (Array.isArray(direct)) {
    const clean = direct.filter((value): value is string => typeof value === 'string' && value.length > 0)
    if (clean.length > 0) return clean
  }
  const nested = row.architecture
  if (nested !== null && typeof nested === 'object' && !Array.isArray(nested)) {
    const declared = (nested as Record<string, unknown>).output_modalities
    if (Array.isArray(declared)) {
      const clean = declared.filter((value): value is string => typeof value === 'string' && value.length > 0)
      if (clean.length > 0) return clean
    }
  }
  return undefined
}

/**
 * Pull entries out of whichever envelope the gateway used.
 * @param body - parsed JSON.
 * @returns entries in order, deduplicated by id, or undefined when unrecognised.
 */
function entriesOf(body: unknown): GatewayModelEntry[] | undefined {
  const rows = Array.isArray(body)
    ? body
    : (body !== null && typeof body === 'object'
      ? ((body as Record<string, unknown>).data ?? (body as Record<string, unknown>).models)
      : undefined)
  if (!Array.isArray(rows)) return undefined

  const entries: GatewayModelEntry[] = []
  const seen = new Set<string>()
  let validRows = 0
  for (const row of rows) {
    if (row === null || typeof row !== 'object') continue
    const record = row as Record<string, unknown>
    const id = record.id
    if (typeof id !== 'string' || id.length === 0) continue
    validRows += 1
    // An explicitly disabled row is directory metadata, not a callable route.
    // enabled=true alone is NOT proof of Coding Plan entitlement.
    if (record.enabled === false || seen.has(id)) continue
    seen.add(id)
    const outputModalities = outputModalitiesOf(record)
    const objectOf = (v: unknown): Record<string, unknown> =>
      v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}
    const meta = objectOf(record.metadata)
    const architecture = objectOf(record.architecture)
    const metadata = sanitizeGatewayMetadata({
      name: record.name ?? record.display_name,
      contextWindow: record.context_length ?? record.context_window ?? meta.context_limit ?? meta.context_window ?? meta.context_length,
      contextBudget: meta.context_budget,
      cost: meta.cost,
      capability: meta.capability,
      isDefault: record.default,
      maxTokens: record.max_output_tokens ?? meta.max_output_tokens ?? meta.output_budget ?? record.max_completion_tokens,
      inputModalities: record.input_modalities ?? architecture.input_modalities ?? meta.input_modalities,
      reasoningEfforts: record.reasoning_efforts ?? meta.reasoning_efforts,
      preferredProtocol: record.preferred_protocol ?? meta.preferred_protocol,
    })
    entries.push({ id, ...(outputModalities === undefined ? {} : { outputModalities }), ...(metadata === undefined ? {} : { metadata }) })
  }
  // An empty list is a real answer — an account with no entitlement — and is
  // returned as such so the caller can tell it from a failed read.
  return rows.length > 0 && validRows === 0 ? undefined : entries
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
export type GatewayCatalogResult =
  | { readonly ok: true; readonly entries: GatewayModelEntry[] }
  | { readonly ok: false; readonly reason: 'auth' | 'http' | 'invalid' | 'network'; readonly status?: number }

export async function readGatewayModels(
  baseURL: string,
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = MODELS_TIMEOUT_MS,
  workspaceId?: string,
  signal?: AbortSignal,
): Promise<GatewayCatalogResult> {
  const base = baseURL.replace(/\/+$/u, '')
  try {
    const response = await fetchImpl(`${base}/models`, {
      redirect: 'error',
      headers: { accept: 'application/json', authorization: `Bearer ${apiKey}`, ...(workspaceId ? { 'x-vela-workspace-id': workspaceId } : {}) },
      signal: signal===undefined?AbortSignal.timeout(timeoutMs):AbortSignal.any([signal,AbortSignal.timeout(timeoutMs)]),
    })
    if (!response.ok) return { ok: false, reason: response.status === 401 || response.status === 403 ? 'auth' : 'http', status: response.status }
    let body: unknown
    try { body = await response.json() } catch { return { ok: false, reason: 'invalid' } }
    const entries = entriesOf(body)
    return entries === undefined ? { ok: false, reason: 'invalid' } : { ok: true, entries }
  } catch {
    return { ok: false, reason: 'network' }
  }
}

/** Compatibility wrapper for callers that only need the model list. */
export async function fetchGatewayModels(baseURL: string, apiKey: string, fetchImpl: typeof fetch = fetch, timeoutMs = MODELS_TIMEOUT_MS): Promise<GatewayModelEntry[] | undefined> {
  const result = await readGatewayModels(baseURL, apiKey, fetchImpl, timeoutMs)
  return result.ok ? result.entries : undefined
}
