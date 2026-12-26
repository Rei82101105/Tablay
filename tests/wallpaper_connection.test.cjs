'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const {join}=require('node:path')
const script=readFileSync(join(__dirname,'../plugins/wallengine/engine.js'),'utf8')+'\nWallpaperEngine'

// Reproduce Edge retaining the original runtime after a successful optional
// grant. Only a newly loaded, same-extension document has connectNative.
function fixture({granted=false,stale=true,problem='',failLoad=false}={}){
 const runtime={id:'tablay',getURL:file=>'chrome-extension://tablay/'+file}
 const calls=[],frames=new Set()
 const permissions={
  contains:async()=>granted,
  request:async()=>granted=true,
  onRemoved:{addListener(fn){this.notify=fn}}
 }
 function connectNative(name){
  assert.equal(name,'io.tablay.wallpaper')
  const source=this
  let message,lost
  return {
   onDisconnect:{addListener(fn){lost=fn}},
   onMessage:{addListener(fn){message=fn}},
   postMessage({op,seq}){
    calls.push(op)
    queueMicrotask(()=>{
     if(problem){
      source.lastError={message:problem}
      lost()
      delete source.lastError
     }else message({seq,value:{total:1,items:[{id:'test'}]}})
    })
   },
   disconnect(){}
  }
 }
 if(!stale)runtime.connectNative=connectNative
 const document={
  createElement(tag){
   assert.equal(tag,'iframe')
   return {remove(){frames.delete(this)}}
  },
  body:{append(frame){
   assert.ok(granted)
   assert.equal(frame.hidden,true)
   assert.equal(frame.src,runtime.getURL('plugins/wallengine/channel.html'))
   frames.add(frame)
   frame.contentWindow={chrome:{runtime:{...runtime,connectNative}}}
   queueMicrotask(()=>failLoad?frame.onerror():frame.onload())
  }}
 }
 const link=runInNewContext(script,{window:{addEventListener(){}},document,clearTimeout,setTimeout,
  Platform:{extension:true,api:{runtime,permissions}},Core:{via:false},privateHost:false})
 async function scan(){
  const port=link.connect()
  try{return await link.scan(port,()=>true)}finally{port.close()}
 }
 return {link,scan,calls,frames,revoke(){granted=false;permissions.onRemoved.notify?.({permissions:['nativeMessaging']})}}
}

test('a fresh native grant works in the original tab, reusing one document until shutdown',async()=>{
 const t=fixture()
 assert.equal(await t.link.allowed(),false)
 assert.equal(t.frames.size,0)
 assert.equal(await t.link.request(),true)
 assert.equal((await t.scan()).total,1)
 assert.equal((await t.scan()).items[0].native,true)
 assert.equal(t.frames.size,1)
 assert.deepEqual(t.calls,['scan','scan'])
 t.link.shutdown()
 assert.equal(t.frames.size,0)
})

test('an already working native API uses no other document',async()=>{
 const t=fixture({granted:true,stale:false})
 assert.equal((await t.scan()).total,1)
 assert.equal(t.frames.size,0)
})

test('concurrent scans share the refresh and shutdown cancels a pending grant check',async()=>{
 const t=fixture({granted:true})
 const first=t.scan()
 t.link.shutdown()
 await assert.rejects(first,/授权|权限/)
 assert.equal(t.frames.size,0)
 assert.deepEqual(t.calls,[])
 await Promise.all([t.scan(),t.scan()])
 assert.equal(t.frames.size,1)
 assert.deepEqual(t.calls,['scan','scan'])
 t.link.shutdown()
})

test('a missing or revoked grant never creates another connection',async()=>{
 const t=fixture()
 await assert.rejects(t.scan(),/授权|权限/)
 await t.link.request()
 await t.scan()
 t.revoke()
 await assert.rejects(t.scan(),/授权|权限/)
 assert.equal(t.frames.size,0)
 assert.deepEqual(t.calls,['scan'])
})

test('native errors keep their specific cause, including on a fresh grant',async()=>{
 for(const [problem,code] of [
  ['Specified native messaging host not found.','missing'],
  ['Access to the specified native messaging host is forbidden.','forbidden'],
  ['Native host has exited.','exited'],
  ['Failed to start native messaging host.','start'],
  ['Error when communicating with the native messaging host.','communication']
 ]){
  const t=fixture({problem,granted:true})
  await assert.rejects(t.scan(),error=>error.code===code)
  t.link.shutdown()
 }
})

test('a failed refresh is recoverable and never suggests reinstalling the host',async()=>{
 const t=fixture({granted:true,failLoad:true})
 await assert.rejects(t.scan(),/刷新/)
 assert.equal(t.frames.size,0)
 assert.deepEqual(t.calls,[])
})
