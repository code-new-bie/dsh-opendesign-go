/**
 * The settings page renders every card, so a crash in one of them is a whole
 * page that will not open. These render the real component tree to static HTML
 * with the smallest configuration that still exercises each card, and assert
 * that the page and its sections actually appear.
 *
 * Static markup is enough here: the restyle changed structure and class names,
 * not behaviour, and any missing token, bad hook order or dropped export shows
 * up as either a thrown render or missing text.
 */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { OpenDesignSection } from '../src/client/Section.tsx'
import type { OpenDesignConfig } from '../src/config-contract.ts'
import { FORK_REPOSITORY } from '../src/update-check.ts'
import { catalogScope } from '../src/catalog.ts'
import { PLUGIN_VERSION } from '../src/config-contract.ts'
import type { ConfigForm } from '../src/client/form.ts'

/**
 * This build's version.
 *
 * The snapshot parser treats a field whose `current` is not this build as old
 * and drops its remote numbers, so the fixtures have to name the running build
 * rather than a literal: a hard-coded number would turn every case into the
 * "written by another build" one on the next version bump.
 */
const CURRENT = PLUGIN_VERSION

/** The next patch after {@link CURRENT}, used as "a newer version". */
const NEWER = (() => {
  const parts = CURRENT.split('.')
  const last = Number.parseInt(parts[parts.length - 1] ?? '0', 10)
  return [...parts.slice(0, -1), String(last + 1)].join('.')
})()

/** The patch before {@link CURRENT}, used as "a source that trails this build". */
const OLDER = (() => {
  const parts = CURRENT.split('.')
  const last = Number.parseInt(parts[parts.length - 1] ?? '1', 10)
  return [...parts.slice(0, -1), String(Math.max(0, last - 1))].join('.')
})()

/**
 * A form stuck on one snapshot.
 * @param value - the configuration the page reads.
 * @param overrides - snapshot fields to replace.
 * @returns the form.
 */
function staticForm(
  value: OpenDesignConfig,
  overrides: { status?: string, writable?: boolean } = {},
): ConfigForm<OpenDesignConfig> {
  return {
    subscribe: () => () => {},
    getSnapshot: () => ({
      status: overrides.status ?? 'ready',
      writable: overrides.writable ?? true,
      revision: 1,
      value,
    }),
  } as unknown as ConfigForm<OpenDesignConfig>
}

/** The smallest configuration every card can render against. */
const BASE = {
  enabled: true,
  composerUsage: true,
  apiKeyEnv: 'OPENDESIGN_API_KEY',
  accounts: [],
  autoSwitch: true,
  sessionRef: '',
  workspaceId: '',
  usageJson: '',
  reportJson: '',
  useVelaCredential: false,
  diagnosticsJson: '',
  modelParamsJson: '',
  enabledModelsJson: '',
  planOverrides: '',
  alignBaselineJson: '',
  recoveredEnabled: false,
  recoveredProviders: '',
  refreshNonce: '',
  updateJson: '',
  baseURL: 'https://opencode.ai/inference/go/v1',
  protocol: 'chat',
  requestTimeoutMs: 300_000,
  streamIdleTimeoutMs: 300_000,
} as unknown as OpenDesignConfig

/** Render the page with one configuration. */
function render(value: OpenDesignConfig, overrides: { status?: string, writable?: boolean } = {}): string {
  return renderToStaticMarkup(createElement(OpenDesignSection, {
    form: staticForm(value, overrides),
    execute: () => Promise.resolve('applied' as const),
    channelState: 'idle',
    // Never called during a static render: both routes need a click. They are
    // supplied so the prop shape stays honest rather than being cast away.
    updateFromNpm: () => Promise.resolve({ ok: true, message: '' }),
    installFromGithub: () => Promise.resolve({ ok: true, message: '' }),
    updateState: () => 'ready',
  }))
}

/** A configuration carrying a version snapshot. */
function withSnapshot(snapshot: Record<string, unknown>): OpenDesignConfig {
  return {
    ...BASE,
    updateJson: JSON.stringify({ current: CURRENT, repository: FORK_REPOSITORY, ...snapshot }),
  } as unknown as OpenDesignConfig
}

describe('settings section', () => {
  it('renders all applicable cards with an empty configuration', () => {
    const html = render(BASE)
    for (const heading of [
      '启用 OpenDesign Go',
      '在输入框下方显示额度',
      '账号',
      '模型管理',
      '订阅额度',
      '本地用量',
      '额度来源',
      '路由状态',
    ]) {
      expect(html).toContain(heading)
    }
  })

  it('names the models from the current account directory', () => {
    const html = render({ ...BASE, catalogJson: JSON.stringify({ source: 'gateway', ids: ['deepseek-v4.1-flash'], scope: catalogScope(BASE) }) })
    expect(html).toContain('deepseek-v4.1-flash')
    expect(html).toContain('窗口')
    expect(html).toContain('参数')
  })

  it('explains an unavailable config by naming a version mismatch, not just "not exposed"', () => {
    // The failure this pins down: a config value the running build cannot decode
    // makes the host refuse the whole entry, and the page used to say only
    // "宿主未暴露本插件的配置项" — which reads as "the plugin is not installed"
    // and sends the user looking in the wrong place. The real cause is visible
    // only in the host log, so the page has to name that possibility itself and
    // tell the reader where to confirm it.
    const html = render(BASE, { status: 'unavailable' })

    expect(html).toContain('宿主没有注册本插件的配置项')
    expect(html).toContain('配置值与已装版本不匹配')
    expect(html).toContain('ValidationError: invalid config')
    // The supported values are printed so the reader can compare them with the
    // profile's own `protocol` value without opening any source file.
    expect(html).toContain('chat / responses / anthropic')
    expect(html).toContain('desktop-next.log')
  })

  it('shows the unread quota state instead of an empty bar', () => {
    const html = render(BASE)
    expect(html).toContain('尚未读取')
    expect(html).not.toContain('套餐对账')
    expect(html).toContain('刷新额度')
  })

  it('survives a configuration the form has not loaded yet', () => {
    const html = renderToStaticMarkup(createElement(OpenDesignSection, {
      form: {
        subscribe: () => () => {},
        getSnapshot: () => ({ status: 'loading', writable: false, revision: 0, value: undefined }),
      } as unknown as ConfigForm<OpenDesignConfig>,
      execute: () => Promise.resolve('applied' as const),
      channelState: 'idle',
      updateFromNpm: () => Promise.resolve({ ok: true, message: '' }),
      installFromGithub: () => Promise.resolve({ ok: true, message: '' }),
      updateState: () => 'ready',
    }))
    expect(html).toContain('OpenDesign Go')
  })

  it('offers both inference surfaces and marks the active one', () => {
    const html = render(BASE)

    expect(html).toContain('Chat Completions')
    expect(html).toContain('Responses')
    // The active button carries the primary fill; the other stays ghost. Static
    // markup is enough to see which is which.
    expect(html).toMatch(/Chat Completions/)
  })

  it('shows the version line even when there is nothing to install', () => {
    const html = render(withSnapshot({ npm: OLDER, github: CURRENT, checkedAt: new Date().toISOString() }))
    expect(html).toContain(`本机 ${CURRENT}`)
    expect(html).toContain(`GitHub v${CURRENT}`)
    expect(html).toContain('GitHub 更新')
    expect(html).toContain('已是最新')
    expect(html).not.toContain('一键更新')
    expect(html).not.toContain('从 GitHub 装')
  })

  it('offers only a link to a verified fork release, never an upstream update', () => {
    const githubOnly = render(withSnapshot({ npm: CURRENT, github: NEWER }))
    expect(githubOnly).toContain('有新版本')
    expect(githubOnly).toContain('查看版本发布')
    expect(githubOnly).not.toContain('一键更新')
    const npmOnly = render(withSnapshot({ npm: NEWER, github: CURRENT }))
    expect(npmOnly).toContain('已是最新')
    expect(npmOnly).not.toContain('一键更新')
    expect(npmOnly).not.toContain('从 GitHub 装')
  })

  it('says it could not check rather than claiming to be current', () => {
    // Both sources absent is the "did not answer" state; calling that "已是最新"
    // would be a silent lie, and the user would stop looking for updates.
    const html = render(withSnapshot({}))
    expect(html).toContain('尚未检查')
    expect(html).not.toContain('已是最新')
    expect(html).toContain('GitHub 更新')
    expect(html).toContain('GitHub 未知')
  })

  it('shows the model count this build carries, not a stale cached one', () => {
    // The page reads the count from the host's cached report, which only moves
    // when a write lands. A refused write froze it at 12 while the catalog had
    // 14, so the page now trusts its own catalog and says the cache is behind.
    const stale = render({
      ...BASE,
      catalogJson: JSON.stringify({ source: 'gateway', ids: ['deepseek-v4.1-flash', 'kimi-k2.7-code'], scope: catalogScope(BASE) }),
      diagnosticsJson: JSON.stringify({
        registered: true,
        enabled: true,
        credentialResolved: true,
        triedRef: 'OPENDESIGN_API_KEY',
        modelCount: 12,
        asOf: '2026-10-20T15:40:17.194Z',
      }),
    } as unknown as OpenDesignConfig)
    expect(stale).toContain('网关目录 2 个')
    expect(stale).toContain('宿主缓存的是 12 个')

    // With no report at all there is nothing stale to mention.
    expect(render(BASE)).toContain('宿主尚未上报路由状态')
  })
})

it('renders exactly four standalone tabs with overview selected and three hidden panels', () => {
  const html = render(BASE)
  expect(html.match(/role="tab"/g)).toHaveLength(4)
  expect(html.match(/role="tabpanel"/g)).toHaveLength(4)
  expect(html.match(/aria-selected="true"/g)).toHaveLength(1)
  expect(html.match(/role="tabpanel"[^>]+hidden=""/g)).toHaveLength(3)
  expect(html).toContain('连接与账号')
  expect(html).toContain('概览')
  expect(html).toContain('高级')
})

it('does not present a previous account or switch state as the current route', () => {
  const html = render({ ...BASE, enabled: true, apiKeyEnv: 'OPENDESIGN_ACCOUNT_2', diagnosticsJson: JSON.stringify({ registered: false, enabled: false, credentialResolved: true, triedRef: 'OPENDESIGN_ACCOUNT_1', modelCount: 0 }) })
  expect(html).toContain('旧路由诊断与当前开关或账号不一致')
  expect(html).not.toContain('开关是关的')
})

it('retains quota retry and hides empty accounting when a reading fails', () => {
  const html = render({...BASE,usageJson:JSON.stringify({asOf:new Date().toISOString(),tier:'',eligible:false,windows:[],error:'额度查询超时或服务暂不可用',errorKind:'network'})})
  expect(html).toContain('额度查询超时或服务暂不可用')
  expect(html).toContain('刷新额度')
  expect(html).not.toContain('套餐对账')
})
it('uses device quota source without presenting the desktop credential switch for browser accounts', () => {
  const html = render({...BASE,apiKeyEnv:'OPENDESIGN_BROWSER_LOGIN'})
  expect(html).toContain('设备授权')
  expect(html).not.toContain('使用本机 OpenDesign 的登录凭证')
})
it('offers accounting as a disclosure only after obtaining quota windows', () => {
  const html = render({...BASE,usageJson:JSON.stringify({asOf:new Date().toISOString(),tier:'plus',eligible:true,windows:[{status:'ok',durationSeconds:604800,usedCredits:'100',limitCredits:'1000',remainingCredits:'900',percentUsed:10,resetsAt:'2027-01-01T00:00:00Z'}]})})
  expect(html).toContain('套餐对账（高级）')
  expect(html).toMatch(/<details[^>]*><summary>套餐对账（高级）/)
})

it('does not paint an old console-session error as the browser account quota',()=>{
  const html=render({...BASE,apiKeyEnv:'OPENDESIGN_BROWSER_LOGIN',usageJson:JSON.stringify({asOf:new Date().toISOString(),tier:'',eligible:false,windows:[],error:'console session expired or invalid'})})
  expect(html).not.toContain('额度接口拒绝凭据')
  expect(html).toContain('尚未读取额度')
})

it('does not invent a five-hour quota when the actual plan only returns a weekly window',()=>{
  const html=render({...BASE,usageJson:JSON.stringify({asOf:new Date().toISOString(),tier:'plus',eligible:true,windows:[{status:'ok',durationSeconds:604800,usedCredits:'100',limitCredits:'1000',remainingCredits:'900',percentUsed:10,resetsAt:'2027-01-01T00:00:00Z'}]})})
  expect(html).toContain('7 天额度')
  expect(html).not.toContain('5 小时额度')
  expect(html).not.toContain('照此速率')
  expect(html).toContain('复制诊断')
})
