// @ts-check
// Keep secrets out of both the application configuration and the WebDAV
// manifest. Session storage is the default. A remembered login only protects
// against accidental plaintext exports, not an attacker in this browser.
/** @typedef {{id:string,url:string,username:string,remember:boolean}} DavAccount */
/** @typedef {{set:(data:Record<string,unknown>)=>Promise<void>,get:(key:string)=>Promise<Record<string,any>>,remove:(key:string)=>Promise<void>}} DavSession */
/** @typedef {{key:CryptoKey,iv:Uint8Array<ArrayBuffer>,sealed:ArrayBuffer}} DavSecret */
/** @param {DavSession|undefined} session
 * @param {(id:string,value?:DavSecret|null)=>Promise<any>} storage */
function createDavVault(session,storage=accessDavSecret){
 /** @param {DavAccount} profile */
 const bind=({id,url,username})=>JSON.stringify(['tablay.webdav.v1',id,url,username])
 /** @param {DavAccount} p */
 const slot=p=>'tablay.auth.'+p.id
 /** @param {DavAccount} p @param {string} password */
 async function put(p,password){
  const binding=bind(p)
  if(!p.remember){
   if(!session)throw Error('浏览器不支持会话存储，请选择在此设备记住应用密码。')
   return session.set({[slot(p)]:{binding,password}})
  }
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  const iv=crypto.getRandomValues(new Uint8Array(12)),encoder=new TextEncoder()
  const sealed=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(binding)},key,encoder.encode(password))
  await storage(p.id,{key,iv,sealed})
 }
 /** @param {DavAccount} p */
 async function read(p){
  const binding=bind(p)
  try{
   if(!p.remember){
    const item=session&&(await session.get(slot(p)))[slot(p)]
    if(item?.binding===binding&&typeof item.password==='string')return /** @type {string} */ (item.password)
   }else{
    const {key,iv,sealed}=await storage(p.id)
    const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(binding)},key,sealed)
    return new TextDecoder().decode(bytes)
   }
  }catch{}
  throw Object.assign(Error('请重新连接并输入应用密码。'),{code:'LOGIN'})
 }
 /** @param {DavAccount} p */
 async function clear(p){
  if(p.remember)await storage(p.id,null)
  else await session?.remove(slot(p))
 }
 return {put,read,clear}
}
/** @param {string} id @param {DavSecret|null} [value] */
function accessDavSecret(id,value){
 return new Promise((resolve,reject)=>{
  const open=indexedDB.open('tablay.webdav.v1',1)
  const fail=()=>reject(Error('无法访问本机的 WebDAV 凭据存储。'))
  open.onerror=fail
  open.onupgradeneeded=()=>open.result.createObjectStore('credentials')
  open.onsuccess=()=>{
   const db=open.result
   try{
    const tx=db.transaction('credentials',value===undefined?'readonly':'readwrite')
    const store=tx.objectStore('credentials')
    const req=value===undefined?store.get(id):value===null?store.delete(id):store.put(value,id)
    tx.oncomplete=()=>resolve(req.result)
    tx.onabort=fail
   }catch{fail()}finally{db.close()}
  }
 })
}
if(typeof module!=='undefined')module.exports=createDavVault
