const {test}=require('node:test')
const assert=require('node:assert/strict')
const Core=require('../src/core.js')
const Lite=require('../kernel/core.js')
const {encodeConfig,editLayouts,workspaceSchema}=require('../src/config-storage.js')
const {createConfigRepository}=require('../kernel/config-repository.js')
const {createConfigStore}=require('../kernel/config-store.js')
const model=require('../kernel/config-blocks.js')

function profile(){
 const disk=new Map(),rows=new Map()
 let id=0
 const storage={
  getItem:key=>disk.get(key)??null,
  setItem:(key,text)=>disk.set(key,text),
  removeItem:key=>disk.delete(key)
 }
 const database={
  async get(ids){return new Map(ids.map(key=>[key,rows.get(key)]))},
  async put(batch){for(const [key,text] of batch)rows.set(key,text)},
  async remove(ids){for(const key of ids)rows.delete(key)}
 }
 const head=createConfigStore(()=>storage)
 const tab=()=>createConfigRepository(head,{storage:()=>storage,database,model,shape:workspaceSchema,
  uid:()=>String(++id).padStart(32,'0')})
 return {disk,storage,database,head,tab}
}

const layout=JSON.stringify({name:'书签 📂',text:'x'.repeat(16384)})

// The host tries the inline suffix only if the block edit declined the hint.
function save(repo,raw,before,data){
 const after=data.desktopData
 return repo.commit(raw,()=>editLayouts(raw,before,after)??encodeConfig(data),{before,after})
}

test('a v2 placeholder is never spliced as the empty v1 layout after a missed block edit',async()=>{
 const {tab,head}=profile(),repo=tab()
 const data={...Core.initial(),desktopData:{tiles:layout}}
 const first=repo.commit(null,()=>encodeConfig(data))
 await repo.flush()
 assert.ok(first.endsWith(',"desktopData":{}}'))
 const next={...data,desktopData:{...data.desktopData,other:'{}'}}
 const second=save(repo,first,{},next)
 await repo.flush()
 assert.deepEqual((await tab().open(head.previous())).data,JSON.parse(encodeConfig(data)))
 assert.deepEqual((await tab().open(second)).data,JSON.parse(encodeConfig(next)))
 assert.deepEqual(JSON.parse(second).tablayStorage.changed,['desktopData:other'])
 const inline={schemaVersion:1,desktopData:{}}
 assert.equal(editLayouts(encodeConfig(inline),{},next.desktopData),encodeConfig({...inline,desktopData:next.desktopData}))
 assert.equal(editLayouts('{"desktopData":{},"schemaVersion":1}',{},next.desktopData),null)
})

test('removing the sole block in a carried Lite record reuses full projection and keeps recovery',async()=>{
 const {tab,head}=profile(),repo=tab()
 const data={...Lite.initial(),desktopData:{tiles:layout}}
 Lite.validate(data)
 Core.validate(data,{})
 const first=repo.commit(null,()=>encodeConfig(data))
 await repo.flush()
 const next={...data,desktopData:{}}
 const second=save(repo,first,data.desktopData,next)
 assert.equal(second,encodeConfig(next))
 assert.equal(head.previous(),first)
 assert.deepEqual((await tab().open(first)).data,JSON.parse(encodeConfig(data)))
 const third=save(repo,second,{},data)
 await repo.flush()
 assert.deepEqual((await tab().open(third)).data,JSON.parse(encodeConfig(data)))
 assert.equal(head.previous(),second)
})

test('every synchronous failure preserves both generations, then a fresh writer can retry',async()=>{
 for(const failAt of [1,2,3,4]){
  const {tab,head,storage,disk}=profile(),repo=tab()
  const data={schemaVersion:1,shade:12,pages:[{items:[]}],desktopData:{tiles:layout}}
  const a=repo.commit(null,()=>data)
  const b=repo.commit(a,()=>({...data,shade:20}))
  await repo.flush()
  const old=new Map(disk)
  const next={...data,shade:30,pages:[{name:'C',items:[]}],desktopData:{tiles:'C'}}
  const {setItem}=storage
  let count=0
  storage.setItem=(k,v)=>{
   if(++count===failAt)throw new DOMException('test','QuotaExceededError')
   setItem(k,v)
  }
  assert.throws(()=>repo.commit(b,()=>next),{name:'QuotaExceededError'})
  storage.setItem=setItem
  await repo.flush()
  assert.deepEqual(disk,old)
  const fresh=tab(),loaded=await fresh.open(head.read())
  assert.deepEqual(loaded.data,{...data,shade:20})
  assert.deepEqual((await fresh.open(head.previous())).data,data)
  fresh.accept(loaded)
  const c=fresh.commit(b,()=>next)
  await fresh.flush()
  assert.equal(head.previous(),b)
  assert.equal(head.read(),c)
  assert.deepEqual((await tab().open(c)).data,next)
 }
})

test('another tab wins during import prewrite, and its interrupted transfer survives a restart',async()=>{
 const {tab,head,database,disk}=profile(),reader=tab(),writer=tab()
 const data={schemaVersion:1,pages:[{items:[]}],desktopData:{tiles:layout}}
 const a=reader.commit(null,()=>data)
 await reader.flush()
 writer.accept(await writer.open(a))
 const peer={...data,pages:[{name:'B',items:[]}],desktopData:{tiles:'B'}}
 const {put}=database
 let b
 database.put=async batch=>{
  await put(batch)
  database.put=async()=>{throw Error('transaction aborted')}
  b=writer.commit(a,()=>peer)
 }
 await assert.rejects(reader.withStaged(a,{...data,desktopData:{tiles:'import'}},
  ()=>assert.fail('stale import applied')),/已变化/)
 await Promise.all([reader.flush(),writer.flush()])
 assert.equal(reader.commit(a,()=>assert.fail('stale projection')),false)
 assert.equal(head.read(),b)
 assert.equal(head.previous(),a)
 const pending=()=>[...disk.keys()].filter(k=>k.startsWith(head.key+'.pending.'))
 assert.equal(pending().length,2)
 database.put=put
 const fresh=tab(),loaded=await fresh.open(b)
 assert.deepEqual(loaded.data,peer)
 fresh.accept(loaded)
 await fresh.flush()
 assert.deepEqual(pending(),[])
 assert.deepEqual((await tab().open(b)).data,peer)
 assert.deepEqual((await tab().open(a)).data,data)
 const c=fresh.commit(b,()=>({...peer,shade:31}))
 await fresh.flush()
 assert.equal(head.previous(),b)
 assert.deepEqual((await tab().open(c)).data,{...peer,shade:31})
})

test('v4 groups import once, retain local choices and survive a partitioned reopen',async()=>{
 const {tab,head}=profile(),repo=tab()
 const data={...Core.initial(),desktopData:{tiles:layout},shade:26,onlineIcons:false}
 const raw=repo.commit(null,()=>encodeConfig(data))
 await repo.flush()
 const make=current=>require('../src/config-transfer.js')({Core,workspace:true,current:()=>current,
  modules:[],ensureCatalog:async()=>{},builtin:{},targetIndex:{}})
 const old={version:'4.0',type:'groups',groups:[{name:'旧书签',ids:['custom1']}],
  engines:[{id:'custom1',name:'旧入口',url:'https://fixture.invalid/?q=%s'}]}
 const once=await make(data).preview(old,Buffer.byteLength(JSON.stringify(old)))
 assert.ok(once.legacy)
 assert.equal(data.custom.length,0)
 assert.equal(once.next.shade,26)
 assert.equal(once.next.onlineIcons,false)
 assert.deepEqual(once.next.desktopData,data.desktopData)
 const next=await repo.withStaged(raw,once.next,stage=>repo.commit(raw,()=>once.next,undefined,undefined,stage))
 await repo.flush()
 assert.equal(head.previous(),raw)
 const restored=Core.validate((await tab().open(next)).data,{})
 const again=await make(restored).preview(old,256)
 for(const state of [restored,again.next]){
  assert.equal(state.pages[0].items.filter(x=>x.name==='旧书签').length,1)
  assert.equal(state.custom.filter(x=>x.id==='custom1').length,1)
 }
 await assert.rejects(make(restored).preview(old,3000001),/3 MB/)
 assert.equal(head.read(),next)
})
