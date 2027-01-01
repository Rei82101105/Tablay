const {test}=require('node:test')
const assert=require('node:assert/strict')
const server=require('./webdav_server.cjs')
const engine=require('../src/webdav-engine.js')
const index=require('../src/config-index.js')(require('../kernel/config-records.js'))
const snap=require('../src/webdav-snapshot.js')(index)
const syncService=require('../src/webdav-sync.js')
const MiB=1024*1024,videoType='video/mp4'
const a='a'.repeat(32),b='b'.repeat(32)
const mediaKeys=['tile:'+a,'tile:'+b,'paper:active']

// Use synthetic metadata and opaque bytes. This exercises the same partition,
// transfer and reconciliation code as Full, without a browser or a network.
function fixture(history){
 const items=Array.from({length:5000},(_,i)=>({
  uid:'site'+i,name:'收藏网站 '+i,url:'https://site'+i+'.invalid/page/'+i,description:'分区测试 '+i
 }))
 const groups=Array.from({length:250},(_,i)=>({
  name:'分类 '+i,
  pins:items.slice(20*i,20*i+20).map(({uid})=>({uid,size:'m'})),
  live:{source:'media',effect:'cube',order:'wave',idle:30,hold:10,loop:true,
   media:{card:'imageCard',size:'w',media:i%2?a:b,kind:'video',fit:'cover',fx:50,fy:50}}
 }))
 const doc={schemaVersion:1,motion:true,engine:'bing',davBooks:[],pages:[{uid:'home',items}],
  desktopData:{tiles:JSON.stringify({groups}),directory:JSON.stringify({order:items.map(item=>item.uid)})},
  paperBackup:{kind:'local'}}
 // Cross one real 8 MiB boundary in history mode. Multiple IDs reference
 // the same bytes, including an independent Blob with a different identity.
 const unit=new Blob([new Uint8Array(history?MiB:64*1024)])
 const clip=new Blob([...Array(history?8:1).fill(unit),'last bytes'],{type:videoType})
 const files=new Map(mediaKeys.map((key,i)=>[key,i===1?new Blob([clip],{type:videoType}):clip]))
 return {doc,files,clip}
}

function take(dav,max){
 const calls=dav.calls.splice(0)
 assert.ok(calls.length<=max,'request budget '+max+', got '+calls.length)
 for(const {method,name} of calls){
  if(method!=='PUT'||name.endsWith('.bin'))continue
  const {bytes}=dav.files.get(name)
  assert.ok(bytes.length<=16*1024,'unexpected bulk data in manifest or version pointer')
  assert.ok(!bytes.includes('.invalid/'))
 }
 return calls
}
const parts=calls=>calls.filter(r=>r.name.endsWith('.bin'))
const lengths=(dav,calls)=>calls.map(r=>dav.files.get(r.name).bytes.length).sort((a,b)=>a-b)
const detached=s=>({current:()=>true,...s})
const run=(client,base,here)=>syncService({engine,snap,local:{capture:()=>detached(here)}})({
 client,profile:{base,writable:true},mode:'auto',active:()=>true,progress:()=>{}
})

// The return value is merged into the persistent sync profile. Bound the
// retained structure directly, without depending on GC timing or RSS.
function metadata(result){
 assert.ok(Buffer.byteLength(JSON.stringify(result))<12*1024)
 assert.deepEqual(Object.keys(result.base).sort(),['local','remote','revision'])
 for(const side of [result.base.local,result.base.remote]){
  assert.deepEqual(Object.keys(side).sort(),['records','version'])
  for(const row of side.records)assert.deepEqual(Object.keys(row).sort(),['bytes','hash','key'])
 }
 function visit(x){
  if(typeof x==='string')assert.ok(x.length<256&&!x.includes('.invalid/'))
  if(!x||typeof x!=='object')return
  assert.ok(Array.isArray(x)||Object.getPrototypeOf(x)===Object.prototype,'retained non-JSON payload')
  for(const child of Object.values(x))visit(child)
 }
 visit(result)
}

for(const history of [true,false]){
 const mode=history?'history':'conditional'
 test(mode+' sync keeps 5000 tiles, shared video and single-part edits within the request budget',async()=>{
  const dav=server(),writer=dav.client({history}),reader=dav.client({history})
  const {doc,files,clip}=fixture(history)
  const first=await snap.pack(doc,files)
  const head=await writer.upload({...first,expected:null})
  const initial=take(dav,history?12:16)
  const uploads=parts(initial).filter(r=>r.method==='PUT')
  const largeRecords=first.data.index.records.filter(row=>row.bytes>8192).reduce((sum,row)=>sum+row.bytes,0)
  assert.deepEqual(lengths(dav,uploads),[largeRecords,clip.size].sort((a,b)=>a-b))
  assert.ok(!initial.some(r=>r.method==='GET'&&r.name.endsWith('.bin')))
  const base=snap.basis(head.revision,first,first)
  for(let i=0;i<3;i++){
   const same=await run(writer,base,first)
   metadata(same)
   const checks=take(dav,1)
   assert.equal(checks[0].method,history?'PROPFIND':'GET')
  }

  const cold=await reader.download(await reader.inspect())
  const reads=parts(take(dav,6))
  assert.deepEqual(lengths(dav,reads),lengths(dav,uploads))
  const restored=await snap.unpack(cold)
  assert.equal(restored.pages[0].items.length,5000)
  assert.equal(JSON.parse(restored.desktopData.tiles).groups.flatMap(g=>g.pins).length,5000)
  assert.deepEqual(restored,doc)
  const remoteClip=cold.assets.get(mediaKeys[0])
  for(const key of mediaKeys)assert.equal(cold.assets.get(key),remoteClip)
  assert.equal(remoteClip.size,clip.size)
  assert.equal(await remoteClip.slice(-10).text(),'last bytes')

  // A small appearance change must not even probe layout or video files.
  const settings={...doc,motion:false}
  const second=await snap.pack(settings,files)
  const edited=await run(writer,base,second)
  metadata(edited)
  assert.deepEqual([...snap.changes(base.local,edited.base.local)],['appearance'])
  const update=take(dav,history?6:10)
  assert.equal(parts(update).length,0)
  if(history)assert.equal(update.filter(r=>r.method==='PUT').length,1)
  const warm=await reader.download(await reader.inspect(),{local:cold.assets})
  assert.equal(parts(take(dav,4)).length,0)
  assert.equal(warm.assets.get(mediaKeys[1]),remoteClip)
  assert.deepEqual(await snap.unpack(warm),settings)

  // Renaming one group sends only the tile partition. Even the directory
  // ordering the same 5000 sites stays in its existing physical file.
  const tiles=JSON.parse(settings.desktopData.tiles)
  tiles.groups[42].name='移动设备上的新分组'
  const renamed={...settings,desktopData:{...settings.desktopData,tiles:JSON.stringify(tiles)}}
  const third=await snap.pack(renamed,files)
  const next=await run(writer,edited.base,third)
  metadata(next)
  assert.deepEqual(index.diff(edited.base.local,next.base.local),{changed:['layout.tiles'],deleted:[]})
  const delta=parts(take(dav,history?8:12))
  const writes=delta.filter(r=>r.method==='PUT')
  assert.equal(new Set(delta.map(r=>r.name)).size,1)
  assert.deepEqual(lengths(dav,writes),[third.assets.get('record:layout.tiles').size])
  const fresh=await reader.download(await reader.inspect(),{local:warm.assets})
  const fetched=parts(take(dav,5))
  assert.deepEqual(fetched.map(r=>r.name),writes.map(r=>r.name))
  assert.equal(fresh.assets.get(mediaKeys[2]),remoteClip)
  assert.deepEqual(await snap.unpack(fresh),renamed)

  const local=await snap.pack({...settings,engine:'other'},files)
  const {merged,conflicts}=snap.resolve(edited.base,local,fresh)
  assert.deepEqual(conflicts,[])
  assert.deepEqual(await snap.unpack(merged),{...renamed,engine:'other'})
  assert.equal(dav.calls.length,0)
 })
}
