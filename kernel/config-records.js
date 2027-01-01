// @ts-check
// Only portable JSON goes through this module. Normal startup, scrolling and
// local saves neither digest data nor require Web Crypto or a remote service.
// Keep the flat v1 payload readable by older installations.
/** @typedef {Record<string,unknown>} PortableData */
/** @typedef {{key:string,hash:string,bytes:number}} ConfigEntry */
/** @typedef {{version:number,records:ConfigEntry[]}} ConfigIndex */
const ConfigEnvelope=(()=>{
 const key='tablayRecords',version=1
 /** @param {unknown} value @returns {value is PortableData} */
 const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value)
 /** The storage adapter, never a manifest, decides whether a file can be applied.
  * @param {unknown} data */
 function content(data){
  return object(data)?portable(data):data
 }
 /** @param {PortableData} input */
 function portable(input){
  const {[key]:index,installTokens,bg,...data}=input
  return data
 }
 /** JSON has already been normalized. Preserve array order, nulls, and the
  * bytes of opaque strings. Sort object fields at every depth.
  * @param {unknown} value */
 function canonical(value){
  return JSON.stringify(value,(_,v)=>object(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)
 }
 /** @param {string} key @param {string} text @returns {Promise<ConfigEntry>} */
 async function measure(key,text){
  const bytes=new TextEncoder().encode(text)
  const digest=await crypto.subtle.digest('SHA-256',bytes)
  const hash=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
  return {key,bytes:bytes.length,hash}
 }
 // Both editions can verify the same file without interpreting each
 // other's fields. A full host may attach a finer-grained change index.
 /** @param {PortableData} data @param {ConfigEntry[]} records */
 async function digest(data,records){
  return (await measure(key,canonical({data,records}))).hash
 }
 /** @param {PortableData} input @param {(record:PortableData)=>string} serialize
  * @param {(data:PortableData)=>Promise<{index:ConfigIndex}>} [partition] */
 async function backup(input,serialize,partition){
  const data=portable(input)
  try{
   // Detach from the live editor and normalize values as JSON will.
   const payload=JSON.parse(JSON.stringify(data))
   const records=partition?(await partition(payload)).index.records:[]
   const hash=await digest(payload,records)
   return serialize({...payload,[key]:{version,records,hash}})
  }catch{
   // Optional metadata cannot displace the user's data at the size limit.
   return serialize(data)
  }
 }
 /** Old backups and manual edits remain importable. This is a consistency
  * check, not evidence of authorship. @param {unknown} data */
 async function inspect(data){
  if(!object(data)||!Object.hasOwn(data,key))return 'legacy'
  const given=data[key]
  if(!object(given)||given.version!==version)return 'unsupported'
  if(!globalThis.crypto?.subtle)return 'unavailable'
  try{
   const {records,hash}=given
   if(!Array.isArray(records)||records.length>256||typeof hash!=='string')return 'mismatch'
   return hash===await digest(portable(data),records)?'verified':'mismatch'
  }catch{return 'mismatch'}
 }
 return Object.freeze({key,object,canonical,portable,measure,backup,inspect,content})
})()
if(typeof module!=='undefined')module.exports=ConfigEnvelope
