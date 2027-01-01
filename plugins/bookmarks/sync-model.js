// Pure read-side reconciliation. The browser API belongs to the UI adapter,
// never to this module. A preview owns a clone and cannot mutate a live desk.
function attachBookmarkSources(host,base){
 const {check,idOK}=base
 const {uid,toolbar,identify,web,siteLibrary,setSiteSource,desktopFor,installed,validate}=host
 const pending='{"restore":true}'
 // A private move is different from a normal unpin. The source may still
 // contain the item, but its title and address must leave the public copy.
 // IDs are unique only inside their original profile and this library.
 const exclusionLimit=9999
 function readStamp(raw){
  if(raw===pending)return {restore:true,entries:[]}
  try{
   const stamp=JSON.parse(raw)
   const {excluded}=stamp
   if(excluded!==undefined)check(Array.isArray(excluded)&&excluded.length<=exclusionLimit&&
    excluded.every(pair=>Array.isArray(pair)&&pair.length===2&&pair.every(idOK)))
   if(stamp.restore===true&&stamp.profile===undefined&&Array.isArray(stamp.entries)&&!stamp.entries.length)
    return {restore:true,entries:[],excluded}
   check(idOK(stamp.profile)&&idOK(stamp.bar)&&idOK(stamp.page)&&Array.isArray(stamp.entries)&&stamp.entries.length<10000)
   const nodes=new Set([stamp.bar]),sites=new Set([stamp.page])
   for(const item of stamp.entries){
    check(idOK(item.id)&&idOK(item.uid)&&!nodes.has(item.id)&&!sites.has(item.uid))
    check(nodes.has(item.parent)&&typeof item.name==='string'&&item.name.length<=256&&(item.url===''||web(item.url)))
    nodes.add(item.id)
    sites.add(item.uid)
   }
   return {profile:stamp.profile,bar:stamp.bar,page:stamp.page,excluded,
    entries:stamp.entries.map(({id,uid,name,url,parent})=>({id,uid,name,url,parent})),
    ...(stamp.restore===true?{restore:true}:{})}
  }catch{throw Error('副本的来源记录不完整，已保留现有网站。')}
 }
 function excludeBookmarkItems(source,moved){
  if(!['auto','manual'].includes(host.siteSource(source)))return
  let stamp
  try{stamp=readStamp(source.siteStamp)}
  catch{stamp=readStamp(pending)}
  const excluded=new Map(),parents=new Map(),entries=[]
  const exclude=(profile,id)=>excluded.set(profile+':'+id,[profile,id])
  for(const [profile,id] of stamp.excluded||[])exclude(profile,id)
  // A child may have been arranged outside the moved folder. Keep it
  // attached to its nearest remaining source ancestor for future matching.
  for(const entry of stamp.entries){
   const parent=parents.get(entry.parent)||entry.parent
   if(moved.has(entry.uid)){
    exclude(stamp.profile,entry.id)
    parents.set(entry.id,parent)
   }else entries.push({...entry,parent})
  }
  // Older or not-yet-reconnected copies may only carry the identity on
  // the shortcut itself. Do not infer identity from a URL or display name.
  const remaining=new Set(entries.map(item=>item.id))
  for(const {bookmarkSource:owner,bookmarkId:id} of moved.values())
   if(idOK(owner)&&idOK(id)&&(owner!==stamp.profile||!remaining.has(id)))exclude(owner,id)
  if(!excluded.size)return
  const raw=JSON.stringify({...stamp,entries,excluded:[...excluded.values()]})
  if(excluded.size>exclusionLimit||raw.length>host.backupLimit)
   throw Error('已复制到隐私空间。书签来源记录已满，普通桌面上的原项目未移除。')
  source.siteStamp=raw
 }
 // A backup's IDs cannot authorize a destructive sync, even if its profile
 // string happens to match. Keep this rule across reloads and denied grants.
 function prepareBookmarkRestore(source){
  const next=structuredClone(source)
  for(const mode of ['auto','manual']){
   const lib=siteLibrary(next,mode)
   if(!lib)continue
   if(lib.siteStamp===pending)continue
   try{lib.siteStamp=JSON.stringify({...readStamp(lib.siteStamp),restore:true})}
   catch{lib.siteStamp=pending}
  }
  return next
 }
 // Reconnect without trusting node numbers from another profile. Build the
 // indices once, in source order, so late-arriving children can also reclaim
 // their existing slots without a quadratic scan or touching local shortcuts.
 function reconnect(lib,stamp,incoming,old,sameSource,full){
  const root=lib.pages.find(p=>p.uid===stamp.page)||lib.pages[0]
  const byId=new Map(stamp.entries.map(x=>[x.id,x]))
  const bySite=new Map(stamp.entries.map(x=>[x.uid,x]))
  const parentOf=x=>byId.get(x.parent)?.uid||root.uid
  const key=(parent,url,name)=>parent+':'+(url?new URL(url).href:'folder:'+name)
  const available=new Map(),exact=new Map(),localUrls=new Set(),present=new Set(),rebound=new Map()
  const folders=new Map(),localLinks=new Map(),remoteLinks=new Map(),claimed=new Set(),arranged=new Map()
  const unique=(map,k,v)=>map.set(k,map.has(k)?null:v)
  let kept=0
  function add(parent,x,name=x.name,prev,live=true){
   const entry={uid:x.uid,parent,prev,name:x.name,live}
   if(live)kept++
   if(x.url)unique(localLinks,new URL(x.url).href,entry)
   const k=key(parent,x.url,name)
   const local=sameSource&&prev&&incoming.get(prev.id)
   // Reserve exact matches before considering repeated URLs in a folder.
   if(local&&k===key(parent,local.url,local.name)){
    exact.set(local.id,entry)
    return
   }
   if(!x.url)folders.set(x.uid,entry)
   if(!available.has(k))available.set(k,[])
   available.get(k).push(entry)
   return entry
  }
  function index(parent,refs){
   present.add(parent.uid)
   for(const item of parent.items){
    if(item.items)index(item,refs)
    if(refs)continue
    present.add(item.uid)
    if(item.url&&!item.bookmarkId)localUrls.add(key(parent.uid,item.url))
    if(!item.bookmarkId||!item.items&&!item.url)continue
    const prev=bySite.get(item.uid)
    // During a normal incremental update, consider only leftovers of a
    // previous migration. Active entries still use the normal ID-based diff.
    if(!full&&prev)continue
    if(prev&&prev.id===item.bookmarkId&&stamp.profile===item.bookmarkSource&&!!prev.url===!!item.url){
     const original=parentOf(prev)
     const entry=add(original,item,item.items?prev.name:item.name,prev)
     // Both sides may have independently moved this link to the same folder.
     if(entry&&item.url&&original!==parent.uid)
      unique(arranged,JSON.stringify([key(parent.uid,item.url),prev.name]),entry)
    }else add(parent.uid,item,item.bookmarkFolder||item.name)
   }
  }
  lib.pages.forEach(page=>index(page,false))
  if(full){
   lib.otherDesktop?.pages.forEach(page=>index(page,true))
   // Deliberately unpinned links should not reappear after an import.
   for(const x of stamp.entries)if(!present.has(x.uid))add(parentOf(x),x,x.name,x,false)
  }
  if(!full&&!kept)return
  for(const candidates of available.values())candidates.reverse()
  for(const x of incoming.values())if(x.url)unique(remoteLinks,x.url,x)
  // A folder can be renamed while accounts are switched. Use the unique
  // URLs of direct children only when they identify one folder on both sides.
  const hints=new Map(),reverse=new Map()
  function hint(map,k,v){map.set(k,map.has(k)&&map.get(k)!==v?null:v)}
  for(const [url,record] of remoteLinks){
   const entry=localLinks.get(url)
   if(!record||!entry?.live||!folders.has(entry.parent)||!incoming.has(record.parent))continue
   hint(hints,record.parent,entry.parent)
   hint(reverse,entry.parent,record.parent)
  }
  function take(queue){
   while(queue?.length){
    const entry=queue.pop()
    if(!claimed.has(entry.uid))return entry
   }
  }
  function bind(record,match){
   claimed.add(match.uid)
   if(match.live)kept--
   record.uid=match.uid
   rebound.set(match.uid,record)
   // Refresh the browser's title only if the user hasn't customized it.
   const before=match.live&&match.prev
   old.set(record.id,before&&before.name===match.name?{...record,name:before.name}:record)
  }
  // The tree is in parent-first order. Within a sibling group, reserve
  // folders identified by unique children before consuming names in order.
  const siblings=new Map(),links=new Map()
  function group(map,k,record){
   if(!map.has(k))map.set(k,[])
   map.get(k).push(record)
  }
  for(const record of incoming.values())if(!old.has(record.id))group(siblings,record.parent,record)
  for(const [id,children] of siblings){
   const parent=incoming.get(id)?.uid||root.uid
   const unmatched=[]
   for(const record of children){
    const k=key(parent,record.url,record.name)
    if(record.url){group(links,k,record);continue}
    const folder=folders.get(hints.get(record.id))
    const hinted=folder?.parent===parent&&reverse.get(folder.uid)===record.id?folder:null
    const exactFolder=exact.get(record.id)
    if(exactFolder)bind(record,exactFolder)
    else if(hinted&&(hinted.prev?.name??hinted.name)===record.name)bind(record,hinted)
    else unmatched.push({record,k,hinted})
   }
   for(const {record,k,hinted} of unmatched){
    const match=take(available.get(k))||hinted
    if(match&&!claimed.has(match.uid))bind(record,match)
   }
  }
  for(const [k,records] of links){
   const queue=available.get(k)
   // Reserve original titles before URL order, including deliberate unpins.
   const titles=queue&&(queue.length>1||records.length>1||arranged.size)?new Map():null
   if(titles)for(const entry of queue)group(titles,entry.prev?.name??entry.name,entry)
   for(const record of records){
    const match=exact.get(record.id)||take(titles?.get(record.name))
    if(match)bind(record,match)
   }
  }
  if(arranged.size)for(const [k,records] of links)for(const record of records){
   if(old.has(record.id))continue
   const moved=arranged.get(JSON.stringify([k,record.name]))
   if(moved&&!claimed.has(moved.uid))bind(record,moved)
  }
  for(const [k,records] of links){
   const seen=full&&records.length>1?new Set():null
   if(seen)for(const record of records)if(old.has(record.id))seen.add(record.name)
   for(const record of records){
    if(old.has(record.id))continue
    let match=take(available.get(k))
    if(!match&&remoteLinks.get(record.url)===record&&!localUrls.has(k)){
     const entry=localLinks.get(record.url)
     if(entry?.live&&!claimed.has(entry.uid))match=entry
    }
    if(match)bind(record,match)
    // Never take over a local shortcut. Collapse only identical new copies.
    else if(full&&(localUrls.has(k)||seen?.has(record.name)))old.set(record.id,record)
    seen?.add(record.name)
   }
  }
  if(full||rebound.size)return {rebound,kept}
 }
 function syncToolbar(source,tree,catalog,profile,mode,targets){
  check(installed(source,'bookmarks')&&idOK(profile)&&['auto','manual'].includes(mode))
  check(Array.isArray(targets)&&targets.length&&targets.every(key=>installed(source,desktopFor(key)?.id)))
  const bar=toolbar(tree)
  if(!Array.isArray(bar?.children)||!idOK(bar.id))throw Error('没有读到完整的收藏夹栏，已保留现有网站。')
  const s=structuredClone(source)
  let lib=siteLibrary(s,mode)
  const existing=!!lib
  if(!lib){
   const page={uid:uid(),name:'收藏夹栏',items:[]}
   lib=(s.siteLibraries??={})[mode]={layout:'tablet',initialized:true,page:0,pages:[page]}
  }
  // Older builds already imported the desktop but left a foreign stamp in
  // place. Recover it on any check, including background and manual checks.
  let stamp
  if(existing){
   try{stamp=readStamp(lib.siteStamp)}
   catch{stamp=readStamp(pending)}
  }
  const sameSource=stamp?.profile===profile&&stamp.bar===bar.id
  const excluded=new Set(stamp?.excluded?.filter(([owner])=>owner===profile).map(([,id])=>id))
  let rebind=!!stamp&&(!sameSource||stamp.restore===true)
  const old=new Map(!rebind&&stamp?stamp.entries.map(record=>[record.id,record]):[])
  const incoming=new Map(),seen=new Set([bar.id])
  let skipped=0
  function visit(raw,parent,depth){
   if(!raw||!idOK(raw.id)||seen.has(raw.id)||depth>=12||seen.size>=10000)
    throw Error('书签树不完整、层级过深或数量超限，未更新副本。')
   seen.add(raw.id)
   if(raw.type==='separator'){skipped++;return}
   const folder=Array.isArray(raw.children)
   if(!folder&&!web(raw.url)){
    if(typeof raw.url!=='string')throw Error('书签缺少网址，未更新副本。')
    skipped++
    return
   }
   if(excluded.has(raw.id)){
    if(folder)for(const child of raw.children)visit(child,parent,depth+1)
    return
   }
   const url=folder?'':new URL(raw.url).href
   const name=(raw.title?.trim()||(folder?'未命名文件夹':new URL(url).hostname)).slice(0,256)
   const before=old.get(raw.id)
   const record={id:raw.id,uid:before&&!!before.url===!!url?before.uid:uid(),name,url,parent}
   incoming.set(raw.id,record)
   if(folder)for(const child of raw.children)visit(child,raw.id,depth+1)
  }
  for(const node of bar.children)visit(node,bar.id,1)
  // Browser account switches can keep the toolbar root while renumbering
  // the children. A set of known URLs attached to different node numbers
  // signals a migration, not multiple unrelated edits or removals.
  if(old.size&&incoming.size){
   // Only a displaced link can be reassigned. Adding more copies of a
   // URL that stayed on its original node is an ordinary incremental edit.
   const displaced=new Map()
   for(const {id,url} of stamp.entries)if(url&&incoming.get(id)?.url!==url)
    displaced.set(url,(displaced.get(url)||0)+1)
   let stable=0,reassigned=0
   for(const record of incoming.values()){
    if(!record.url)continue
    if(old.get(record.id)?.url===record.url)stable++
    else if(displaced.get(record.url)){
     reassigned++
     displaced.set(record.url,displaced.get(record.url)-1)
    }
   }
   if(reassigned&&(!stable||reassigned>=2&&reassigned>stable)){
    old.clear()
    // A recycled number may have inherited the UID of a different link.
    // Only the content match below may assign an existing desktop UID.
    for(const record of incoming.values())record.uid=uid()
    rebind=true
   }
  }
  const waiting=rebind&&!incoming.size
  const linked=stamp&&!waiting&&(rebind||[...incoming.keys()].some(id=>!old.has(id)))?
   reconnect(lib,stamp,incoming,old,sameSource,rebind):null
  const rebound=linked?.rebound
  const added=[],removed=new Set(),updates=new Map()
  for(const record of incoming.values()){
   const before=old.get(record.id)
   if(!before||before.uid!==record.uid){
    added.push(record)
   }else if(before.name!==record.name||before.url!==record.url){
    updates.set(record.uid,record)
   }
  }
  for(const record of old.values())if(incoming.get(record.id)?.uid!==record.uid){
   removed.add(record.uid)
  }
  function setUrl(item,url){
   item.url=url
   const target=identify(url)
   if(target)item.id=target
   else delete item.id
  }
  // Update both folder hierarchies by stable site ID. Reordering, hiding,
  // renaming locally or unpinning never changes the source bookmark.
  function reconcile(desk,refs){
   const parents=new Map(),slots=new Map()
   function walk(parent){
    parents.set(parent.uid,parent)
    parent.items=parent.items.filter(item=>{
     if(item.items)walk(item)
     const match=rebound?.get(item.uid)
     if(match&&(!refs||item.items)){
      item.bookmarkId=match.id
      item.bookmarkSource=profile
     }
     if(removed.has(item.uid)){
      if(!item.items?.length)return false
      // Keep local additions and moved children when their source folder goes.
      delete item.bookmarkId
      delete item.bookmarkSource
      delete item.bookmarkFolder
      return true
     }
     const record=updates.get(item.uid)
     if(record&&(!refs||item.items)){
      const before=old.get(record.id)
      if(before.name!==record.name)item.name=record.name
      if(record.url&&before.url!==record.url)setUrl(item,record.url)
     }
     return true
    })
   }
   desk.pages.forEach(walk)
   const root=desk.pages.find(p=>p.uid===stamp?.page)||desk.pages[0]
   for(const record of added){
    const parent=parents.get(incoming.get(record.parent)?.uid)||root
    if(!slots.has(parent))slots.set(parent,{used:new Set(parent.items.map(x=>x.slot)),next:0})
    const cursor=slots.get(parent)
    while(cursor.used.has(cursor.next))cursor.next++
    const item={uid:record.uid,slot:cursor.next++}
    if(!refs||!record.url)Object.assign(item,{bookmarkId:record.id,bookmarkSource:profile,name:record.name})
    if(!record.url){
     item.items=[]
     parents.set(item.uid,item)
    }else if(!refs)setUrl(item,record.url)
    parent.items.push(item)
   }
   return root.uid
  }
  const page=reconcile(lib,false)
  if(lib.otherDesktop)reconcile(lib.otherDesktop,true)
  if(!waiting)lib.siteStamp=JSON.stringify({profile,bar:bar.id,page,excluded:stamp?.excluded,entries:[...incoming.values()]})
  for(const layout of targets)if(host.siteSource(s,layout)!==mode)setSiteSource(s,layout,mode)
  try{validate(s,catalog)}catch{throw Error('更新会超过桌面容量或层级限制，已保留原有布局。')}
  // Destructive changes go first. Build the full review only when a user
  // requests it, not on every background check and backup restore.
  function preview(){
   const list=[]
   for(const item of old.values())if(removed.has(item.uid))
    list.push({kind:'removed',name:item.name,url:item.url})
   for(const item of updates.values()){
    const before=old.get(item.id)
    list.push({kind:'updated',name:item.name,url:item.url,before:before.name,previousUrl:before.url})
   }
   for(const item of added)list.push({kind:'added',name:item.name,url:item.url})
   return list
  }
  const counts={added:added.length,updated:updates.size,removed:removed.size}
  return {state:s,counts,get preview(){return preview()},skipped,restored:!!rebound,waiting,kept:linked?.kept||0,
   matched:rebound?.size||0,total:incoming.size,metadataChanged:lib.siteStamp!==siteLibrary(source,mode)?.siteStamp}
 }
 const bookmarkProfile=value=>idOK(value)?value:uid()
 Object.assign(host,{syncToolbar,prepareBookmarkRestore,bookmarkProfile,excludeBookmarkItems})
}
if(typeof module!=='undefined')module.exports=attachBookmarkSources
else attachBookmarkSources(Core,TablayBase)
