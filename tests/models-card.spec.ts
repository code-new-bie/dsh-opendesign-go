/**
 * The model list has to reflect what the gateway granted this account, and it
 * has to say when the numbers beside a model are this build's estimates. Both
 * facts change what a user does, so both are asserted on the real component.
 */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ModelsCard } from '../src/client/ModelsCard.tsx'
import { catalogScope } from '../src/catalog.ts'
import type { OpenDesignConfig } from '../src/config-contract.ts'
import type { ConfigForm } from '../src/client/form.ts'

/**
 * A form stuck on one snapshot.
 * @param value - the configuration the card reads.
 * @returns the form.
 */
function staticForm(value: OpenDesignConfig): ConfigForm<OpenDesignConfig> {
  return {
    subscribe: () => () => {},
    getSnapshot: () => ({ status: 'ready', writable: true, revision: 1, value }),
  } as unknown as ConfigForm<OpenDesignConfig>
}

/**
 * Render the card with one configuration.
 * @param value - configuration fields to set; the rest are left undefined.
 * @returns the static markup.
 */
function render(value: Partial<OpenDesignConfig>): string {
  return renderToStaticMarkup(createElement(ModelsCard, {
    form: staticForm(value as OpenDesignConfig),
    config: value as OpenDesignConfig,
    editable: true,
  }))
}

/** A catalog snapshot naming exactly these ids. */
const ACCOUNT = { apiKeyEnv: 'OPENDESIGN_API_KEY', baseURL: 'https://amr-link.open-design.ai/v1', autoSwitch: false, accounts: null, workspaceId: '' }
function catalog(ids: readonly string[]): Partial<OpenDesignConfig> {
  return { ...ACCOUNT, catalogJson: JSON.stringify({ source: 'gateway', ids, scope: catalogScope(ACCOUNT), accountRef: ACCOUNT.apiKeyEnv }) }
}

describe('ModelsCard catalog', () => {
  it('renders the models the snapshot names, not the bundled list', () => {
    // This is the whole point of the change: a Plus subscriber's snapshot names
    // models this build has never heard of, and they must show up.
    const html = render(catalog(['claude-sonnet-5.5', 'deepseek-v4-pro']))
    expect(html).toContain('Claude Sonnet 5.5')
    expect(html).toContain('DeepSeek V4 Pro')
    expect(html).toContain('2 个')
    expect(html).not.toContain('GPT-6 Luna')
  })

  it('marks a model whose parameters this build does not carry', () => {
    // The context window drives truncation and max_tokens becomes the request's
    // cap, so a guessed number has to look different from a documented one.
    const html = render(catalog(['claude-sonnet-5.5']))
    expect(html).toContain('参数未收录')
    expect(html).toContain('由宿主决定')
  })

  it('leaves a documented model unmarked', () => {
    const html = render(catalog(['deepseek-v4.1-flash']))
    expect(html).toContain('DeepSeek V4.1 Flash')
    expect(html).not.toContain('参数未收录')
  })

  it('does not claim unknown model parameters are confirmed native values', () => {
    // The request path gives these models the generic defaults, so the page
    // claiming "未知" would describe a different behaviour than the one in use.
    const html = render(catalog(['claude-sonnet-5.5']))
    expect(html).toContain('未知')
    expect(html).not.toContain('1.00M')
    expect(html).not.toContain('128k')
    expect(html).not.toContain('输出上限 max_tokens')
  })

  it('does not advertise bundled models before discovery', () => {
    const html = render({})
    expect(html).not.toContain('DeepSeek V4.1 Flash')
    expect(html).toContain('0 个')
    expect(html).toContain('尚未获取模型目录')
    expect(html).not.toContain('参数未收录')
  })

  it('does not display another account’s directory', () => {
    const html = render({ ...catalog(['deepseek-v4.1-flash']), apiKeyEnv: 'OTHER_ACCOUNT' })
    expect(html).not.toContain('DeepSeek V4.1 Flash')
    expect(html).toContain('账号已切换，请刷新目录')
  })

  it('honours an empty snapshot instead of substituting the bundled list', () => {
    // An account that grants nothing is a different fact from a read that has
    // not landed; showing the Go list here would advertise models it cannot call.
    const html = render(catalog([]))
    expect(html).toContain('0 个')
    expect(html).not.toContain('DeepSeek V4.1 Flash')
  })
})

it('labels only published normal Coding Plan multipliers and links to the official rules',()=>{
  const html=render(catalog(['deepseek-v4.1-flash-eco','deepseek-v4.1-flash','glm-5.4','hy4','muse-ember-1.1','gpt-6-luna','minimax-m4','hy4-flash']))
  for(const rate of ['0.27','0.5','1','4']) expect(html).toContain('Coding Plan 官方倍率 '+rate+'×')
  expect(html).toContain('https://open-design.ai/zh/model-credits/')
  expect(html.match(/Coding Plan 倍率未公布/g)).toHaveLength(3)
  expect(html).not.toContain('参考倍率')
  expect(html).not.toContain('0.25×')
})

it('shows non-covered and unknown browser models with off, usable switches',()=>{
  const account={...ACCOUNT,apiKeyEnv:'OPENDESIGN_BROWSER_LOGIN',workspaceId:'workspace-a'}
  const ids=['deepseek-v4.1-flash','glm-5.4','kimi-k2.7-code','gpt-image-2']
  const html=render({...account,catalogJson:JSON.stringify({source:'gateway',ids,imageIds:['gpt-image-2'],scope:catalogScope(account),accountRef:account.apiKeyEnv,coverage:{binding:'grant-a',checkedAt:new Date().toISOString(),models:{'deepseek-v4.1-flash':'included','glm-5.4':'not-included','kimi-k2.7-code':'unknown'}}})})
  expect(html).toContain('非套餐覆盖')
  expect(html).toContain('权益待核实')
  expect(html).toContain('调用可能消耗钱包余额')
  const switches=html.match(/<button[^>]*role="switch"[^>]*>/g)??[]
  expect(switches).toHaveLength(4)
  expect(switches.filter(s=>s.includes('aria-checked="false"')&&!s.includes('disabled'))).toHaveLength(2)
  expect(switches.filter(s=>s.includes('disabled'))).toHaveLength(1)
})

it('renders one provider-level protocol selector and the configured endpoint',()=>{
  const html=render({...catalog(['deepseek-v4.1-flash']),protocol:'anthropic',protocolBaseURLsJson:JSON.stringify({anthropic:'https://amr-link.open-design.ai'})})
  expect(html.match(/type="radio"/g)).toHaveLength(3)
  expect(html).toContain('连接协议')
  expect(html).toContain('https://amr-link.open-design.ai')
  expect(html).toContain('保存并同步')
  expect(html).toContain('等待 DSH 同步')
})
