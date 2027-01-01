// @ts-check
// The synchronously published head is the commit point. Every changed block
// is durable in the local journal *before* publishing, even if the tab closes
// before IndexedDB opens. Delete the journal only after transaction completion.
/** @typedef {import('./config-blocks.js').ConfigRevision} StorageRevision */
/** @typedef {import('./config-blocks.js').ConfigDocument} StorageDocument */
/** @typedef {{expected:string|null,revision:StorageRevision}} PreparedConfig */
/** @typedef {{raw:string|null,data:StorageDocument|null,revision:StorageRevision|null,pending?:Map<string,string>}} LoadedConfig */
/** @typedef {{get:(ids:string[])=>Promise<Map<string,string|undefined>>,put:(batch:Map<string,string>)=>Promise<void>,
 * remove:(ids:string[])=>Promise<void>,keys?:()=>Promise<string[]>}} BlockDatabase */
/** @typedef {{storage:()=>Pick<Storage,'getItem'|'setItem'|'removeItem'>,database:BlockDatabase,uid:()=>string,
 * maintenance?:ReturnType<typeof import('./config-database.js').createConfigMaintenance>,
 * model:typeof import('./config-blocks.js'),shape?:import('./config-blocks.js').BlockSchema,enabled?:boolean,inlineLimit?:number}} ConfigRepositoryOptions */
/** @param {ReturnType<typeof import('./config-store.js').createConfigStore>} head
 * @param {ConfigRepositoryOptions} options */
function createConfigRepository(head,{storage,database,uid,model,shape,enabled=true,inlineLimit=16*1024,maintenance}){
 const prefix=head.key+'.pending.'
 /** @type {StorageRevision|null} */
 let current=null
 /** @type {Promise<void>} */
 let flushing=Promise.resolve()
 const missing=()=>Error('本机配置分区缺失或损坏')
 /** @param {string} raw */
 function referenced(raw){
  if(!raw||!raw.includes('"tablayStorage"'))return []
  if(current?.raw===raw)return Array.from(current.blocks.values(),b=>b.id)
  const result=model.parse(JSON.parse(raw))
  if(!result)throw missing()
  return result.parts.map(row=>row[1])
 }
 /** Only immutable IDs from a retired head are candidates. A block in the
  * other recovery generation may have been reused for hundreds of edits.
  * @param {string[]} ids */
 function unreferenced(ids){
  if(!ids.length)return []
  const keep=new Set([...referenced(head.read()||''),...referenced(head.previous()||'')])
  return ids.filter(id=>!keep.has(id))
 }
 /** @param {string[]} ids */
 async function retire(ids){
  const dead=unreferenced(ids)
  if(!dead.length)return
  for(const id of dead)storage().removeItem(prefix+id)
  await database.remove(dead)
 }
 /** A failed async transfer keeps the synchronous journal intact. On the
  * next load the same immutable records can be written again without races.
  * @param {Map<string,string>} writes @param {string[]} [retired]
  * @param {string|null} [owner] Head that published these immutable writes. */
 function enqueue(writes,retired=[],owner){
  if(!writes.size&&!retired.length)return
  flushing=flushing.then(async()=>{
   try{
    if(writes.size){
     await database.put(writes)
     const disk=storage()
     for(const id of writes.keys())disk.removeItem(prefix+id)
     // Another page can finish this same transfer, then retire the data
     // while our tab is suspended. Don't resurrect it on a late put.
     if(owner!==head.read()&&owner!==head.previous())retired=[...retired,...writes.keys()]
    }
   }catch{} // Journal entries are the authoritative fallback after quota or shutdown.
   try{await retire(retired)}catch{} // A failed sweep must not fail the edit.
  })
 }
 /** Release only records that are no longer part of either generation.
  * This also runs when a privacy action discards the recovery snapshot.
  * @param {string|null} raw */
 function release(raw){
  if(!raw)return
  try{
   const dead=unreferenced(referenced(raw))
   if(!dead.length)return
   // A tab may close immediately after moving a site to private space.
   // Remove *known retired* journal entries now, even if a database write
   // never settles. Unknown keys may still be in use by another writer.
   for(const id of dead)storage().removeItem(prefix+id)
   enqueue(new Map(),dead)
  }catch{} // Unknown format or unavailable storage: don't collect.
 }
 function forgetPrevious(){
  const raw=head.previous()
  head.forgetPrevious()
  release(raw)
 }
 const lockName=head.key+'.maintenance'
 // Ordinary edits publish before putting anything into IndexedDB. Only
 // imports and migrations can have invisible durable parts, so only these
 // need a shared lock from the first prewrite through synchronous publication.
 /** @template T @param {(allowed:boolean)=>Promise<T>} work */
 async function staging(work){
  if(!maintenance)return work(true)
  let started=false
  try{
   return await maintenance.locks.request(lockName,{mode:'shared'},()=>{
    started=true
    return work(true)
   })
  }catch(error){
   if(started)throw error // A failed apply must never run twice.
   return work(false)
  }
 }
 // A crash can leave an interrupted import or a missed retirement behind.
 // Check both generations against real disk contents, bypassing the cache.
 // A journal-only key could belong to another tab mid-commit: never sweep it.
 async function collect(){
  if(!current||!database.keys)return
  const raw=head.read(),backup=head.previous()
  if(current.raw!==raw)return
  /** @type {import('./config-blocks.js').LocalReference[]} */
  const parts=[]
  for(const record of [raw,backup]){
   if(record===null)continue
   const data=JSON.parse(record)
   if(data?.schemaVersion===1&&!Object.hasOwn(data,'tablayStorage'))continue
   const index=model.parse(data,shape)
   if(!index)return
   parts.push(...index.parts)
  }
  const keep=new Set(parts.map(row=>row[1]))
  const stored=await database.get([...keep])
  for(const [name,id,size,check] of parts){
   const text=stored.get(id)
   if(typeof text!=='string'||text.length!==size||model.checksum(name,text)!==check)return
  }
  if(head.read()!==raw||head.previous()!==backup)return
  const dead=(await database.keys()).filter(id=>/^[a-f0-9]{32}-[0-9]{1,3}$/.test(id)&&!keep.has(id))
  if(head.read()!==raw||head.previous()!==backup)return
  await retire(dead)
  return true
 }
 let scheduled=false
 function scheduleCollection(){
  if(!enabled||!current||!maintenance||!database.keys||scheduled)return
  scheduled=true
  const {idle,locks,today}=maintenance
  const marker=head.key+'.lastSweepDay'
  const due=()=>today()-Number(storage().getItem(marker))>=7
  try{
   idle(async()=>{
    try{
     if(!due())return
     await flushing
     await locks.request(lockName,{mode:'exclusive',ifAvailable:true},async lock=>{
      if(!lock||!due())return
      if(await collect())storage().setItem(marker,String(today()))
     })
    }catch{} // Maintenance failure must leave the active application usable.
   })
  }catch{} // Scheduling is optional.
 }
 /** @param {string|null} raw @param {StorageDocument} [parsed] @param {boolean} [layoutsOnly] @returns {Promise<LoadedConfig>} */
 async function load(raw,parsed,layoutsOnly=false){
  if(raw===null)return {raw,data:null,revision:null}
  const data=parsed??JSON.parse(raw)
  // Unknown versions may have different catalogue and reference shapes.
  // Refuse them before probing any field that could look like corruption.
  if(Number.isInteger(data?.kernelVersion)&&data.kernelVersion>1||
     Number.isInteger(data?.schemaVersion)&&data.schemaVersion>2||
     data?.schemaVersion===2&&(!data.tablayStorage||typeof data.tablayStorage!=='object'||Array.isArray(data.tablayStorage)))
   throw Object.assign(Error('配置来自较新的版本，请更新 Tablay 后再试。原数据已保留。'),{code:'NEWER_CONFIG'})
  const index=data?.schemaVersion===2?model.parse(data,shape):null
  if(!index)return {raw,data,revision:null}
  const refs=layoutsOnly?index.parts.filter(([name])=>name.startsWith(index.shape.text+':')):index.parts
  /** @type {Map<string,string>} */
  const pending=new Map()
  /** @type {Map<string,string>} */
  const invalid=new Map()
  /** @type {Map<string,import('./config-blocks.js').ConfigBlock>} */
  const blocks=new Map()
  const needed=[]
  for(const [name,id,length,check] of refs){
   const known=current?.blocks.get(name)
   if(known&&known.id===id&&known.check===check&&known.text.length===length){
    blocks.set(name,known)
    continue
   }
   let text
   try{text=storage().getItem(prefix+id)}
   catch{throw Object.assign(Error('暂时无法读取配置。原数据已保留，请重试。'),{code:'CONFIG_IO'})}
   if(text!==null&&text.length===length&&model.checksum(name,text)===check)pending.set(id,text)
   else{
    if(text!==null)invalid.set(id,text)
    needed.push(id)
   }
  }
  let stored
  try{stored=needed.length?await database.get(needed):null}
  catch{
   // Transient denial is not corruption. Never roll back a good head merely
   // because its database was busy or unavailable during this startup.
   throw Object.assign(Error('暂时无法读取本机配置数据库。原数据已保留，请重试。'),{code:'CONFIG_IO'})
  }
  for(const [name,id,length,check] of refs){
   if(blocks.has(name))continue
   const text=pending.get(id)??stored?.get(id)
   if(typeof text!=='string'||text.length!==length||(!pending.has(id)&&model.checksum(name,text)!==check))throw missing()
   blocks.set(name,{id,text,check})
  }
  // The durable copy has been checked. Only remove an identical damaged
  // leftover, never a good journal created by another page in the meantime.
  for(const [id,bad] of invalid){
   try{if(storage().getItem(prefix+id)===bad)storage().removeItem(prefix+id)}catch{}
  }
  const revision={raw,revision:index.revision,settings:index.settings,blocks,shape:index.shape}
  return {raw,revision,data:model.expand(revision),pending}
 }
 /** @param {string|null} raw @param {StorageDocument} [parsed] */
 const open=(raw,parsed)=>load(raw,parsed)
 /** @param {Map<string,string>} writes */
 async function verify(writes){
  await database.put(writes)
  const stored=await database.get([...writes.keys()])
  for(const [id,text] of writes)if(stored.get(id)!==text)throw missing()
 }
 /** Large imports may be bigger than the space available to the journal.
  * Prewrite changed records, without making a new revision visible. Only
  * the final, synchronous apply may publish. It must recheck its UI owner.
  * A cancelled dialog and any corrections made at apply time will release
  * unused parts. The returned token is invalid as soon as apply returns.
  * @template T
  * @param {string|null} expected @param {StorageDocument} data
  * @param {(stage?:PreparedConfig)=>T} apply @returns {Promise<T>} */
 async function withStaged(expected,data,apply){
  const stale=()=>Error('配置已变化，请重新导入。')
  if(head.read()!==expected)throw stale()
  const prior=current?.raw===expected?current:null
  const schema=shape||prior?.shape
  if(!enabled||!schema||data.schemaVersion!==1||
     (!prior&&JSON.stringify(data).length<=inlineLimit))return apply()
  const input=model.split(data,schema)
  if(!input.texts.size)return apply()
  const {next,writes}=model.plan(input,prior,uid)
  if(!writes.size)return apply()
  return staging(async allowed=>{
   /** @type {PreparedConfig|undefined} */
   let stage
   try{
    if(allowed)try{
     await verify(writes)
     stage={expected,revision:next}
     prepared.add(stage)
    }catch{} // The ordinary synchronous journal remains available.
    if(head.read()!==expected)throw stale()
    return apply(stage)
   }finally{
    if(stage)prepared.delete(stage)
    if(allowed)enqueue(new Map(),[...writes.keys()])
   }
  })
 }
 /** @type {WeakSet<PreparedConfig>} */
 const prepared=new WeakSet()
 /** First open of an already validated inline document. The old primary
  * remains fully readable while we write and read back the immutable parts.
  * No temporary full-size local journal is necessary for this migration.
  * A concurrent writer, denied database or quota failure leaves v1 usable.
  * @param {LoadedConfig} snapshot @returns {Promise<LoadedConfig>} */
 async function upgrade(snapshot){
  const {raw,data}=snapshot
  if(!enabled||!shape||snapshot.revision||!raw||raw.length<=inlineLimit||
     data?.schemaVersion!==1||head.read()!==raw)return snapshot
  /** @type {string[]} */
  let staged=[]
  try{
   // Start from the exact stored bytes, not a mutable projection that a
   // validator or a first-paint initializer may have normalized.
   const input=model.split(JSON.parse(raw),shape)
   if(!input.texts.size)return snapshot
   const {next,writes}=model.plan(input,null,uid)
   return await staging(async allowed=>{
    if(!allowed||head.read()!==raw)return snapshot
    staged=[...writes.keys()]
    await verify(writes)
    if(!head.migrate(raw,next.raw))return snapshot
    staged=[]
    return {raw:next.raw,data,revision:next}
   })
  }catch{return snapshot}
  finally{if(staged.length)enqueue(new Map(),staged)}
 }
 /** @param {string|null} raw */
 async function layouts(raw){
  if(!raw||!shape?.text)return undefined
  return (await load(raw,undefined,true)).data?.[shape.text]
 }
 /** Adopt only after schema validation and a successful tab/revision check.
  * @param {LoadedConfig} snapshot */
 function accept(snapshot){
  current=snapshot.revision
  if(snapshot.pending?.size)enqueue(snapshot.pending,[],snapshot.raw)
  scheduleCollection()
 }
 /** Startup has no storage listener yet. A slow read can outlive both
  * generations, even during validation of the recovery copy. Retry only
  * when the writer advanced, never recover over a new or unreadable head.
  * @param {string|null} raw @param {(raw:string|null)=>Promise<unknown>} restore
  * @returns {Promise<boolean>} Whether an actual recovery was published. */
 async function startup(raw,restore){
  for(let attempt=0;attempt<4;attempt++){
   try{
    await restore(raw)
   }catch(error){
    const latest=head.read()
    if(latest!==raw){raw=latest;continue}
    const code=error&&typeof error==='object'&&'code' in error?error.code:null
    if(code==='NEWER_CONFIG'||code==='CONFIG_IO')throw error
    const previous=head.previous()
    if(!previous||previous===raw)throw error
    try{
     await restore(previous)
     if(head.recover(raw,previous)){
      release(raw)
      return true
     }
    }catch(failure){
     if(head.read()===raw)throw failure
    }
    raw=head.read()
    continue
   }
   const latest=head.read()
   // A verified in-place migration may have replaced the inline document.
   if(latest===raw||current?.raw===latest)return false
   raw=latest
  }
  throw Object.assign(Error('其他标签页正在连续保存配置。请稍后重新打开。'),{code:'CONFIG_IO'})
 }
 /** Editor cancellation keeps references to the initial immutable strings.
  * Ordinary saves don't reconstruct or retain a second object tree.
  * @param {string} raw */
 function capture(raw){
  const revision=current?.raw===raw?current:null
  return ()=>{
   if(revision)return model.expand(revision)
   const value=JSON.parse(raw)
   if(value?.schemaVersion===2)throw missing()
   return value
  }
 }
 /** @param {string} raw */
 function value(raw){return capture(raw)()}
 /** Inline saves can rotate the last partitioned recovery head out of
  * storage, including after a switch to a minimal-only installation.
  * @param {string|null} expected @param {string} raw @param {boolean} external */
 function publishInline(expected,raw,external){
  const previous=expected!==null&&raw!==expected?head.previous():null
  if(!head.publish(expected,raw))return false
  if(!external)current=null
  if(previous!==expected)release(previous)
  return raw
 }
 /** @param {string|null} expected
  * @param {()=>StorageDocument|string} project
  * @param {import('./config-blocks.js').LayoutChange} [change]
  * @param {LoadedConfig} [external] Draft rebased on a validated newer tab.
  * @param {PreparedConfig} [stage] */
 function commit(expected,project,change,external,stage){
  if(head.read()!==expected)return false
  if(external&&external.raw!==expected)return false
  const active=external?external.revision:current
  const prior=active?.raw===expected?active:null
  /** @type {ReturnType<typeof model.split>|null} */
  let input=prior&&change?model.edit(prior,change):null
  let inline=''
  if(!input){
   const source=project()
   if(!enabled||!prior){
    inline=typeof source==='string'?source:JSON.stringify(source)
    if(!enabled||inline.length<=inlineLimit)return publishInline(expected,inline,!!external)
   }
   const data=typeof source==='string'?JSON.parse(source):source
   if(data?.schemaVersion!==1)throw missing()
   input=model.split(data,shape||prior?.shape)
   // Minimal-only profiles contain no workspace. Keep them entirely inline.
   if(!input.texts.size)return publishInline(expected,inline||JSON.stringify(data),!!external)
  }
  const buffered=stage&&stage.expected===expected&&prepared.delete(stage)?stage.revision.blocks:undefined
  const {next,writes}=model.plan(input,prior,uid,buffered)
  if(next===prior)return head.read()===expected?expected:false
  const disk=storage(),staged=[]
  const previous=head.previous()
  let committed=false
  try{
   for(const [id,text] of writes){
    if(disk.getItem(prefix+id)!==null)throw Error('配置分区编号重复')
    staged.push(id)
    disk.setItem(prefix+id,text)
   }
   committed=head.publish(expected,next.raw)
   if(!committed)return false
  }finally{
   if(!committed)for(const id of staged){
    try{disk.removeItem(prefix+id)}catch{}
   }
  }
  if(!external)current=next
  enqueue(writes,[],next.raw)
  release(previous)
  return next.raw
 }
 /** A failed or deferred large migration must not be repeated by the
  * ordinary synchronous save path, which would rotate the recovery point.
  * @param {string|null} raw */
 const preserveOnBoot=raw=>raw!==null&&(current?.raw===raw||!!(enabled&&shape&&raw.length>inlineLimit))
 return Object.freeze({open,accept,upgrade,startup,preserveOnBoot,value,capture,commit,withStaged,layouts,forgetPrevious,
  recovered:release,flush:()=>flushing})
}
if(typeof module!=='undefined')module.exports={createConfigRepository}
