'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createConfigStore}=require('../kernel/config-store.js')
const {createConfigRepository}=require('../kernel/config-repository.js')
const model=require('../kernel/config-blocks.js')
const {workspaceSchema:shape}=require('../src/config-storage.js')

function rig(){
 const disk=new Map(),rows=new Map()
 const storage={
  getItem:key=>disk.get(key)??null,
  setItem:(key,value)=>disk.set(key,value),
  removeItem:key=>disk.delete(key)
 }
 const head=createConfigStore(()=>storage)
 const database={
  async get(ids){return new Map(ids.map(id=>[id,rows.get(id)]))},
  async put(writes){for(const [id,value] of writes)rows.set(id,value)},
  async remove(ids){for(const id of ids)rows.delete(id)},
  async keys(){return [...rows.keys()]}
 }
 let next=0
 const create=overrides=>createConfigRepository(head,{
  storage:()=>storage,database,model,shape,inlineLimit:128,uid:()=>String(++next).padStart(32,'0'),...overrides
 })
 return {head,disk,rows,database,create}
}
const data=tiles=>({schemaVersion:1,pages:[{name:'kept'.repeat(80)}],desktopData:{tiles}})
const ids=raw=>JSON.parse(raw).tablayStorage.parts.map(([,id])=>id)
const pending=(head,id)=>head.key+'.pending.'+id

test('both inline save paths retire old partitions only after a real publication',async()=>{
 const {head,create,rows}=rig()
 const repo=create()
 const one=repo.commit(null,()=>data('a'))
 const two=repo.commit(one,()=>data('b'))
 await repo.flush()
 assert.equal(rows.size,3)
 const small={schemaVersion:1,shade:25}
 const three=repo.commit(two,()=>small)
 await repo.flush()
 assert.equal(head.previous(),two)
 assert.deepEqual([...rows.keys()],ids(two))
 assert.equal(repo.commit(three,()=>small),three)
 assert.equal(repo.commit(two,()=>small),false)
 await repo.flush()
 assert.deepEqual([...rows.keys()],ids(two))
 repo.commit(three,()=>({...small,shade:42}))
 await repo.flush()
 assert.equal(head.previous(),three)
 assert.equal(rows.size,0)
})

test('a delayed journal transfer cannot resurrect a retired generation',async()=>{
 const {head,create,rows,database}=rig()
 const {promise,resolve}=Promise.withResolvers()
 const slow=create({database:{...database,async put(batch){await promise;await database.put(batch)}}})
 const first=slow.commit(null,()=>data('old'))
 const other=create()
 other.accept(await other.open(first))
 await other.flush()
 const second=other.commit(first,()=>data('new'))
 const third=other.commit(second,()=>data('current'))
 await other.flush()
 const [shared,old]=ids(first)
 assert.equal(rows.has(old),false)
 resolve()
 await slow.flush()
 assert.equal(rows.has(old),false)
 assert.equal(rows.has(shared),true)
 assert.equal(head.previous(),second)
 assert.deepEqual((await create().open(third)).data,data('current'))
})

test('successful recovery releases only identifiable, unreachable failed records',async()=>{
 const {head,create,rows,disk}=rig()
 const repo=create()
 const good=repo.commit(null,()=>data('keep'))
 const failed=repo.commit(good,()=>data('bad'))
 await repo.flush()
 const [,gone]=ids(failed)
 disk.set(pending(head,gone),'broken')
 rows.set(gone,'broken')
 await assert.rejects(create().open(failed))
 assert.equal(head.recover(failed,good),true)
 repo.recovered(failed)
 repo.recovered(good)
 repo.recovered('{')
 await repo.flush()
 assert.equal(disk.has(pending(head,gone)),false)
 assert.deepEqual([...rows.keys()],ids(good))
 assert.deepEqual((await create().open(head.read())).data,data('keep'))
})

// Deterministic scheduler. A foreground writer must keep its shared lock until
// the head is published, not merely until its IndexedDB put resolves.
function maintenance(){
 const jobs=[]
 let readers=0,exclusive=false
 const runtime={
  today:()=>23400,
  idle:job=>jobs.push(job),
  locks:{async request(name,options,work){
   assert.equal(name,'tablay.config.v1.maintenance')
   if(options.mode==='shared'){
    assert.equal(exclusive,false)
    readers++
    try{return await work({name})}finally{readers--}
   }
   assert.equal(options.mode,'exclusive')
   assert.equal(options.ifAvailable,true)
   if(readers||exclusive)return work(null)
   exclusive=true
   try{return await work({name})}finally{exclusive=false}
  }}
 }
 return {runtime,jobs,readers:()=>readers}
}

async function orphaned(){
 const r=rig(),m=maintenance(),repo=r.create()
 const previous=repo.commit(null,()=>data('backup'))
 const raw=repo.commit(previous,()=>data('primary'))
 await repo.flush()
 const dead='a'.repeat(32)+'-0',journal='b'.repeat(32)+'-1'
 r.rows.set(dead,'crashed stage')
 r.rows.set('another-format','unknown')
 r.disk.set(pending(r.head,dead),'old copy')
 r.disk.set(pending(r.head,journal),'possible active writer')
 const tab=()=>r.create({maintenance:m.runtime})
 const launch=async()=>{
  const t=tab()
  t.accept(await t.open(r.head.read()))
  return t
 }
 return {...r,...m,previous,raw,dead,journal,tab,launch}
}

test('idle collection preserves both generations and unknown keys, never scans for a drag or every launch',async()=>{
 const r=await orphaned()
 let scanned=0
 const list=r.database.keys
 r.database.keys=async()=>{scanned++;return list()}
 const t=await r.launch()
 assert.equal(scanned,0)
 assert.equal(r.jobs.length,1)
 await r.jobs.shift()()
 assert.equal(scanned,1)
 assert.equal(r.rows.has(r.dead),false)
 assert.equal(r.rows.has('another-format'),true)
 assert.equal(r.disk.has(pending(r.head,r.dead)),false)
 assert.equal(r.disk.has(pending(r.head,r.journal)),true)
 assert.deepEqual((await r.tab().open(r.previous)).data,data('backup'))
 assert.deepEqual((await r.tab().open(r.raw)).data,data('primary'))
 t.commit(r.raw,()=>assert.fail('full projection'),{before:{tiles:'primary'},after:{tiles:'edited'}})
 await t.flush()
 assert.equal(r.jobs.length,0)
 await r.launch()
 await r.jobs.shift()?.()
 assert.equal(scanned,1)
 r.runtime.today=()=>23408
 await r.launch()
 await r.jobs.shift()()
 assert.equal(scanned,2)
})

test('missing durable data, damaged backups, races or unavailable coordination cancel collection',async()=>{
 for(const scenario of ['current','backup','invalid','head changes','backup changes','no locks','disabled']){
  const r=await orphaned()
  const t=r.create({enabled:scenario!=='disabled',maintenance:scenario==='no locks'?undefined:r.runtime})
  t.accept(await t.open(r.raw))
  let scans=0
  const list=r.database.keys
  r.database.keys=async()=>{
   scans++
   const keys=await list()
   if(scenario==='head changes')r.disk.set(r.head.key,r.previous)
   if(scenario==='backup changes')r.disk.set(r.head.key+'.previous',r.raw)
   return keys
  }
  if(scenario==='current')r.rows.delete(ids(r.raw)[1])
  if(scenario==='backup')r.rows.set(ids(r.previous)[1],'damaged')
  if(scenario==='invalid')r.disk.set(r.head.key+'.previous','{')
  await r.jobs.shift()?.()
  assert.equal(scans,scenario.endsWith('changes')?1:0,scenario)
  assert.equal(r.rows.has(r.dead),true,scenario)
  assert.equal(r.disk.has(pending(r.head,r.dead)),true,scenario)
 }
})

test('collection cannot race a verified import or a v1 prewrite awaiting publication',async()=>{
 for(const migration of [false,true]){
  const r=await orphaned()
  const started=Promise.withResolvers(),resume=Promise.withResolvers()
  const put=r.database.put
  let batch
  const tab=r.tab()
  const expected=migration?JSON.stringify(data('legacy')):r.raw
  if(migration)r.disk.set(r.head.key,expected)
  const loaded=await tab.open(expected)
  tab.accept(loaded)
  r.database.put=async writes=>{
   await put(writes)
   batch=[...writes.keys()]
   started.resolve()
   await resume.promise
  }
  const applying=migration?tab.upgrade(loaded):tab.withStaged(expected,data('import'),stage=>{
   assert.equal(r.readers(),1)
   return tab.commit(expected,()=>data('import'),undefined,undefined,stage)
  })
  await started.promise
  assert.equal(r.readers(),1)
  const other=r.create({maintenance:r.runtime})
  if(migration)other.accept(await other.open(r.raw))
  await r.jobs.shift()()
  assert.ok(batch.every(key=>r.rows.has(key)))
  assert.equal(r.rows.has(r.dead),true)
  resume.resolve()
  await applying
  await tab.flush()
  assert.equal(r.readers(),0)
  assert.deepEqual((await r.tab().open(r.head.read())).data,data(migration?'legacy':'import'))
 }
})

test('denied locks disable prewrites, while a failed importer is never retried',async()=>{
 const {head,create,database,rows}=rig()
 const legacy=JSON.stringify(data('legacy'))
 const initial=create({enabled:false})
 initial.commit(null,()=>legacy)
 const denied=create({maintenance:{...maintenance().runtime,locks:{
  async request(){throw Error('coordination denied')}
 }}})
 assert.equal((await denied.upgrade(await denied.open(legacy))).raw,legacy)
 assert.equal(rows.size,0)
 let calls=0
 const next=await denied.withStaged(legacy,data('fallback'),stage=>{
  calls++
  assert.equal(stage,undefined)
  return denied.commit(legacy,()=>data('fallback'))
 })
 await denied.flush()
 assert.equal(calls,1)
 const current=create({maintenance:maintenance().runtime})
 current.accept(await current.open(next))
 await assert.rejects(current.withStaged(next,data('cancel'),stage=>{
  calls++
  assert.ok(stage)
  throw Error('cancelled')
 }),/cancelled/)
 await current.flush()
 assert.equal(calls,2)
 assert.equal(head.read(),next)
 assert.deepEqual(await database.keys(),ids(next))
})
