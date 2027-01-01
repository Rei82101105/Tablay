// @ts-check
// Keep transfer count proportional to changed bytes. Small new parts share
// a physical file. Unchanged parts keep their original file and offset so
// that editing one setting doesn't retransmit the rest of the collection.
const WebDavPack=(()=>{
 /** @typedef {{key:string,size:number,members:[string,number][]}} Bundle */
 /** @typedef {{bytes:number,sizes:Map<string,number>}} Inventory */
 /** @typedef {Map<string,Blob>} Parts */
 /** @typedef {{partBytes:number,maxBytes:number,error:typeof import('./webdav-transport.js').error,hash:(b:Blob)=>Promise<string>}} Options */
 /** @param {Options} options */
 function create({partBytes,maxBytes,error,hash}){
  // Hash media in 8 MiB parts, transfer at most 3 parts' worth at once.
  // Up to 40 files leave room for a probe and write per file, metadata and
  // retries inside the provider's conservative 120-request local budget.
  const fileBytes=3*partBytes,maxFiles=40
  /** @typedef {{id:string,type:string,parts:string[],size:number}} Asset */
  /** A small settings edit should create just a single history file. Inline
   * the small JSON record set only if its combined size fits. Never inline
   * a media chunk, even if one happens to match a record's digest.
   * @param {Asset[]} list */
  function eligible(list){
   const candidates=new Map(),media=new Set()
   for(const {id,type,parts,size} of list){
    if(id.startsWith('record:')&&/^application\/json(?:; ?charset=utf-8)?$/.test(type)&&size<=8192&&parts.length===1)
     candidates.set(parts[0],size)
    else for(const key of parts)media.add(key)
   }
   for(const key of media)candidates.delete(key)
   if([...candidates.values()].reduce((sum,n)=>sum+n,0)>8192)candidates.clear()
   return candidates
  }
  /** @param {Asset[]} list @param {Parts} parts */
  async function embed(list,parts){
   const inline=[]
   for(const key of eligible(list).keys()){
    const file=/** @type {Blob} */(parts.get(key))
    inline.push([key,btoa(String.fromCharCode(...new Uint8Array(await file.arrayBuffer())))])
    parts.delete(key)
   }
   return inline
  }
  /** @param {Asset[]} list @param {[string,string][]} inline @param {Map<string,number>} sizes */
  async function extract(list,inline,sizes){
   const candidates=eligible(list),embedded=new Map()
   if(!Array.isArray(inline)||inline.length>candidates.size)throw error('INVALID')
   for(const row of inline){
    if(!Array.isArray(row)||row.length!==2)throw error('INVALID')
    const [key,text]=row,size=candidates.get(key)
    if(!size||!sizes.has(key)||typeof text!=='string'||text.length!==Math.ceil(size/3)*4)throw error('INVALID')
    let bytes
    try{bytes=Uint8Array.from(atob(text),c=>c.charCodeAt(0))}catch{throw error('INVALID')}
    const file=new Blob([bytes])
    if(file.size!==size||await hash(file)!==key)throw error('INTEGRITY')
    embedded.set(key,file)
    sizes.delete(key)
   }
   return embedded
  }
  /** Check both logical and physical byte limits. Gaps are allowed because
   * a new revision may keep only some members of an existing file.
   * @param {Bundle[]} bundles @param {Inventory} info */
  function validate(bundles,{sizes,bytes}){
   if(!Array.isArray(bundles)||bundles.length>sizes.size)throw error('INVALID')
   const seen=new Set(),physical=new Set()
   for(const bundle of bundles){
    if(!bundle)throw error('INVALID')
    const {key,size,members}=bundle
    if(typeof key!=='string'||!/^[0-9a-f]{64}$/.test(key)||sizes.has(key)||physical.has(key)||
      !Number.isSafeInteger(size)||size<1||size>fileBytes||!Array.isArray(members)||!members.length)throw error('INVALID')
    physical.add(key)
    let end=0
    bytes+=size
    for(const pair of members){
     if(!Array.isArray(pair)||pair.length!==2)throw error('INVALID')
     const [id,offset]=pair,n=sizes.get(id)
     if(!n||seen.has(id)||!Number.isSafeInteger(offset)||offset<end||offset+n>size)throw error('INVALID')
     seen.add(id)
     end=offset+n
     bytes-=n
    }
   }
   if(bytes>maxBytes)throw error('LIMIT')
  }
  /** @param {Parts} parts @param {Set<string>} records @param {Inventory} info
   * @param {(Inventory&{bundles:Bundle[]})|null} prior @param {boolean} [compact]
   * @returns {Promise<{bundles:Bundle[],uploads:Parts}>} */
  async function prepare(parts,records,info,prior,compact=false){
   /** @type {Bundle[]} */
   const bundles=[]
   /** @type {Parts} */
   const pending=new Map(),uploads=new Map()
   const packed=new Set(),retained=new Set(),physical=new Set()
   let used=info.bytes
   for(const {key,size,members} of prior?.bundles||[]){
    const live=members.filter(([id])=>parts.has(id))
    for(const [id] of live)packed.add(id)
    if(!live.length||parts.has(key))continue
    const length=live.reduce((sum,[id])=>sum+Number(info.sizes.get(id)),0)
    if(compact&&length<fileBytes-partBytes)continue
    const extra=size-length
    if(used+extra>maxBytes)continue
    used+=extra
    bundles.push({key,size,members:live})
    physical.add(key)
    for(const [id] of live)retained.add(id)
   }
   for(const [id,blob] of parts){
    if(retained.has(id)||!compact&&!packed.has(id)&&prior?.sizes.get(id)===blob.size)continue
    pending.set(id,blob)
   }
   // Separate configuration from media so a settings-only download never
   // fetches a packed image or a video segment.
   for(const group of [true,false]){
    /** @type {[string,number][]} */
    let members=[]
    /** @type {Blob[]} */
    let files=[]
    let size=0
    async function flush(){
     if(!members.length)return
     const body=new Blob(files,{type:'application/octet-stream'})
     const key=members.length>1?await hash(body):''
     if(!key||physical.has(key)||parts.has(key)){
      members.forEach(([id],i)=>uploads.set(id,files[i]))
     }else{
      bundles.push({key,size,members})
      physical.add(key)
      uploads.set(key,body)
     }
     files=[];members=[];size=0
    }
    for(const [id,file] of pending){
     if(records.has(id)!==group)continue
     if(size+file.size>fileBytes)await flush()
     members.push([id,size])
     files.push(file)
     size+=file.size
    }
    await flush()
   }
   // Many tiny edits can turn an initially dense backup into hundreds of
   // reads on a new device. Consolidate only when necessary, keeping the
   // full media packs. Each new non-final pack then holds at least 16 MiB.
   const files=bundles.reduce((n,b)=>n+1-b.members.length,parts.size)
   if(prior&&!compact&&files>maxFiles)return prepare(parts,records,info,prior,true)
   bundles.sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0)
   validate(bundles,info)
   return {bundles,uploads}
  }
  /** Enumerate physical objects once, including standalone parts whose
   * digest also names their file. Callers pass only non-inline sizes.
   * @param {Bundle[]} bundles @param {Map<string,number>} sizes */
  function objects(bundles,sizes){
   const loose=new Map(sizes),jobs=[...bundles]
   for(const {members} of bundles)for(const [id] of members)loose.delete(id)
   for(const [key,size] of loose)jobs.push({key,size,members:[]})
   return jobs
  }
  /** A correct physical digest does not by itself prove a member offset.
   * A verification pass discards slices before reading the next object.
   * @param {Bundle} job @param {Blob} body @param {Map<string,number>} sizes @param {Parts} [parts] */
  async function membersOf(job,body,sizes,parts){
   for(const [id,offset] of job.members){
    const length=Number(sizes.get(id))
    const bytes=body.slice(offset,offset+length)
    if(await hash(bytes)!==id)throw error('INTEGRITY')
    if(parts&&parts.get(id)?.size!==length)parts.set(id,bytes)
   }
  }
  /** Download only missing parts and coalesce all reads of the same file.
   * The file and each needed member are independently verified.
   * @param {Bundle[]} bundles @param {Map<string,number>} sizes @param {Parts} parts
   * @param {(key:string,size:number)=>Promise<Blob>} read @param {(done:number,total:number)=>void} progress */
  async function restore(bundles,sizes,parts,read,progress){
   const missing=new Map([...sizes].filter(([id,n])=>parts.get(id)?.size!==n))
   const jobs=bundles.filter(({members})=>members.reduce((needed,[id])=>missing.delete(id)||needed,false))
   const total=missing.size+jobs.length
   let done=0
   progress(done,total)
   for(const job of jobs){
    const body=await read(job.key,job.size)
    await membersOf(job,body,sizes,parts)
    progress(++done,total)
   }
   for(const [id,length] of missing){
    parts.set(id,await read(id,length))
    progress(++done,total)
   }
  }
  return {validate,prepare,restore,embed,extract,objects,membersOf}
 }
 return Object.freeze({create})
})()
if(typeof module!=='undefined')module.exports=WebDavPack
