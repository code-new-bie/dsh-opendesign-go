import {expect,it} from 'vitest'
import {assertConnectionOrigin,connectionBaseURL,connectionFor,defaultConnectionBaseURL,endpointChoices} from '../src/connection-profile.ts'
import {DEFAULT_BASE_URL} from '../src/config-contract.ts'
it('has separate DSH-native defaults and remembered endpoints',()=>{
  expect(defaultConnectionBaseURL('chat')).toBe(DEFAULT_BASE_URL)
  expect(defaultConnectionBaseURL('responses')).toBe(DEFAULT_BASE_URL)
  expect(defaultConnectionBaseURL('anthropic')).toBe('https://amr-link.open-design.ai')
  const config={baseURL:DEFAULT_BASE_URL,protocol:'responses' as const,protocolBaseURLsJson:JSON.stringify({chat:'https://chat.example.test/v1',responses:'https://response.example.test/v1',anthropic:'https://messages.example.test'})}
  expect(connectionFor(config)).toBe('https://response.example.test/v1')
  expect(connectionFor(config,'chat')).toBe('https://chat.example.test/v1')
  expect(endpointChoices(config).anthropic).toBe('https://messages.example.test')
})
it('rejects malformed addresses and full inference paths',()=>{
  for(const url of ['ftp://x','https://user:secret@x','https://x/v1?token=secret','https://x/#fragment','https://x/v1/messages','https://x/v1/responses','https://x/v1/chat/completions']) expect(()=>connectionBaseURL(url)).toThrow()
  expect(connectionBaseURL('https://x/v1/')).toBe('https://x/v1')
})

it('does not forward device credentials to other origins',()=>{
 expect(()=>assertConnectionOrigin('https://other.example.test/v1',true)).toThrow('浏览器授权')
 expect(()=>assertConnectionOrigin(defaultConnectionBaseURL('anthropic'),true)).not.toThrow()
 expect(()=>assertConnectionOrigin('https://other.example.test/v1',false)).not.toThrow()
})
