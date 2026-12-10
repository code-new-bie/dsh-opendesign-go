/** Real DSH native provider integration. All network requests stay on loopback.
 * No real OpenDesign credential, account, or spend is needed.
 */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import * as LlmPiAi from '@deepseek-ai/dsh-llm-pi-ai'
import * as plugin from './lib/index.js'

const provider = 'dsh-opendesign-go'
const model = 'native-probe-model'
const key = 'local-probe-key'
const seen = []
const server = createServer(async (req,res) => {
  if (req.method === 'GET' && req.url === '/v1/models') {
    if (req.headers.authorization !== 'Bearer '+key) { res.writeHead(401).end(); return }
    res.writeHead(200,{'content-type':'application/json'})
    res.end(JSON.stringify({object:'list',data:[{id:model,object:'model',owned_by:'probe'}]}))
    return
  }
  if (req.method === 'POST' && req.url === '/v1/chat/completions') {
    let raw = ''
    for await (const part of req) raw += part
    const body = JSON.parse(raw)
    seen.push({authorization:req.headers.authorization,body})
    const common = {id:'probe-1',object:'chat.completion.chunk',created:1,model}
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
const ctx = new Context()
try {
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(LlmPiAi,{providers:{}})
  const fiber = ctx.plugin(plugin,{enabled:true,apiKeyEnv:'OPENDESIGN_API_KEY',baseURL,protocol:'chat',sessionRef:'',useVelaCredential:false})
  await fiber
  const deadline = Date.now()+8000
  while (!ctx.llm.listProviders().some(p=>p.id===provider) && Date.now()<deadline) await new Promise(r=>setTimeout(r,50))
  assert(ctx.llm.listProviders().some(p=>p.id===provider),'native provider was not registered')
  const models = await ctx.llm.listModels(provider)
  assert.deepEqual(models.map(m=>m.id),[model])
  const metadata=await ctx.llm.resolveModelInfo(provider,model)
  assert.equal(metadata.id,model)
  const chunks=[]
  for await (const chunk of ctx.llm.stream({provider,model,messages:[{role:'user',content:[{type:'text',text:'hi'}]}]})) chunks.push(chunk)
  assert(chunks.some(c=>c.type==='finish' && c.reason.kind==='stop'),JSON.stringify(chunks))
  assert.equal(seen.length,1)
  assert.equal(seen[0].authorization,'Bearer '+key)
  assert.equal(seen[0].body.model,model)
  assert.equal(seen[0].body.stream,true)
  await fiber.dispose()
  assert(!ctx.llm.listProviders().some(p=>p.id===provider),'plugin disposal left the native route registered')
  console.log('native-provider-probe: discovery, native streaming and route disposal passed')
} finally {
  await ctx.fiber.dispose()
  server.closeAllConnections()
  await new Promise(resolve=>server.close(resolve))
}
