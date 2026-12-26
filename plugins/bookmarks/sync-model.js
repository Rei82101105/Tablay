// Pure read-side reconciliation. The browser API belongs to the UI adapter,
// never to this module. A preview owns a clone and cannot mutate a live desk.
function attachBookmarkSources(host,base){
 const {check,idOK}=base
 const {uid,toolbar,identify,web,siteLibrary,setSiteSource,desktopFor,installed,validate}=host
 function readStamp(raw){
  try{
   const stamp=JSON.parse(raw)
   check(idOK(stamp.profile)&&idOK(stamp.bar)&&idOK(stamp.page)&&Array.isArray(stamp.entries)&&stamp.entries.length<10000)
   const nodes=new Set([stamp.bar]),sites=new Set([stamp.page])
   for(const item of stamp.entries){
    check(idOK(item.id)&&idOK(item.uid)&&!nodes.has(item.id)&&!sites.has(item.uid))
    check(nodes.has(item.parent)&&typeof item.name==='string'&&item.name.length<=256&&(item.url===''||web(item.url)))
    nodes.add(item.id)
    sites.add(item.uid)
   }
   return stamp
  }catch{throw Error('副本的来源记录不完整，已保留现有网站。')}
 }
 function syncToolbar(source,tree,catalog,profile,mode,targets){
  check(installed(source,'bookmarks')&&idOK(profile)&&['auto','manual'].includes(mode))
  check(Array.isArray(targets)&&targets.length&&targets.every(key=>installed(source,desktopFor(key)?.id)))
  const bar=toolbar(tree)
  if(!Array.isArray(bar?.children)||!idOK(bar.id))throw Error('没有读到完整的收藏夹栏，已保留现有网站。')
  const s=structuredClone(source)
  let lib=siteLibrary(s,mode)
  if(!lib){
   const page={uid:uid(),name:'收藏夹栏',items:[]}
   lib=(s.siteLibraries??={})[mode]={layout:'tablet',initialized:true,page:0,pages:[page]}
  }
  // Browser node IDs are local to a profile. A backup from another machine
  // cannot authorize overwriting its contents with an unrelated toolbar.
  const stamp=lib.siteStamp===undefined?null:readStamp(lib.siteStamp)
  if(stamp&&(stamp.profile!==profile||stamp.bar!==bar.id))
   throw Error('收藏夹栏来源已改变。已保留原副本，请先确认当前浏览器配置。')
  const old=new Map(stamp?.entries?.map(record=>[record.id,record])||[])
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
   const url=folder?'':new URL(raw.url).href
   const name=(raw.title?.trim()||(folder?'未命名文件夹':new URL(url).hostname)).slice(0,256)
   const before=old.get(raw.id)
   const record={id:raw.id,uid:before&&!!before.url===!!url?before.uid:uid(),name,url,parent}
   incoming.set(raw.id,record)
   if(folder)for(const child of raw.children)visit(child,raw.id,depth+1)
  }
  for(const node of bar.children)visit(node,bar.id,1)
  const counts={added:0,updated:0,removed:0},preview=[]
  function count(kind,item){
   counts[kind]++
   if(preview.length<8)preview.push({kind,name:item.name})
  }
  const added=[],removed=new Set(),updates=new Map()
  for(const record of incoming.values()){
   const before=old.get(record.id)
   if(!before||before.uid!==record.uid){
    count('added',record)
    added.push(record)
   }else if(before.name!==record.name||before.url!==record.url){
    count('updated',record)
    updates.set(record.uid,record)
   }
  }
  for(const record of old.values())if(incoming.get(record.id)?.uid!==record.uid){
   count('removed',record)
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
  lib.siteStamp=JSON.stringify({profile,bar:bar.id,page,entries:[...incoming.values()]})
  for(const layout of targets)if(host.siteSource(s,layout)!==mode)setSiteSource(s,layout,mode)
  try{validate(s,catalog)}catch{throw Error('更新会超过桌面容量或层级限制，已保留原有布局。')}
  return {state:s,counts,preview,skipped}
 }
 Object.assign(host,{syncToolbar})
}
if(typeof module!=='undefined')module.exports=attachBookmarkSources
else attachBookmarkSources(Core,TablayBase)
