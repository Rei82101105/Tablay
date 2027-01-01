// Never enumerate the browser's bookmarks, caches, project directories or
// private vault. Only explicitly imported libraries and referenced assets
// belong to this transfer. A remote name is never a local filename.
function createDavResources({Core,books,tiles,backup,media}){
 const invalid=()=>Error('云端书签库记录不完整，已停止导入。')
 const tooLarge=()=>Error('单份素材最多 100 MB，全部素材最多 512 MB。请先减小文件。')
 const bookId=async text=>'book-'+(await ConfigEnvelope.measure('book',text)).hash
 async function describe(document){
  document.davBooks=[]
  for(const header of await books.originals()){
   const {id,name,skipped,time,layouts,globalSearch}=header
   if(!/^book-[a-f0-9]{64}$/.test(id))throw Error('此书签库来自旧版，请用原文件重新导入后再同步。')
   document.davBooks.push({id,name,skipped,time,layouts:[...layouts],globalSearch:!!globalSearch})
  }
  document.davBooks.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)
  if(document.paperBackup.kind!=='preset')delete document.wall
 }
 async function collect(document,source){
  const files=new Map()
  let total=0
  function add(key,file){
   if(!file?.size)throw Error('未找到本机保存的磁贴或壁纸素材，已停止上传。')
   total+=file.size
   if(file.size>100*1024*1024||total>512*1024*1024)throw tooLarge()
   files.set(key,file)
  }
  for(const {id} of document.davBooks){
   const {nodes}=await books.open(id)
   const text=JSON.stringify(nodes)
   // Equal link and folder counts do not prove the immutable tree still
   // matches its id. Never publish a revision that another device rejects.
   if(await bookId(text)!==id)throw Error('本机书签库内容与原件不一致，已停止上传。请检查原文件。')
   add('book:'+id,new Blob([text],{type:'application/json'}))
  }
  for(const id of tiles.records(document.desktopData))add('tile:'+id,await tiles.read(id))
  const paper=document.paperBackup
  if(paper.kind==='local'){
   const item=await backup.currentFile(source)
   if(!paper.digest||item?.daily||item?.project)throw Error('未能读取本地壁纸，已停止上传。')
   add('paper:active',item?.blob)
   // The index may have reused a local digest during a poll. Verify the
   // exact Blob handed to the transport before publishing that index.
   if(await backup.fingerprint(item.blob)!==paper.digest)
    throw Error('本地壁纸内容与记录不一致，已停止上传。请重新同步。')
  }
  await tiles.validateTypes(document.desktopData,files)
  return files
 }
 async function decodeBook(header,body,existing,local){
  const {id,name,skipped,time,layouts,globalSearch}=header
  if(!body||body.type!=='application/json'||body.size>100*1024*1024||
     typeof name!=='string'||!name.trim()||name.length>256||
     !Number.isSafeInteger(skipped)||skipped<0||!Number.isSafeInteger(time)||time<0||
     !Array.isArray(layouts)||!layouts.every(TablayBase.idOK)||
     typeof globalSearch!=='boolean')throw invalid()
  // A matching catalog id alone proves nothing about the downloaded body.
  // Reuse only the exact Blob already verified by collect and the transport.
  if(existing&&body===local)return
  const text=await body.text()
  if(await bookId(text)!==id)throw invalid()
  if(existing)return
  const nodes=JSON.parse(text),index=Core.indexBook(nodes)
  if(!index.links||JSON.stringify(nodes)!==text)throw invalid()
  for(const {node} of index.rows){
   const fields=node.children?['title','children']:['title','url','description']
   if(!Object.keys(node).every(key=>fields.includes(key)))throw invalid()
  }
  const {links,folders,repeats,depth}=index
  return {info:{id,name,skipped,time,layouts,globalSearch,links,folders,repeats,depth},nodes}
 }
 // The local preview uses local copies of unchanged families. Check the
 // actual cloud references before a merge can carry those families forward.
 async function verifyRetained(doc,files,localFiles,changed){
  if(!changed.has('libraries'))for(const header of doc.davBooks){
   const key='book:'+header?.id
   await decodeBook(header,files.get(key),true,localFiles.get(key))
  }
  if(!changed.has('workspace'))await tiles.validateTypes(doc.desktopData,files)
  if(!changed.has('wallpaper')&&doc.paperBackup.kind==='local'){
   const blob=files.get('paper:active')
   if(!blob?.size||!doc.paperBackup.digest||
      blob!==localFiles.get('paper:active')&&await backup.fingerprint(blob)!==doc.paperBackup.digest)
    throw Error('云端壁纸文件不完整，已停止同步。')
  }
 }
 async function prepare(doc,files,localFiles){
  const missing=[],ids=new Set(),existing=new Set((await books.originals({requireTree:true})).map(b=>b.id))
  for(const header of doc.davBooks){
   const id=header?.id
   if(typeof id!=='string'||!/^book-[a-f0-9]{64}$/.test(id)||ids.has(id)||!files.has('book:'+id))throw invalid()
   ids.add(id)
   const key='book:'+id
   const entry=await decodeBook(header,files.get(key),existing.has(id),localFiles.get(key))
   if(entry)missing.push(entry)
  }
  const tileIds=await tiles.validateTypes(doc.desktopData,files)
  const paper=backup.paperDescription(doc)
  if(!paper)throw Error('云端壁纸设置无效。')
  let wall
  if(paper.kind==='local'){
   const blob=files.get('paper:active')
   if(!blob?.size||!paper.digest||await backup.fingerprint(blob)!==paper.digest)
    throw Error('云端壁纸文件不完整，已停止导入。')
   const header=String.fromCharCode(...new Uint8Array(await blob.slice(0,32).arrayBuffer()))
   const webm=header.startsWith('\x1a\x45\xdf\xa3'),mp4=header.slice(4,8)==='ftyp'&&!/avi[fs]/.test(header.slice(8))
   const video=webm||mp4
   wall={blob:video?blob.slice(0,blob.size,webm?'video/webm':'video/mp4'):await media.imageBlob(blob),
    label:'同步的壁纸',video}
  }
  async function restore(paper,data,plan,tx,options){
   const map=new Map()
   if(options.sites)for(const id of tiles.records(tx.next.desktopData)){
    if(!tx.current())return
    if(!tileIds.has(id))throw Error('磁贴素材引用有误。')
    // The transport reuses a local Blob only after verifying all chunks.
    // Matching bytes under a different ID still require a local alias.
    const blob=files.get('tile:'+id)
    if(blob&&localFiles.get('tile:'+id)===blob)continue
    const stage=await tiles.stage(id,blob,tx.trackMedia)
    tx.effects.push(stage)
    map.set(id,stage.id)
   }
   if(options.sites)tiles.records(tx.next.desktopData,map)
   if(!options.wall)return
   if(!wall)return backup.restorePaper(paper,data,plan,tx)
   const current=await backup.currentFile(tx.source)
   if(!current?.project&&!current?.daily&&await backup.fingerprint(current?.blob)===paper.digest)
    return backup.restorePaper(paper,data,plan,tx)
   const effect=await media.stageRestore(wall,tx.current,tx.trackMedia)
   tx.effects.push(effect)
   delete tx.next.bg;delete tx.next.wallPaused
   tx.next.wall=effect.id
   if(paper.paused===true)tx.next.wallPaused=true
  }
  async function append(tx,restore){
   const effect=await books.appendOriginals(missing,restore)
   if(effect)tx.effects.push(effect)
   return effect
  }
  return {restore,append,paper,count:missing.length,tiles:tileIds.size,wall:!!wall}
 }
 return {describe,collect,prepare,verifyRetained}
}
if(typeof module!=='undefined')module.exports=createDavResources
