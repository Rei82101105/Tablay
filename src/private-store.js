// Only encrypted snapshots leave this closure. The ordinary desktop's backup and
// undo keys must never be used for this data. The v1 format fixes the KDF cost.
const PrivateStore=(()=>{
 const name='tablay.private.v1'
 const errors={
  UNAVAILABLE:'当前环境不支持加密存储。',STORAGE:'无法保存或读取隐私空间，请检查本地存储权限和剩余空间。',
  INVALID:'请输入密码和有效的配置。',MISSING:'未找到隐私空间。',LOCKED:'隐私空间已锁定。',
  BUSY:'隐私空间已打开或正在处理。',CONFLICT:'其他页面已更改隐私空间，请重新解锁。',
  CORRUPT:'隐私空间数据损坏或版本不兼容。',AUTH:'密码错误或隐私空间数据损坏。'
 }
 function fail(code){throw Object.assign(new Error(errors[code]),{code})}
 function read(){
  try{return localStorage.getItem(name)}catch{fail('STORAGE')}
 }
 function encode(buffer){
  const bytes=new Uint8Array(buffer)
  let text=''
  for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192))
  return btoa(text)
 }
 function decode(value){
  const text=atob(value)
  if(btoa(text)!==value)fail('CORRUPT')
  const bytes=new Uint8Array(text.length)
  for(let i=0;i<bytes.length;i++)bytes[i]=text.charCodeAt(i)
  return bytes
 }
 function parse(raw){
  try{
   const record=JSON.parse(raw)
   if(record.version!==1)fail('CORRUPT')
   const salt=decode(record.salt),iv=decode(record.iv),ciphertext=decode(record.ciphertext)
   if(salt.length!==16||iv.length!==12||ciphertext.length<16)fail('CORRUPT')
   return {salt,iv,ciphertext}
  }catch{fail('CORRUPT')}
 }
 async function derive(password,salt){
  const bytes=new TextEncoder().encode(password)
  try{
   const material=await crypto.subtle.importKey('raw',bytes,'PBKDF2',false,['deriveKey'])
   return await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},
    material,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  }catch{fail('UNAVAILABLE')}
  finally{bytes.fill(0)}
 }
 let session=null,opening=null,closing=null
 async function write(entry,data,token){
  if(typeof data!=='string')fail('INVALID')
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const bytes=new TextEncoder().encode(data)
  let encrypted
  try{encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv},entry.key,bytes)}
  catch{fail('UNAVAILABLE')}
  finally{bytes.fill(0)}
  const next=JSON.stringify({version:1,salt:encode(entry.salt),iv:encode(iv),ciphertext:encode(encrypted)})
  // Recheck after encryption. Serialize this short section across tabs where
  // available, retaining the synchronous revision check on older WebViews.
  function commit(){
   if(token&&opening!==token)fail('LOCKED')
   if(read()!==entry.raw)fail('CONFLICT')
   try{localStorage.setItem(name,next)}catch{fail('STORAGE')}
   entry.raw=next
  }
  const locks=globalThis.navigator?.locks
  if(locks)await locks.request(name,commit)
  else commit()
 }
 async function enter(password,create,data){
  if(opening||closing||session)fail('BUSY')
  if(!globalThis.crypto?.subtle)fail('UNAVAILABLE')
  if(typeof password!=='string'||!password)fail('INVALID')
  const raw=read()
  if(create&&raw!==null)fail('CONFLICT')
  if(!create&&raw===null)fail('MISSING')
  const token=opening={}
  try{
   const record=create?{salt:crypto.getRandomValues(new Uint8Array(16))}:parse(raw)
   const key=await derive(password,record.salt)
   if(opening!==token)fail('LOCKED')
   const entry={key,salt:record.salt,raw,tail:Promise.resolve()}
   let result
   if(create)await write(entry,data,token)
   else{
    let plain
    try{
     plain=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:record.iv},key,record.ciphertext))
     result=new TextDecoder('utf-8',{fatal:true}).decode(plain)
    }catch{fail('AUTH')}
    finally{plain?.fill(0)}
   }
   if(opening!==token)fail('LOCKED')
   if(read()!==entry.raw)fail('CONFLICT')
   session=entry
   return result
  }finally{if(opening===token)opening=null}
 }
 function open(){return !!session&&!closing}
 async function save(data){
  if(!open())fail('LOCKED')
  const entry=session
  // Each call holds a full snapshot. Allow a later retry after a failed save.
  entry.tail=entry.tail.catch(()=>{}).then(()=>write(entry,data))
  return entry.tail
 }
 function lock(){
  opening=null
  if(closing)return closing
  if(!session)return Promise.resolve()
  closing=session.tail.finally(()=>{
   session.key=null
   session=closing=null
  })
  return closing
 }
 return Object.freeze({exists:()=>read()!==null,open,create:(password,data)=>enter(password,true,data),
  unlock:password=>enter(password,false),save,lock})
})()
if(typeof module!=='undefined')module.exports=PrivateStore
