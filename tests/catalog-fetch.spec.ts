import { describe, expect, it } from 'vitest'
import { fetchGatewayModels, readGatewayModels } from '../src/catalog-fetch.ts'
import { isImageModel, isSupportedOutput } from '../src/catalog.ts'

/** A fetch double returning one canned JSON body. */
function respondWith(body: unknown, ok = true): typeof fetch {
  return (async () => ({ ok, json: async () => body })) as unknown as typeof fetch
}

const BASE = 'https://amr-link.open-design.ai/v1'

/** Ids only: most cases care about which models came back, not how they are described. */
async function idsOf(body: unknown, ok = true): Promise<string[] | undefined> {
  const entries = await fetchGatewayModels(BASE, 'key', respondWith(body, ok))
  return entries?.map((entry) => entry.id)
}

describe('fetchGatewayModels', () => {
  it('reads the OpenAI-shaped list the gateway returns', async () => {
    const body = { data: [{ id: 'deepseek-v4.1-flash' }, { id: 'claude-sonnet-5.5' }] }
    await expect(idsOf(body)).resolves.toEqual([
      'deepseek-v4.1-flash',
      'claude-sonnet-5.5',
    ])
  })

  it('tolerates a bare array and a models key', async () => {
    // The endpoint is the gateway's, not a standard anyone documented; accepting
    // the three shapes it could plausibly take is cheaper than a 403-shaped bug
    // report from a user whose account answers differently.
    await expect(idsOf([{ id: 'a' }, { id: 'b' }])).resolves.toEqual(['a', 'b'])
    await expect(idsOf({ models: [{ id: 'c' }] })).resolves.toEqual(['c'])
  })

  it('drops duplicates and entries without a usable id', async () => {
    const body = { data: [{ id: 'a' }, { id: 'a' }, { id: '' }, { id: 42 }, {}, null] }
    await expect(idsOf(body)).resolves.toEqual(['a'])
  })

  it('carries a declared output modality through, in either documented shape', async () => {
    // The gateway mixes chat models and image models in one list, and the two
    // need different endpoints. Reading the modality here is what lets the
    // catalog tell them apart instead of guessing from an id.
    const entries = await fetchGatewayModels(BASE, 'key', respondWith({
      data: [
        { id: 'gpt-6-luna', output_modalities: ['text'] },
        { id: 'seedream-5.0', architecture: { output_modalities: ['image'] } },
        { id: 'undescribed-model' },
      ],
    }))
    expect(entries).toEqual([
      { id: 'gpt-6-luna', outputModalities: ['text'] },
      { id: 'seedream-5.0', outputModalities: ['image'] },
      { id: 'undescribed-model' },
    ])
  })

  it('distinguishes a confirmed empty directory from malformed nonempty rows', async () => {
    await expect(idsOf({ data: [] })).resolves.toEqual([])
    await expect(idsOf({ data: [{ name: 'missing-id' }, null] })).resolves.toBeUndefined()
  })

  it('returns undefined for a body it does not recognise', async () => {
    await expect(idsOf({ nope: true })).resolves.toBeUndefined()
    await expect(idsOf(null)).resolves.toBeUndefined()
  })

  it('returns undefined on a non-2xx response', async () => {
    // A rejected key and a broken gateway both mean "no catalog this start"; the
    // caller falls back rather than distinguishing them.
    await expect(idsOf({ data: [{ id: 'a' }] }, false)).resolves.toBeUndefined()
  })

  it('returns undefined rather than throwing when the request fails', async () => {
    // This runs in the activation path: an offline start must not be an error.
    const failing = (async () => { throw new Error('offline') }) as unknown as typeof fetch
    await expect(fetchGatewayModels(BASE, 'key', failing)).resolves.toBeUndefined()
  })

  it('sends the key as a bearer token against the models path', async () => {
    const calls: { url: string, init?: RequestInit }[] = []
    const recording = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      return { ok: true, json: async () => ({ data: [{ id: 'a' }] }) }
    }) as unknown as typeof fetch

    await fetchGatewayModels(BASE, 'secret-key', recording)

    expect(calls[0]?.url).toBe('https://amr-link.open-design.ai/v1/models')
    const headers = calls[0]?.init?.headers as Record<string, string>
    expect(headers.authorization).toBe('Bearer secret-key')
  })

  it('strips a trailing slash from the base URL', async () => {
    const calls: string[] = []
    const recording = (async (url: string) => {
      calls.push(url)
      return { ok: true, json: async () => ({ data: [] }) }
    }) as unknown as typeof fetch

    await fetchGatewayModels('https://amr-link.open-design.ai/v1/', 'k', recording)
    expect(calls[0]).toBe('https://amr-link.open-design.ai/v1/models')
  })
})

describe('readGatewayModels', () => {
  it('extracts bounded model metadata and ignores malformed metadata', async () => {
    const response = respondWith({ data: [
      { id: 'fresh', name: 'Fresh Model', context_length: 200000, metadata: { output_budget: 32000 }, architecture: { input_modalities: ['text', 'image', 'video'] }, reasoning_efforts: ['low', 'bogus', 'high'] },
      { id: 'bad', context_length: -1, metadata: { output_budget: 999999999 }, input_modalities: ['video'], reasoning_efforts: ['unknown'] },
    ] })
    await expect(fetchGatewayModels(BASE, 'key', response)).resolves.toEqual([
      { id: 'fresh', metadata: { name: 'Fresh Model', contextWindow: 200000, maxTokens: 32000, inputModalities: ['text', 'image'], reasoningEfforts: ['low', 'high'] } },
      { id: 'bad' },
    ])
  })
  it('distinguishes credential rejection from temporary HTTP failures', async () => {
    for (const status of [401, 403, 503]) {
      const fetchImpl = (async () => ({ ok: false, status })) as unknown as typeof fetch
      await expect(readGatewayModels(BASE, 'key', fetchImpl)).resolves.toEqual({ ok: false, status, reason: status === 503 ? 'http' : 'auth' })
    }
  })
  it('reports malformed JSON and network errors separately', async () => {
    const invalid = (async () => ({ ok: true, json: async () => { throw new SyntaxError('bad JSON') } })) as unknown as typeof fetch
    const offline = (async () => { throw new Error('offline') }) as unknown as typeof fetch
    await expect(readGatewayModels(BASE, 'key', invalid)).resolves.toEqual({ ok: false, reason: 'invalid' })
    await expect(readGatewayModels(BASE, 'key', offline)).resolves.toEqual({ ok: false, reason: 'network' })
  })
})

describe('observed OpenDesign directory schema', () => {
  it('parses representative text, image and video records without treating enabled as entitlement', async () => {
    // Minimal representative records from the observed /models schema.
    const result = await readGatewayModels(BASE, 'test-key', respondWith({ object: 'list', data: [
      { id: 'deepseek-v4.1-flash', object: 'model', owned_by: 'vela', architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] }, metadata: { cost: 'low', capability: 'advanced', context_limit: 1048000, context_budget: 328000, output_budget: 128000 }, default: true, enabled: true },
      { id: 'claude-opus-5', architecture: { input_modalities: ['text', 'image', 'file'], output_modalities: ['text'] }, metadata: { cost: 'very_high', capability: 'best_quality', context_limit: 1000000, context_budget: 232000, output_budget: 32000 }, enabled: true },
      { id: 'nano-banana-3', architecture: { input_modalities: ['text', 'image'], output_modalities: ['image'] }, metadata: { capability: 'best_quality' }, enabled: true },
      { id: 'wan-2.7', architecture: { input_modalities: ['text', 'image'], output_modalities: ['video'] }, metadata: { capability: 'advanced' }, enabled: true },
      { id: 'disabled-model', enabled: false },
    ] }))
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('directory failed')
    expect(result.entries.map(e => e.id)).toEqual(['deepseek-v4.1-flash', 'claude-opus-5', 'nano-banana-3', 'wan-2.7'])
    expect(result.entries[0]?.metadata).toEqual({ contextWindow: 1048000, contextBudget: 328000, maxTokens: 128000, inputModalities: ['text','image'], cost: 'low', capability: 'advanced', isDefault: true })
    expect(result.entries[1]?.metadata?.contextWindow).toBe(1000000)
    const supported = result.entries.filter(e => isSupportedOutput(e.outputModalities))
    expect(supported.map(e => e.id)).toEqual(['deepseek-v4.1-flash','claude-opus-5','nano-banana-3'])
    expect(supported.filter(e => isImageModel(e.id, e.outputModalities)).map(e => e.id)).toEqual(['nano-banana-3'])
  })
  it('distinguishes an all-disabled directory from invalid JSON rows', async () => {
    await expect(readGatewayModels(BASE, 'key', respondWith({ data: [{ id: 'disabled', enabled: false }] }))).resolves.toEqual({ ok: true, entries: [] })
  })
})


it('reads max_completion_tokens when no output budget is declared without overriding the existing budget',async()=>{
  const entries=await fetchGatewayModels(BASE,'key',respondWith({data:[
    {id:'kimi-k3.2-flash',max_completion_tokens:32000},
    {id:'other',max_completion_tokens:128000,metadata:{output_budget:32000}},
  ]}))
  expect(entries?.map(entry=>entry.metadata?.maxTokens)).toEqual([32000,32000])
})
