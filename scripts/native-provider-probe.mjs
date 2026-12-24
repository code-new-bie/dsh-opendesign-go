/** Real DSH native provider integration. All network requests stay on loopback.
 * No real OpenDesign credential, account, or spend is needed.
 */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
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

const provider = 'dsh-opendesign-go'
const model = 'deepseek-v4.1-flash'
const model1214 = 'deepseek-v4.1-flash-1214'
const secondModel='native-probe-second-model'
const secondKey='local-second-key'
const key = 'local-probe-key'
const seen = []
let directoryFailure=false
let directoryRequests=0
let directoryGate
const server = createServer(async (req,res) => {
  if (req.method === 'GET' && req.url === '/v1/models') {
    directoryRequests++
    if(directoryGate){const gate=directoryGate;directoryGate=undefined;await gate}
    if(directoryFailure){res.writeHead(503).end();return}
    const selected=req.headers.authorization==='Bearer '+key?[model,model1214]:req.headers.authorization==='Bearer '+secondKey?[secondModel]:undefined
    if(selected===undefined){res.writeHead(401).end();return}
    res.writeHead(200,{'content-type':'application/json'})
    res.end(JSON.stringify({object:'list',data:selected.map(id=>({id,object:'model',owned_by:'probe'}))}))
    return
  }
  if (req.method === 'POST' && ['/responses-route/v1/responses','/messages-route/v1/messages'].includes(req.url.split('?')[0])) {
    let raw='';for await(const part of req)raw+=part
    seen.push({url:req.url.split('?')[0],authorization:req.headers.authorization,apiKey:req.headers['x-api-key'],version:req.headers['anthropic-version'],body:JSON.parse(raw)})
    res.writeHead(400,{'content-type':'application/json'}).end(JSON.stringify({error:{type:'invalid_request_error',message:'intentional route probe'}}));return
  }
  if (req.method === 'POST' && req.url === '/v1/chat/completions') {
    let raw = ''
    for await (const part of req) raw += part
    const body = JSON.parse(raw)
    seen.push({authorization:req.headers.authorization,body})
    const common = {id:'probe-1',object:'chat.completion.chunk',created:1,model:body.model}
    const events = [
      {...common,choices:[{index:0,delta:{role:'assistant',content:'hello'},finish_reason:null}]},
      {...common,choices:[{index:0,delta:{},finish_reason:'stop'}]},
      {...common,choices:[],usage:{prompt_tokens:3,completion_tokens:1,total_tokens:4}},
    ]
    res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache'})
    for (const event of events) res.write('data: '+JSON.stringify(event)+'\n\n')
    res.end('data: [DONE]\n\n')
    return
  }
  res.writeHead(404).end()
})
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve))
const baseURL = 'http://127.0.0.1:'+server.address().port+'/v1'
process.env.OPENDESIGN_API_KEY = key
process.env.OPENDESIGN_SECOND_KEY=secondKey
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
  {id:'llm',name:'cordis:llm'},
  {id:'llm-pi-ai',name:'cordis:pi-ai',config:{providers:{}}},
  {id:'opendesign-go',name:'cordis:opendesign',config:{enabled:true,apiKeyEnv:'OPENDESIGN_API_KEY',baseURL,protocol:'chat',sessionRef:'',useVelaCredential:false}},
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
    Object.assign(ctx.loader.builtins,{editor:ConfigEditor,settings:Settings,llm:LlmRuntime,'pi-ai':LlmPiAi,opendesign:plugin})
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
  await waitFor(()=>ctx.llm.listProviders().some(p=>p.id===provider),'native provider was not registered via settings')
  assert.equal(route().apiKeyEnv,'OPENDESIGN_API_KEY')
  assert.equal(route().baseURL,baseURL)
  const models = await ctx.llm.listModels(provider)
  assert.deepEqual(models.map(m=>m.id),[model,model1214])
  // A membership edit must update the real native registry without restart.
  const listed=async()=> (await ctx.llm.listModels(provider)).map(m=>m.id)
  const diagnostic=()=>JSON.parse(descriptor('opendesign-go')?.value?.diagnosticsJson??'{}')
  await mutate('opendesign-go',[{op:'set',path:['enabledModelsJson'],value:JSON.stringify([model])}])
  await waitFor(async()=>JSON.stringify(await listed())===JSON.stringify([model]),'model disable did not apply')
  await mutate('opendesign-go',[{op:'set',path:['enabledModelsJson'],value:''}])
  await waitFor(async()=>JSON.stringify(await listed())===JSON.stringify([model,model1214]),'model enable did not apply')
  await waitFor(()=>JSON.stringify(diagnostic().actualModelIds)===JSON.stringify([model,model1214]),'model ID readback not published')
  // A later manual refresh during a held directory request must not be lost.
  const beforeQueued=directoryRequests
  let release
  directoryGate=new Promise(resolve=>{release=resolve})
  try{
    await mutate('opendesign-go',[{op:'set',path:['refreshNonce'],value:'models:'+Date.now()}])
    await waitFor(()=>directoryRequests===beforeQueued+1,'first manual refresh did not start')
    await mutate('opendesign-go',[{op:'set',path:['refreshNonce'],value:'models:'+Date.now()}])
    await new Promise(r=>setTimeout(r,1500))
  }finally{release()}
  await waitFor(()=>directoryRequests===beforeQueued+2,'queued manual refresh did not run')
  const metadata=await ctx.llm.resolveModelInfo(provider,model)
  assert.equal(metadata.id,model)
  const chunks=[]
  for await (const chunk of ctx.llm.stream({provider,model,maxTokens:32,reasoningEffort:'off',messages:[{role:'user',content:[{type:'text',text:'hi'}]}]})) chunks.push(chunk)
  assert(chunks.some(c=>c.type==='finish' && c.reason.kind==='stop'),JSON.stringify(chunks))
  assert.equal(seen.length,1)
  assert.equal(seen[0].authorization,'Bearer '+key)
  assert.equal(seen[0].body.model,model)
  assert.equal(seen[0].body.stream,true)
  assert.equal(seen[0].body.reasoning_effort,'none')
  assert.equal(seen[0].body.max_tokens,32)
  const latest = route().models.find(row=>row.id===model1214)
  assert.equal(latest.contextWindow,1_048_576)
  assert.equal(latest.maxTokens,393_216)
  assert.deepEqual(latest.input,['text','image'])
  assert.deepEqual(latest.reasoningEfforts,{low:'low',medium:'medium',high:'high',max:'max'})
  const latestChunks=[]
  for await (const chunk of ctx.llm.stream({provider,model:model1214,maxTokens:32,reasoningEffort:'medium',messages:[{role:'user',content:[{type:'text',text:'hi'}]}]})) latestChunks.push(chunk)
  assert(latestChunks.some(c=>c.type==='finish' && c.reason.kind==='stop'),JSON.stringify(latestChunks))
  assert.equal(seen.at(-1).body.model,model1214)
  assert.equal(seen.at(-1).body.reasoning_effort,'medium')
  // Native edits are not overwritten on ordinary subscription refresh.
  await mutate('llm-pi-ai',[{op:'set',path:['providers',provider,'models', '0','maxTokens'],value:4096}])
  await waitFor(()=>route()?.models?.[0]?.maxTokens===4096,'native model tuning was not saved')
  await mutate('opendesign-go',[{op:'set',path:['refreshNonce'],value:'models:'+Date.now()}])
  await new Promise(r=>setTimeout(r,5500))
  assert.equal(route()?.models?.[0]?.maxTokens,4096)
  // Explicit protocol selection preserves the directory URL, credentials, model IDs and tuning.
  const origin=baseURL.replace(/\/v1$/,'')
  const protocolBaseURLsJson=JSON.stringify({chat:baseURL,responses:origin+'/responses-route/v1',anthropic:origin+'/messages-route'})
  const beforeSwitch=directoryRequests
  for(const [protocol,api,path] of [['responses','openai-responses','/responses-route/v1/responses'],['anthropic','anthropic-messages','/messages-route/v1/messages']]) {
    await mutate('opendesign-go',[{op:'set',path:['protocol'],value:protocol},{op:'set',path:['protocolBaseURLsJson'],value:protocolBaseURLsJson}])
    await waitFor(()=>route()?.api===api,'protocol was not applied: '+protocol)
    assert.equal(route().baseURL,JSON.parse(protocolBaseURLsJson)[protocol])
    assert.equal(route().models[0].maxTokens,4096)
    assert.equal(route().compat?.maxTokensField,undefined)
    assert.deepEqual((await ctx.llm.listModels(provider)).map(m=>m.id),[model,model1214])
    let failure
    try{for await(const _ of ctx.llm.stream({provider,model,maxTokens:32,messages:[{role:'user',content:[{type:'text',text:'hi'}]}]})){}}
    catch(error){failure=error}
    assert.equal(seen.at(-1).url,path,JSON.stringify(failure))
    if(protocol==='responses')assert.equal(seen.at(-1).authorization,'Bearer '+key)
    else {assert.equal(seen.at(-1).apiKey,key);assert(seen.at(-1).version)}
  }
  await mutate('opendesign-go',[{op:'set',path:['protocol'],value:'chat'}])
  await waitFor(()=>route()?.api==='openai-completions','chat protocol was not restored')
  assert.equal(route().baseURL,baseURL)
  assert.equal(route().models[0].maxTokens,4096)
  assert.equal(route().compat?.maxTokensField,'max_tokens')
  assert.equal(directoryRequests,beforeSwitch)
  directoryFailure=true
  const beforeFailure=directoryRequests
  await mutate('opendesign-go',[{op:'set',path:['refreshNonce'],value:'models:'+Date.now()}])
  await waitFor(()=>directoryRequests>beforeFailure,'directory retry was not requested')
  await new Promise(r=>setTimeout(r,1500))
  assert.equal(route()?.models?.[0]?.maxTokens,4096)
  assert.deepEqual((await ctx.llm.listModels(provider)).map(m=>m.id),[model,model1214])
  directoryFailure=false
  // Switching accounts must replace the model membership and runtime key.
  await mutate('opendesign-go',[{op:'set',path:['apiKeyEnv'],value:'OPENDESIGN_SECOND_KEY'}])
  await waitFor(async()=>route()?.apiKeyEnv==='OPENDESIGN_SECOND_KEY'&&(await ctx.llm.listModels(provider)).map(m=>m.id).join(',')===secondModel,'account switch did not replace native catalog')
  const nextChunks=[]
  for await(const chunk of ctx.llm.stream({provider,model:secondModel,maxTokens:32,messages:[{role:'user',content:[{type:'text',text:'hi'}]}]})) nextChunks.push(chunk)
  assert(nextChunks.some(c=>c.type==='finish'&&c.reason.kind==='stop'),JSON.stringify(nextChunks))
  assert.equal(seen.at(-1).authorization,'Bearer '+secondKey)
  assert.equal(seen.at(-1).body.model,secondModel)
  // User's native unrelated provider must survive plugin withdrawal.
  await mutate('llm-pi-ai',[{op:'set',path:['providers','unrelated'],value:{api:'openai-completions',baseURL,apiKeyEnv:'OPENDESIGN_API_KEY',models:[{id:'other'}]}}])
  await waitFor(()=>ctx.llm.listProviders().some(p=>p.id==='unrelated'),'unrelated vendor not registered')
  await mutate('opendesign-go',[{op:'set',path:['enabled'],value:false}])
  await waitFor(()=>!ctx.llm.listProviders().some(p=>p.id===provider),'explicit disable did not remove native route')
  assert.equal(route(),undefined)
  assert(ctx.llm.listProviders().some(p=>p.id==='unrelated'))
  console.log('native-provider-probe: real profile mutation, native streaming, user tuning, account switch, disable and isolation passed')
} finally {
  await ctx?.fiber.dispose()
  rmSync(home,{recursive:true,force:true})
  server.closeAllConnections()
  await new Promise(resolve=>server.close(resolve))
}
