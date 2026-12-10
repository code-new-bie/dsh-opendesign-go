/** Use the host's API-key validator at both supported SDK surfaces.
 * This is used only for control-plane discovery and the legacy regression fixture.
 * Actual inference credentials are resolved by llm-pi-ai.
 */
import * as credentials from '@deepseek-ai/dsh-credentials'
import * as llm from '@deepseek-ai/dsh-llm'

type KeyCheck = { ok: true; value: string } | { ok: false; reason: 'empty' | 'illegalCharacters' }
type NativeNormalize = (raw: string) => KeyCheck
type LegacyAssert = (raw: string, pkg: string, ref: string) => string

export function assertUsableApiKey(raw: string, pkg: string, ref: string): string {
  const normalize = Reflect.get(credentials, 'normalizeApiKey') as NativeNormalize | undefined
  if (typeof normalize === 'function') {
    const result = normalize(raw)
    if (result.ok) return result.value
    const detail = result.reason === 'empty' ? 'is blank' : 'contains characters no HTTP header can carry'
    throw new llm.LlmError(`${pkg}: the API key resolved from ${ref} ${detail}; set ${ref} to the raw key alone`, 'INVALID_CREDENTIAL')
  }
  const legacy = Reflect.get(llm, 'assertUsableApiKey') as LegacyAssert | undefined
  if (typeof legacy !== 'function') throw new Error('DSH API-key validation service unavailable')
  return legacy(raw,pkg,ref)
}
