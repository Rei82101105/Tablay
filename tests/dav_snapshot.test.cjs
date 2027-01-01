const test=require('node:test')
const assert=require('node:assert/strict')
const envelope=require('../kernel/config-records.js')
const index=require('../src/config-index.js')(envelope)
const snap=require('../src/webdav-snapshot.js')(index)
function document(patch={}){
 return {schemaVersion:1,layout:'tiles',pages:[],desktopData:{tiles:'{"groups":[]}'},davBooks:[],
  motion:true,engine:'bing',custom:[],paperBackup:{version:1,kind:'preset'},...patch}
}
const pack=(patch,extra)=>snap.pack(document(patch),new Map(extra))
test('a snapshot stores only an index, separate config parts and unmodified binary files',async()=>{
 const video=new Blob(['data'],{type:'video/mp4'})
 const value=await pack({installTokens:{abc:'x'},bg:'local',tilePictures:{},engine:'baidu'},[['tile:a',video]])
 assert.equal(value.assets.get('tile:a'),video)
 assert.ok(!JSON.stringify(value.data).includes('baidu'))
 const doc=await snap.unpack(value)
 assert.equal(doc.engine,'baidu')
 for(const field of ['installTokens','bg','tilePictures'])assert.ok(!Object.hasOwn(doc,field))
 const corrupt=structuredClone(value)
 corrupt.assets.set('record:workspace',new Blob(['{}']))
 await assert.rejects(snap.unpack(corrupt))
 corrupt.assets.delete('record:workspace')
 await assert.rejects(snap.unpack(corrupt))
 await assert.rejects(snap.unpack({...value,data:{...value.data,version:10}}))
 assert.throws(()=>snap.same(value.data.index,{...value.data.index,records:[{key:'__proto__'}]}))
})
test('provider switches only activate their own restore handlers, keeping the file index compatible',async()=>{
 const before=await pack({})
 for(const [name,group] of Object.entries({
  clock:'settings',date:'settings',menuItems:'settings',bookmarks:'workspace',phoneEnabled:'workspace',
  onlineIcons:'workspace',omni:'search',wallpaper:'wallpaper',wallengine:'wallpaper'
 })){
  const next=await pack({[name]:true})
  assert.deepEqual([...snap.changes(before.data.index,next.data.index)],[group])
  assert.equal((await snap.unpack(next))[name],true)
 }
 const legacy={bookmarks:true,omni:false,wallpaper:true,wallengine:false}
 const {parts,index:manifest}=await index.snapshot(legacy)
 assert.deepEqual([...parts.keys()],['settings'])
 assert.deepEqual(await index.assemble(manifest,k=>parts.get(k)),legacy)
})
test('use remote theme and local tile edits together, without exchanging artwork references',async()=>{
 const a=new Blob(['a']),b=new Blob(['b'])
 const before=await pack({})
 const local=await pack({desktopData:{tiles:'{"cover":"a"}'}},[['tile:a',a]])
 const remote=await pack({motion:false,paperBackup:{version:1,kind:'local'}},[['paper:active',b]])
 const base=snap.basis('abc',before,before)
 const {merged,conflicts}=snap.resolve(base,local,remote)
 assert.deepEqual(conflicts,[])
 assert.deepEqual(await snap.unpack(merged),document({desktopData:{tiles:'{"cover":"a"}'},motion:false,paperBackup:{version:1,kind:'local'}}))
 assert.equal(merged.assets.get('tile:a'),a)
 assert.equal(merged.assets.get('paper:active'),b)
 assert.equal(snap.same(base.local,before.data.index),true)
 assert.equal(snap.same(base.local,local.data.index),false)
})
test('moving websites and changing a folder or layout on a peer is one conflict, never a partial layout',async()=>{
 const original=await pack({})
 const a=await pack({desktopData:{tiles:'{"layout":"new"}'}})
 for(const changes of [{pages:[{name:'changed'}]},{desktopData:{'tiles-remote':'{}'}}]){
  const remote=await pack(changes)
  const plan=snap.resolve(snap.basis('x',original,original),a,remote)
  assert.deepEqual(plan.conflicts,['workspace'])
  assert.ok(!plan.merged)
 }
})
test('device-local normalized fields do not overwrite a source on an unrelated edit',async()=>{
 const cloud=await pack({engine:'custom',desktopData:{tiles:'{"media":"a"}'}})
 const device=await pack({engine:'bing',desktopData:{tiles:'{"media":"b"}'}})
 const edit=await pack({engine:'bing',desktopData:{tiles:'{"media":"b"}'},motion:false})
 const base=snap.basis('x',device,cloud)
 const {merged}=snap.resolve(base,edit,cloud)
 const final=await snap.unpack(merged)
 assert.equal(final.engine,'custom')
 assert.equal(final.motion,false)
 assert.equal(final.desktopData.tiles,'{"media":"a"}')
 assert.deepEqual(snap.resolve(base,edit,merged).conflicts,[])
})
test('a tile rename cannot republish private local originals or revert a remote library rename',async()=>{
 const body=new Blob(['library']),mine=new Blob(['local-only'])
 const headers=[{id:'a',name:'old'},{id:'b',name:'keep here'}]
 const localFiles=[['book:a',body],['book:b',mine]]
 const device=await pack({davBooks:headers},localFiles)
 const cloud=await pack({davBooks:[{id:'a',name:'new'}]},[['book:a',body]])
 const edit=await pack({davBooks:headers,desktopData:{tiles:'{"name":"renamed"}'}},localFiles)
 const base=snap.basis('x',device,cloud)
 const {merged,conflicts,ours}=snap.resolve(base,edit,cloud)
 assert.deepEqual(conflicts,[])
 assert.deepEqual([...ours],['workspace'])
 const result=await snap.unpack(merged)
 assert.deepEqual(result.davBooks,[{id:'a',name:'new'}])
 assert.equal(result.desktopData.tiles,'{"name":"renamed"}')
 assert.equal(merged.assets.get('book:a'),body)
 assert.ok(!merged.assets.has('book:b'))
 const simultaneous=snap.resolve(snap.basis('x',device,device),edit,cloud)
 assert.deepEqual([...simultaneous.theirs],['libraries'])
 assert.deepEqual(simultaneous.conflicts,[])
})
test('identical edits are safe, deleted records and orphaned media stay deleted',async()=>{
 const former=await pack({desktopData:{tiles:'{"old":1}'}},[['tile:old',new Blob(['file'])]])
 const local=await pack({desktopData:{}})
 const remote=await pack({desktopData:{},motion:false})
 const {merged,conflicts}=snap.resolve(snap.basis('x',former,former),local,remote)
 assert.deepEqual(conflicts,[])
 assert.deepEqual((await snap.unpack(merged)).desktopData,{})
 assert.ok(!merged.assets.has('tile:old'))
})
