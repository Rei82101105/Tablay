// @ts-check
// Append-only publication for collections without reliable conditional PUT.
// A single depth-one listing describes the entire parent graph and the
// current version. The commit itself is the manifest, so most checks need
// no additional request. No mutable pointer or file moves are required.
const WebDavHistory=(()=>{
 /** @typedef {typeof import('./webdav-transport.js')} Transport */
 /** @typedef {{revision:string,previous:string|null,updatedAt:number,count:number,bytes:number}} Version */
 /** @typedef {Version&{etag:string|null,history?:boolean,entries?:number,branches?:Version[]}} Head */
 /** @typedef {{name:string,version:Version,parents:string[]}} Entry */
 /** @typedef {{wire:ReturnType<Transport['client']>,error:Transport['error'],sha:(bytes:Uint8Array<ArrayBuffer>)=>Promise<string>,parse:(raw:any,etag:string|null)=>Head}} Options */
 const folder='history/',capacity=650
 const find=new Blob(['<?xml version="1.0" encoding="utf-8"?><D:propfind xmlns:D="DAV:"><D:prop><D:resourcetype/></D:prop></D:propfind>'],{type:'application/xml; charset=utf-8'})
 const stat=new Blob(['<?xml version="1.0" encoding="utf-8"?><D:propfind xmlns:D="DAV:"><D:prop><D:getetag/><D:getcontentlength/></D:prop></D:propfind>'],{type:'application/xml; charset=utf-8'})
 /** @typedef {{tag:string,size:number,collection?:boolean}} Validator */
 /** Allow additional namespace declarations on the root. Never accept
  * a duplicate or a rebinding of the DAV prefix in nested elements.
  * @param {string} attributes @param {string} prefix */
 function davNamespace(attributes,prefix){
  const names=new Map()
  const ns=/\s+xmlns(?::([\w.-]+))?\s*=\s*(?:"([^"<>]*)"|'([^'<>]*)')/y
  while(ns.lastIndex<attributes.length){
   const item=ns.exec(attributes)
   if(!item||names.has(item[1]||''))return false
   names.set(item[1]||'',item[2]??item[3])
  }
  return names.get(prefix.slice(0,-1))==='DAV:'
 }
 /** Extract response hrefs, with no DTD, entity expansion, recursive
  * traversal or dependency on a window. Invalid or partial XML must fail
  * closed: a skipped response could represent a concurrent writer.
  * Object validators are optional. Recognize them only in an unambiguous
  * DAV namespace and successful propstat, otherwise re-read the object.
  * @param {string} xml @param {Transport['error']} error @param {Validator[]} [stats] */
 function listing(xml,error,stats){
  const fail=()=>error('HISTORY_UNAVAILABLE')
  /** @type {string[]} */
  const stack=[],items=[]
  const limit=stats?4096:750
  let href='',roots=0,start=0,prefix='',etag='',size=-1,ok=false
  /** @returns {Validator} */
  const result=()=>({tag:'',size:-1})
  let row=result(),collection=false
  while(start<xml.length){
   const open=xml.indexOf('<',start)
   const text=xml.slice(start,open<0?xml.length:open).trim()
   const local=stack.at(-1)?.split(':').at(-1)
   if(text){
    if(stack.length===3&&local==='href'){
     if(href||text.length>4096)throw fail()
     href=text.replace(/&amp;/g,'&')
    }else if(stack.length===3&&local==='status'){
     if(!/^HTTP\/\S+\s+2\d\d(?:\s|$)/.test(text))throw fail()
    }else if(stats&&stack.length===4&&local==='status'&&stack[2]===prefix+'propstat'){
     if(ok)throw fail()
     ok=/^HTTP\/\S+\s+200(?:\s|$)/.test(text)
    }else if(stats&&stack.length===5&&stack[2]===prefix+'propstat'&&stack[3]===prefix+'prop'){
     if(local==='getetag'){
      if(etag)throw fail()
      etag=text.replace(/&quot;/g,'"').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&')
     }else if(local==='getcontentlength'){
      if(size>=0||!/^\d{1,12}$/.test(text))throw fail()
      size=Number(text)
     }
    }else if(stack.length<3)throw fail()
   }
   if(open<0)break
   const close=xml.indexOf('>',open+1)
   if(close<0||close-open>8192)throw fail()
   const token=xml.slice(open+1,close).trim()
   start=close+1
   if(!roots&&/^(\?xml\s[^<>]*\?)$/.test(token))continue
   if(token.startsWith('/')){
    if(stack.pop()!==token.slice(1))throw fail()
    if(stats&&stack.length===2&&local==='propstat'){
     if(ok){
      if(row.tag&&etag||row.size>=0&&size>=0)throw fail()
      if(etag)row.tag=etag
      if(size>=0)row.size=size
      if(collection)row.collection=true
     }
     etag='';size=-1;ok=false;collection=false
    }else if(stack.length===1){
     if(!href||items.length>=limit)throw fail()
     items.push(href)
     if(stats){stats.push(row);row=result()}
     href=''
    }
    continue
   }
   const tag=/^([\w.-]+(?::[\w.-]+)?)(?=\s|\/?$)/.exec(token)?.[1]
   if(!tag||stack.length>=32||token.includes('<'))throw fail()
   const name=tag.split(':').at(-1)
   if(!stack.length&&(name!=='multistatus'||++roots!==1))throw fail()
   if(stack.length===1&&name!=='response')throw fail()
   if(stats){
    if(!stack.length){
     prefix=tag.slice(0,-'multistatus'.length)
     if(!davNamespace(token.slice(tag.length),prefix))throw fail()
    }else if(tag!==prefix+name||!/^\s*\/?$/.test(token.slice(tag.length))||
     ['href','status','getetag','getcontentlength'].includes(local||''))throw fail()
    if(name==='collection'&&stack.length===5&&stack[2]===prefix+'propstat'&&
       stack[3]===prefix+'prop'&&stack[4]===prefix+'resourcetype')collection=true
   }
   if(!token.endsWith('/'))stack.push(tag)
   else if(stack.length<2)throw fail()
  }
  if(stack.length||roots!==1||!items.length||items.length>=limit)throw fail()
  return items
 }
 /** Resolve only direct children of this exact directory. Never use an
  * href, including an absolute one, as a request target.
  * @param {string} raw @param {URL} root @param {Transport['error']} error */
 function child(raw,root,error){
  const directory=decodeURIComponent(root.pathname)
  try{
   if(/[\\?#\u0000-\u001f]/.test(raw)||/(^|\/)(?:\.|%2e){1,2}(?:\/|$)|%2f|%5c/i.test(raw))throw error('HISTORY_UNAVAILABLE')
   const url=new URL(raw,root),path=decodeURIComponent(url.pathname)
   if(url.origin!==root.origin||url.username||url.password||path!==directory.slice(0,-1)&&!path.startsWith(directory))throw error('HISTORY_UNAVAILABLE')
   const name=path.slice(directory.length)
   if(name.replace(/\/$/,'').includes('/'))throw error('HISTORY_UNAVAILABLE')
   return name
  }catch{throw error('HISTORY_UNAVAILABLE')}
 }
 /** Some servers signal an existing collection with 409. A missing parent
  * or a file with the same name can do that too. Confirm just this URL
  * with a bounded Depth: 0 read before proceeding to any child write.
  * @param {Options['wire']} wire @param {Transport['error']} error
  * @param {''|'history/'} name */
 async function ensureCollection(wire,error,name){
  const created=await wire.request(name,{method:'MKCOL',accept:[405,409]})
  if(created.status!==409)return
  const conflict=()=>error(name?'HISTORY_DIRECTORY':'DIRECTORY',409)
  const {status,bytes}=await wire.request(name,{method:'PROPFIND',depth:0,body:find,
   limit:65536,accept:[404,405,409,501]})
  if(status!==207)throw conflict()
  /** @type {Validator[]} */
  const records=[]
  try{
   const items=listing(new TextDecoder('utf-8',{fatal:true}).decode(bytes),error,records)
   if(items.length===1&&records[0]?.collection&&child(items[0],new URL(name,wire.root),error)==='')return
  }catch{
   // Never use an unverified multistatus as proof that the directory exists.
  }
  throw conflict()
 }
 /** A root listing is an optimization only. A server without complete
  * bounded listings can always fall back to serial, hashed GETs. Never
  * swallow a rate limit, cancellation or transport failure.
  * @param {Options['wire']} wire @param {Transport['error']} error */
 async function validators(wire,error){
  /** @type {Map<string,Validator>} */
  const found=new Map()
  try{
   const {status,bytes}=await wire.request('',{method:'PROPFIND',body:stat,limit:4*1024*1024,accept:[403,404,405,501]})
   if(status!==207)return found
   const root=new URL(wire.root),xml=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
   /** @type {Validator[]} */
   const stats=[]
   const items=listing(xml,error,stats)
   for(const [i,raw] of items.entries()){
    const name=child(raw,root,error)
    if(found.has(name))throw error('HISTORY_UNAVAILABLE')
    found.set(name,stats[i])
   }
   if(!found.has(''))found.clear()
  }catch(e){
   if(!(e instanceof TypeError||e instanceof Error&&'code' in e&&(e.code==='HISTORY_UNAVAILABLE'||e.code==='LIMIT')))throw e
   found.clear()
  }
  return found
 }
 /** No DAV href is ever used for a request. Strip only the declared
  * directory, and regenerate names from an exact ASCII grammar.
  * @param {string[]} items @param {URL} root @param {Options} options
  * @param {(name:string)=>Promise<string>} token */
 async function graph(items,root,{error,parse,wire},token){
  const fail=()=>error('HISTORY_UNAVAILABLE')
  /** @type {Entry[]} */
  const entries=[]
  let self=false
  for(const raw of items){
   const name=child(raw,root,error)
   if(!name){
    if(self)throw fail()
    self=true
    continue
   }
   if(!/^commit-/i.test(name))continue
   if(!/^commit-[0-9a-f]{64}-[0-9a-z]{1,11}\.[0-9a-z]{1,6}\.[0-9a-z]{1,3}(?:-[0-9a-f]{24}){0,5}\.json$/.test(name))throw fail()
   const [,revision,info,...parents]=name.slice(0,-5).split('-')
   const [updatedAt,bytes,count]=info.split('.').map(s=>parseInt(s,36))
   const {etag,...version}=parse({version:1,revision,updatedAt,bytes,count,previous:null},null)
   if(new Set(parents).size!==parents.length)throw error('INTEGRITY')
   entries.push({name:folder+name,version,parents})
  }
  if(!self)throw fail()
  /** @type {Map<string,Entry>} */
  const nodes=new Map()
  // The first 96 bits of the filename digest identify one graph node.
  // Hashes never replace full SHA-256 verification of the manifest bytes.
  for(let start=0;start<entries.length;start+=32){
   wire.active()
   const batch=entries.slice(start,start+32)
   const ids=await Promise.all(batch.map(entry=>token(entry.name)))
   for(const [i,id] of ids.entries()){
    if(nodes.has(id))throw error('INTEGRITY')
    nodes.set(id,batch[i])
   }
  }
  const tips=new Set(nodes.keys()),checked=new Set(),path=new Set()
  /** @param {string} id */
  function visit(id){
   if(checked.has(id))return
   const entry=nodes.get(id)
   if(!entry||path.has(id))throw error('INTEGRITY')
   path.add(id)
   for(const parent of entry.parents){
    tips.delete(parent)
    visit(parent)
   }
   path.delete(id)
   checked.add(id)
  }
  for(const id of nodes.keys())visit(id)
  if(tips.size>5)throw error('HISTORY_FULL')
  return {tips:[...tips].sort(),nodes}
 }
 /** @param {Options} options */
 function connect(options){
  const {wire,error,sha}=options
  const {request}=wire,root=new URL(folder,wire.root)
  const decoder=new TextDecoder('utf-8',{fatal:true}),encoder=new TextEncoder()
  /** @type {Map<string,string>} */
  const tokens=new Map(),locations=new Map()
  let available=false
  /** @param {string} name */
  async function token(name){
   const known=tokens.get(name)
   if(known)return known
   const key=(await sha(encoder.encode(name))).slice(0,24)
   if(tokens.size>=750)tokens.clear()
   tokens.set(name,key)
   return key
  }
  /** @param {string} revision */
  function location(revision){
   const path=locations.get(revision)
   if(!path)throw error('MISSING')
   return path
  }
  /** @returns {Promise<Head|null>} */
  async function inspect(){
   available=false
   const response=await request(folder,{method:'PROPFIND',body:find,limit:4*1024*1024,accept:[404,405,501]})
   available=response.status===207
   locations.clear()
   if(response.status===404)return null
   if(!available)throw error('HISTORY_UNAVAILABLE',response.status)
   let xml
   try{xml=decoder.decode(response.bytes)}catch{throw error('INVALID')}
   const items=listing(xml,error),{tips,nodes}=await graph(items,root,options,token)
   if(!tips.length){
    if(items.length>capacity)throw error('HISTORY_FULL')
    return null
   }
   for(const {version,name} of nodes.values())locations.set(version.revision,name)
   const active=tips.map(id=>{
    const {version,parents,name}=/** @type {Entry} */(nodes.get(id))
    const previous=parents.map(k=>nodes.get(k)?.version.revision).find(r=>r!==version.revision)??null
    locations.set(version.revision,name)
    return {id,version:{...version,previous}}
   })
   // The ordering only determines display order and which previous version
   // to offer. The user must explicitly resolve every divergent tip.
   active.sort((a,b)=>b.version.updatedAt-a.version.updatedAt||(a.id<b.id?-1:a.id>b.id?1:0))
   const unique=new Map()
   for(const {version} of active)if(!unique.has(version.revision))unique.set(version.revision,version)
   const branches=[...unique.values()],etag='history:'+active.map(x=>x.id).join('.')
   return {...branches[0],history:true,entries:items.length-1,etag,
    ...(branches.length>1?{branches}:{})}
  }
  async function initialize(){
   await ensureCollection(wire,error,'')
   await ensureCollection(wire,error,folder)
   const current=await inspect()
   if(!available)throw error('HISTORY_UNAVAILABLE')
   return current
  }
  /** @param {Head|null} current */
  async function writable(current){
   if((current?.entries||0)>=capacity)throw error('HISTORY_FULL')
   if(!available&&await initialize())throw error('CONFLICT')
  }
  // Only an explicit connection test writes this fixed, non-sensitive
  // marker. Never probe by changing an existing commit or user file.
  async function probe(){
   const name='history-check.txt',marker='Tablay history write test v1\n'
   const {status,bytes}=await request(name,{accept:[404],limit:256})
   if(status!==404&&new TextDecoder().decode(bytes)!==marker)throw error('UNSAFE')
   await request(name,{method:'PUT',body:new Blob([marker],{type:'text/plain'})})
  }
  /** @param {Head|null} current @param {Version} version @param {Blob} manifest */
  async function publish(current,version,manifest){
   const parents=current?.etag?.slice('history:'.length).split('.')||[]
   const info=[version.updatedAt,version.bytes,version.count].map(n=>n.toString(36)).join('.')
   const name=folder+['commit',version.revision,info,...parents].join('-')+'.json'
   // Identical names imply identical bytes and identical ancestry. A race
   // appends a sibling, which both devices will see on the next inspection.
   await request(name,{method:'PUT',body:manifest})
  }
  return {inspect,initialize,writable,probe,publish,location}
 }
 return Object.freeze({connect,validators,ensureCollection})
})()
if(typeof module!=='undefined')module.exports=WebDavHistory
