const test=require('node:test')
const assert=require('node:assert/strict')
const server=require('./webdav_server.cjs')
const engine=require('../src/webdav-engine.js')
const createSync=require('../src/webdav-sync.js')
const snap=require('../src/webdav-snapshot.js')(require('../src/config-index.js')(require('../kernel/config-records.js')))
const binary=call=>call.name.endsWith('.bin')
const put=call=>call.method==='PUT'
const book=text=>new Blob([text],{type:'application/json'})
const mixed=()=>new Map([
 ['book:item',book('x'.repeat(65537))],['tile:image',new Blob(['img'],{type:'image/png'})],
 ['tile:video',new Blob(['movie'],{type:'video/mp4'})],['paper:active',new Blob(['wall'],{type:'image/webp'})]
])
const damage=(dav,name,lost)=>{
 const bytes=dav.files.get(name).bytes
 if(lost)dav.files.delete(name)
 else{
  const changed=Buffer.from(bytes)
  changed[changed.length-1]^=1
  dav.store(name,changed)
 }
 return ()=>dav.store(name,bytes)
}

for(const history of [false,true]){
 const mode=history?'history':'conditional'
 for(const kind of ['large','mixed','partial','alias','new file','fragmented','no tags'])for(const lost of [true,false]){
  test(mode+' rejects '+(lost?'missing ':'same-size damaged ')+kind+' before the first write',async()=>{
   const dav=server(),fresh=()=>dav.client({history})
   if(kind==='no tags')dav.quirks.noPartTag=true
   const assets=mixed()
   if(kind==='large')for(const id of [...assets.keys()])if(id!=='book:item')assets.delete(id)
   if(kind==='alias')assets.set('tile:alias',new Blob([assets.get('book:item')],{type:'image/png'}))
   let first=await fresh().upload({expected:null,assets,data:{motion:true}})
   if(kind==='fragmented'){
    assets.set('book:more',book('another'))
    first=await fresh().upload({expected:first,assets,data:{motion:true}})
   }
   const name=dav.calls.filter(binary).filter(put).at(-1).name
   if(kind==='partial')assets.delete('tile:image')
   if(kind==='new file')assets.set('tile:extra',new Blob(['extra'],{type:'image/webp'}))
   const repair=damage(dav,name,lost)
   const change=async()=>{
    const client=fresh()
    return client.upload({expected:await client.inspect(),assets,data:{motion:false}})
   }
   dav.calls.length=0
   await assert.rejects(change(),{code:lost?'MISSING':'INTEGRITY'})
   assert.ok(!dav.calls.some(put))
   assert.deepEqual(await fresh().inspect(),first)
   repair()
   const next=await change()
   assert.equal(next.previous,first.revision)
   const cold=await fresh().download(next)
   assert.equal(cold.data.motion,false)
   for(const [name,file] of assets)assert.deepEqual(await cold.assets.get(name).bytes(),await file.bytes())
  })
 }
 test(mode+' verifies the final physical object of a multi-part video, even with unrelated new uploads',async()=>{
  const dav=server(),client=dav.client({history}),assets=mixed()
  const clip=new Uint8Array(24*1024*1024+5)
  for(let i=0;i<4;i++)clip[i*8*1024*1024]=i+1
  assets.set('tile:video',new Blob([clip],{type:'video/mp4'}))
  const first=await client.upload({expected:null,data:{},assets})
  const names=dav.calls.filter(binary).filter(put).map(r=>r.name)
  assert.ok(names.length>=2)
  damage(dav,names.at(-1),false)
  assets.set('tile:extra',new Blob(['extra'],{type:'image/png'}))
  dav.calls.length=0
  await assert.rejects(client.upload({expected:await client.inspect(),assets,data:{x:1}}),{code:'INTEGRITY'})
  assert.ok(!dav.calls.some(put))
  assert.deepEqual(await client.inspect(),first)
 })

 test(mode+' manual verification reads the complete remote snapshot and never applies or publishes it',async()=>{
  const dav=server(),client=dav.client({history}),assets=mixed()
  const doc={schemaVersion:1,pages:[],desktopData:{},motion:true,davBooks:[],paperBackup:{kind:'preset',version:1}}
  const snapshot=await snap.pack(doc,assets)
  const head=await client.upload({expected:null,...snapshot})
  const files=dav.calls.filter(binary).filter(put).map(r=>r.name)
  const profile={writable:false,base:snap.basis(head.revision,snapshot,snapshot)}
  const before=structuredClone(profile)
  let checked=0
  const sync=createSync({engine,snap,verifySnapshot:async(data,files)=>{
   assert.deepEqual(data,doc)
   for(const [name,blob] of assets)assert.deepEqual(await files.get(name).bytes(),await blob.bytes())
   checked++
  }})
  const run=()=>sync({mode:'verify',profile,client,active:()=>true,progress(){},applied:assert.fail})
  dav.calls.length=0
  const result=await run()
  assert.match(result.message,/校验|检查/)
  assert.equal(checked,1)
  assert.deepEqual(dav.calls.filter(binary).map(r=>r.name).sort(),files.sort())
  assert.ok(!dav.calls.some(put))
  damage(dav,files[0],false)
  await assert.rejects(run(),{code:'INTEGRITY'})
  assert.equal(checked,1)
  assert.deepEqual(profile,before)
  assert.ok(!dav.calls.some(put))
 })
}
