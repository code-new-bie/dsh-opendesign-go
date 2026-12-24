/** Real DSH HMR hot insert, using a mocked OpenDesign directory and grant.
 * The public sync RPC handler is invoked outside the host transaction.
 */
import assert from 'node:assert/strict'
import { mkdirSync,mkdtempSync,rmSync,realpathSync,writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { boot,initProfile,readProfilePatches } from '@deepseek-ai/dsh-app-boot'
import ConfigEditor from '@deepseek-ai/dsh-config-editor'
import Settings from '@deepseek-ai/dsh-settings'
import Hmr from '@deepseek-ai/dsh-hmr'
import Timer from '@deepseek-ai/cordis-plugin-timer'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import * as LlmPiAi from '@deepseek-ai/dsh-llm-pi-ai'
import * as plugin from './lib/index.js'

import CredentialsLocal from '@deepseek-ai/dsh-credentials-local'
import {credentialKey} from '@deepseek-ai/dsh-credentials'
const provider='dsh-opendesign-go',model='deepseek-v4.1-flash',model1214='deepseek-v4.1-flash-1214'
const baseURL='https://amr-link.open-design.ai/v1'
const ids=[model,model1214,...Array.from({length:62},(_,i)=>'probe-model-'+(i+1))]
ids[10]='kimi-k3.2-flash'
const selected=ids.slice(0,10)
const protocolBaseURLsJson=JSON.stringify({chat:baseURL,responses:baseURL,anthropic:baseURL.replace(/\/v1$/,'')})
const grant={kind:'device',controlKey:'control-test',runtimeKey:'runtime-test',workspaceId:'workspace-a',memberId:'member-a',binding:'binding-a'}
const reply=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}})
globalThis.fetch=async(input,init)=>{
 const url=new URL(typeof input==='string'?input:input.url??input.href)
 if(url.hostname==='amr-link.open-design.ai'&&url.pathname==='/v1/models')return reply({object:'list',data:ids.map(id=>id==='kimi-k3.2-flash'?{id,context_length:1048000,supports_reasoning:true,architecture:{input_modalities:['text'],output_modalities:['text']},metadata:{context_limit:1048000,context_budget:232000,reasoning_effort:'high'}}:{id})})
 if(url.hostname==='amr-api.open-design.ai'&&url.pathname.endsWith('/workspaces/current'))return reply({activeWorkspaceId:grant.workspaceId,workspaceMemberId:grant.memberId,memberStatus:'active'})
 if(url.hostname==='amr-api.open-design.ai'&&url.pathname.endsWith('/billing/preflight')&&url.searchParams.has('modelId'))return reply({schemaVersion:1,workspaceId:grant.workspaceId,workspaceMemberId:grant.memberId,modelId:url.searchParams.get('modelId'),generatedAt:new Date().toISOString(),codingPlan:{workspaceId:grant.workspaceId,eligible:true,tier:'go'},modelCovered:ids.slice(0,20).includes(url.searchParams.get('modelId')),funding:ids.slice(0,20).includes(url.searchParams.get('modelId'))?'coding_plan':'wallet'})
 return new Response(null,{status:503})
}
const home=realpathSync(mkdtempSync(join(tmpdir(),'opendesign-native-probe-')))
const dir=join(home,'profiles','test')
initProfile(dir,['test-bundle'])
const bundle=join(dir,'node_modules','test-bundle')
mkdirSync(bundle,{recursive:true})
writeFileSync(join(home,'package.json'),'{"name":"test-installation"}\n')
writeFileSync(join(bundle,'package.json'),JSON.stringify({name:'test-bundle',version:'1.0.0',dsh:{bundle:{patch:'cordis.patch.yml'}}}))
writeFileSync(join(bundle,'cordis.patch.yml'),JSON.stringify([{insert:[
  {id:'config-editor',name:'cordis:editor'},
  {id:'settings',name:'cordis:settings'},
  {id:'credentials',name:'cordis:credentials',config:{path:join(home,'.credentials.yaml'),watch:false}},
  {id:'llm',name:'cordis:llm'},
  {id:'llm-pi-ai',name:'cordis:pi-ai',config:{providers:{}}},
]}]))
writeFileSync(join(dir,'cordis.yml'),'[]\n')
const profile={name:'test',startedBundles:['test-bundle'],dir,patchPath:join(dir,'cordis.patch.yml'),installAnchor:join(home,'package.json'),cwd:home,home,overlays:[],overlayPaths:[],telemetryDisabledEnv:undefined}
let ctx
const waitFor=async(fn,message)=>{
  const deadline=Date.now()+15000
  while(Date.now()<deadline){if(await fn())return;await new Promise(r=>setTimeout(r,100))}
  throw Error(message)
}
try {
  ctx=await boot('test',join(dir,'cordis.yml'),readProfilePatches('test',profile),ctx=>{
    ctx.provide('profileContext',profile)
    ctx.provide('appReady',{onReady:listener=>{listener();return ()=>{}}})
    Object.assign(ctx.loader.builtins,{editor:ConfigEditor,settings:Settings,credentials:CredentialsLocal,llm:LlmRuntime,'pi-ai':LlmPiAi,opendesign:plugin})
  })
  await ctx.plugin(Timer)
  await ctx.plugin(Hmr,{root:[],ignored:[],debounce:0})
  await ctx.hmr.runExclusive(async()=>{})
  const descriptor=ns=>ctx.settings.describe().find(r=>r.ns===ns)
  const route=()=>descriptor('llm-pi-ai')?.value?.providers?.[provider]
  // Background catalog and diagnostic writes can legitimately advance the revision
  // between the simulated UI's read and the mutation. Refresh the revision and
  // retry only conflicts; preserve all semantic assertions and other errors.
  const mutate=async(ns,ops)=>{
    for(let attempt=0;;attempt++){
      try{return await ctx.settings.mutate(ns,ops,descriptor(ns).revision)}
      catch(error){
        if(error?.code!=='SETTINGS_CONFLICT'||attempt>=4)throw error
        await new Promise(resolve=>setTimeout(resolve,100))
      }
    }
  }
  await ctx.credentials.modifyRecord(credentialKey('llm-opendesign-go','browser-login'),()=>({kind:'grant',payload:grant}))
  await ctx.configEditor.insert({id:'opendesign-go',name:'cordis:opendesign',config:{enabled:true,apiKeyEnv:'OPENDESIGN_BROWSER_LOGIN',baseURL,workspaceId:'workspace-a',protocol:'anthropic',protocolBaseURLsJson,enabledModelsJson:JSON.stringify(selected),sessionRef:'',useVelaCredential:false}})
  let service
  ctx.inject(['openDesignGoLogin'],scope=>{service=scope.openDesignGoLogin})
  await waitFor(()=>service!==undefined,'sync service absent')
  await new Promise(r=>setTimeout(r,1500))
  // Native HMR activation may leave inherited transaction context in timers.
  // Invoke the public sync RPC handler from this independent caller.
  assert.equal(service.syncRuntime(),true)
  await waitFor(()=>ctx.llm.listProviders().some(p=>p.id===provider),'hot insert provider not registered after client pulse')
  const modelIds=async()=> (await ctx.llm.listModels(provider)).map(m=>m.id)
  const actual=()=>JSON.parse(descriptor('opendesign-go')?.value?.diagnosticsJson||'{}')
  await waitFor(()=>actual().modelCount===10,'initial diagnostics not 10')
  assert.deepEqual(await modelIds(),selected)
  for(const next of [ids.slice(0,11),ids.slice(0,10),ids.slice(0,11)]) {
    const start=Date.now()
    await mutate('opendesign-go',[{op:'set',path:['enabledModelsJson'],value:JSON.stringify(next)},{op:'set',path:['manualEnabledModelsJson'],value:'{}'}])
    assert.equal(service.syncRuntime(),true)
    try {
      await waitFor(async()=>JSON.stringify(await modelIds())===JSON.stringify(next),'listModels not changed')
      await waitFor(()=>actual().modelCount===next.length,'diagnostic not changed')
      console.log('PASS',next.length,Date.now()-start,'ms',route().models.length,actual().modelCount, JSON.stringify(route().models.find(m=>m.id==='kimi-k3.2-flash')))
    } catch(e) {
      console.log('expected',next,'config models',route()?.models?.map(m=>m.id),'actual',await modelIds(),'diag',actual())
      throw e
    }
  }
  const beforeCatalog=JSON.parse(descriptor('opendesign-go').value.catalogJson).asOf
  const nonce='models:'+Date.now()
  await mutate('opendesign-go',[{op:'set',path:['refreshNonce'],value:nonce}])
  assert.equal(service.syncRuntime(),true)
  await waitFor(()=>JSON.parse(descriptor('opendesign-go').value.catalogJson).asOf!==beforeCatalog,'manual catalog refresh did not publish')
  await waitFor(()=>actual().observedRefreshNonce===nonce,'refresh acknowledgment missing')
  const beforeCoverage=JSON.parse(descriptor('opendesign-go').value.catalogJson).coverage.checkedAt
  const forceNonce='coverage:'+Date.now()
  await mutate('opendesign-go',[{op:'set',path:['refreshNonce'],value:forceNonce}])
  assert.equal(service.syncRuntime(),true)
  await waitFor(()=>JSON.parse(descriptor('opendesign-go').value.catalogJson).coverage.checkedAt!==beforeCoverage,'explicit coverage refresh did not publish')
  console.log('hot insert and client sync proof passed')
}finally{await ctx?.fiber.dispose();rmSync(home,{recursive:true,force:true})}
