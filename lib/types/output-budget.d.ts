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
export declare function fitMaxTokens(requested: number, contextWindow: number, estimatedInputTokens: number): number | undefined;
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
export declare function estimatePromptTokens(messages: readonly unknown[], tools: readonly unknown[] | undefined, imageTokens?: number): number;
