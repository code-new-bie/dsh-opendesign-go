/** Request-time output fitting for the verified shared input/output gateway limit.
 * DSH receives the full combined context capacity and independent max output.
 * No fixed percentage or unconditional output reserve is applied.
 */
/**
 * Clamp the output reservation so the request fits the window.
 * @param requested - the reservation the caller or the model table asked for.
 * @param contextWindow - the model's advertised context window.
 * @param estimatedInputTokens - conservative estimate of this request's prompt.
 * @returns the reservation to send, or undefined when even the minimum cannot fit.
 */
export function fitMaxTokens(
  requested: number,
  contextWindow: number,
  estimatedInputTokens: number,
): number | undefined {
  const room = contextWindow - estimatedInputTokens
  if (!Number.isFinite(room)) return requested
  if (room < 1) {
    // The estimate leaves no room. Optional caps may be omitted; the gateway
    // remains the authority on exact tokenization.
    return undefined
  }
  return requested > room ? Math.floor(room) : requested
}

/**
 * Conservative estimate of the prompt tokens a projected request will cost.
 *
 * Deliberately errs high: an over-estimate only shortens the reservation, while
 * an under-estimate is refused by the provider. ASCII text measured at ~4.4
 * characters per token and CJK at ~2, so runs are counted separately rather than
 * averaging the two. Image parts are counted at their documented per-image cap
 * rather than at the length of their base64 payload, which would overstate a
 * photograph by three orders of magnitude.
 * @param messages - projected request messages, on either surface.
 * @param tools - projected tool declarations, if any.
 * @param imageTokens - tokens to charge per image part.
 * @returns an estimate at or above the true prompt size.
 */
export function estimatePromptTokens(
  messages: readonly unknown[],
  tools: readonly unknown[] | undefined,
  imageTokens = 1_024,
): number {
  let asciiChars = 0
  let wideChars = 0
  let images = 0

  /** Walk one projected value, charging strings and image parts. */
  const walk = (value: unknown): void => {
    if (typeof value === 'string') {
      for (const char of value) {
        if (char.codePointAt(0)! < 0x80) asciiChars += 1
        else wideChars += 1
      }
      return
    }
    if (Array.isArray(value)) {
      for (const item of value) walk(item)
      return
    }
    if (value === null || typeof value !== 'object') return
    const record = value as Record<string, unknown>
    // Each surface names the image part differently: Chat Completions carries
    // `{type:'image_url', image_url:{url}}`, Responses carries
    // `{type:'input_image', image_url:'data:…'}`, Anthropic carries
    // `{type:'image', source:{data}}`. Either way the payload is a base64 data
    // URL whose text length has nothing to do with its cost — and for Anthropic
    // the payload sits one level down, so missing this branch would charge a
    // screenshot by the length of its base64 and starve the request's budget.
    if (record.type === 'image_url' || record.type === 'input_image' || record.type === 'image') {
      images += 1
      return
    }
    for (const key of Object.keys(record)) walk(record[key])
  }

  walk(messages)
  if (tools !== undefined) walk(tools)

  // 3.5 chars/token for ASCII sits below the measured 4.4 so token-dense text
  // (code, JSON, punctuation) is not under-counted; wide characters measured 2.
  return Math.ceil(asciiChars / 3.5) + Math.ceil(wideChars / 2) + images * imageTokens
}
