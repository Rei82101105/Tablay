const test=require('node:test')
const assert=require('node:assert/strict')
const server=require('./webdav_server.cjs')
const engine=require('../src/webdav-engine.js')
const createSync=require('../src/webdav-sync.js')
const records=require('../kernel/config-records.js')
const snap=require('../src/webdav-snapshot.js')(require('../src/config-index.js')(records))

async function library(count,size=0){
 const davBooks=[],files=new Map()
 for(let i=0;i<count;i++){
  const node={title:'synthetic '+i,url:'https://fixture.invalid/'+i}
  if(size)node.title+='x'.repeat(size-JSON.stringify([node]).length)
  const text=JSON.stringify([node])
  const id='book-'+(await records.measure('book',text)).hash
  davBooks.push({id,name:'Sample '+i,skipped:0,time:1,layouts:['tiles'],globalSearch:false})
  files.set('book:'+id,new Blob([text],{type:'application/json'}))
 }
 const doc={schemaVersion:1,pages:[],desktopData:{},motion:true,davBooks,paperBackup:{kind:'preset',version:1}}
 return {files,pack:motion=>snap.pack({...doc,motion},files)}
}

const binary=r=>r.name.endsWith('.bin')
const published=r=>r.method==='PUT'&&(r.name==='head.json'||r.name.startsWith('history/commit-'))
const methods=calls=>Object.fromEntries(['GET','HEAD','PUT','PROPFIND'].map(m=>[m,calls.filter(r=>r.method===m).length]))
for(const history of [false,true]){
 const mode=history?'history':'conditional'
 for(const count of [1,2])for(const damage of ['healthy','missing','replaced']){
  test(mode+' settings edit with '+damage+' '+(count===1?'original':'bundle'),async t=>{
   const dav=server(),fresh=()=>dav.client({history})
   const {files,pack}=await library(count)
   const first=await fresh().upload({expected:null,...await pack(true)})
   const writes=dav.calls.filter(r=>binary(r)&&r.method==='PUT')
   assert.equal(writes.length,1)
   const name=writes[0].name,original=dav.files.get(name).bytes
   if(damage==='missing')dav.files.delete(name)
   if(damage==='replaced'){
    const changed=Buffer.from(original)
    changed[changed.length-1]^=1
    dav.store(name,changed)
   }
   const upload=async()=>fresh().upload({expected:first,...await pack(false)})
   dav.calls.length=0
   if(damage!=='healthy'){
    await assert.rejects(upload(),{code:damage==='missing'?'MISSING':'INTEGRITY'})
    assert.deepEqual(methods(dav.calls),{GET:history?2:3,HEAD:0,PUT:0,PROPFIND:history?1:0})
    assert.deepEqual(dav.calls.filter(binary).map(r=>r.method),['GET'])
    assert.deepEqual(await fresh().inspect(),first)
    // The remote object is repaired independently. Retry the same local
    // change against the original head, with no object cache on either side.
    dav.store(name,original)
    dav.calls.length=0
   }
   const next=await upload()
   assert.equal(next.previous,first.revision)
   assert.notEqual(next.revision,first.revision)
   assert.ok(dav.calls.length<=(history?6:10))
   const parts=dav.calls.filter(binary)
   assert.ok(parts.length<=1&&parts.every(r=>r.method==='GET'&&r.name===name))
   t.diagnostic(JSON.stringify(methods(dav.calls)))
   const peer=fresh(),restored=await peer.download(await peer.inspect())
   assert.equal((await snap.unpack(restored)).motion,false)
   for(const [id,blob] of files)assert.equal(await restored.assets.get(id).text(),await blob.text())
   assert.equal((await snap.unpack(await peer.download(next,{previous:true}))).motion,true)
  })
 }

 test(mode+' reuses only this sync inspection, verifies the prior manifest and keeps the request budget',async t=>{
  const dav=server(),fresh=()=>dav.client({history})
  const {pack}=await library(1)
  const original=await pack(true),edited=await pack(false)
  const first=await fresh().upload({...original,expected:null})
  const profile={base:snap.basis(first.revision,original,original),writable:true}
  const sync=createSync({engine,snap,local:{capture:()=>({...edited,current:()=>true})}})
  const run=()=>sync({client:fresh(),profile,mode:'auto',active:()=>true,progress(){}})
  const manifest=[...dav.files.keys()].find(name=>name.includes(first.revision))
  const part=[...dav.files.keys()].find(name=>name.endsWith('.bin'))
  for(const name of [manifest,part]){
   const original=dav.files.get(name).bytes,changed=Buffer.from(original)
   changed[0]^=1
   dav.store(name,changed)
   dav.calls.length=0
   await assert.rejects(run(),{code:'INTEGRITY'})
   assert.ok(dav.calls.length<=(name===manifest?2:3))
   assert.ok(!dav.calls.some(r=>r.method==='PUT'))
   assert.equal(dav.calls.filter(r=>r.name===manifest).length,1)
   assert.equal(profile.base.revision,first.revision)
   dav.store(name,original)
  }
  dav.calls.length=0
  Object.assign(profile,await run())
  t.diagnostic(JSON.stringify(methods(dav.calls)))
  assert.ok(dav.calls.length<=(history?6:10))
  const checks=dav.calls.filter(r=>r.method==='PROPFIND'||r.name==='head.json'&&r.method==='GET')
  assert.equal(checks.length,3)
  assert.equal(dav.calls.at(-3),checks[1])
  assert.ok(published(dav.calls.at(-2)))
  assert.equal(dav.calls.at(-1),checks[2])
  const peer=fresh(),head=await peer.inspect()
  assert.equal(head.revision,profile.base.revision)
  assert.equal((await snap.unpack(await peer.download(head))).motion,false)
  dav.calls.length=0
  await run()
  assert.equal(dav.calls.length,1)
 })

 test(mode+' keeps a changed head, including same-revision replacement, and rejects stale local data',async()=>{
  const dav=server(),fresh=()=>dav.client({history}),client=fresh()
  const {pack}=await library(1)
  const first=await client.upload({expected:null,...await pack(true)})
  const edited=await pack(false)
  const apply=(expected,check=()=>true)=>client.upload({...edited,expected,check})
  const replaced=await client.inspect()
  if(history){
   const name=[...dav.files.keys()].find(k=>k.includes(first.revision))
   const other=name.replace('-'+first.updatedAt.toString(36)+'.','-'+(first.updatedAt+1).toString(36)+'.')
   assert.notEqual(name,other)
   dav.store(other,dav.files.get(name).bytes)
  }else dav.store('head.json',dav.files.get('head.json').bytes)
  const current=await fresh().inspect()
  assert.equal(current.revision,first.revision)
  assert.notEqual(current.etag,replaced.etag)
  dav.calls.length=0
  await assert.rejects(apply(replaced),{code:'CONFLICT'})
  assert.ok(!dav.calls.some(published))
  assert.deepEqual(await fresh().inspect(),current)
  const changed=await client.inspect()
  dav.calls.length=0
  await assert.rejects(apply(changed,()=>false),{code:'STALE'})
  assert.ok(!dav.calls.some(published))
  assert.deepEqual(await fresh().inspect(),current)
 })

 test(mode+' foreign, superseded and altered inspection results cannot bypass a fresh check',async()=>{
  const dav=server(),fresh=()=>dav.client({history}),client=fresh()
  const {pack}=await library(1)
  const initial=await client.upload({expected:null,...await pack(true)})
  const edited=await pack(false)
  const stale=await client.inspect()
  const known=await client.inspect()
  const other=await fresh().inspect()
  const newer=await fresh().upload({expected:initial,...edited})
  for(const expected of [stale,other,{...known}]){
   dav.calls.length=0
   await assert.rejects(client.upload({expected,...edited,check:()=>true}),{code:'CONFLICT'})
   assert.equal(dav.calls.length,1)
   assert.ok(!dav.calls.some(published))
  }
  const altered=await client.inspect()
  altered.revision=initial.revision
  dav.calls.length=0
  await assert.rejects(client.upload({expected:altered,...edited,check:()=>true}),{code:'CONFLICT'})
  assert.ok(!dav.calls.some(r=>binary(r)||r.method==='PUT'))
  assert.deepEqual(await fresh().inspect(),newer)
 })

 test(mode+' bounds verification to one small file and leaves old media and mixed bundles untouched',async()=>{
  for(const kind of ['boundary','large','media','gap','alias','fragmented']){
   const dav=server(),fresh=()=>dav.client({history}),client=fresh()
   let {files,pack}=await library(1,kind==='boundary'?65536:kind==='large'?65537:0)
   const [book]=files.values()
   if(['media','gap','alias'].includes(kind))
    files.set('tile:fixture',new Blob([kind==='alias'?book:'other bytes'],{type:'image/png'}))
   const first=await fresh().upload({expected:null,...await pack(true)})
   if(kind==='gap'||kind==='alias')files.delete('tile:fixture')
   if(kind==='fragmented'){
    const more=await library(2)
    files=more.files
    pack=more.pack
    await fresh().upload({expected:first,...await pack(true)})
    assert.equal(dav.calls.filter(r=>r.method==='PUT'&&binary(r)).length,2)
   }
   dav.calls.length=0
   const next=await client.upload({expected:await client.inspect(),...await pack(false)})
   assert.ok(dav.calls.length<=(history?6:10),kind)
   assert.deepEqual(dav.calls.filter(binary).map(r=>r.method),kind==='boundary'?['GET']:[],kind)
   dav.calls.length=0
   await client.upload({expected:await client.inspect(),...await pack(false)})
   assert.ok(!dav.calls.some(r=>binary(r)||r.method==='PUT'),kind)
   const restored=await fresh().download(next)
   for(const [key,value] of files)assert.equal(await restored.assets.get(key).text(),await value.text(),kind)
  }
 })

 test(mode+' stops at a rate limit on the retained object',async()=>{
  const dav=server(),client=dav.client({history}),{pack}=await library(1)
  await client.upload({expected:null,...await pack(true)})
  dav.calls.length=0
  dav.quirks.interrupt=r=>binary(r)?429:0
  await assert.rejects(client.upload({expected:await client.inspect(),...await pack(false)}),{code:'RATE_LIMIT'})
  await assert.rejects(client.inspect(),{code:'RATE_LIMIT'})
  assert.equal(dav.calls.length,3)
  assert.ok(binary(dav.calls.at(-1)))
  assert.ok(!dav.calls.some(r=>r.method==='PUT'))
 })
}

test('resolving a history fork cannot recommit a broken original under the same revision',async()=>{
 const dav=server(),fresh=()=>dav.client({history:true}),{pack}=await library(1)
 const first=await fresh().upload({expected:null,...await pack(true)})
 const edited=await pack(false)
 await assert.rejects(fresh().upload({expected:first,...edited,check:async()=>{
  await fresh().upload({expected:first,...edited,data:{...edited.data,peer:true}})
  return true
 }}),{code:'CONFLICT'})
 const client=fresh(),head=await client.inspect()
 assert.equal(head.branches.length,2)
 const chosen=await client.download(head,{revision:head.revision})
 dav.files.delete(dav.calls.find(binary).name)
 dav.calls.length=0
 await assert.rejects(client.upload({...chosen,expected:head,resolve:true}),{code:'MISSING'})
 assert.ok(!dav.calls.some(published))
 assert.deepEqual(await fresh().inspect(),head)
})

test('history capacity is checked again when unrelated entries leave the tip unchanged',async()=>{
 const dav=server(),client=dav.client({history:true}),{pack}=await library(1)
 await client.upload({expected:null,...await pack(true)})
 const expected=await client.inspect()
 const filler=Array.from({length:649},(_,i)=>'<D:response><D:href>/dav/root/Tablay/history/x'+i+'</D:href></D:response>').join('')
 dav.quirks.xml=xml=>xml.replace('</D:multistatus>',filler+'</D:multistatus>')
 dav.calls.length=0
 await assert.rejects(client.upload({expected,...await pack(false)}),{code:'HISTORY_FULL'})
 assert.ok(!dav.calls.some(published))
})
