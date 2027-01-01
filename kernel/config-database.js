// @ts-check
// Transaction completion (not the last request's onsuccess) acknowledges
// the hand-off from the synchronous journal. Open lazily for small profiles.
/** @param {()=>IDBFactory} factory */
function createConfigDatabase(factory=()=>indexedDB){
 const table='blocks'
 /** @type {Promise<IDBDatabase>|undefined} */
 let connecting
 const failure=()=>Error('无法访问本机配置数据库')
 function connect(){
  if(connecting)return connecting
  /** @type {Promise<IDBDatabase>} */
  const attempt=new Promise((resolve,reject)=>{
   const request=factory().open('tablay.config.parts',1)
   let closed=false
   request.onupgradeneeded=()=>request.result.createObjectStore(table)
   request.onerror=request.onblocked=()=>{closed=true;reject(failure())}
   request.onsuccess=()=>{
    const db=request.result
    if(closed)return db.close()
    db.onversionchange=db.onclose=()=>{
     if(connecting===attempt)connecting=undefined
     db.close()
    }
    resolve(db)
   }
  })
  connecting=attempt
  attempt.catch(()=>{if(connecting===attempt)connecting=undefined})
  return attempt
 }
 /** @param {'readonly'|'readwrite'} mode @param {(store:IDBObjectStore)=>void} work */
 async function run(mode,work){
  const db=await connect()
  return new Promise((resolve,reject)=>{
   const tx=db.transaction(table,mode,mode==='readwrite'?{durability:'strict'}:undefined)
   tx.oncomplete=()=>resolve(undefined)
   tx.onabort=()=>reject(tx.error||failure())
   try{work(tx.objectStore(table))}
   catch(error){tx.abort();reject(error)}
  })
 }
 /** @param {string[]} ids */
 async function get(ids){
  /** @type {Map<string,string|undefined>} */
  const rows=new Map()
  await run('readonly',store=>{
   for(const id of ids){
    const request=store.get(id)
    request.onsuccess=()=>rows.set(id,request.result)
   }
  })
  return rows
 }
 /** @param {Map<string,string>} batch */
 async function put(batch){
  await run('readwrite',store=>{
   for(const [id,text] of batch)store.put(text,id)
  })
 }
 /** @param {string[]} ids */
 async function remove(ids){
  await run('readwrite',store=>{
   for(const id of ids)store.delete(id)
  })
 }
 // Only the idle collector needs an inventory. Never read the values of
 // orphaned records merely to decide whether their keys are still in use.
 async function keys(){
  /** @type {string[]} */
  const list=[]
  await run('readonly',store=>{
   const request=store.getAllKeys()
   request.onsuccess=()=>{
    for(const key of request.result)if(typeof key==='string')list.push(key)
   }
  })
  return list
 }
 return Object.freeze({get,put,remove,keys})
}

// An optional browser capability. Without a shared lock namespace a page
// cannot distinguish another tab's import from an abandoned prewrite.
function createConfigMaintenance(){
 try{
  const locks=globalThis.navigator?.locks
  if(!locks?.request)return
  /** @param {()=>Promise<void>} task */
  function idle(task){
   setTimeout(()=>{
    if(typeof requestIdleCallback==='function')requestIdleCallback(()=>void task())
    else void task()
   },30000)
  }
  return {locks,idle,today:()=>Math.floor(Date.now()/86400000)}
 }catch{return undefined}
}
if(typeof module!=='undefined')module.exports={createConfigDatabase,createConfigMaintenance}
