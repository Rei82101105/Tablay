const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const engine=require('../src/webdav-engine.js')
const index=require('../src/config-index.js')(require('../kernel/config-records.js'))
const snap=require('../src/webdav-snapshot.js')(index)
const syncService=require('../src/webdav-sync.js')
const TablayBase=require('../kernel/base.js')
const createConfigTransfer=require('../src/config-transfer.js')
const createDavResources=require('../src/webdav-resources.js')
const source=file=>fs.readFileSync(require.resolve(file),'utf8')
const first='a'.repeat(32),second='b'.repeat(32)

// Run the real chunked fingerprint and local adapter. Count requested ranges
// without allocating or decoding a movie. The backing store is device-local.
function fixture(){
 const stats={reads:0,chunks:0,bytes:0}
 const stored=new Map()
 const state={schemaVersion:1,wall:first,pages:[],desktopData:{}}
 const tiles={records:()=>[],validateTypes:()=>new Set()}
 const adapters=[{tileMediaSync:()=>tiles},{describePaper(item){
  if(item?.daily)return {kind:'daily'}
  if(item?.project)return {kind:'project',project:item.project}
 }}]
 const scope={
  TablayBase,Blob,crypto,TextEncoder,createConfigTransfer,createDavResources,
  paperStorage(action,id){assert.equal(action,'get');stats.reads++;return stored.get(id)},
  state,ready:true,saved:'rev',privateHost:false,PluginLifecycle:{pending:false},
  readDesktop:()=>'rev',installed:()=>true,localStorage:{getItem:()=>null},
  workspace:{},modules:[],ensureCatalog:null,builtin:null,TARGET_INDEX:null,
  Core:{adapters},BookStore:{originals:()=>[]},PaperMedia:{},configRepository:{value:()=>state}
 }
 const createLocal=vm.runInNewContext(source('../kernel/backup.js')+'\n;'+source('../src/webdav-local.js')+'\ncreateDavLocal',scope)
 return {stats,stored,state,device:()=>createLocal(snap)}
}

test('unchanged auto checks skip every local video range, even after a pause toggle',async()=>{
 const {stats,stored,state,device}=fixture(),local=device()
 const size=100*1024*1024
 stored.set(first,{blob:{size,slice(a,b){return {async arrayBuffer(){
  stats.chunks++;stats.bytes+=Math.min(size,b)-a
  return new Uint8Array([1]).buffer
 }}}}})
 const original=await local.capture()
 const base=snap.basis('head',original,original)
 assert.deepEqual(stats,{reads:1,chunks:25,bytes:size})
 const sync=syncService({engine,snap,local,ui:{}})
 for(let i=0;i<3;i++){
  const current=await sync({mode:'auto',profile:{base,writable:true},
   active:()=>true,progress(){},client:{inspect:()=>({revision:'head'})}})
  assert.equal(current.base,base)
 }
 state.wallPaused=true
 const paused=await snap.unpack(await local.capture())
 assert.equal(paused.paperBackup.paused,true)
 assert.equal(paused.paperBackup.digest,(await snap.unpack(original)).paperBackup.digest)
 delete state.wallPaused
 assert.ok(snap.same(original.data.index,(await local.capture()).data.index))
 assert.deepEqual(stats,{reads:1,chunks:25,bytes:size})
 await device().capture()
 assert.deepEqual(stats,{reads:2,chunks:50,bytes:2*size})
})

test('a new id, missing record, daily image, project or inline data never reuse a local digest',async()=>{
 const {stats,stored,state,device}=fixture(),local=device()
 const paper=async()=>(await snap.unpack(await local.capture())).paperBackup
 assert.equal((await paper()).digest,undefined)
 stored.set(first,{blob:new Blob(['first'])})
 const digest=(await paper()).digest
 assert.match(digest,/^[a-f0-9]{64}$/)
 state.wall=second
 stored.set(second,{blob:new Blob(['second'])})
 assert.notEqual((await paper()).digest,digest)
 state.wall=first
 assert.equal((await paper()).digest,digest)
 assert.equal(stats.reads,4)
 state.wall=second
 stored.set(second,{daily:true})
 assert.equal((await paper()).kind,'daily')
 stored.set(second,{project:'scene'})
 assert.equal((await paper()).project,'scene')
 stored.set(second,{project:'changed'})
 assert.equal((await paper()).project,'changed')
 assert.equal(stats.reads,7)
 delete state.wall
 state.bg='one'
 const inline=await paper()
 state.bg='two'
 assert.notEqual((await paper()).digest,inline.digest)
})

test('a stale local digest cannot publish changed or lost wallpaper bytes and is discarded after failure',async()=>{
 const {stats,stored,state,device}=fixture(),local=device()
 stored.set(first,{blob:new Blob(['movie'])})
 const original=await local.capture()
 const client={inspect:()=>({revision:'head'}),upload:()=>assert.fail('attempted to upload stale local bytes')}
 const sync=syncService({engine,snap,local,ui:{}})
 const profile={base:snap.basis('head',original,original),writable:true}
 state.motion=true
 for(const item of [{blob:new Blob(['other'])},undefined]){
  stored.set(first,item)
  await assert.rejects(sync({mode:'sync',profile,client,active:()=>true,progress(){}}),/壁纸/)
  const reads=stats.reads
  stored.set(first,{blob:new Blob(['movie'])})
  const next=await local.capture()
  assert.equal(stats.reads,reads+1)
  await next.hydrate()
  assert.equal(await next.assets.get('paper:active').text(),'movie')
 }
})
