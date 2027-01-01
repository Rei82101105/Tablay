// @ts-check
// WebDAV stores immutable, content-addressed objects. Publish by conditional
// head updates or append-only history. Never manage local settings or tabs.
const WebDavEngine=(()=>{
 /** @type {typeof import('./webdav-transport.js')} */
 // @ts-expect-error The classic browser script binds this sibling before the engine.
 const transport=typeof module==='undefined'?WebDavTransport:require('./webdav-transport.js')
 /** @type {typeof import('./webdav-history.js')} */
 // @ts-expect-error The classic browser script binds this sibling before the engine.
 const historyMode=typeof module==='undefined'?WebDavHistory:require('./webdav-history.js')
 /** @type {typeof import('./webdav-pack.js')} */
 // @ts-expect-error The classic browser script binds this sibling before the engine.
 const packing=typeof module==='undefined'?WebDavPack:require('./webdav-pack.js')
 const {normalize,error}=transport
 /** @typedef {{revision:string,previous:string|null,updatedAt:number,count:number,bytes:number}} Version */
 /** @typedef {Version&{etag:string|null,history?:boolean,entries?:number,branches?:Version[]}} Head */
 /** @typedef {{phase:string,done:number,total:number}} Progress */
 /** @typedef {Parameters<typeof transport.client>[0]&{history?:boolean,proofs?:string[],onProgress?:(event:Progress)=>void}} Options */
 /** @typedef {ReturnType<typeof pack.objects>[number]} Physical */
 /** @param {{remote:Head|null,base:string|null,dirty:boolean}} state */
 function plan({remote,base,dirty}){
  if(remote?.branches?.length)return 'conflict'
  if(!base)return remote?'choose':'empty'
  if(!remote)return 'missing'
  if(remote.revision===base)return dirty?'push':'same'
  return dirty?'conflict':'pull'
 }
 const MiB=1024*1024,partBytes=8*MiB,maxAsset=100*MiB,maxBytes=512*MiB,maxCount=2048
 const maxData=32*MiB,maxManifest=maxData+3*MiB
 /** @typedef {{id:string,size:number,type:string,parts:string[]}} Asset */
 /** @typedef {Map<string,Blob>} Blobs */
 /** @typedef {{data:Record<string,unknown>,assets?:Blobs,expected:Head|null,resolve?:boolean,check?:()=>boolean|Promise<boolean>}} Upload */
 /** @typedef {{local?:Blobs,previous?:boolean,revision?:string,verify?:boolean}} Download */
 /** @param {unknown} value @returns {value is string} */
 const digest=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value)
 /** @param {unknown} value @returns {value is Record<string,unknown>} */
 const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value)
 /** @param {Uint8Array<ArrayBuffer>} bytes */
 async function sha(bytes){
  const raw=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(raw),n=>n.toString(16).padStart(2,'0')).join('')
 }
 /** @param {Blob} blob */
 const hash=async blob=>sha(new Uint8Array(await blob.arrayBuffer()))
 const pack=packing.create({hash,error,partBytes,maxBytes})
 // A standalone caller may open multiple connections within this page.
 // The extension supplies its own small persisted set, never the tags,
 // paths, account strings, manifests or payloads themselves.
 /** @type {WeakMap<typeof fetch,Set<string>>} */
 const sessions=new WeakMap()
 /** @param {string} key */
 const partName=key=>'part-'+key+'.bin'
 /** @param {string} key */
 const manifestName=key=>'revision-'+key+'.json'
 /** Data is JSON, never executable code or a path. Sort keys so a change
  * to insertion order alone does not create a spurious revision.
  * @param {unknown} input */
 function document(input){
  if(!object(input))throw error('INVALID')
  let text
  try{
   text=JSON.stringify(input,(name,value)=>{
    if(name==='__proto__'||name==='constructor'||name==='prototype')throw error('INVALID')
    return object(value)?Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])):value
   })
  }catch{throw error('INVALID')}
  if(!text?.startsWith('{'))throw error('INVALID')
  const blob=new Blob([text])
  if(blob.size>maxData)throw error('LIMIT')
  return blob
 }
 /** @param {string} id @param {string} type @param {number} size */
 function validateAsset(id,type,size){
  if(typeof id!=='string'||!/^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,191}$/.test(id)||Object.hasOwn(Object.prototype,id)||
   typeof type!=='string'||type!==''&&!/^(?:application\/(?:json|octet-stream)|text\/plain|image\/(?:png|jpe?g|gif|webp|avif|apng|bmp|x-icon|vnd\.microsoft\.icon)|video\/(?:mp4|webm|ogg|quicktime|x-m4v|x-matroska))(?:; ?charset=utf-8)?$/.test(type)||
   !Number.isSafeInteger(size)||size<=0)throw error('INVALID')
  if(size>maxAsset)throw error('LIMIT')
 }
 /** A chunk's hash names its bytes across all local IDs and all devices.
  * Bound the hash working set even when importing a large video. Only
  * immutable Blob hashes are memoized, never the bytes or file handles. */
 /** @type {WeakMap<Blob,string[]>} */
 const hashes=new WeakMap()
 /** @param {Blob} blob @param {Blobs} found @param {()=>void} active */
 async function identify(blob,found,active){
  const known=hashes.get(blob),parts=/** @type {string[]} */([])
  for(let offset=0;offset<blob.size;offset+=partBytes){
   active()
   const part=blob.slice(offset,offset+partBytes,'application/octet-stream')
   const key=known?.[parts.length]||await hash(part)
   if(!found.has(key))found.set(key,part)
   parts.push(key)
  }
  if(Object.getPrototypeOf(blob)===Blob.prototype)hashes.set(blob,parts)
  return parts
 }
 /** A stored snapshot must describe every size and MIME before any asset
  * body is requested. Even many aliases cannot inflate a restore past the
  * logical size limit. Byte totals on the head count unique cloud storage.
  * @param {Asset[]} list @param {number} size */
 function inventory(list,size){
  if(!Array.isArray(list))throw error('INVALID')
  if(list.length>maxCount)throw error('LIMIT')
  const ids=new Set()
  /** @type {Map<string,number>} */
  const sizes=new Map()
  let bytes=size,logical=size
  for(const asset of list){
   if(!asset)throw error('INVALID')
   const {id,type,size,parts}=asset
   validateAsset(id,type,size)
   if(ids.has(id)||!Array.isArray(parts)||parts.length!==Math.ceil(size/partBytes))throw error('INVALID')
   ids.add(id)
   logical+=size
   if(logical>maxBytes)throw error('LIMIT')
   for(const [i,key] of parts.entries()){
    const n=Math.min(partBytes,size-i*partBytes)
    if(!digest(key)||sizes.has(key)&&sizes.get(key)!==n)throw error('INVALID')
    if(!sizes.has(key)){sizes.set(key,n);bytes+=n}
   }
  }
  return {bytes,sizes,count:ids.size}
 }
 /** @param {Head|null} a @param {Head|null} b */
 function confirm(a,b){
  if(a===b)return
  if(!a||!b||a.revision!==b.revision||a.etag!==b.etag||a.previous!==b.previous||
     a.updatedAt!==b.updatedAt||a.count!==b.count||a.bytes!==b.bytes)throw error('CONFLICT')
 }
 /** @param {Uint8Array} bytes */
 function decode(bytes){
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}
  catch{throw error('INVALID')}
 }
 /** @param {Options} options */
 function connect(options){
  const wire=transport.client(options),{request,active}=wire
  const history=options.history?historyMode.connect({wire,error,parse,sha}):null
  const channel=options.fetch||globalThis.fetch
  const known=Array.isArray(options.proofs)?new Set(options.proofs.slice(-40).filter(digest)):
   sessions.get(channel)||new Set()
  if(options.proofs===undefined)sessions.set(channel,known)
  // A strong validator only vouches for a representation of one URL. Bind
  // it to bytes we actually uploaded or checked, and the exact mapping we
  // validated. Never accept a proof or validator from a cloud manifest.
  /** @param {Physical} job @param {Map<string,number>} sizes @param {string} tag */
  function receipt({key,size,members},sizes,tag){
   const mapping=members.map(([id,offset])=>[id,offset,sizes.get(id)])
   return sha(new TextEncoder().encode(JSON.stringify([wire.root,options.username||'',key,size,mapping,tag])))
  }
  /** @param {Physical} job @param {Map<string,number>} sizes @param {string|null} tag */
  async function remember(job,sizes,tag){
   if(!tag)return
   const id=await receipt(job,sizes,tag)
   known.delete(id)
   known.add(id)
   if(known.size>40)known.delete(/** @type {string} */(known.values().next().value))
  }
  /** @param {any} raw @param {string|null} etag @returns {Head} */
  function parse(raw,etag){
   if(raw?.version!==1)throw error('INVALID')
   const {revision,previous,updatedAt,bytes:size,count}=raw
   if(!digest(revision)||previous!==null&&!digest(previous)||revision===previous||
    !Number.isSafeInteger(updatedAt)||updatedAt<0||updatedAt>8640000000000000||
    !Number.isSafeInteger(size)||size<2||!Number.isSafeInteger(count)||count<0)throw error('INVALID')
   if(size>maxBytes||count>maxCount)throw error('LIMIT')
   return {revision,previous,updatedAt,bytes:size,count,etag}
  }
  // A sync already inspects this connection before capturing local data.
  // Only its exact, latest result can spend that read on checking an object.
  // Keep an independent copy of the scalar fields, never a manifest or Blob.
  /** @type {WeakMap<Head,Head>} */
  let inspected=new WeakMap()
  /** @returns {Promise<Head|null>} */
  async function inspect(){
   const turn=inspected=new WeakMap()
   let head
   if(history)head=await history.inspect()
   else{
    const {status,bytes,etag}=await request('head.json',{accept:[404]})
    head=status===404?null:parse(decode(bytes),etag)
   }
   if(head&&!head.branches)turn.set(head,{...head})
   return head
  }
  /** @param {string} phase @param {number} done @param {number} total */
  function progress(phase,done,total){
   options.onProgress?.({phase,done,total})
   active()
  }
  const ensureRoot=()=>historyMode.ensureCollection(wire,error,'')
  /** @param {Head|null} head @param {boolean} [rootReady] */
  async function writable(head,rootReady=false){
   if(history)return history.writable(head)
   if(head&&!head.etag)throw error('UNSAFE')
   await wire.writable(rootReady?null:ensureRoot)
  }
  async function test(){
   // Some servers report a missing parent as 409 even on the first read.
   // Only explicit setup may create directories and repeat this read once.
   // Never infer an empty backup from a conflict.
   let head,rootReady=false
   try{head=await inspect()}
   catch(e){
    if(!(e instanceof Error&&'code' in e&&e.code===(history?'HISTORY_DIRECTORY':'DIRECTORY')))throw e
    if(history)head=await history.initialize()
    else{
     await ensureRoot()
     rootReady=true
     head=await inspect()
    }
   }
   try{
    await writable(head,rootReady)
    await history?.probe()
   }catch(e){
    if(e instanceof Error&&'code' in e&&(e.code==='UNSAFE'||e.code==='FORBIDDEN'||e.code==='HISTORY_FULL'))
     return {head,writable:false,reason:e.message}
    throw e
   }
   return {head,writable:true,reason:''}
  }
  /** @param {string} revision @param {Version} [head] */
  async function manifest(revision,head){
   if(!digest(revision))throw error('INVALID')
   const {bytes}=await request(history?history.location(revision):manifestName(revision),{limit:maxManifest})
   if(await sha(bytes)!==revision)throw error('INTEGRITY')
   const value=decode(bytes)
   if(![1,2].includes(value?.version)||!object(value.data))throw error('INVALID')
   const assets=/** @type {Asset[]} */(value.assets)
   const info=inventory(assets,document(value.data).size)
   const bundles=/** @type {Parameters<typeof pack.validate>[0]} */(value.version===2?value.bundles:[])
   const embedded=await pack.extract(assets,value.version===2?value.inline:[],info.sizes)
   pack.validate(bundles,info)
   if(head&&(head.bytes!==info.bytes||head.count!==info.count))throw error('INTEGRITY')
   return {data:value.data,assets,bundles,embedded,...info}
  }
  /** @param {string} name @param {string} key @param {number} limit */
  async function verified(name,key,limit){
   const {bytes,etag}=await request(name,{limit})
   if(bytes.length!==limit||await sha(bytes)!==key)throw error('INTEGRITY')
   return {body:new Blob([bytes]),etag}
  }
  /** A local Blob or an old manifest alone proves nothing about the
   * current remote file. Validate every retained physical object before
   * writing, including mixed bundles, sparse packs and renamed aliases.
   * @param {Physical[]} jobs @param {Map<string,number>} sizes
   * @param {Awaited<ReturnType<typeof manifest>>} prior @param {boolean} direct */
  async function retained(jobs,sizes,prior,direct){
   const before=new Map(pack.objects(prior.bundles,prior.sizes).map(job=>[job.key,job]))
   progress('核对云端已有文件',0,jobs.length)
   const tags=!direct&&known.size?await historyMode.validators(wire,error):null
   for(const [i,job] of jobs.entries()){
    active()
    const name=partName(job.key),stat=tags?.get(name),old=before.get(job.key)
    let tag=stat?.size===job.size?stat.tag:''
    // prepare() keeps a subset of an old bundle's original members and
    // offsets. A receipt for that complete map also covers this subset.
    if(!tag||!old||!known.has(await receipt(old,prior.sizes,tag))){
     const checked=await verified(name,job.key,job.size)
     await pack.membersOf(job,checked.body,sizes)
     tag=checked.etag||''
    }
    await remember(job,sizes,tag)
    progress('核对云端已有文件',i+1,jobs.length)
   }
  }
  /** Uncommitted parts may already exist after a disconnect. Never replace
   * them. A competing writer can finish the identical file after our HEAD.
   * @param {string} name @param {string} key @param {Blob} body */
  async function store(name,key,body){
   // A small manifest can be created in one request on a verified CAS
   // server. Keep the probe for media so retrying never resends a video.
   const direct=!history&&name===manifestName(key)&&body.size<=65536
   if(!direct&&(await request(name,{method:'HEAD',accept:[403,404,405,501]})).status!==404){
    // Some collections do not implement HEAD. A missing GET in that case
    // is safe to follow with an exclusive create.
    try{return (await verified(name,key,body.size)).etag}
    catch(e){if(!(e instanceof Error&&'code' in e&&e.code==='MISSING'))throw e}
   }
   const result=await request(name,{method:'PUT',body,create:!history,accept:[412]})
   return result.status===412?(await verified(name,key,body.size)).etag:result.etag
  }
  /** @param {Upload} input */
  async function upload({expected,data,assets=new Map(),check,resolve=false}){
   active()
   if(expected===undefined||!(assets instanceof Map))throw error('INVALID')
   const seen=expected&&inspected.get(expected)
   if(expected)inspected.delete(expected)
   const json=document(data),files=new Map(assets)
   if(files.size>maxCount)throw error('LIMIT')
   let logical=json.size,bookBytes=0,media=false
   for(const [id,file] of files){
    if(!(file instanceof Blob))throw error('INVALID')
    validateAsset(id,file.type,file.size)
    logical+=file.size
    if(logical>maxBytes)throw error('LIMIT')
    if(id.startsWith('book:')&&file.type==='application/json')bookBytes+=file.size
    else if(!id.startsWith('record:'))media=true
   }
   const smallBooks=!media&&bookBytes>0&&bookBytes<=65536
   const reuse=seen&&!resolve&&!expected?.branches&&seen.history===expected?.history&&seen.entries===expected?.entries
   let current=reuse?seen:await inspect()
   confirm(current,expected)
   if(current?.branches?.length&&resolve!==true)throw error('CONFLICT')
   const list=[],parts=new Map()
   progress('整理同步内容',0,files.size)
   for(const id of [...files.keys()].sort()){
    const file=/** @type {Blob} */(files.get(id))
    list.push({id,size:file.size,type:file.type,parts:await identify(file,parts,active)})
    progress('整理同步内容',list.length,files.size)
   }
   const info=inventory(list,json.size),{bytes,count}=info
   const inline=await pack.embed(list,parts)
   const priorManifest=current&&parts.size?await manifest(current.revision,current):null
   const records=new Set(list.filter(file=>file.id.startsWith('record:')).flatMap(file=>file.parts))
   const {bundles,uploads}=await pack.prepare(parts,records,info,priorManifest)
   const snapshot=new Blob(['{"version":2,"data":',json,',"assets":',JSON.stringify(list),
    ',"bundles":',JSON.stringify(bundles),',"inline":',JSON.stringify(inline),'}'],{type:'application/json'})
   const revision=await hash(snapshot)
   const previous=current?.revision??null
   const publishing=previous!==revision||!!current?.branches?.length
   const sizes=new Map([...parts].map(([key,file])=>[key,file.size]))
   const physical=pack.objects(bundles,sizes)
   const kept=physical.filter(job=>!uploads.has(job.key))
   // The original small, pure book check is cheaper as one direct read.
   // Larger, mixed or fragmented backups use one bounded metadata request.
   const direct=smallBooks&&priorManifest&&!uploads.size&&kept.length===1&&
      ![...parts.keys()].some(key=>records.has(key))&&priorManifest.assets.every(file=>
       file.id.startsWith('book:')&&file.type==='application/json'||!file.parts.some(key=>parts.has(key)))&&
      kept[0].size===[...sizes.values()].reduce((n,size)=>n+size,0)
   if(kept.length&&publishing){
    if(!priorManifest)throw error('INVALID')
    await retained(kept,sizes,priorManifest,!!direct)
   }else if(reuse){
    current=await inspect()
    confirm(current,seen)
   }
   if(publishing)await writable(current)
   if(previous!==revision){
    const missing=physical.filter(job=>uploads.has(job.key))
    progress('上传变更',0,missing.length+1)
    for(const [i,job] of missing.entries()){
     const blob=/** @type {Blob} */(uploads.get(job.key))
     const tag=await store(partName(job.key),job.key,blob)
     await remember(job,sizes,tag)
     progress('上传变更',i+1,missing.length+1)
    }
    if(!history)await store(manifestName(revision),revision,snapshot)
    progress('上传变更',missing.length+1,missing.length+1)
   }
   // Revalidate both sides immediately before publishing.
   // Never retry a 412 with newly read preconditions on the user's behalf.
   const confirmed=await inspect()
   confirm(current,confirmed)
   // Unrelated directory entries can consume capacity without changing a tip.
   if(history&&publishing)await history.writable(confirmed)
   if(check&&await check()!==true)throw error('STALE')
   active()
   if(current&&previous===revision&&!current.branches?.length)return current
   const prior=revision===previous?current?.branches?.find(b=>b.revision!==revision)?.revision??null:previous
   const next={revision,previous:prior,updatedAt:Date.now(),bytes,count}
   if(history)await history.publish(current,next,snapshot)
   else{
    const body=new Blob([JSON.stringify({version:1,...next})],{type:'application/json'})
    await request('head.json',{method:'PUT',body,match:current?.etag??undefined,create:!current})
   }
   const result=await inspect()
   if(result)inspected.delete(result)
   if(!result||result.branches?.length||result.revision!==revision||result.previous!==prior)throw error('CONFLICT')
   if(result.bytes!==bytes||result.count!==count)throw error('INTEGRITY')
   if(!result.etag||current?.etag===result.etag)throw error('UNSAFE')
   return result
  }
  /** @param {Head} expected @param {Download} opts */
  async function download(expected,{local=new Map(),previous=false,revision:branch,verify=false}={}){
   const current=await inspect()
   confirm(current,expected)
   if(!current)throw error('MISSING')
   const selected=current.branches?.length?current.branches.find(b=>b.revision===branch):current
   if(!selected||branch!==undefined&&branch!==selected.revision)throw error('CONFLICT')
   const revision=previous?selected.previous:selected.revision
   if(!revision)throw error('MISSING')
   const {data,assets:list,sizes,count,bytes,bundles,embedded}=await manifest(revision,previous?undefined:selected)
   const wanted=new Set(list.map(x=>x.size))
   /** @type {Blobs} */
   const parts=new Map(embedded),assets=new Map(),complete=new Map()
   // A local ID never proves identity. Reuse only verified content, even
   // across different IDs. Skip hashing unrelated local media by size.
   if(!verify)for(const blob of local.values()){
    if(!(blob instanceof Blob)||!wanted.has(blob.size))continue
    const ids=await identify(blob,parts,active)
    complete.set(blob.type+':'+ids.join('.'),blob)
   }
   const tags=new Map()
   await pack.restore(bundles,sizes,parts,async(key,n)=>{
    const {body,etag}=await verified(partName(key),key,n)
    if(etag)tags.set(key,etag)
    return body
   },(done,total)=>progress(verify?'下载并校验云端文件':'下载变更',done,total))
   for(const job of pack.objects(bundles,sizes))if(tags.has(job.key))await remember(job,sizes,tags.get(job.key))
   for(const record of list){
    const {id,type,parts:keys}=record
    const name=type+':'+keys.join('.')
    let blob=complete.get(name)
    if(!blob){
     blob=new Blob(keys.map(k=>/** @type {Blob} */(parts.get(k))),{type})
     hashes.set(blob,keys)
     complete.set(name,blob)
    }
    assets.set(id,blob)
   }
   confirm(current,await inspect())
   const head=previous?{revision,previous:null,updatedAt:0,count,bytes,etag:null}:{...current,...selected}
   return {data,assets,head}
  }
  return Object.freeze({test,inspect,upload,download,proofs:()=>[...known]})
 }
 return Object.freeze({normalize,plan,connect})
})()
if(typeof module!=='undefined')module.exports=WebDavEngine
