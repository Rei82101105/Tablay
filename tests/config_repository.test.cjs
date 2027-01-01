const test=require('node:test')
const assert=require('node:assert/strict')
const {createConfigStore}=require('../kernel/config-store.js')
const {createConfigRepository}=require('../kernel/config-repository.js')

const sample=()=>({
 schemaVersion:1,layout:'tiles',engine:'bing',mode:'mint',uninstalled:['omni'],
 siteLibraries:{auto:{pages:[{name:'Still here',items:[]}]},manual:{pages:[]}},
 pages:[{name:'My bookmarks',uid:'p',items:Array.from({length:300},(_,i)=>({uid:'u'+i,name:'Private title '+i,url:'https://example.org/'+i}))}],
 placements:[{uid:'one',name:'clock'}],desktopData:{tiles:'{"zoom":1}','tiles-auto':'{"zoom":0}'}
})

function rig(){
 const disk=new Map(),wrote=[],rows=new Map(),writes=[],reads=[]
 let count=0
 const storage={
  getItem:key=>disk.get(key)??null,
  setItem(key,value){wrote.push([key,value]);disk.set(key,value)},
  removeItem(key){disk.delete(key)}
 }
 const database={
  async get(ids){reads.push(ids);return new Map(ids.map(id=>[id,rows.get(id)]))},
  async put(batch){writes.push([...batch.keys()]);for(const [key,text] of batch)rows.set(key,text)},
  async remove(ids){for(const id of ids)rows.delete(id)}
 }
 const head=createConfigStore(()=>storage)
 const create=options=>createConfigRepository(head,{storage:()=>storage,database,model:require('../kernel/config-blocks.js'),
  shape:require('../src/config-storage.js').workspaceSchema,
  uid:()=>String(++count).padStart(32,'0'),...options})
 const repo=create()
 return {repo,head,create,storage,database,disk,wrote,rows,writes,reads}
}
const parts=raw=>new Map(JSON.parse(raw).tablayStorage.parts.map(([name,id])=>[name,id]))

test('version guards run before block access, catalogue probes and recovery',async()=>{
 const r=rig()
 const raw=r.repo.commit(null,sample)
 await r.repo.flush()
 r.rows.clear()
 for(const data of [
  {...JSON.parse(raw),kernelVersion:2},
  {schemaVersion:2,engineOptions:{}},
  {schemaVersion:3,engineOptions:{}},
  {schemaVersion:1,kernelVersion:2,engineOptions:{}}
 ])await assert.rejects(r.create().open(JSON.stringify(data)),{code:'NEWER_CONFIG'})
 assert.deepEqual(r.reads,[])
})

test('a failed large migration or a verified partitioned version needs no initial save',async()=>{
 const {repo,create,head,disk}=rig()
 const denied=create({database:{put:async()=>{throw Error('denied')}}})
 const raw=JSON.stringify(sample())
 disk.set(head.key,raw)
 const old=await denied.upgrade(await denied.open(raw))
 denied.accept(old)
 assert.equal(old.raw,raw)
 assert.equal(denied.preserveOnBoot(raw),true)
 assert.equal(denied.preserveOnBoot(null),false)
 assert.equal(denied.preserveOnBoot('{}'),false)
 const migrated=await repo.upgrade(await repo.open(raw))
 repo.accept(migrated)
 assert.ok(migrated.revision)
 assert.equal(repo.preserveOnBoot(migrated.raw),true)
})

test('startup never promotes a stale backup when a writer publishes during open or recovery',async()=>{
 for(const during of ['open','backup','recover','success']){
  const {head,repo,disk,wrote}=rig(),seen=[]
  disk.set(head.key,'old')
  disk.set(head.key+'.previous','backup')
  const recovered=await repo.startup(head.read(),async raw=>{
   seen.push(raw)
   if(raw==='old'){
    if(during==='open'||during==='success')head.publish('old','fresh')
    if(during!=='success')throw Error('retired')
   }
   if(raw==='backup'){
    head.publish('old','fresh')
    if(during==='backup')throw Error('now retired')
   }
  })
  assert.equal(recovered,false,during)
  assert.deepEqual(seen,during==='open'||during==='success'?['old','fresh']:['old','backup','fresh'])
  assert.equal(head.read(),'fresh')
  assert.deepEqual(wrote.filter(([key])=>key===head.key),[[head.key,'fresh']])
 }
})

test('startup never rolls back on IO or downgrade, only recovers validated data and bounds writer churn',async()=>{
 const {head,repo,disk}=rig()
 disk.set(head.key,'bad')
 disk.set(head.key+'.previous','good')
 for(const code of ['NEWER_CONFIG','CONFIG_IO']){
  await assert.rejects(repo.startup('bad',async raw=>{
   assert.equal(raw,'bad')
   throw Object.assign(Error(code),{code})
  }),{code})
  assert.equal(head.read(),'bad')
 }
 assert.equal(await repo.startup('bad',async raw=>{if(raw==='bad')throw Error('bad')}),true)
 assert.equal(head.read(),'good')
 let attempts=0
 await assert.rejects(repo.startup('good',async raw=>{
  if(++attempts>10)throw Error('unbounded')
  head.publish(raw,'changed'+attempts)
  throw Error('retired')
 }),{code:'CONFIG_IO'})
 assert.ok(attempts>=2&&attempts<=10)
 assert.equal(head.read(),'changed'+attempts)
})

test('small profiles and disabled transports keep the original inline format, no storage work for no-op',async()=>{
 const r=rig(),small={schemaVersion:1,mode:'mint'}
 const raw=r.repo.commit(null,()=>small)
 assert.deepEqual(JSON.parse(raw),small)
 assert.equal(r.repo.commit(raw,()=>small),raw)
 assert.equal(r.wrote.length,1)
 const via=r.create({enabled:false})
 assert.deepEqual(JSON.parse(via.commit(raw,sample)),sample())
 await r.repo.flush()
 assert.deepEqual(r.writes,[])
})

test('large tree and layouts leave local storage, one layout edit never loads, repacks or writes the library',async()=>{
 const r=rig(),data=sample()
 const raw=r.repo.commit(null,()=>data)
 await r.repo.flush()
 assert.equal(JSON.parse(raw).schemaVersion,2)
 assert.equal(JSON.parse(raw).mode,'mint')
 assert.deepEqual(JSON.parse(raw).uninstalled,['omni'])
 assert.doesNotMatch(raw,/Private title|Still here|zoom|example\.org/)
 assert.ok(raw.length<2000)
 assert.ok(r.rows.size>=6)
 assert.deepEqual([...r.disk.keys()],[r.head.key])
 const before=parts(raw),after={...data.desktopData,tiles:'{"zoom":2}'}
 r.wrote.length=0
 const next=r.repo.commit(raw,()=>assert.fail('whole projection'),{before:data.desktopData,after})
 await r.repo.flush()
 const updated=parts(next)
 assert.deepEqual([...before.keys()].filter(k=>before.get(k)!==updated.get(k)),['desktopData:tiles'])
 assert.equal(r.writes.at(-1).length,1)
 assert.equal(r.reads.length,0)
 assert.ok(r.wrote.every(([,text])=>text.length<2000))
 assert.equal(r.head.previous(),raw)
 assert.deepEqual((await r.create().open(raw)).data,data)
 assert.deepEqual((await r.create().open(next)).data,{...data,desktopData:after})
 assert.deepEqual(r.repo.value(next),{...data,desktopData:after})
 assert.equal(r.repo.commit(next,()=>({...data,desktopData:after})),next)
 assert.equal(r.head.previous(),raw)
})

test('thousands of independent libraries stay editable within a bounded directory',async()=>{
 const r=rig(),data=sample()
 for(let i=0;i<4500;i++){
  data.desktopData['tiles-'+i]=JSON.stringify({label:'private name '+i})
  data.siteLibraries['source-'+i]={pages:[{items:[{name:'private name '+i}]}]}
 }
 const raw=r.repo.commit(null,()=>data)
 await r.repo.flush()
 assert.equal(JSON.parse(raw).schemaVersion,2)
 assert.ok(parts(raw).size<=512)
 assert.doesNotMatch(raw,/private name/)
 const tab=r.create()
 const loaded=await tab.open(raw)
 assert.deepEqual(loaded.data,data)
 tab.accept(loaded)
 const after={...data.desktopData,'tiles-337':'{}'}
 const next=tab.commit(raw,()=>assert.fail('whole projection'),{before:data.desktopData,after})
 await tab.flush()
 assert.equal(r.writes.at(-1).length,1)
 assert.deepEqual(await r.create().layouts(raw),data.desktopData)
 assert.deepEqual((await r.create().open(next)).data,{...data,desktopData:after})
 const smaller=tab.commit(next,sample)
 await tab.flush()
 assert.deepEqual((await r.create().open(smaller)).data,sample())
 assert.deepEqual((await r.create().open(next)).data,{...data,desktopData:after})
})

test('an invalid or duplicate member cannot overwrite a layout while expanding local pages',()=>{
 const r=rig(),data=sample()
 data.desktopData['#0']='reserved'
 assert.throws(()=>r.repo.commit(null,()=>data),/分区名称/)
 const model=require('../kernel/config-blocks.js')
 const shape=require('../src/config-storage.js').workspaceSchema
 const raw=JSON.stringify({desktopData:{}})
 for(const row of [{tiles:'duplicate'},{constructor:'reserved'},{'#9':'another page'},{wrong:2}]){
  const blocks=new Map([['desktopData:tiles',{text:'{}'}],['desktopData:#0',{text:JSON.stringify(row)}]])
  assert.throws(()=>model.expand({raw,blocks,shape}),/分页无效/)
 }
})

test('an immediate reload can use the synchronous journal before IndexedDB completes, retry is idempotent',async()=>{
 const r=rig(),before=r.database.put
 r.database.put=async()=>{throw Error('database unavailable')}
 const raw=r.repo.commit(null,sample)
 await r.repo.flush()
 assert.equal(r.rows.size,0)
 assert.ok(r.disk.size>1)
 const tab=r.create()
 const snapshot=await tab.open(raw)
 assert.deepEqual(snapshot.data,sample())
 r.database.put=before
 tab.accept(snapshot)
 await tab.flush()
 assert.equal(r.disk.size,1)
 assert.equal(r.rows.size,parts(raw).size)
 assert.deepEqual((await r.create().open(raw)).data,sample())
})

test('a rejected publication rolls back only its staged records and a stale tab cannot replace newer layouts',async()=>{
 const r=rig(),data=sample(),raw=r.repo.commit(null,sample)
 await r.repo.flush()
 const tab=r.create()
 tab.accept(await tab.open(raw))
 const original=new Map(r.disk),set=r.storage.setItem
 r.storage.setItem=(key,val)=>{if(key===r.head.key)throw Error('quota');set(key,val)}
 assert.throws(()=>r.repo.commit(raw,()=>({...data,desktopData:{tiles:'changed'}})),/quota/)
 assert.deepEqual(r.disk,original)
 assert.deepEqual(r.repo.value(raw),data)
 r.storage.setItem=set
 const next=r.repo.commit(raw,()=>({...data,desktopData:{tiles:'other'}}))
 await r.repo.flush()
 assert.equal(tab.commit(raw,sample),false)
 assert.equal(r.head.read(),next)
 assert.deepEqual(tab.value(raw),data)
})

test('previous and current share unchanged records, retire only the third, open corruption fails closed',async()=>{
 const r=rig(),first=r.repo.commit(null,sample)
 await r.repo.flush()
 const second=r.repo.commit(first,()=>({...sample(),desktopData:{tiles:'2'}}))
 await r.repo.flush()
 const capture=r.repo.capture(second)
 const third=r.repo.commit(second,()=>({...sample(),desktopData:{tiles:'3'}}))
 await r.repo.flush()
 assert.equal(r.head.previous(),second)
 assert.ok(!r.rows.has(parts(first).get('desktopData:tiles')))
 assert.deepEqual((await r.create().open(second)).data.desktopData,{tiles:'2'})
 assert.deepEqual(capture().desktopData,{tiles:'2'})
 assert.deepEqual((await r.create().open(third)).data.pages,sample().pages)
 r.rows.delete(parts(third).get('desktopData:tiles'))
 await assert.rejects(r.create().open(third),/缺失|损坏/)
 assert.deepEqual((await r.create().open(second)).data.desktopData,{tiles:'2'})
 assert.equal(r.head.read(),third)
})

test('corrupt paths and future versions never trigger a database read or a write',async()=>{
 const r=rig(),raw=r.repo.commit(null,sample)
 await r.repo.flush()
 for(const label of ['__proto__','desktopData:__proto__','siteLibraries:constructor','siteLibraries:other/path','mode']){
  const bad=JSON.parse(raw)
  bad.tablayStorage.parts[0][0]=label
  await assert.rejects(r.create().open(JSON.stringify(bad)))
 }
 const bad=JSON.parse(raw)
 bad.tablayStorage.version=10
 await assert.rejects(r.create().open(JSON.stringify(bad)),e=>e.code==='NEWER_CONFIG')
 const future=JSON.parse(raw)
 future.tablayStorage.shape.fields.push('extraData')
 await assert.rejects(r.create().open(JSON.stringify(future)),e=>e.code==='NEWER_CONFIG')
 const lost=JSON.parse(raw)
 lost.tablayStorage.parts.pop()
 await assert.rejects(r.create().open(JSON.stringify(lost)),/索引损坏/)
 assert.equal(r.reads.length,0)
 assert.equal(r.head.read(),raw)
})

test('a damaged duplicate journal cannot mask an intact database record',async()=>{
 const r=rig(),raw=r.repo.commit(null,sample)
 await r.repo.flush()
 const key=r.head.key+'.pending.'+parts(raw).get('pages')
 r.disk.set(key,'{')
 const tab=r.create()
 const snapshot=await tab.open(raw)
 assert.deepEqual(snapshot.data,sample())
 tab.accept(snapshot)
 await tab.flush()
 assert.equal(r.disk.has(key),false)
 assert.equal(r.head.read(),raw)
})

test('validated legacy data is migrated once, without writing a second tree to the journal',async()=>{
 const r=rig(),raw=JSON.stringify(sample())
 r.disk.set(r.head.key,raw)
 const snapshot=await r.repo.open(raw)
 const prepared=await r.repo.upgrade(snapshot)
 assert.equal(r.head.previous(),raw)
 assert.equal(r.head.read(),prepared.raw)
 assert.equal(r.wrote.filter(([key])=>key.includes('.pending.')).length,0)
 assert.equal(r.writes.length,1)
 assert.deepEqual((await r.create().open(prepared.raw)).data,sample())
 assert.equal(await r.repo.upgrade(prepared),prepared)
 assert.equal(r.writes.length,1)
 r.repo.accept(prepared)
 assert.equal(r.repo.commit(prepared.raw,sample),prepared.raw)
})

test('a nearly full store can move a verified legacy head without duplicating it',async()=>{
 for(const previous of [null,JSON.stringify({schemaVersion:1,mode:'mint'})]){
  const r=rig(),raw=JSON.stringify(sample())
  r.disk.set(r.head.key,raw)
  if(previous)r.disk.set(r.head.key+'.previous',previous)
  const write=r.storage.setItem
  r.storage.setItem=(k,v)=>{
   if(v.length>4096)throw Object.assign(Error('quota'),{name:'QuotaExceededError'})
   write(k,v)
  }
  const moved=await r.repo.upgrade(await r.repo.open(raw))
  assert.notEqual(moved.raw,raw)
  assert.equal(r.head.previous(),previous)
  assert.deepEqual((await r.create().open(r.head.read())).data,sample())
  r.repo.accept(moved)
  assert.ok(r.repo.commit(moved.raw,()=>({...sample(),engine:'google'})))
  assert.equal(r.head.previous(),moved.raw)
 }
})

test('upgrade preserves the last good copy on failure and cannot win over another tab',async()=>{
 for(const reason of ['quota','idb','raced','disabled','invalid copy']){
  const r=rig(),raw=JSON.stringify(sample())
  r.disk.set(r.head.key,raw)
  r.disk.set(r.head.key+'.previous','preserve')
  const tab=r.create({enabled:reason!=='disabled'})
  const original=await tab.open(raw)
  const write=r.database.put
  r.database.put=async batch=>{
   if(reason==='idb')throw Error('denied')
   await write(batch)
   if(reason==='raced')r.disk.set(r.head.key,'changed')
   if(reason==='invalid copy')r.rows.clear()
  }
  if(reason==='quota')r.storage.setItem=()=>{throw Error('full')}
  assert.equal(await tab.upgrade(original),original)
  await tab.flush()
  assert.equal(r.head.read(),reason==='raced'?'changed':raw)
  assert.equal(r.head.previous(),'preserve')
  assert.equal(r.rows.size,0,reason+' kept unpublished blocks')
 }
})

test('forgetting recovery also clears only the old unshared records and their journals',async()=>{
 for(const unavailable of [false,true]){
  const r=rig()
  if(unavailable)r.database.put=async()=>{throw Error('write denied')}
  const first=r.repo.commit(null,sample)
  const second=r.repo.commit(first,()=>({...sample(),pages:[{name:'public',items:[]}]}))
  const stale=parts(first).get('pages')
  await r.repo.flush()
  assert.ok(r.rows.has(stale)||r.disk.has(r.head.key+'.pending.'+stale))
  r.repo.forgetPrevious()
  await r.repo.flush()
  assert.equal(r.head.previous(),null)
  assert.ok(!r.rows.has(stale)&&!r.disk.has(r.head.key+'.pending.'+stale))
  assert.deepEqual((await r.create().open(second)).data.pages,[{name:'public',items:[]}])
 }
})

test('same-length corruption and cross-wired indices cannot silently change a saved site',async()=>{
 const r=rig(),raw=r.repo.commit(null,sample)
 await r.repo.flush()
 const id=parts(raw).get('pages')
 const original=r.rows.get(id)
 r.rows.set(id,original.replace('Private','Altered'))
 await assert.rejects(r.create().open(raw),/缺失|损坏/)
 r.rows.set(id,original)
 const corrupt=JSON.parse(raw)
 corrupt.tablayStorage.parts.find(row=>row[0]==='pages')[0]='widgetPages'
 await assert.rejects(r.create().open(JSON.stringify(corrupt)),/缺失|损坏/)
 assert.equal(r.head.read(),raw)
})

test('5,000-site edits transfer just one changed layout, settings-only edits no more records',async()=>{
 const r=rig(),data=sample()
 data.pages[0].items=Array.from({length:5000},(_,i)=>({uid:String(i),name:'网站 '+i,url:'https://example.org/'+i}))
 const first=r.repo.commit(null,()=>data)
 await r.repo.flush()
 const before=data.desktopData
 data.desktopData={...before,tiles:'{"zoom":3}'}
 r.wrote.length=0
 const second=r.repo.commit(first,()=>assert.fail('repacked 5000 sites'),{before,after:data.desktopData})
 await r.repo.flush()
 assert.deepEqual(r.writes[1],[parts(second).get('desktopData:tiles')])
 assert.ok(r.wrote.reduce((n,[,s])=>n+s.length,0)<JSON.stringify(data).length*.02)
 assert.equal(r.reads.length,0)
 data.engine='google'
 const third=r.repo.commit(second,()=>data)
 await r.repo.flush()
 assert.equal(r.writes.length,2)
 assert.deepEqual((await r.create().open(third)).data,data)
})

test('an import larger than the inline quota only journals the final corrections, then undoes exactly',async()=>{
 const r=rig(),before=sample()
 const first=r.repo.commit(null,()=>before)
 await r.repo.flush()
 const input=sample()
 input.pages[0].items[0].name='a'.repeat(100000)
 const write=r.storage.setItem
 r.storage.setItem=(k,v)=>{if(v.length>4000)throw Error('quota');write(k,v)}
 assert.throws(()=>r.repo.commit(first,()=>input),/quota/)
 assert.equal(r.head.read(),first)
 const second=await r.repo.withStaged(first,input,stage=>{
  assert.ok(stage)
  input.desktopData.tiles='after import'
  return r.repo.commit(first,()=>input,undefined,undefined,stage)
 })
 await r.repo.flush()
 assert.equal(r.head.read(),second)
 assert.equal(r.head.previous(),first)
 assert.deepEqual((await r.create().open(second)).data,input)
 const third=await r.repo.withStaged(second,before,stage=>r.repo.commit(second,()=>before,undefined,undefined,stage))
 await r.repo.flush()
 assert.deepEqual((await r.create().open(third)).data,before)
 assert.equal(r.rows.size,new Set([...parts(second).values(),...parts(third).values()]).size)
})

test('abandoned import buffers are reclaimed and a failed database write can fall back to the journal',async()=>{
 for(const reason of ['cancel','race','denied']){
  const r=rig(),data=sample(),raw=r.repo.commit(null,sample)
  await r.repo.flush()
  data.pages[0].name='new'
  const keys=new Set(r.rows.keys())
  const write=r.database.put
  r.database.put=async batch=>{
   if(reason==='denied')throw Error('database denied')
   await write(batch)
   if(reason==='race')r.disk.set(r.head.key,JSON.stringify({schemaVersion:1}))
  }
  const task=r.repo.withStaged(raw,data,stage=>{
   if(reason==='cancel')throw Error('cancelled')
   if(reason==='race')assert.fail('stale configuration published')
   assert.equal(stage,undefined)
   return r.repo.commit(raw,()=>data,undefined,undefined,stage)
  })
  if(reason==='denied')assert.deepEqual((await r.create().open(await task)).data,data)
  else await assert.rejects(task,reason==='race'?/已变化/:/cancelled/)
  await r.repo.flush()
  assert.deepEqual(new Set(r.rows.keys()),keys)
 }
})
