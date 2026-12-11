/** Prepare the scoped distribution in an isolated checkout of a released tag. */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve, join } from 'node:path'
import assert from 'node:assert/strict'

const target=resolve(process.argv[2]??'.')
assert(!existsSync(join(target,'.git','config')), 'Use a disposable Git worktree, not the main checkout')
const original='dsh-opendesign-go'
const scoped='@code-new-bie/dsh-opendesign-go'
const json=file=>JSON.parse(readFileSync(join(target,file),'utf8'))
const save=(file,value)=>writeFileSync(join(target,file),JSON.stringify(value,null,2)+'\n')
const replace=(file,from,to)=>{
  const path=join(target,file)
  const source=readFileSync(path,'utf8')
  assert.equal(source.split(from).length,2,`Unexpected package identity in ${file}`)
  writeFileSync(path,source.replace(from,to))
}
const pkg=json('package.json')
assert.equal(pkg.name,original)
pkg.name=scoped
pkg.publishConfig={access:'public',registry:'https://registry.npmjs.org/'}
save('package.json',pkg)
const lock=json('package-lock.json')
assert.equal(lock.name,original)
assert.equal(lock.packages[''].name,original)
lock.name=scoped
lock.packages[''].name=scoped
save('package-lock.json',lock)
replace('cordis.patch.yml','name: dsh-opendesign-go','name: "@code-new-bie/dsh-opendesign-go"')
replace('src/browser-remote.ts',"package: 'dsh-opendesign-go'","package: '@code-new-bie/dsh-opendesign-go'")
replace('src/browser-remote.ts',"'dsh-opendesign-go#BrowserPublicStatus'","'@code-new-bie/dsh-opendesign-go#BrowserPublicStatus'")
const naming=json('dsh-plugin.naming.json')
assert.equal(naming.plugin.packageName,original)
naming.plugin={...naming.plugin,namespace:'code-new-bie',coordinate:'code-new-bie/opendesign-go',packageName:scoped}
save('dsh-plugin.naming.json',naming)
console.log(`Prepared ${scoped}@${pkg.version}; provider and loader IDs unchanged.`)
