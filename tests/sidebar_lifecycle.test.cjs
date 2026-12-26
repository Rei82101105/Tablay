'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')

const source=fs.readFileSync(path.join(__dirname,'../plugins/omni/extension/worker.js'),'utf8')
const flag='tablay.omni.sidebar'
const id='omnisearch-gate'
function worker({previous,active=true,sidebarConsent=true}={}){
 const env={state:{[flag]:active},registered:previous,access:true,injected:[],errors:[]}
 const event=name=>({addListener:fn=>{env[name]=fn}})
 const chrome={
  runtime:{onStartup:event('start'),onInstalled:event('install')},
  permissions:{contains:async()=>env.access,onRemoved:event('removed')},
  storage:{local:{get:async()=>({...env.state}),set:async data=>Object.assign(env.state,data),onChanged:event('changed')}},
  tabs:{query:async()=>[{id:1,url:'https://www.google.com/search?q=one'}]},
  scripting:{
   getRegisteredContentScripts:async()=>env.registered?[env.registered]:[],
   registerContentScripts:async([script])=>{assert.ok(!env.registered);env.registered=script},
   updateContentScripts:async([script])=>{assert.equal(env.registered?.id,id);env.registered=script},
   unregisterContentScripts:async({ids})=>{assert.equal(ids[0],id);env.registered=null},
   executeScript:async req=>env.injected.push(req)
  }
 }
 vm.runInNewContext(source,{chrome,URL,sidebarConsent,catalog:[],sitePaths:{'www.google.com':true},
  keys:{groups:'groups',scope:'scope',engines:'engines',enabledOptional:'enabledOptional'},
  console:{error:(...args)=>env.errors.push(args)}})
 return env
}

test('sidebar gates are session-only, stop immediately and return only on explicit enable',async()=>{
 const env=worker()
 await env.install()
 assert.equal(env.registered.id,id)
 assert.equal(env.registered.persistAcrossSessions,false)
 assert.equal(env.injected.length,1)
 env.state[flag]=false
 await env.changed({[flag]:{newValue:false}})
 assert.equal(env.registered,null)
 await env.start()
 assert.equal(env.registered,null)
 assert.equal(env.injected.length,1)
 env.state[flag]=true
 await env.changed({[flag]:{newValue:true}})
 assert.equal(env.registered.persistAcrossSessions,false)
 assert.equal(env.injected.length,2)
 env.access=false
 await env.removed()
 assert.equal(env.registered,null)
 assert.equal(env.state[flag],false)
 assert.deepEqual(env.errors,[])
})

test('a previous permanent sidebar registration is upgraded or removed on startup',async()=>{
 const before=worker()
 await before.start()
 for(const active of [true,false]){
  const env=worker({previous:{...before.registered,persistAcrossSessions:true},active})
  await env.start()
  if(active)assert.equal(env.registered.persistAcrossSessions,false)
  else assert.equal(env.registered,null)
  assert.deepEqual(env.errors,[])
 }
})

test('a managed reinstall never reuses a previous sidebar grant, even with retained site access',async()=>{
 const sidebarConsent='b'.repeat(32)
 const previous={id,persistAcrossSessions:true}
 for(const active of [true,'a'.repeat(32)]){
  const env=worker({active,previous,sidebarConsent})
  await env.install()
  assert.equal(env.registered,null)
  assert.equal(env.injected.length,0)
  env.state[flag]=sidebarConsent
  await env.changed({[flag]:{newValue:sidebarConsent}})
  assert.equal(env.registered.id,id)
  assert.equal(env.injected.length,1)
  const update=worker({active:env.state[flag],sidebarConsent})
  await update.start()
  assert.equal(update.registered.id,id)
  update.access=false
  await update.removed()
  assert.equal(update.state[flag],false)
  assert.equal(update.registered,null)
  assert.deepEqual(update.errors,[])
 }
})
