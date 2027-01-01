const test=require('node:test')
const assert=require('node:assert/strict')
const {createConfigStore}=require('../kernel/config-store.js')
const {createConfigRepository}=require('../kernel/config-repository.js')
const model=require('../kernel/config-blocks.js')
const {workspaceSchema:shape}=require('../src/config-storage.js')

test('a closed tab cannot leave private URLs in retired journal-only generations',async()=>{
 const disk=new Map(),rows=new Map()
 const storage={
  getItem:key=>disk.get(key)??null,
  setItem:(key,text)=>disk.set(key,text),
  removeItem:key=>disk.delete(key)
 }
 const head=createConfigStore(()=>storage)
 let count=0,sweep
 const database={
  async put(batch){for(const [id,text] of batch)rows.set(id,text)},
  async get(ids){return new Map(ids.map(id=>[id,rows.get(id)]))},
  async keys(){return [...rows.keys()]},
  async remove(ids){for(const id of ids)rows.delete(id)}
 }
 const create=options=>createConfigRepository(head,{model,shape,database,storage:()=>storage,
   uid:()=>String(++count).padStart(32,'0'),...options})
 const marker='https://private-fixture.invalid/moved'
 const library={name:'Unchanged',items:Array.from({length:300},(_,i)=>
   ({uid:'public'+i,name:'Site '+i,url:'https://public-fixture.invalid/'+i}))}
 const desktop=name=>({schemaVersion:1,siteLibraries:{manual:{pages:[library]}},
   pages:[{uid:'home',name:'Home',items:name?[{uid:'site',name,url:marker}]:[]}]})
 // The synchronous journal is authoritative while the database is busy.
 // Both the active and recovery generations include this public shortcut.
 let closing=false
 const tab=create({database:{...database,async put(){
   if(closing)return new Promise(()=>{}) // The page closes before IDB completes.
   throw Error('Temporary database outage')
 }}})
 const first=tab.commit(null,()=>desktop('Original'))
 const second=tab.commit(first,()=>desktop('Edited'))
 await tab.flush()
 assert.equal(head.previous(),first)
 assert.equal([...disk.values()].filter(text=>text.includes(marker)).length,2)

 // The private frame has already saved its copy. The public side removes
 // the site and forgets recovery in the same turn, then the tab is closed.
 closing=true
 const latest=tab.commit(second,()=>desktop(null))
 tab.forgetPrevious()
 assert.equal(head.previous(),null)
 assert.equal(head.read(),latest)

 // On restart, permit all transfers and even force normal maintenance.
 const next=create({maintenance:{idle:fn=>{sweep=fn},today:()=>100,
   locks:{request:(_name,_options,run)=>run({})}}})
 const snapshot=await next.open(latest)
 assert.deepEqual(snapshot.data,desktop(null))
 next.accept(snapshot)
 await next.flush()
 await sweep()
 assert.equal(head.previous(),null)
 assert.deepEqual((await create().open(latest)).data,desktop(null))
 const exposed=[...disk,...rows].filter(([,value])=>value.includes(marker)).map(([id])=>id)
 assert.deepEqual(exposed,[],'A successful move left public journal entries after restart')
})
