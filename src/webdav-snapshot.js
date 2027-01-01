// @ts-check
// The desktop protocol layers named binary attachments onto the same strict
// record index used for file backups. Only the index is in the DAV manifest.
// A baseline has two sides. Import may legitimately map an ID to a different
// local resource, or keep a browser-specific permission disabled.
/** @typedef {import('../kernel/config-records.js').ConfigIndex} DavIndex */
/** @typedef {{data:{format:string,version:number,index:DavIndex},assets:Map<string,Blob>}} DavSnapshot */
/** @typedef {{revision:string,local:DavIndex,remote:DavIndex}} DavBasis */
/** @param {ReturnType<typeof import('./config-index.js')>} index */
function createDavSnapshot(index){
 const format='tablay.config',version=1
 /** @param {Record<string,unknown>} document @param {Map<string,Blob>} files */
 async function pack(document,files){
  const {tilePictures,...data}=document
  const snapshot=await index.snapshot(data)
  const assets=new Map(files)
  for(const [key,text] of snapshot.parts){
   assets.set('record:'+key,new Blob([text],{type:'application/json'}))
  }
  return {data:{format,version,index:snapshot.index},assets}
 }
 /** @param {DavSnapshot} snapshot */
 async function unpack({data,assets}){
  if(data?.format!==format||data.version!==version)throw Error('不支持这个云端配置版本，请先更新 Tablay。')
  const value=await index.assemble(data.index,async key=>{
   const record=assets.get('record:'+key)
   if(!record||record.size>8_000_000)throw Error('云端缺少配置分区或分区过大。')
   return record.text()
  })
  if(value.schemaVersion!==1||!Array.isArray(value.pages)||!Array.isArray(value.davBooks)||
     value.tilePictures!==undefined||!value.paperBackup)throw Error('云端的桌面配置不完整。')
  return value
 }
 /** @param {DavIndex} left @param {DavIndex} right */
 function same(left,right){
  const {changed,deleted}=index.diff(left,right)
  return !changed.length&&!deleted.length
 }
 /** @param {string} revision @param {DavSnapshot} local @param {DavSnapshot} remote @returns {DavBasis} */
 function basis(revision,local,remote){
  return {revision,local:local.data.index,remote:remote.data.index}
 }
 /** A download can commit before the upload. Keep unsent families dirty.
  * @param {string} revision @param {DavSnapshot} local @param {DavSnapshot} remote
  * @param {DavBasis} prior @param {Set<string>} [pending] */
 function checkpoint(revision,local,remote,prior,pending){
  const next=basis(revision,local,remote)
  if(!pending?.size)return next
  next.local=combineIndex(prior.local,next.local,pending)
  // Old and new sections may exceed the index budget together. Leave the
  // previous baseline intact if this intermediate one cannot be read.
  try{index.diff(prior.local,next.local)}catch{return}
  return next
 }
 /** @param {string} key */
 const group=key=>/^layouts?\.|^pictures$/.test(key)?'workspace':key
 /** @param {DavIndex} before @param {DavIndex} after */
 function changes(before,after){
  const {changed,deleted}=index.diff(before,after)
  return new Set([...changed,...deleted].map(group))
 }
 /** Keep each family of settings intact. In particular a tile is never
  * separated from its website tree or media. Don't publish local adaptations
  * as edits when the original remote records are still available.
  * @param {DavBasis} base @param {DavSnapshot} local @param {DavSnapshot} remote */
 function resolve(base,local,remote){
  const left=local.data.index,right=remote.data.index
  const ours=changes(base.local,left),theirs=changes(base.remote,right)
  const difference=changes(left,right)
  // Two edits converged independently. Mark the new revision as seen
  // without re-applying the identical family or prompting for grants.
  for(const key of [...theirs])if(!difference.has(key)){
   ours.delete(key)
   theirs.delete(key)
  }
  const conflicts=[...ours].filter(key=>theirs.has(key))
  if(conflicts.length)return {conflicts,ours,theirs}
  return {conflicts,ours,theirs,merged:combine(local,remote,ours)}
 }
 /** @param {DavIndex} left @param {DavIndex} right @param {Set<string>} ours */
 function combineIndex(left,right,ours){
  const records=[...left.records.filter(r=>ours.has(group(r.key))),
   ...right.records.filter(r=>!ours.has(group(r.key)))].sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0)
  return {version:left.version,records}
 }
 /** @param {DavSnapshot} local @param {DavSnapshot} remote @param {Set<string>} ours @returns {DavSnapshot} */
 function combine(local,remote,ours){
  const index=combineIndex(local.data.index,remote.data.index,ours)
  const assets=new Map()
  for(const [i,side] of [local,remote].entries()){
   for(const [name,blob] of side.assets){
    const family=name.startsWith('record:')?group(name.slice(7)):
     name==='paper:active'?'wallpaper':name.startsWith('book:')?'libraries':'workspace'
    if(ours.has(family)===(i===0))assets.set(name,blob)
   }
  }
  return {data:{format,version,index},assets}
 }
 return {pack,unpack,basis,checkpoint,same,changes,resolve,combine}
}
if(typeof module!=='undefined')module.exports=createDavSnapshot
