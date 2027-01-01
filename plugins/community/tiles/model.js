// Model restoration is independent of the DOM and persistence. Only model
// is serialized. The item index, folder coordinates and helpers stay local
// to this source, never on the read-only bookmark tree.
const defaultShade=80
// A flat group list keeps old readers, media backup and source sync compatible.
// Only additional pages need a group marker. Orphans fall back to page one.
function readTilePages(raw){
 if(!Array.isArray(raw)||raw[0]?.id!=='home')return
 const pages=[],ids=new Set()
 for(const page of raw){
  const id=page?.id
  if(typeof id!=='string'||!/^(?:home|p-[a-z0-9-]{1,48})$/.test(id)||ids.has(id))continue
  const name=typeof page.name==='string'?page.name.trim().slice(0,48):''
  ids.add(id)
  const entry={id,name:name||'第 '+(pages.length+1)+' 页'}
  if(id!=='home'&&Number.isInteger(page.lanes)&&page.lanes>0&&page.lanes<=128)entry.lanes=page.lanes
  pages.push(entry)
  if(pages.length===64)break
 }
 return pages.length?pages:undefined
}
function readData(raw){
 let saved
 try{saved=JSON.parse(raw)}catch{}
 const groupList=Array.isArray(saved?.groups)?saved.groups:null
 const number=(key,min,max,fallback)=>{
  const n=saved?.[key]
  return Number.isInteger(n)&&n>=min&&n<=max?n:fallback
 }
 const dissolved=Array.isArray(saved?.dissolved)?saved.dissolved.filter(id=>typeof id==='string'):[]
 const imported=Array.isArray(saved?.imported)?saved.imported.filter(id=>typeof id==='string'):[]
 const names=saved?.names&&typeof saved.names==='object'&&!Array.isArray(saved.names)?saved.names:undefined
 return {tilePages:readTilePages(saved?.tilePages),art:TileArt.parse(saved?.art),names,searchEngine:typeof saved?.searchEngine==='string'?saved.searchEngine:'',timeCard:saved?.timeCard==='off'?'off':cardStyle('timeCard',saved?.timeCard),searchCard:saved?.searchCard==='off'?'off':cardStyle('searchCard',saved?.searchCard),dissolved,imported,folders:Array.isArray(saved?.folders)?saved.folders:[],lanes:number('lanes',0,128,0),listColumns:number('listColumns',0,10,0),left:saved?.left===true,
  shade:number('shade',0,100,defaultShade),auto:saved?.auto!==false,
  starter:saved?.starter===true||undefined,
  bookCorners:['square','large','soft'].includes(saved?.bookCorners)?saved.bookCorners:'round',
  tileFrame:saved?.tileFrame==='panel'?'panel':'full',
  tileBackground:['solid','wallpaper'].includes(saved?.tileBackground)?saved.tileBackground:'auto',
  // Retired finishes use the default while retaining the saved layout.
  glass:saved?.glass==='clear'?'clear':'classic',
  sitePreset:!groupList&&(saved?.sitePreset==='mixed'||Object.hasOwn(bulkSizes,saved?.sitePreset))?saved.sitePreset:undefined,
  mixedPins:saved?.mixedPins&&typeof saved.mixedPins==='object'&&!Array.isArray(saved.mixedPins)?saved.mixedPins:undefined,
  bookNotes:saved?.bookNotes&&typeof saved.bookNotes==='object'&&!Array.isArray(saved.bookNotes)?saved.bookNotes:undefined,
  size:number('size',48,150,100),scale:number('scale',70,160,100),
  // Older saves wrote labels:false even when the user never touched the setting.
  labels:saved?.labelAlign===undefined||saved?.labels!==false,
  labelAlign:saved?.labelAlign==='center'?'center':'left',columns:saved?.columns===3?3:4,groups:groupList}
}

// A shared back is decorative. It can only display the current wallpaper
// or the same local media references as image tiles, never a new website.
const liveEffects={cube:'立方体',flip:'翻转',fade:'淡入淡出',blinds:'百叶窗',left:'向左',right:'向右',up:'向上',down:'向下'}
const liveOrders={together:'整组同步',wave:'波浪',sequence:'依次'}
function normalizeLiveGroup(value,normalizePicture){
 const source=value?.source
 if(source!=='wallpaper'&&source!=='media')return
 const choice=(choices,key,fallback)=>typeof key==='string'&&Object.hasOwn(choices,key)?key:fallback
 const seconds=(n,defaultValue)=>Number.isInteger(n)&&n>=3&&n<=1800?n:defaultValue
 const live={source,effect:choice(liveEffects,value.effect,'cube'),order:choice(liveOrders,value.order,'wave'),
  idle:seconds(value.idle,30),hold:seconds(value.hold,10),loop:value.loop===true}
 if(source==='media'){
  const media=normalizePicture?.(value.media)
  if(!media)return
  const {href,play,...back}=media
  live.media=back
 }
 return live
}

function validCaptions(items,record){
 return new Map(Object.entries(record||{}).filter(([uid,name])=>
  items.has(uid)&&typeof name==='string'&&name.trim()&&name.length<=256))
}

// History owns the entire serialized revision. Keep a live board only if
// replacing valid captions or one group title recreates that revision
// exactly, including hidden pins, widget options and the folder tree.
function historyLabels(model,items,raw){
 if(!raw)return null
 let target
 try{target=JSON.parse(raw)}catch{return null}
 const record=target?.names
 if(record&&(typeof record!=='object'||Array.isArray(record)))return null
 if(JSON.stringify(model.names)!==JSON.stringify(record)){
  const captions=validCaptions(items,record)
  const names=captions.size?Object.fromEntries(captions):undefined
  return JSON.stringify({...model,names})===raw?{captions}:null
 }
 if(!Array.isArray(target?.groups)||target.groups.length!==model.groups.length)return null
 const i=model.groups.findIndex((group,i)=>group.name!==target.groups[i]?.name)
 if(i<0)return null
 const name=target.groups[i]?.name
 if(typeof name!=='string'||name.length>256)return null
 const groups=model.groups.slice(),group=groups[i]
 groups[i]={...group,name}
 return JSON.stringify({...model,groups})===raw?{group,name}:null
}

function restoreTileModel({tree,data,imported=[],fromFile=false,starterTitle,normalizePicture}){
 const items=new Map()
 function index(item){
  items.set(item.uid,item)
  item.items?.forEach(index)
 }
 tree.forEach(page=>page.items.forEach(index))
 const model=readData(data)
 // Only auto-pin newly imported IDs. A user who deliberately unpinned an
 // older bookmark must not get it back on every reload or browser edit.
 const previous=new Set(model.imported),incoming=new Set(imported.filter(id=>!previous.has(id)))
 const linked=new Set(imported)
 const folderCells=restoreFolders(model.folders,items,linked,previous,incoming)
 // Local captions follow the item through moves, folder merges and splits.
 // A blank override goes back to following the original site's live title.
 const names=validCaptions(items,model.names)
 model.names=names.size?Object.fromEntries(names):undefined
 const tileName=item=>names.get(item.uid)||item.name
 const groups=restoreGroups({model,tree,items,linked,incoming,fromFile,starterTitle,normalizePicture})
 // Nested folders are read-only bookmarks. Only flatten their tile previews and contents.
 const dissolved=new Set(model.dissolved)
 // Freeze the initial pins before another desktop can reorder its shortcuts.
 const folders=pinnedFolders(groups)
 const changed=model.groups===null?groups.length>0:
  JSON.stringify(model.groups)!==JSON.stringify(groups)||JSON.stringify(model.folders)!==JSON.stringify(folders)||
  incoming.size>0||previous.size!==linked.size
 model.imported=imported
 model.groups=groups
 model.folders=folders
 return {model,changed,items,linked,names,tileName,folderCells,dissolved,
  children,containsSite,folderEntries,pinnedFolders,extractChild,planFolderGroups}

 function folderRef(item){
  if(!item.items)return item.uid
  const ref={uid:item.uid,name:item.name,items:item.items.map(folderRef)}
  const cells=folderCells.get(item.uid)
  if(cells?.size)ref.cells=[...cells.values()]
  return ref
 }
 function pinnedFolders(list){
  return list.flatMap(g=>g.pins.map(p=>items.get(p.uid)).filter(item=>item?.items).map(folderRef))
 }
 function folderEntries(folder){
  const cells=folderCells.get(folder.uid),entries=[]
  // A site already visible in the parent keeps its own position and size.
  // A dissolved subfolder contributes only the remaining sites, once each.
  const direct=dissolved.size?new Set(folder.items.map(item=>item.uid)):null
  function add(item,size='m'){
   const cell=cells?.get(item.uid)
   const entry={uid:item.uid,size:cell?cell.size||'m':size}
   entries.push({item,entry:cell?restoreCell(entry,cell):entry})
  }
  for(const child of folder.items){
   if(!child.items||!dissolved.has(child.uid)){add(child);continue}
   for(const {item,entry} of folderEntries(child)){
    if(direct.has(item.uid))continue
    direct.add(item.uid)
    add(item,entry.size)
   }
  }
  return entries
 }
 function children(folder){
  if(!dissolved.size||!folder.items.some(item=>item.items&&dissolved.has(item.uid)))return folder.items
  return folderEntries(folder).map(({item})=>item)
 }
 function containsSite(target,uid){
  return target.items?children(target).some(item=>item.uid===uid):target.uid===uid
 }
 function extractChild(uid,path){
  const prior=[]
  // Follow the opened folders. A dissolved level is part of its visible
  // parent, while an unopened sibling can have its own pin for the same site.
  function take(parent,level){
   let changed=false
   const kept=[]
   for(const child of parent.items){
    if(level===path.length-1&&child.uid===uid){changed=true;continue}
    const next=child===path[level+1]
    if(!next&&!(child.items&&dissolved.has(child.uid))){kept.push(child);continue}
    const updated=take(child,next?level+1:level)
    if(updated!==child)changed=true
    if(updated)kept.push(updated)
   }
   if(!changed)return parent
   const updated={...parent,items:kept}
   const cells=folderCells.get(parent.uid)
   prior.push({parent,cells})
   if(parent.uid.startsWith('tile-folder-')&&!children(updated).length){
    items.delete(parent.uid)
    folderCells.delete(parent.uid)
    return null
   }
   items.set(parent.uid,updated)
   if(cells){
    const pins=folderEntries(updated).map(({entry})=>entry)
    folderCells.set(parent.uid,folderCoordinates(closeEmptyRows(tileLayout(pins,model.columns*2))))
   }
   return updated
  }
  const empty=!take(path[0],0)
  return {empty,undo(){
   for(const {parent,cells} of prior){
    items.set(parent.uid,parent)
    if(cells)folderCells.set(parent.uid,cells)
   }
  }}
 }

 // A preview only. Settings commits the conversion after confirming that
 // the same source and saved layout are still current.
 function planFolderGroups(){
  const pinned=new Map(),owners=new Map(),moved=new Set(),named=[],targets=new Map()
  for(const group of groups)for(const p of group.pins)if(p.uid){
   pinned.set(p.uid,p)
   owners.set(p.uid,group)
  }
  let total=0
  function target(folder){
   let group=targets.get(folder.uid)
   if(!group){
    group={name:folder.name,pins:[],...(linked.has(folder.uid)?{sourceFolder:folder.uid,sourceTitle:folder.name}:{})}
    targets.set(folder.uid,group)
    named.push(group)
   }
   return group
  }
  function visit(folder,parent){
   // A nested folder can be visible through its parent without a direct
   // pin. Keep its owner's page without inventing a sync source.
   if(parent&&!owners.has(folder.uid))owners.set(folder.uid,parent)
   const before=total
   for(const site of folder.items)if(!site.items){
    target(folder).pins.push({uid:site.uid,size:pinned.get(site.uid)?.size||folderCells.get(folder.uid)?.get(site.uid)?.size||'m'})
    moved.add(site.uid)
    total++
   }
   for(const child of folder.items)if(child.items)visit(child,owners.get(folder.uid))
   if(total>before)moved.add(folder.uid)
  }
  for(const page of tree)for(const item of page.items)if(item.items)visit(item)
  // On a repeat conversion an existing group can also contain websites
  // dragged into its former folder. Reuse the whole layout if the original
  // members are all there and none belong to a different conversion.
  const complete=new Set()
  for(const [folderId,dest] of targets){
   const owner=owners.get(dest.pins[0].uid)||owners.get(folderId)
   if(owner?.page)dest.page=owner.page
   if(!owner||owner.name!==dest.name||owner.sourceFolder!==dest.sourceFolder||
    !dest.pins.every(p=>owners.get(p.uid)===owner))continue
   const members=new Set(dest.pins.map(p=>p.uid))
   if(owner.pins.some(p=>p.card||items.get(p.uid)?.items||moved.has(p.uid)&&!members.has(p.uid)))continue
   complete.add(owner)
   total+=owner.pins.length-dest.pins.length
   Object.assign(dest,owner,{pins:owner.pins.slice()})
  }
  const kept=groups.filter(g=>!complete.has(g)).map(g=>({...g,pins:g.pins.filter(p=>!moved.has(p.uid))})).filter(g=>g.pins.length)
  // A site dragged into a tile folder may not belong to the original folder.
  // Keep it pinned when that folder is replaced, without editing the source.
  const covered=new Set(moved)
  function retain(item,dest){
   if(item.items){
    for(const child of item.items)retain(child,dest)
   }else if(!covered.has(item.uid)){
    covered.add(item.uid)
    if(dest){target(dest).pins.push(sitePin(item.uid));total++}
   }
  }
  for(const g of [...kept,...complete])for(const p of g.pins)if(p.uid)retain(items.get(p.uid))
  for(const uid of pinned.keys())if(moved.has(uid)&&items.get(uid)?.items)retain(items.get(uid),items.get(uid))
  return {groups:kept.concat(named),folders:pinnedFolders(kept),count:named.length,total}
 }
}

// Keep the one-time import sets outside the long-lived folder helpers.
function restoreFolders(folders,items,linked,previous,incoming){
 // Pinned folders remember their own membership and order. Resolve every leaf
 // against today's catalog so renames are live and deleted URLs cannot return.
 const seen=new Set(),folderCells=new Map()
 function restoreFolder(ref,depth){
  if(typeof ref==='string'){
   const site=items.get(ref)
   if(!site||site.items)return
   return site
  }
  if(depth>=12||!Array.isArray(ref?.items)||typeof ref.name!=='string'||typeof ref.uid!=='string'||
    seen.has(ref.uid)||items.has(ref.uid)&&!items.get(ref.uid).items)return
  seen.add(ref.uid)
  const live=items.get(ref.uid)
  // A shortcut can be pinned both beside and inside a subfolder. Folding
  // that group must not discard either copy on the next load.
  const direct=new Set()
  const children=ref.items.map(x=>restoreFolder(x,depth+1)).filter(item=>{
   if(!item||direct.has(item.uid))return false
   direct.add(item.uid)
   return true
  })
  // A removed bookmark folder can still hold pins added only in Tiles.
  // Keep it locally while any of those sites survives in the catalog.
  if(previous.has(ref.uid)&&!live&&!children.length)return
  if(live)for(const item of live.items)if(incoming.has(item.uid)&&!direct.has(item.uid))children.push(item)
  const folder={uid:ref.uid,name:linked.has(ref.uid)?live.name:ref.name.slice(0,256),items:children}
  if(Array.isArray(ref.cells)){
   const saved=new Map()
   for(const c of ref.cells)if(typeof c?.uid==='string'&&items.has(c.uid)){
    const cell=restoreCell({uid:c.uid},c)
    if(typeof c.size==='string'&&Object.hasOwn(siteSizes,c.size))cell.size=c.size
    if(cell.x!==undefined)saved.set(cell.uid,cell)
   }
   if(saved.size)folderCells.set(folder.uid,saved)
  }
  items.set(ref.uid,folder)
  return folder
 }
 // A website pinned again from All sites can belong to a second independent
 // tile folder. Deduplicate within each folder tree, never across both.
 for(const folder of folders){
  seen.clear()
  restoreFolder(folder,1)
 }
 return folderCells
}

const readingGroup=g=>Array.isArray(g?.pins)&&g.pins.some(p=>p?.uid&&p.size==='full')&&
 g.pins.every(p=>p?.card||p?.size==='full')
function restoreGroups({model,tree,items,linked,incoming,fromFile,starterTitle,normalizePicture}){
 const groups=[]
 // A sync must not silently turn a folded reading group into a mixed one.
 // An explicit layout or a user's own choice of pin size still wins.
 const inheritRows=incoming.size>0&&!!model.groups?.length
 const wholeBoard=inheritRows&&model.groups.every(readingGroup)
 // Only keep local layout references. A group never moves or edits the source items.
 const fixed=new Set(),placed=new Set()
 const rootItems=tree.flatMap(page=>page.items)
 const initialImport=linked.size&&rootItems.some(item=>linked.has(item.uid))
 if(model.groups){
  for(const g of model.groups){
   if(!Array.isArray(g?.pins))continue
   const pins=[]
   for(const p of g.pins){
    if(p?.card==='imageCard'){
     const picture=normalizePicture?.(p)
     if(picture)pins.push(restoreCell(picture,p))
     continue
    }
    if(typeof p?.card==='string'&&Object.hasOwn(widgets,p.card)){
     if(model[p.card]==='off')continue
     pins.push(restoreWidget(model,p))
     placed.add(p.card)
     continue
    }
    if(!items.has(p?.uid)||fixed.has(p.uid))continue
    fixed.add(p.uid)
    pins.push(restoreCell({uid:p.uid,size:typeof p.size==='string'&&Object.hasOwn(siteSizes,p.size)?p.size:'m'},p))
   }
   const origin=items.get(g.sourceFolder)
   const receivedSize=inheritRows&&readingGroup(g)?'full':'m'
   if(origin?.items)for(const item of origin.items)if((g.firstLevel||!item.items)&&incoming.has(item.uid)&&!fixed.has(item.uid)){
    pins.push(sitePin(item.uid,receivedSize))
    fixed.add(item.uid)
   }
   if(pins.length){
    const group={name:typeof g.name==='string'?g.name.slice(0,256):'',pins}
    if(g.loose===true)group.loose=true
    if(origin?.items){
     group.sourceFolder=origin.uid
     if(group.name===g.sourceTitle)group.name=origin.name
     group.sourceTitle=origin.name
     if(g.firstLevel===true)group.firstLevel=true
    }
    if(Number.isInteger(g.lane)&&g.lane>=0)group.lane=g.lane
    if(g.bookCollapsed===true)group.bookCollapsed=true
    if(g.live){
     const live=normalizeLiveGroup(g.live,normalizePicture)
     if(live)group.live=live
    }
    if(g.page&&g.page!=='home'&&model.tilePages?.some(p=>p.id===g.page))group.page=g.page
    groups.push(group)
   }
  }
  if(incoming.size){
   const present=new Set(groups.map(g=>g.sourceFolder))
   const loose=groups.filter(g=>g.loose)
   const last=loose.at(-1)
   const receivedSize=inheritRows&&readingGroup(last)?'full':'m'
   const fresh=[]
   for(const item of importedRoots(rootItems,fromFile)){
    if(fixed.has(item.uid)||present.has(item.uid))continue
    if(!incoming.has(item.uid)&&!item.items?.every(child=>incoming.has(child.uid)))continue
    if(!item.items&&last&&last.pins.filter(p=>!p.card).length<model.columns*4)last.pins.push(sitePin(item.uid,receivedSize))
    else fresh.push(item)
   }
   let num=loose.length
   for(const group of importGroups(fresh,model.columns,false)){
    if(wholeBoard)for(const p of group.pins)p.size='full'
    if(group.loose&&++num>1)group.name='未分类 '+num
    groups.push(group)
   }
  }
 }else if(initialImport){
  groups.push(...importGroups(rootItems,model.columns,fromFile))
 }else{
  for(const page of tree){
   const max=model.columns*3
   const step=Math.max(1,Math.ceil(page.items.length/Math.max(1,Math.ceil(page.items.length/max))))
   for(let start=0;start<page.items.length;start+=step){
    const batch=page.items.slice(start,start+step)
    // Keep a run of folders separate from the following links on a long
    // page. The starter page then fills three lanes and research a fourth.
    const boundary=start&&batch.findIndex(item=>!item.items)
    const parts=boundary>=2&&batch.length-boundary>=2?[batch.slice(0,boundary),batch.slice(boundary)]:[batch]
    for(const part of parts)groups.push({name:(!start&&page.name)||starterTitle?.(part)||'',pins:part.map(item=>sitePin(item.uid))})
   }
  }
 }
 if(!model.groups){
  // Consume the sample hint once. Imported and even similarly sized custom
  // libraries retain the normal full-row default. An explicit preset wins.
  const sample=model.starter&&!model.sitePreset&&!fromFile&&!linked.size&&starterTitle&&tree.length===2&&
   groups.length===4&&groups.every((g,i)=>starterTitle(g.pins.map(p=>items.get(p.uid)),i))
  if(!sample)delete model.starter
  if(sample||model.sitePreset==='mixed')mixSites(groups,items,model.columns)
  else for(const g of groups)for(const p of g.pins)if(!p.card)p.size=model.sitePreset||'full'
  if(groups.length)delete model.sitePreset
 }
 // Cards are ordinary layout entries, never bookmarks. Only seed a missing
 // card once. An explicit unpin keeps it out of subsequent layout restores.
 for(const key of Object.keys(widgets).reverse()){
  if(widgets[key].seed&&model[key]!=='off'&&!placed.has(key))addCard(groups,model,key,model[key])
 }
 return groups
}
