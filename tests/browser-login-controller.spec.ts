import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { createBrowserLoginCaller, BROWSER_READY_TIMEOUT_MS, BROWSER_RPC_TIMEOUT_MS } from '../src/client/browser-login-controller.ts'

const idle = {jobId:null,state:'idle',configured:false}
function fixture(mountError=false) {
  const startLogin=vi.fn(async()=>({ok:true,value:{...idle,jobId:'job-a',state:'launching'}}))
  const loginStatus=vi.fn(async()=>({ok:true,value:idle}))
  const syncRuntime=vi.fn(async()=>({ok:true,value:true}))
  const remote={openDesignGoLogin:{startLogin,loginStatus,syncRuntime}}
  let activate: (()=>void) | undefined
  const cleanup:(()=>void)[]=[]
  const scope={remote,effect:(fn:()=>()=>void)=>{cleanup.push(fn())}}
  const mount=vi.fn(async()=>{if(mountError) throw Error('private mount error'); return ()=>{}})
  const ctx={
    // Root grants only the transport, not the named namespace.
    remote:{$mount:mount},
    effect:(fn:()=>unknown)=>{const r=fn();if(typeof r==='function')cleanup.push(r as ()=>void)},
    inject:(keys:string[],callback:(scope:unknown)=>void)=>{
      expect(keys).toEqual(['remote.openDesignGoLogin'])
      activate=()=>callback(scope)
    },
  } as unknown as Context
  const call=createBrowserLoginCaller(ctx)
  return {call,startLogin,loginStatus,syncRuntime,mount,activate:()=>activate?.(),dispose:()=>cleanup.reverse().forEach(fn=>fn())}
}
afterEach(()=>vi.useRealTimers())
describe('browser login Remote caller',()=>{
  it('waits for the injected namespace and invokes zero-argument methods there, not on the root',async()=>{
    const f=fixture()
    try {
      const pending=f.call('startLogin')
      expect(f.startLogin).not.toHaveBeenCalled()
      f.activate()
      await expect(pending).resolves.toMatchObject({state:'launching'})
      expect(f.startLogin).toHaveBeenCalledWith()
      await expect(f.call('loginStatus')).resolves.toEqual(idle)
      expect(f.loginStatus).toHaveBeenCalledWith()
      await expect(f.call.syncRuntime()).resolves.toBe(true)
      expect(f.syncRuntime).toHaveBeenCalledWith()
    } finally {f.dispose()}
  })
  it('bounds missing namespace and allows retry when it later appears',async()=>{
    vi.useFakeTimers()
    const f=fixture()
    try {
      const failure=expect(f.call('startLogin')).rejects.toThrow('连接超时')
      await vi.advanceTimersByTimeAsync(BROWSER_READY_TIMEOUT_MS)
      await failure
      f.activate()
      await expect(f.call('startLogin')).resolves.toMatchObject({state:'launching'})
    } finally {f.dispose()}
  })
  it('reports mount failure without leaking raw exceptions',async()=>{
    const f=fixture(true)
    try {await expect(f.call('startLogin')).rejects.toThrow('RPC 未挂载')} finally {f.dispose()}
  })
  it('bounds a stalled call and cancels waits on disposal',async()=>{
    vi.useFakeTimers()
    const f=fixture()
    f.activate()
    f.startLogin.mockImplementation(()=>new Promise(()=>{}))
    try {
      const failure=expect(f.call('startLogin')).rejects.toThrow('响应超时')
      await vi.advanceTimersByTimeAsync(BROWSER_RPC_TIMEOUT_MS)
      await failure
      const cancelled=expect(f.call('startLogin')).rejects.toThrow('已卸载')
      f.dispose()
      await cancelled
    } finally {f.dispose()}
  })
})
