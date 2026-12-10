import { describe, expect, it } from 'vitest'
import {
  estimatePromptTokens,
  fitMaxTokens,
} from '../src/output-budget.ts'

describe('output budget', () => {
  it('keeps the requested reservation when the prompt leaves room', () => {
    expect(fitMaxTokens(384_000, 1_048_576, 100_000)).toBe(384_000)
    expect(fitMaxTokens(4_096, 1_048_576, 900_000)).toBe(4_096)
  })

  it('clamps the reservation to the room left by the prompt', () => {
    // 1M window with a 900K prompt leaves ~148K; asking for 384K must not fail
    // the whole request when 148K is available.
    expect(fitMaxTokens(384_000, 1_048_576, 900_000)).toBe(148_576)
  })

  it('allows even a small positive output budget and omits only when no room remains', () => {
    // Sending any reservation here is refused, and sending the advertised one is
    // what produced "context window exceeded" at a third of the real window.
    expect(fitMaxTokens(384_000, 1_048_576, 1_048_000)).toBe(576)
    expect(fitMaxTokens(384_000, 1_048_576, 1_200_000)).toBeUndefined()
    expect(fitMaxTokens(384_000, 1_048_576, 1_048_576)).toBeUndefined()
  })

  it('estimates ASCII and wide text at their own rates, not a shared average', () => {
    /** Strip the structural characters the JSON envelope adds. */
    const content = (text: string): unknown[] => [{ role: 'user', content: text }]
    const ascii = estimatePromptTokens(content('a'.repeat(3_500)), undefined)
    // Measured upstream at ~4.4 chars/token; the estimate sits below that so
    // token-dense text (code, JSON) is never under-counted.
    expect(ascii).toBeGreaterThanOrEqual(1_000)
    expect(ascii).toBeLessThanOrEqual(1_100)

    // CJK measured ~2 chars/token: twice the tokens per character of ASCII.
    const cjk = estimatePromptTokens(content('中'.repeat(2_000)), undefined)
    expect(cjk).toBeGreaterThanOrEqual(1_000)
    expect(cjk).toBeLessThanOrEqual(1_100)
  })

  it('charges an image a flat rate instead of the length of its data URL', () => {
    const huge = `data:image/jpeg;base64,${'A'.repeat(2_000_000)}`
    const estimated = estimatePromptTokens(
      [{ role: 'user', content: [{ type: 'image_url', image_url: { url: huge } }] }],
      undefined,
    )
    // A photograph costs ~1000 tokens upstream while its base64 payload is
    // ~2M characters; counting those would overstate it three orders of
    // magnitude and refuse requests that fit comfortably.
    expect(estimated).toBeLessThan(1_200)
  })

  it('charges a Responses image part the same flat rate', () => {
    // The two surfaces spell the part differently — `{image_url:{url}}` versus a
    // bare data URL — and only the `type` is common. Reading just the Chat
    // spelling would bill a 2M-character base64 payload as text on this surface.
    const huge = `data:image/jpeg;base64,${'A'.repeat(2_000_000)}`
    const estimated = estimatePromptTokens(
      [{ role: 'user', content: [{ type: 'input_image', image_url: huge }] }],
      undefined,
    )

    expect(estimated).toBeLessThan(1_200)
  })

  it('counts tool declarations, because they ride in the same input budget', () => {
    const message = [{ role: 'user', content: 'hi' }]
    const withoutTools = estimatePromptTokens(message, undefined)
    const withTools = estimatePromptTokens(message, [
      { type: 'function', function: { name: 'a', description: 'b'.repeat(3_500), parameters: {} } },
    ])
    // 326 declarations cost ~163K tokens on this host's real tool set; ignoring
    // them makes every estimate a third too small.
    expect(withTools - withoutTools).toBeGreaterThanOrEqual(1_000)
    expect(withTools - withoutTools).toBeLessThanOrEqual(1_100)
  })
})
