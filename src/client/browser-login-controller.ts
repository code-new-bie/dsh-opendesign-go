import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { BrowserLoginRemote } from '../browser-remote.ts'
import BROWSER_REMOTE from '../browser-remote.ts'
import { browserStatusSchema } from '../browser-login-contract.ts'
import type { BrowserLoginCaller, BrowserLoginAction } from '../browser-login-contract.ts'

export const BROWSER_RPC_SERVICE = 'remote.openDesignGoLogin'
export const BROWSER_READY_TIMEOUT_MS = 4_000
export const BROWSER_RPC_TIMEOUT_MS = 25_000

function bounded<T>(operation: Promise<T>, ms: number, signal: AbortSignal, message: string): Promise<T> {
  return new Promise((resolve,reject) => {
    if (signal.aborted) { reject(new Error('浏览器授权服务已卸载')); return }
    const cleanup = () => { clearTimeout(timer); signal.removeEventListener('abort',cancel) }
    const fail = (text: string) => { cleanup(); reject(new Error(text)) }
    const cancel = () => fail('浏览器授权服务已卸载')
    const timer = setTimeout(() => fail(message),ms)
    signal.addEventListener('abort',cancel,{once:true})
    void operation.then(value => { cleanup(); resolve(value) }, () => fail('浏览器授权 RPC 请求失败，请检查宿主日志'))
  })
}

/** The root remote only mounts descriptors. Invoke through the namespace scope. */
export function createBrowserLoginCaller(ctx: ClientContext): BrowserLoginCaller & {syncRuntime:()=>Promise<boolean>} {
  const controller = new AbortController()
  let service: { openDesignGoLogin: BrowserLoginRemote } | undefined
  let available: Promise<void> | undefined
  let markAvailable: (()=>void) | undefined
  let mountFailed = false
  ctx.effect(() => () => controller.abort())
  ctx.inject([BROWSER_RPC_SERVICE],scope => {
    const current = scope.remote as unknown as { openDesignGoLogin: BrowserLoginRemote }
    service = current
    markAvailable?.()
    scope.effect(() => () => {
      if (service === current) {
        service = undefined
        available = undefined
        markAvailable = undefined
      }
    })
  })
  ctx.effect(async () => {
    try {
      const root = ctx.remote as unknown as { $mount(info: typeof BROWSER_REMOTE): Promise<()=>void> }
      const dispose = await root.$mount(BROWSER_REMOTE)
      if (controller.signal.aborted) { dispose(); return () => {} }
      return dispose
    } catch {
      mountFailed = true
      markAvailable?.()
      console.warn('llm-opendesign-go: browser login Remote mount failed')
      return () => {}
    }
  })
  const invoke=async (action:BrowserLoginAction|'syncRuntime')=>{
    if (controller.signal.aborted) throw new Error('浏览器授权服务已卸载')
    if (!service && !mountFailed) {
      available ??= new Promise<void>(resolve => { markAvailable = resolve })
      await bounded(available,BROWSER_READY_TIMEOUT_MS,controller.signal,'浏览器授权服务连接超时（4秒），请检查 DSH 版本或重启')
    }
    if (!service) throw new Error('浏览器授权 RPC 未挂载，请检查 DSH 版本及宿主日志')
    // Every endpoint is a direct, zero-argument call through the mounted namespace.
    const remote = service
    const result = await bounded(Promise.resolve().then<RemoteResult<unknown>>(()=>remote.openDesignGoLogin[action]()),BROWSER_RPC_TIMEOUT_MS,controller.signal,'浏览器授权 RPC 响应超时（25秒），请重新检查授权状态')
    if (!('ok' in result) || !result.ok) throw new Error('宿主拒绝浏览器授权操作，请检查 DSH 日志')
    return result.value
  }
  const call:BrowserLoginCaller=async action=>{
    const parsed = browserStatusSchema.safeParse(await invoke(action))
    if (!parsed.success) throw new Error('浏览器授权状态响应不兼容，请更新 DSH 和插件')
    return parsed.data
  }
  return Object.assign(call,{syncRuntime:async()=>await invoke('syncRuntime')===true})
}
