// @ts-check
// Local schema 2 is an implementation detail. Only the immutable references and
// startup preferences go in the head. Adapters and downloaded JSON still see v1.
/** @typedef {Record<string,unknown>} ConfigDocument */
/** @typedef {{id:string,text:string,check:number}} ConfigBlock */
/** @typedef {{fields:string[],groups:string[],text:string}} BlockSchema */
/** @typedef {{raw:string,revision:string,settings:ConfigDocument,blocks:Map<string,ConfigBlock>,shape:BlockSchema}} ConfigRevision */
/** @typedef {{before:Record<string,string>|undefined,after:Record<string,string>}} LayoutChange */
/** @typedef {[string,string,number,number]} LocalReference */
const ConfigBlocks=(()=>{
 // A Full host provides its own schema. The independent kernel can preserve
 // an existing large document without knowing which modules produced it.
 const inline={fields:[],groups:[],text:''}
 /** @param {unknown} v @returns {v is string} */
 const safe=v=>typeof v==='string'&&/^[\w-]{1,100}$/.test(v)&&!Object.hasOwn(Object.prototype,v)
 /** @param {unknown} spec @returns {spec is BlockSchema} */
 function schema(spec){
  if(!object(spec)||!Array.isArray(spec.fields)||!Array.isArray(spec.groups)||
     typeof spec.text!=='string'||spec.text&&!spec.groups.includes(spec.text))return false
  const names=[...spec.fields,...spec.groups]
  return names.length<=64&&names.every(safe)&&new Set(names).size===names.length&&
   !names.some(k=>['schemaVersion','tablayStorage','kernelVersion','installTokens'].includes(k))
 }
 const maxBlocks=512
 const version=1
 // FNV-1a over UTF-16 units detects accidental damage, including a block
 // assigned to the wrong field. This is not authentication. Unchanged
 // records retain their check; dragging never hashes the site library.
 /** @param {string} name @param {string} text */
 function checksum(name,text){
  let h=2166136261
  for(let i=0;i<name.length;i++)h=Math.imul(h^name.charCodeAt(i),16777619)
  h=Math.imul(h,16777619)
  for(let i=0;i<text.length;i++)h=Math.imul(h^text.charCodeAt(i),16777619)
  return h>>>0
 }
 /** @param {unknown} value @returns {value is ConfigDocument} */
 const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value)
 /** @param {BlockSchema} shape @param {string} name */
 const isLayout=(shape,name)=>name.startsWith(shape.text+':')
 // Reserved page names cannot collide with real layout or library IDs.
 /** @param {string} key */
 const page=key=>/^#(?:0|[1-9][0-9]{0,2})$/.test(key)
 /** @param {BlockSchema} shape @param {string} name */
 function path(shape,name){
  if(shape.fields.includes(name))return [name]
  const [root,key,...extra]=name.split(':')
  if(!shape.groups.includes(root)||!(safe(key)||page(key))||extra.length)
   throw Error('无效的配置分区名称')
  return [root,key]
 }
 /** @param {string} token */
 const validToken=token=>typeof token==='string'&&/^[a-f0-9]{32}$/.test(token)
 // The per-record checks cannot detect a missing reference. Bind the
 // complete directory, including its parent and change list, separately.
 /** @param {ConfigDocument} index */
 const directoryCheck=index=>checksum('parts',JSON.stringify([
  index.revision,index.parent,index.shape,index.parts,index.changed,index.removed
 ]))
 const newer=()=>Object.assign(Error('请用更新版本的 Tablay 打开本机数据。'),{code:'NEWER_CONFIG'})
 /** @param {ConfigDocument} data @param {BlockSchema} [expected] */
 function parse(data,expected){
  const {tablayStorage,schemaVersion,...settings}=data
  if(schemaVersion!==2||!object(tablayStorage))return null
  if(tablayStorage.version!==version)throw newer()
  const {parts,revision,shape}=tablayStorage
  if(!schema(shape))throw Error('本机配置分区定义无效')
  if(expected&&(shape.text!==expected.text||shape.fields.some(k=>!expected.fields.includes(k))||
    shape.groups.some(k=>!expected.groups.includes(k))))throw newer()
  if(!Array.isArray(parts)||!parts.length||parts.length>maxBlocks||typeof revision!=='string'||
    !validToken(revision)||tablayStorage.check!==directoryCheck(tablayStorage))
   throw Error('本机配置索引损坏')
  const ids=new Set(),names=new Set()
  for(const field of shape.fields)if(Object.hasOwn(settings,field))throw Error('本机配置分区重复')
  for(const group of shape.groups){
   const value=settings[group]
   if(value!==undefined&&(!object(value)||Object.keys(value).length))throw Error('本机配置分区重复')
  }
  for(const row of parts){
   if(!Array.isArray(row)||row.length!==4)throw Error('本机配置引用损坏')
   const [name,id,length,check]=row
   if(typeof name!=='string'||typeof id!=='string'||!/^[a-f0-9]{32}-[0-9]{1,3}$/.test(id)||
      !Number.isSafeInteger(length)||length<0||check!==(check>>>0)||ids.has(id)||names.has(name))throw Error('本机配置引用损坏')
   const [root,key]=path(shape,name)
   if(key&&!object(settings[root]))throw Error('本机配置引用缺少分组')
   names.add(name)
   ids.add(id)
  }
  return {settings,shape,parts:/** @type {LocalReference[]} */(parts),revision}
 }
 /** Keep the v1 shape outside of the storage layer. No shared references
  * escape into the mutable application state. @param {ConfigRevision} source */
 function expand(source){
  const data=/** @type {ConfigDocument} */({...JSON.parse(source.raw),schemaVersion:1})
  delete data.tablayStorage
  for(const [name,block] of source.blocks){
   const [root,key]=path(source.shape,name)
   if(!key){data[root]=JSON.parse(block.text);continue}
   const group=/** @type {ConfigDocument} */(data[root])
   const raw=isLayout(source.shape,name)
   if(page(key)){
    const entries=JSON.parse(block.text)
    if(!object(entries)||!Object.keys(entries).length)throw Error('本机配置分页无效')
    for(const [id,part] of Object.entries(entries)){
     if(!safe(id)||Object.hasOwn(group,id)||raw&&typeof part!=='string')throw Error('本机配置分页无效')
     group[id]=part
    }
   }else{
    if(Object.hasOwn(group,key))throw Error('本机配置分区重复')
    group[key]=raw?block.text:JSON.parse(block.text)
   }
  }
  return data
 }
 /** Keep a small, bounded head even for a collection with thousands of
  * independent libraries. Page only the oversized group, in source order.
  * @param {Map<string,string>} texts @param {BlockSchema} shape
  * @param {string} field @param {ConfigDocument} value */
 function addGroup(texts,shape,field,value){
  const raw=field===shape.text
  const entries=Object.entries(value).filter(([,part])=>part!==undefined)
  const room=Math.floor((maxBlocks-shape.fields.length)/shape.groups.length)
  for(const [key,part] of entries){
   if(!safe(key))throw Error('无效的配置分区名称')
   if(raw&&typeof part!=='string')throw Error('桌面分区内容无效')
   if(entries.length<=room)texts.set(field+':'+key,raw&&typeof part==='string'?part:JSON.stringify(part))
  }
  if(entries.length<=room)return
  const size=Math.max(32,Math.ceil(entries.length/room))
  for(let i=0;i<entries.length;i+=size){
   texts.set(field+':#'+(i/size),JSON.stringify(Object.fromEntries(entries.slice(i,i+size))))
  }
 }
 /** @param {ConfigDocument} data @param {BlockSchema} [shape] */
 function split(data,shape=inline){
  if(!schema(shape))throw Error('本机配置分区定义无效')
  /** @type {ConfigDocument} */
  const settings=Object.create(null)
  /** @type {Map<string,string>} */
  const texts=new Map()
  for(const [field,value] of Object.entries(data)){
   if(value===undefined||field==='schemaVersion'||field==='tablayStorage')continue
   if(shape.fields.includes(field))texts.set(field,JSON.stringify(value))
   else if(shape.groups.includes(field)){
    if(!object(value))throw Error('本机配置分区无效')
    settings[field]={}
    addGroup(texts,shape,field,value)
   }else settings[field]=value
  }
  return {settings,texts,shape}
 }
 /** @param {ConfigRevision} current @param {LayoutChange} change */
 function edit(current,{before,after}){
  const {shape}=current
  if(!before||!after||!shape.text)return null
  /** @type {Map<string,string>} */
  const texts=new Map()
  /** @type {Map<string,string>} */
  const old=new Map()
  addGroup(old,shape,shape.text,before)
  for(const [name,block] of current.blocks){
   if(isLayout(shape,name)){
    if(block.text!==old.get(name))return null
    old.delete(name)
   }else texts.set(name,block.text)
  }
  if(old.size)return null
  addGroup(texts,shape,shape.text,after)
  // Removing the last block needs the ordinary inline publication path.
  if(!texts.size)return null
  return {settings:{...current.settings,[shape.text]:{}},texts,shape}
 }
 /** Reuse immutable blocks on exact byte equality; a new ID is allocated
  * only for a changed part. The change list contains no website text.
  * @param {{settings:ConfigDocument,texts:Map<string,string>,shape:BlockSchema}} input
  * @param {ConfigRevision|null} prior @param {()=>string} uid
  * @param {Map<string,ConfigBlock>} [prepared] Previously verified immutable import records. */
 function plan({settings,texts,shape},prior,uid,prepared){
  if(!texts.size||texts.size>maxBlocks)throw Error('配置分区数量异常')
  /** @type {Map<string,ConfigBlock>} */
  const blocks=new Map()
  /** @type {Map<string,string>} */
  const writes=new Map()
  /** @type {LocalReference[]} */
  const parts=[]
  const changed=[],removed=[]
  const revision=uid().replaceAll('-','')
  if(!validToken(revision)||prior?.revision===revision)throw Error('无效的本地版本号')
  for(const [name,text] of texts){
   const prev=prior?.blocks.get(name)
   let block
   if(prev&&prev.text===text)block=prev
   else{
    const found=prepared?.get(name)
    if(found&&found.text===text)block=found
    else{
     const id=revision+'-'+writes.size
     block={id,text,check:checksum(name,text)}
     writes.set(id,text)
    }
    changed.push(name)
   }
   blocks.set(name,block)
   parts.push([name,block.id,text.length,block.check])
  }
  if(prior){
   for(const name of prior.blocks.keys())if(!texts.has(name))removed.push(name)
   if(!changed.length&&!removed.length&&JSON.stringify(prior.settings)===JSON.stringify(settings))
    return {next:prior,writes}
  }
  const index={version,revision,shape,parent:prior?.revision??null,changed,removed,parts}
  const raw=JSON.stringify({schemaVersion:2,tablayStorage:{...index,check:directoryCheck(index)},...settings})
  // Strings belong to the immutable revision. Settings may refer to live
  // controls, so detach only this small object, never the original site tree.
  const detached=/** @type {ConfigDocument} */(JSON.parse(raw))
  delete detached.schemaVersion
  delete detached.tablayStorage
  return {next:{raw,revision,settings:detached,blocks,shape},writes}
 }
 return Object.freeze({parse,expand,split,edit,plan,checksum})
})()
if(typeof module!=='undefined')module.exports=ConfigBlocks
