// Mount and coordinate a single Tiles desktop. The host owns persistence
// and history. The model, viewport and gesture sessions belong to this mount.
const liveGroupIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="4.5" width="19" height="15" rx="2"/><path d="m10 9 5 3-5 3z"/></svg>'
const pictureSizes={m:'方形',w:'横幅',tall:'竖幅',l:'大方形',full:'通栏',panorama:'全景'}
function make(tag,cls,parent){
 const el=document.createElement(tag)
 el.className=cls
 parent.append(el)
 return el
}
function button(parent,name,run,cls=''){
 const b=make('button',cls,parent)
 b.title=name
 b.setAttribute('aria-label',name)
 b.onclick=run
 return b
}

render.selfManaged=true
render.responsive=true
if(typeof TilePictures!=='undefined')render.pictureBackup=TilePictures.backup
function render({root,tree,sites,imported=[],fromFile=false,drawIcon,open,editSite,openPicture,pictureKey,starterTitle,change,data,icon,signal,preferences,motion,clock,webSearch,closeMenu,current,workshopOptions,descriptions,watchStandby}){
 root.classList.add('tileHome')
 const {model,changed,items,linked,names,tileName,folderCells,dissolved,children,containsSite,
  folderEntries,pinnedFolders,extractChild,planFolderGroups}=restoreTileModel({
   data,tree,imported,fromFile,starterTitle,normalizePicture:openPicture&&TilePictures.normalize
  })
 const pages=tilePages(model,pictureKey),{groups}=pages
 const carriedMarks=new WeakMap()
 const previewCount=sites.length>windowThreshold?4:9
 root.classList.toggle('t-dense',previewCount===4)
 root.style.setProperty('--tile-label-align',model.labelAlign)
 root.dataset.bookCorners=model.bookCorners
 const autoNote=site=>{
  const value=model.bookNotes?.[site.url]
  return typeof value==='string'?value.slice(0,256).trim():''
 }
 function describeTiles(pins){
  return describe({access:descriptions,current,signal,sites:()=>pins.map(p=>items.get(p.uid)).filter(s=>s?.url),
   commit(next,notes){
    if(!change(next,'已更新书签简介'))return false
    model.bookNotes=notes
    directory.invalidate();side.invalidate()
    for(const b of board.querySelectorAll('.t-bookmark'))updateName(b)
    return true
   }})
 }
 // The catalog and its letter index share one full-viewport reading surface.
 // Only the pinned view fades the wallpaper treatment with the user's slider.
 const tone=make('style','',root)
 function previewShade(n,allSites=catalog.active){
  const wash=allSites?defaultShade:n
  root.dataset.tileBackground=model.tileBackground
  root.dataset.glass=allSites?'classic':model.glass
  root.classList.toggle('is-clear',wash<42)
  root.style.setProperty('--tile-soften',Math.min(2,wash/48)+'px')
  root.style.setProperty('--book-wash',wash+'%')
  tone.textContent=wash>=defaultShade?'':'body #shade{opacity:'+wash/defaultShade+'}'
 }
 if(changed)change(JSON.stringify(model))
 const settings=attachTileSettings(previewSetting,planFolderGroups,editFromSettings)
 settings.showPinned=()=>{if(catalog.active)exitCatalog()}
 let committed=JSON.stringify(groups),savedLanes=pages.lanes,editing=false,path=[],skip=false
 const rail=make('nav','t-rail cornerFeedback',root)
 rail.setAttribute('aria-label','磁贴桌面')
 const scroller=make('div','t-scroll',root)
 const board=make('div','t-board',scroller)
 const photos=openPicture&&pictureSurface({root,board,groups,signal,icon,openPicture,pictureKey,bindPin,
  edit:()=>editing,menu,current,columns:()=>model.columns*2,save,showBoard:()=>{
   root.classList.remove('expanded')
   expand.setAttribute('aria-expanded','false')
   if(catalog.active)show(false)
  }})
 function widgetChange(operation,p,style){
  const key=p.card
  const group=groups.find(g=>g.pins.includes(p))
  if(!group&&operation!=='add')return false
  const prev=model[key]
  if(operation==='add')addCard(groups,model,key,style)
  else if(operation==='remove')unpin(group,p)
  else p.style=style
  // Legacy settings describe the first instance. The actual appearance and
  // search engine travel with each individual pin, even across groups.
  if(widgets[key].seed)model[key]=pages.combine().flatMap(g=>g.pins).find(pin=>pin.card===key)?.style||'off'
  if(!save()){
   if(widgets[key].seed)model[key]=prev
   return false
  }
  if(operation==='add')scroller.scrollTop=0
  return true
 }
 // Groups have no UID. Only restore drafts to the same linked folder or
 // the same set of pins in the same order, never just a matching title.
 const groupKey=g=>JSON.stringify([g.name,g.sourceTitle,g.sourceFolder||g.pins.map(p=>p.uid||p.media||p.card)])
 const cards=desktopCards({board,groups,groupKey,clock,webSearch,icon,apply:widgetChange,signal,motion})
 const menus=createTileMenus({root,scroller,icon,signal})
 const {pop,action,dismiss,present,submenu,offerSizes}=menus
 const directory=createTileDirectory({sites,names,tileName,autoNote})
 const side=tileSideList({scroller,directory,buildRow,dismiss,signal})
 function frame(allSites){
  root.dataset.tileFrame=allSites?'full':model.tileFrame
  side.show(root.dataset.tileFrame==='panel')
 }
 const catalog=createTileCatalog({root,scroller,directory,motion,
  stopEntrance:()=>transitions.stopEntrance(),
  layoutFor(width){
   settings.width=width
   settings.updateLimit?.()
   return {columns:model.listColumns,left:model.left}
  },
  windowRows(headings,size,columns,measure){viewport.windowList(headings,size,columns,measure)}
 })
 const transitions=createTileMotion({root,scroller,board,catalog,motion,dismiss,signal})
 const expand=action(rail,'菜单','context',()=>{expand.setAttribute('aria-expanded',String(root.classList.toggle('expanded')))})
 expand.firstChild.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M2 5h20M2 12h20M2 19h20"/></svg>'
 const pageRail=tilePageRail({rail,root,menus,model,pages,signal,open:openPage,commit:editPages,current,icon,arrange:()=>setEditing(true)})
 const all=action(rail,'全部网站','context',()=>show(true))
 make('div','spacer',rail)
 const livePage=action(rail,'全局动态磁贴','grid',()=>{
  if(drag.current||catalog.active)return
  const sections=[...board.querySelectorAll('.t-section')]
  if(!sections.length)return
  root.classList.remove('expanded')
  expand.setAttribute('aria-expanded','false')
  editLive(sections[0],sections)
 })
 livePage.firstChild.innerHTML=liveGroupIcon
 livePage.setAttribute('aria-haspopup','dialog')
 const more=action(rail,'更多工具','grid',()=>{
  root.classList.add('expanded')
  expand.setAttribute('aria-expanded','true')
  rail.querySelector('.t-secondary:not([hidden])')?.focus({preventScroll:true})
 })
 more.className='t-more'
 more.firstChild.innerHTML='<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><circle cx="4" cy="10" r="1.4"/><circle cx="10" cy="10" r="1.4"/><circle cx="16" cy="10" r="1.4"/></svg>'
 function launchWorkshop(target){
  if(!workshopOptions||drag.current)return
  root.classList.remove('expanded')
  expand.setAttribute('aria-expanded','false')
  async function options(){
   const result=await workshopOptions()
   if(!target)return result
   // Entries share a domain rule, but the clicked bookmark should supply
   // its own caption and cached icon even when another alias comes first.
   const chosen=result.sites.find(site=>site.uid===target.uid)
   if(!chosen)return result
   const first={...chosen,name:tileName(target)}
   return {...result,sites:[first,...result.sites.filter(site=>site!==chosen)]}
  }
  studioFor({owner:root,workshopOptions:options,current,target:target?.url,commit(next,art){
   if(!change(next,true))return false
   const previous=model.art,changes=new Map()
   model.art=art
   function changed(item){
    const key=TileArt.host(item.url)
    if(!changes.has(key)){
     const before=TileArt.resolve(previous,key),after=TileArt.resolve(art,key)
     changes.set(key,JSON.stringify(before)!==JSON.stringify(after))
    }
    return changes.get(key)
   }
   // Keep focus, folders, cached marks and scroll positions intact.
   for(const b of root.querySelectorAll('.t-pin,.t-row')){
    const item=b.site
    if(!item)continue
    const redraw=item.items?children(item).slice(0,previewCount).some(s=>!s.items&&changed(s)):changed(item)
    if(!redraw)continue
    b.querySelector('.t-mark')?.remove()
    mark(b,b.site)
    b.prepend(b.lastElementChild)
    dress(b)
   }
   return true
  }})
 }
 if(workshopOptions)action(rail,'磁贴工坊','tileBrush',()=>launchWorkshop())
 function offerMedia(parent,group){
  const add=action(parent,'添加图片磁贴','paint',()=>photos.edit(group))
  add.title='添加图片、GIF、视频或轮播'
  add.setAttribute('aria-description',add.title)
  add.lastElementChild.textContent='添加图片或视频'
 }
 if(photos)offerMedia(rail)
 const market=action(rail,'小组件市场','grid',()=>{
  root.classList.remove('expanded')
  expand.setAttribute('aria-expanded','false')
  cards.market()
 })
 market.firstChild.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 17.5h7M17.5 14v7"/></svg>'
 // One command, one save and one undo, scoped to the current board.
 const batch=menus.attachBatch(rail,{
  enabled:()=>!drag.current&&!catalog.active,
  commands(){
   const plan=tileBatchPlan(groups)
   if(!plan.count)return
   return {...plan,describe:descriptions&&(()=>describeTiles(plan.pins)),
    apply(size,label){
     const layout={...model,groups}
     const changed=applySiteSize(layout,size)
     if(layout.mixedPins!==model.mixedPins)model.mixedPins={...model.mixedPins,...layout.mixedPins}
     if(changed)save(true,null,'已将 '+changed+' 个磁贴改为'+label)
    }}
  }
 })
 for(let tool=more.nextElementSibling;tool;tool=tool.nextElementSibling)tool.classList.add('t-secondary')
 // Direct manipulation is the default. Touch users can still opt into
 // tap-to-arrange from the page menu, with a way out on touch-only devices.
 const done=action(rail,'完成整理','check',()=>setEditing(false))
 done.hidden=true
 function setEditing(on){
  if(editing===on||drag.current)return
  editing=on
  root.classList.toggle('editing',on)
  done.hidden=!on
  if(catalog.active)show(false)
  else paint()
  if(!on&&document.activeElement===done)pageRail.focus()
 }
 action(rail,'设置','cornerSettings',preferences)
 let parked,refill,living
 function cancelRefill(){
  if(refill==null)return
  cancelIdleCallback(refill)
  refill=undefined
 }
 function updateRows(){
  cancelRefill()
  if(catalog.active)catalog.scroll()
  else windowPins()
 }
 scroller.addEventListener('scroll',()=>{
  if(parked){parked.scrolled=true;return}
  living?.interrupt()
  hideBookHint()
  menus.scroll()
  const field=root.querySelector('.t-pin-name')
  if(field&&field.openedAt!==scroller.scrollTop)field.blur()
  if(scroller.scrollTop)transitions.stopEntrance()
  updateRows()
 },{signal})
 window.addEventListener('blur',()=>{hideBookHint();dismiss()},{signal})
 let catalogOrigin
 // A site may appear both on the board and inside the open folder.
 const pinRef=el=>({site:el?.site?.uid,inFolder:!!el?.closest('.t-content')})
 function mountedPin({site,inFolder}){
  if(site)return [...board.querySelectorAll('.t-pin')].find(b=>
   b.site?.uid===site&&!!b.closest('.t-content')===inFolder)
 }
 function openPage(id,restoring=false){
  if(drag.current||signal.aborted||!pages.find(id))return
  const switched=id!==pages.id
  if(!catalog.active)pages.positions.set(pages.id,scroller.scrollTop)
  else if(catalogOrigin)pages.positions.set(pages.id,catalogOrigin.position.top)
  if(switched){
   path=[]
   pages.select(id)
   committed=JSON.stringify(groups)
   savedLanes=pages.lanes
  }
  show(false,restoring)
  scroller.scrollTop=pages.positions.get(id)||0
  if(scroller.scrollTop)windowPins()
  if(!restoring)pageRail.focus()
 }
 function editPages(operation){
  if(drag.current||signal.aborted)return false
  const next=pages.plan(operation)
  if(!next)return false
  const {pages:list,all}=next
  const folders=pinnedFolders(all)
  const label={add:'已新建页面',remove:'已删除空白页',rename:'已重命名页面',move:'已移动分组'}
  if(!change(JSON.stringify({...model,tilePages:list,groups:all,folders}),label[operation.kind]))return false
  model.tilePages=list
  model.folders=folders
  if(all!==model.groups)pages.replace(all)
  if(next.next===pages.id){
   pages.select(pages.id)
   committed=JSON.stringify(groups)
   pageRail.update(catalog.active)
   if(operation.group){path=[];paint()}
   pageRail.focus()
  }else openPage(next.next)
  return true
 }
 function show(on,restoring=false){
  if(on){living?.dispose();living=null}
  cancelRefill()
  hideBookHint()
  const switching=on!==catalog.active
  transitions.stopEntrance()
  if(drag.current)cancel()
  catalog.closeIndex()
  if(on&&switching){
   const focus=document.activeElement,owner=board.contains(focus)?focus:all
   // Keep the live control locally. Only its position crosses a remount.
   catalogOrigin={owner,position:{top:scroller.scrollTop,...pinRef(owner)}}
  }else if(!on)catalogOrigin=null
  root.classList.remove('expanded')
  expand.setAttribute('aria-expanded','false')
  frame(on)
  previewShade(model.shade,on)
  settings.catalog=on
  board.hidden=on
  livePage.hidden=on||!groups.length
  market.hidden=on
  if(on)batch.hidden=true
  pageRail.update(on)
  all.setAttribute('aria-pressed',String(on))
  scroller.scrollTop=0
  catalog.show(on,restoring)
  if(!on){
   paint()
   if(!parked)photos?.resume()
  }
  if(switching&&!restoring)transitions.enterView()
 }
 function exitCatalog(){
  const {owner,position}=catalogOrigin
  show(false)
  // The two views share a scroll container. Reopen the board at the pin
  // that invoked search, including a child recreated by paint().
  scroller.scrollTop=position.top
  windowPins()
  const target=owner?.isConnected?owner:mountedPin(position)||all
  target.focus({preventScroll:true})
 }
 function save(keepFolder=false,rollback,edit=true){
  if(!groups.length)pages.lanes=0
  const all=pages.combine(),folders=pinnedFolders(all)
  const saved=change(JSON.stringify({...model,groups:all,folders}),edit)
  if(!saved){
   rollback?.()
   groups.splice(0,groups.length,...JSON.parse(committed))
   pages.lanes=savedLanes
   pages.replace(pages.combine())
  }else{
   pages.replace(all)
   committed=JSON.stringify(groups)
   model.folders=folders
   savedLanes=pages.lanes
  }
  if(!keepFolder)path=[]
  dismiss()
  if(!catalog.active)paint(!saved)
  return saved
 }
 function dress(b){
  if(!b.classList.contains('t-pin'))return
  const mark=b.querySelector(':scope > .t-mark.t-art')
  b.classList.toggle('t-branded',!!mark&&!b.classList.contains('t-bookmark'))
  for(const key of ['--art-bg','--art-scale','--art-ink'])b.style.setProperty(key,mark?.style.getPropertyValue(key)||'')
 }
 function mark(parent,item){
  const el=make('span','t-mark',parent)
  el.setAttribute('aria-hidden','true')
  if(item.items){
   el.classList.add('is-folder')
   el.classList.toggle('t-four',previewCount===4)
   for(const child of children(item).slice(0,previewCount)){
    const cell=make('i','',el)
    if(child.items)cell.innerHTML=icon('folder')
    else if(!TileArt.mark(cell,child,model.art,true))siteMark(cell,child)
   }
   if(!el.children.length)el.innerHTML=icon('folder')
  }else if(!TileArt.mark(el,item,model.art,parent.classList.contains('t-row')))siteMark(el,item)
 }
 const hues=[211,184,245,343,26,158,274,201]
 function siteMark(el,item){
  drawIcon(el,item.uid,TileArt.fallback)
  if(!el.firstElementChild?.matches('.siteLetter,.pendingIcon'))return
  let tone=0
  for(const c of new URL(item.url).hostname.replace(/^www\./,''))tone=(tone*31+c.charCodeAt(0))|0
  el.style.setProperty('--t-hue',hues[(tone^(tone>>>8))&7])
 }
 function unpin(g,entry){
  const cells=tileLayout(g.pins,model.columns*2)
  cells.delete(entry)
  g.pins.splice(g.pins.indexOf(entry),1)
  if(!g.pins.length)groups.splice(groups.indexOf(g),1)
  else storeCells(g,closeEmptyRows(cells))
 }
 function promotedPins(item){
  const pinned=new Set(model.groups.flatMap(group=>group.pins.map(entry=>entry.uid)))
  return folderEntries(item).map(({entry})=>entry).filter(entry=>!pinned.has(entry.uid))
 }
 function dissolve(item,g,p){
  if(!p){
   // Preserve the open parent, including its scroll position.
   const next=[...model.dissolved,item.uid]
   if(!change(JSON.stringify({...model,dissolved:next}),true))return
   model.dissolved=next
   dissolved.add(item.uid)
   if(expanded)expanded.trigger.refreshPreview=true
   committed=JSON.stringify(groups)
   paint()
   return
  }
  const promoted=promotedPins(item)
  if(promoted.length){
   // Keep sizes and reading order while freeing the old folder coordinates.
   storeCells({pins:promoted},tileLayout(promoted,model.columns*2))
   g.pins.splice(g.pins.indexOf(p),1,...promoted.map(({uid,size})=>({uid,size})))
  }else unpin(g,p)
  save()
 }
 // Preserve the logical lanes even when the window temporarily folds them
 // into one column. Dropping a tile must never renumber unrelated columns.
 function rememberLanes(){
  // Materialize the same lanes used to paint the sample, before adding or
  // moving a group. A temporary drop-preview column isn't a saved lane.
  const lanes=pages.lanes||(compactStarter(board.childElementCount)?3:Math.min(128,Math.max(groups.length,board.childElementCount)))
  groups.forEach((g,i)=>{g.lane??=laneOf(g,i,lanes)})
  pages.lanes=lanes
 }
 function moveToGroup(source,entry,dest,cells,lane,next){
  if(source!==dest){
   if(!dest||source.pins.length===1)rememberLanes()
   const name=source.pins.length===1?source.name:''
   unpin(source,entry)
   if(!dest){
    dest={name,pins:[],lane}
    if(!source.pins.length&&source.live)dest.live=source.live
    const index=groups.indexOf(next)
    groups.splice(index<0?groups.length:index,0,dest)
   }
   dest.pins.push(entry)
  }
  storeCells(dest,cells)
  return save(expanded&&expanded.trigger.entry!==entry)?dest:null
 }
 function newFolder(name,items){
  return {uid:'tile-folder-'+(crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')),
   name:name||'文件夹',items}
 }
 // Never wrap a folder deeper than the saved tree can restore.
 function fitsFolder(item,depth=2){
  return !item.items||depth<12&&item.items.every(child=>fitsFolder(child,depth+1))
 }
 // Keep the old artwork available throughout a synchronous group change.
 function withIcons(owner,commit){
  return drawIcon.reuse?drawIcon.reuse([owner],commit):commit()
 }
 function groupToFolder(g){
  const pins=g.pins.filter(p=>!p.card)
  if(!pins.length)return
  const cells=closeEmptyRows(tileLayout(pins,model.columns*2))
  pins.sort((a,b)=>cells.get(a).y-cells.get(b).y||cells.get(a).x-cells.get(b).x)
  const folder=newFolder(g.name,pins.map(p=>items.get(p.uid)))
  const source=items.get(g.sourceFolder)
  if(source?.items&&!model.groups.some(group=>group.pins.some(p=>p.uid===source.uid))){
   folder.uid=source.uid
   folder.name=source.name
  }
  const oldCells=folderCells.get(folder.uid),oldName=names.get(folder.uid)
  items.set(folder.uid,folder)
  folderCells.set(folder.uid,folderCoordinates(cells))
  if(g.name&&g.name!==folder.name)names.set(folder.uid,g.name)
  else names.delete(folder.uid)
  model.names=names.size?Object.fromEntries(names):undefined
  // Widgets have no website to put in a folder. Keep them in place.
  const remaining=g.pins.filter(p=>p.card)
  remaining.splice(g.pins.findIndex(p=>!p.card),0,sitePin(folder.uid,readingGroup(g)?'full':'m'))
  groups[groups.indexOf(g)]={name:'',lane:g.lane,pins:remaining,...(g.live?{live:g.live}:{})}
  save(false,()=>{
   if(source?.uid===folder.uid)items.set(folder.uid,source)
   else items.delete(folder.uid)
   if(oldCells)folderCells.set(folder.uid,oldCells)
   else folderCells.delete(folder.uid)
   if(oldName)names.set(folder.uid,oldName)
   else names.delete(folder.uid)
   model.names=names.size?Object.fromEntries(names):undefined
  })
 }
 function offerGroup(button,item,g,p){
  const promoted=promotedPins(item)
  if(!promoted.length)return
  action(pop,'转为分组','grid',()=>{
   rememberLanes()
   const group={name:tileName(item),lane:g.lane,pins:promoted}
   if(linked.has(item.uid)){group.sourceFolder=item.uid;group.sourceTitle=item.name}
   storeCells(group,closeEmptyRows(tileLayout(promoted,model.columns*2)))
   const index=groups.indexOf(g)
   let removed
   if(p)unpin(g,p)
   else{
    removed=extractChild(item.uid,path)
    if(removed.empty)unpin(g,expanded.trigger.entry)
   }
   if(!g.pins.length&&g.live)group.live=g.live
   groups.splice(index+(g.pins.length?1:0),0,group)
   if(withIcons(button,()=>save(false,removed?.undo))){
    const el=[...board.querySelectorAll('.t-section')].find(el=>el.group===group)
    el?.querySelector('.t-header')?.scrollIntoView({block:'nearest'})
   }
  })
 }
 function joinFolder(d,target){
  const {g:source,p:entry}=d
  const site=items.get(entry.uid),other=items.get(target.uid)
  if(!site||site.items||!other||entry===target)return false
  const existing=!!other.items
  const members=existing?[...other.items]:[other]
  const added=!containsSite(other,site.uid)
  if(added)members.push(site)
  const folder=existing?{...other,items:members}:newFolder('',members)
  const removed=d.inner?extractChild(entry.uid,path):null
  if(!removed||removed.empty){
   if(source.pins.length===1)rememberLanes()
   unpin(source,removed?d.inner.trigger.entry:entry)
  }
  // Top-level coordinates belong to a different grid. Carry the sizes into
  // the folder, reserving any positions already arranged inside it.
  const previous=folderCells.get(folder.uid)
  if(added&&(entry.size!=='m'||!existing&&target.size!=='m')){
   const pins=folderEntries(folder).map(({entry:p})=>p)
   if(!existing)pins[0].size=target.size
   pins.at(-1).size=entry.size
   folderCells.set(folder.uid,folderCoordinates(closeEmptyRows(tileLayout(pins,model.columns*2))))
  }
  // Replace the target in its own cell. Neither bookmark tree is writable.
  items.set(folder.uid,folder)
  target.uid=folder.uid
  const saved=save(false,()=>{
   removed?.undo()
   if(previous)folderCells.set(folder.uid,previous)
   else folderCells.delete(folder.uid)
   if(existing)items.set(other.uid,other)
   else items.delete(folder.uid)
  })
  // Expand only after persistence has succeeded. The preview is already at
  // the destination and becomes the trigger for the inline folder.
  if(saved&&!signal.aborted){
   const trigger=[...board.querySelectorAll('.t-pin[aria-expanded]')].find(el=>el.entry===target)
   if(trigger){
    // A full preview has no slot for the incoming site.
    if(d.mark)drawIcon.share?.(d.mark)
    path=[folder]
    syncFolder(trigger)
   }
  }
  return saved
 }
 function splitGroup(g,p){
  const cell={x:0,y:0,...footprint(p.size,model.columns*2)}
  const lane=laneOf(g,groups.indexOf(g),pages.lanes||board.childElementCount)
  moveToGroup(g,p,null,new Map([[p,cell]]),lane)
 }
 function buildRow(block,{label,site}){
  const b=button(block,label,()=>open(site.uid),'t-row')
  b.title=(label===site.name?'':label+'\n')+site.name+'\n'+site.url
  b.site=site
  mark(b,site)
  make('span','',b).textContent=label
  bindItemMenu(b,site)
  return b
 }
 function editName(input,owner,initial,commit){
  input.maxLength=256;input.value=initial
  let cancel=false
  input.onkeydown=e=>{
   e.stopPropagation()
   if(e.isComposing||e.keyCode===229)return
   if(e.key==='Enter'||e.key==='Escape'){
    e.preventDefault()
    cancel=e.key==='Escape'
    input.blur()
    owner.focus({preventScroll:true})
   }
  }
  input.onblur=()=>{
   if(signal.aborted||!input.isConnected)return
   input.remove()
   owner.hidden=false
   if(!cancel&&input.value!==initial)commit(input.value.trim())
  }
  input.focus({preventScroll:true})
  input.select()
 }
 const nameTarget=(item,kind)=>({uid:item.uid,name:item.name,caption:tileName(item),kind})
 function rename(g,head){
  if(head.querySelector('input'))return
  const title=head.firstElementChild
  const input=document.createElement('input')
  input.renameTarget={group:groupKey(g)}
  input.setAttribute('aria-label','分组名称')
  head.classList.add('t-renaming')
  input.addEventListener('blur',()=>head.classList.remove('t-renaming'),{once:true})
  head.insertBefore(input,head.lastElementChild)
  title.hidden=true
  editName(input,title,g.name,name=>{
   // Keep the board alive. The same click may start another edit or drag.
   const previous=g.name
   if(name===previous)return
   g.name=name
   if(change(JSON.stringify(model),true))committed=JSON.stringify(groups)
   else g.name=previous
   refreshGroupTitle(head.parentElement)
  })
  return input
 }
 function refreshGroupTitle(section){
  const {name}=section.group,title=section.firstElementChild.firstElementChild
  title.setAttribute('aria-label',title.title=name||'命名组')
  title.firstChild.textContent=name||(editing?'命名组':'')
  updateDisclosure(section)
 }
 function renameTile(b,item){
  const input=make('input','t-pin-name',root)
  input.renameTarget=nameTarget(item,b.closest('.t-content')?'child':'pin')
  input.openedAt=scroller.scrollTop
  input.openedWidth=scroller.clientWidth
  input.openedHeight=scroller.clientHeight
  input.setAttribute('aria-label','磁贴名称')
  input.placeholder=item.name
  input.title='留空恢复原名称'
  const rect=b.getBoundingClientRect(),bounds=root.getBoundingClientRect()
  input.style.maxWidth=Math.max(0,bounds.width-8)+'px'
  const label=b.querySelector('.t-copy>.t-name')
  if(label){
   const r=label.getBoundingClientRect()
   input.classList.add('t-edit-book')
   input.style.width=Math.min(innerWidth-8,r.width+16)+'px'
   input.style.left=Math.max(bounds.left+4,Math.min(r.left-8,bounds.right-input.offsetWidth-4))+'px'
   input.style.top=Math.max(bounds.top+4,Math.min(r.top+(r.height-input.offsetHeight)/2,bounds.bottom-input.offsetHeight-4))+'px'
  }else{
   input.style.left=Math.max(bounds.left+4,Math.min(rect.left,bounds.right-input.offsetWidth-4))+'px'
   input.style.top=Math.max(bounds.top+4,Math.min(rect.bottom,bounds.bottom-4)-input.offsetHeight)+'px'
  }
  editName(input,b,tileName(item),name=>setCaption(item,name))
  return input
 }
 function setCaption(item,name){
  const next=new Map(names)
  if(!name||name===item.name)next.delete(item.uid)
  else next.set(item.uid,name)
  const values=next.size?Object.fromEntries(next):undefined
  if(!change(JSON.stringify({...model,names:values}),true))return
  model.names=values
  directory.invalidate();side.invalidate()
  if(next.has(item.uid))names.set(item.uid,name)
  else names.delete(item.uid)
  refreshCaption(item)
 }
 function refreshCaption(item){
  for(const el of board.querySelectorAll('.t-pin'))if(el.site?.uid===item.uid){
   el.setAttribute('aria-label',el.title=tileName(el.site))
   updateName(el)
  }
  if(expanded&&path.at(-1)?.uid===item.uid){
   const header=expanded.panel.firstElementChild
   if(path.length===1)folderHeading(header,item)
   else{
    const name=tileName(item)
    header.lastChild.textContent=name
    header.setAttribute('aria-label',name)
    header.title=name
   }
  }
 }
 function restoreHistory({localEdit=false}={}){
  if(catalog.active||drag.current||expanded?.animation||!pop.hidden||
   root.querySelector('dialog[open],.t-head input,.t-pin-name,.t-folder-name'))return false
  const labels=historyLabels(model,items,current())
  if(!labels)return false
  if(labels.group){
   // Without a local undo/redo, another layout with the same pins can
   // belong to a different group. Never hand it the current search text.
   if(!localEdit)return false
   const section=[...board.querySelectorAll('.t-section')].find(el=>el.group===labels.group)
   if(!section)return false
   labels.group.name=labels.name
   committed=JSON.stringify(groups)
   refreshGroupTitle(section)
   return true
  }
  const next=labels.captions
  const changed=new Set([...names.keys(),...next.keys()])
  hideBookHint()
  directory.invalidate();side.invalidate()
  for(const uid of changed){
   if(next.get(uid)===names.get(uid))continue
   if(next.has(uid))names.set(uid,next.get(uid))
   else names.delete(uid)
   refreshCaption(items.get(uid))
  }
  model.names=names.size?Object.fromEntries(names):undefined
  return true
 }
 function unnamed(item){
  return item.uid.startsWith('tile-folder-')&&item.name==='文件夹'&&!names.has(item.uid)
 }
 function folderHeading(header,item){
  const name=unnamed(item)?'命名文件夹':tileName(item)
  header.textContent=name
  header.setAttribute('aria-label',name)
  header.title='重命名文件夹'
 }
 function renameFolder(header,item){
  const field=document.createElement('input')
  field.renameTarget=nameTarget(item,'folder')
  field.className='t-folder-name'
  field.setAttribute('aria-label','文件夹名称')
  field.placeholder=unnamed(item)?'命名文件夹':item.name
  header.after(field)
  header.hidden=true
  editName(field,header,unnamed(item)?'':tileName(item),name=>setCaption(item,name))
  return field
 }
 const removePin='从“开始”屏幕取消固定'
 function pinAction(pinned,run){
  const item=action(pop,pinned?removePin:'固定到“开始”屏幕','mini',run)
  item.querySelector('path').setAttribute('d',pinned?
   'M2 22l6-6m3 3-7-7 4-2 5-5V2l9 9h-3l-2 2M22 19a4 4 0 1 1-8 0 4 4 0 1 1 8 0M15 16l6 6':
   'M2 12h8m0-6v12l4-3h6l2 2V7l-2 2h-6z')
 }
 function pinSite(site){
  if(!groups.length)groups.push({name:'',pins:[]})
  groups.at(-1).pins.push(sitePin(site.uid))
  save()
 }
 function childMenu(b,site,e){
  menus.begin()
  action(pop,'重命名','edit',()=>renameTile(b,site))
  if(!model.groups.some(g=>g.pins.some(p=>p.uid===site.uid)))pinAction(false,()=>pinSite(site))
  openActions(pop,site)
  // Removing a folder member never unpins a standalone copy or a URL alias.
  action(pop,'从文件夹移除','trash',()=>{
   const {trigger}=expanded,previous=path
   const removed=extractChild(site.uid,path)
   if(removed.empty)unpin(trigger.group,trigger.entry)
   path=previous.map(folder=>items.get(folder.uid)).filter(Boolean)
   save(true,()=>{removed.undo();path=previous})
  })
  present(b,e)
 }
 function siteMenu(b,site,e){
  if(b.classList.contains('t-pin'))return childMenu(b,site,e)
  menus.begin()
  // Resolve matching pins at invocation so aliases and filtered results stay in sync.
  const key=tileAddress(site.url),matches=[]
  for(const group of model.groups)for(const entry of group.pins){
   if(entry.card)continue
   const item=items.get(entry.uid)
   if(!item.items&&tileAddress(item.url)===key)matches.push([group,entry])
  }
  function remove(group,entry){
   if(!groups.includes(group)){
    const pins=group.pins.filter(p=>p!==entry)
    const all=model.groups.flatMap(g=>g!==group?[g]:pins.length?[{...g,pins}]:[])
    if(change(JSON.stringify({...model,groups:all}),'已取消固定'))pages.replace(all)
    return
   }
   unpin(group,entry)
   save(false,null,'已取消固定')
  }
  // The catalog collapses equivalent URLs, the pinned board does not.
  // Let the user choose an occurrence instead of unpinning the entire set.
  if(matches.length>1)submenu(removePin,panel=>{
   for(const [group,entry] of matches){
    const number='第 '+(model.groups.indexOf(group)+1)+' 组'
    const name=group.name?(groups.some(g=>g!==group&&g.name===group.name)?group.name+'（'+number+'）':group.name):number
    const page=model.tilePages?pages.find(pages.owner(group)).name+' · ':''
    const label=page+name+' · 第 '+(group.pins.indexOf(entry)+1)+' 项 · '+tileName(items.get(entry.uid))
    action(panel,label,'mini',()=>remove(group,entry)).title=label
   }
  })
  else pinAction(matches.length,()=>matches.length?remove(...matches[0]):pinSite(site))
  if(matches.length===1&&!groups.includes(matches[0][0])){
   const id=pages.owner(matches[0][0])
   action(pop,'前往'+pages.find(id).name,'grid',()=>openPage(id))
  }
  openActions(pop,site)
  present(b,e)
 }
 function openActions(parent,site){
  if(editSite&&parent===pop)action(parent,'编辑网站','globe',()=>editSite(site.uid))
  if(workshopOptions)action(parent,'磁贴工坊','tileBrush',()=>launchWorkshop(site))
  action(parent,'打开','arrow',()=>open(site.uid))
  action(parent,'在新标签页中打开','newScreen',()=>{
   window.open(site.url,'_blank','noopener')
   closeMenu?.()
  })
 }
 function bindItemMenu(b,site){
  function showItem(e){
   if(!site.items)return siteMenu(b,site,e)
   menus.begin()
   action(pop,'解散文件夹','folder',()=>dissolve(site))
   offerGroup(b,site,expanded.trigger.group)
   action(pop,'重命名','edit',()=>renameTile(b,site))
   present(b,e)
  }
  b.setAttribute('aria-haspopup','menu')
  b.oncontextmenu=e=>{
   e.preventDefault()
   if(menus.owner!==b)showItem(e)
  }
  // A WebView may omit contextmenu for a touch held on a button.
  let timer
  b.onpointerdown=e=>{
   if(!e.isPrimary||e.pointerType!=='touch')return
   timer=setTimeout(()=>{
    if(!b.isConnected)return
    skip=true
    if(menus.owner!==b)showItem(e)
   },450)
  }
  b.onpointerup=b.onpointercancel=b.onlostpointercapture=()=>clearTimeout(timer)
 }
 function menu(b,g,p,e){
  menus.begin()
  const picture=p.card==='imageCard'
  const mediaName=picture&&TilePictures.title(p)
  // A menu move can send this pin outside the mounted window.
  const withIcon=commit=>p.card?commit():withIcons(b,commit)
  if(picture)action(pop,'移除'+mediaName,'trash',()=>{
   unpin(g,p)
   save(false,null,'已移除'+mediaName)
  })
  else pinAction(true,()=>{
   if(p.card)return widgetChange('remove',p)
   unpin(g,p)
   withIcon(()=>save(false,null,'已取消固定'))
  })
  const item=items.get(p.uid)
  const choices=picture?pictureSizes:p.card?cardSizes:item.items?folderSizes:siteSizes
  offerSizes('调整大小',choices,p.size,size=>resizePin(g,p,b,size))
  if(p.card==='timeCard')action(pop,'选择时区','globe',()=>editTileZone(b,p.timeZone,value=>setWidget(b,p,'timeZone',value)))
  if(p.card==='weatherCard')action(pop,'天气地点','globe',()=>placeWeather(b,p))
  if(p.card==='searchCard')submenu('搜索引擎',panel=>{
   panel.classList.add('t-enginelist')
   const choices=webSearch.engines
   const selected=choices.some(e=>e.id===p.engine)?p.engine:''
   for(const {id,name} of [{id:'',name:'跟随默认设置'},...choices]){
    const option=button(panel,name,()=>{
     dismiss(true)
     if(setWidget(b,p,'engine',id)){
      const field=b.querySelector('input')
      field.placeholder=id?name:'搜索网页'
      field.setAttribute('aria-label',field.placeholder)
     }
    })
    option.setAttribute('role','menuitemradio')
    option.setAttribute('aria-checked',String(id===selected))
    option.innerHTML=icon('check')
    make('span','',option).textContent=name
   }
  })
  if(picture)action(pop,'编辑'+mediaName,'edit',()=>photos.edit(g,p))
  else if(p.card)action(pop,'卡片样式','paint',()=>cards.previewStyles(p))
  else if(item.items){
   action(pop,'解散文件夹','folder',()=>withIcon(()=>dissolve(item,g,p)))
   offerGroup(b,item,g,p)
  }
  else submenu('更多',panel=>{
   openActions(panel,item)
   if(descriptions)action(panel,'补全书签简介','book',()=>describeTiles([p]))
   action(panel,'移到新分组','plus',()=>withIcon(()=>splitGroup(g,p)))
  })
  if(!p.card)action(pop,'重命名','edit',()=>renameTile(b,item))
  if(!p.card&&!item.items&&editSite)action(pop,'编辑网站','globe',()=>editSite(item.uid))
  if(p.card||item.items)action(pop,'移到新分组','plus',()=>withIcon(()=>splitGroup(g,p)))
  present(b,e)
 }
 function bindPin(b,g,p){
  b.dataset.size=p.size
  b.group=g
  b.entry=p
  b.setAttribute('aria-haspopup','menu')
  b.oncontextmenu=e=>{
   if(!editing&&e.target.matches('input:not(:placeholder-shown)'))return
   e.preventDefault()
   if(!drag.current)menu(b,g,p,e)
  }
  bindDrag(b,g,p)
 }
 function setWidget(b,p,key,value){
  if(!b.isConnected||signal.aborted||!groups.some(g=>g.pins.includes(p)))return false
  const previous=p[key]
  p[key]=value
  if(!change(JSON.stringify({...model,groups:pages.combine()}),'已更新小组件')){
   p[key]=previous
   return false
  }
  committed=JSON.stringify(groups)
  if(key!=='engine'){
   b.replaceChildren()
   cards.fill(b,p)
   cards.tick()
  }
  return true
 }
 function placeWeather(b,p){
  WeatherWidget.edit(b,p.weather,value=>setWidget(b,p,'weather',value))
 }
 function cardTile(grid,g,p){
  if(p.card==='imageCard')return photos.tile(grid,g,p)
  const spec=widgets[p.card]
  const b=make(spec.interactive?'div':'button','t-pin t-widget',grid)
  b.tabIndex=0
  b.title=spec.name
  b.setAttribute('aria-label',b.title)
  cards.fill(b,p)
  if(spec.interactive){
   make('i','t-handle',b).setAttribute('aria-hidden','true')
   b.setAttribute('role','group')
   b.onkeydown=e=>{
    if(e.target===b&&e.key==='Enter'){e.preventDefault();b.click()}
   }
  }
  b.onclick=e=>{
   if(editing)return menu(b,b.group,p)
   if(p.card==='weatherCard')return placeWeather(b,p)
   if(!spec.interactive)return spec.activate?spec.activate(b):cards.previewStyles(p)
   if(e.target.closest('input,select,button'))return
   const field=b.querySelector('input')
   if(field.offsetWidth)field.focus()
   else cards.openSearch(p)
  }
  bindPin(b,g,p)
  b.cardStyle=p.style
  return b
 }
 function updateName(b){
  const bookmark=isBookmark(b.dataset.size)
  const caption=!bookmark&&model.labels&&b.dataset.size!=='s'
  b.classList.toggle('t-captioned',caption)
  if(b.classList.contains('t-bookmark')!==bookmark){
   b.classList.toggle('t-bookmark',bookmark)
   b.querySelector('.t-label,.t-copy')?.remove()
   dress(b)
  }
  if(bookmark){
   const copy=b.querySelector('.t-copy')||make('span','t-copy',b)
   if(!copy.firstChild){
    make('span','t-name',copy)
    make('span','t-detail',copy)
    if(b.site.items){
     const symbol=make('i','t-folder-symbol',copy)
     symbol.innerHTML=icon('folder')
     copy.before(symbol)
    }
   }
   const name=tileName(b.site)
   const domain=b.site.items?'':new URL(b.site.url).hostname
   const note=b.site.description?.trim()||autoNote(b.site)
   const detail=b.site.items?children(b.site).length+' 个项目':note||domain
   b.classList.toggle('t-has-note',b.dataset.size==='full'&&!!note)
   copy.firstChild.textContent=name
   copy.lastChild.textContent=detail
   b.setAttribute('aria-description',detail)
   b.title=[...new Set([name,detail,domain].filter(Boolean))].join(' · ')
   return
  }
  b.querySelector('.t-folder-symbol')?.remove()
  b.classList.remove('t-has-note')
  b.removeAttribute('aria-description')
  b.title=tileName(b.site)
  const label=b.querySelector('.t-label')
  if(!caption){label?.remove();return}
  const text=label||make('span','t-label',b)
  text.textContent=b.getAttribute('aria-label')
 }
 function tile(grid,item,g,p,prepared){
  const folder=!!item.items
  const b=button(grid,tileName(item),()=>{
   if(editing&&p)return menu(b,b.group,p)
   if(!folder)return editing?childMenu(b,item):open(item.uid)
   if(p){
    path=path[0]===item?[]:[item]
    syncFolder(b)
   }else{
    // A deep folder may begin hundreds of rows above this thumbnail.
    // Mount its first visible rows while the preview can still lend icons.
    const top=scroller.scrollTop
    parentOffsets.set(item,top)
    const offset=expanded.trigger.getBoundingClientRect().top-scroller.getBoundingClientRect().top
    path.push(item)
    withIcons(expanded.panel,()=>syncFolder(expanded.trigger,true,undefined,
     offset<0?Math.max(0,top+offset-8):top))
    expanded.panel.firstElementChild.focus({preventScroll:true})
   }
  },'t-pin')
  b.site=item
  if(p&&carriedMarks.has(p)){
   prepared=carriedMarks.get(p)
   carriedMarks.delete(p)
  }
  if(prepared)b.append(prepared)
  else mark(b,item)
  dress(b)
  if(p)bindPin(b,g,p)
  else bindItemMenu(b,item)
  updateName(b)
  if(folder){
   b.setAttribute('aria-expanded','false')
   if(p)make('span','t-fold',b).setAttribute('aria-hidden','true')
  }
  return b
 }

 let expanded=null,pitch=0
 const gap=4
 const viewport=createTileViewport({
  scroller,gap,drawIcon,buildPin,buildRow,
  get pitch(){return pitch},get expanded(){return expanded},get dragging(){return drag.current},
  get menuOwner(){return menus.owner},get catalog(){return catalog.active},
  get closingGrid(){return transitions.closingGrid}
 })
 const {registerGrid,positionGrid,windowPins}=viewport
 function buildPin(grid,g,p,b){
  const item=items.get(p.uid)
  if(!g){
   b=tile(grid,item)
   b.entry=p
   b.dataset.size=p.size
   updateName(b)
   if(!item.items)bindDrag(b,expanded.trigger.group,p,grid)
   return b
  }
  if(!b||b.site!==item||b.refreshPreview||p.card&&b.cardStyle!==p.style)
   return p.card?cardTile(grid,g,p):tile(grid,item,g,p,b?.folderPreview)
  const resized=b.dataset.size!==p.size
  if(b.group!==g)bindPin(b,g,p)
  else if(resized)b.dataset.size=p.size
  if(!p.card&&resized)updateName(b)
  return b
 }
 const settle='cubic-bezier(.12,.74,.18,1)'
 const folding=createTileFolderMotion(scroller,settle)
 function detachFolder(){
  if(!expanded)return
  const {grid,trigger,panel,animation}=expanded
  animation?.cancel()
  if(trigger.getAttribute('aria-expanded')==='true')folding.stop()
  trigger.setAttribute('aria-expanded','false')
  grid.style.gridTemplateRows=''
  viewport.removeGrid(panel.lastElementChild)
  panel.remove()
  expanded=null
  positionGrid(grid)
  if(!signal.aborted)windowPins(true)
 }
 const parentOffsets=new WeakMap()
 function back(keyboard=false){
  const previous=path.pop()
  if(path.length)withIcons(expanded.panel,()=>syncFolder(expanded.trigger,true,
   {previous,keyboard},parentOffsets.get(previous)))
  else syncFolder(expanded.trigger,true,{previous,keyboard})
 }
 // The folder view owns its coordinates, even for a read-only bookmark tree.
 // Temporary entries keep drag previews out of the saved top-level groups.
 function layoutFolder(grid,folder){
  const entries=folderEntries(folder).map(p=>p.entry)
  grid.cells=closeEmptyRows(tileLayout(entries,model.columns*2))
  if(entries.length>windowThreshold){
   registerGrid(grid,null)
   return
  }
  const buttons=entries.map(entry=>buildPin(grid,null,entry))
  positionGrid(grid)
  if(folderCells.has(folder.uid))arrange(grid,buttons.sort((a,b)=>a.cellY-b.cellY||a.cellX-b.cellX))
 }
 function syncFolder(trigger,animate=true,returning,top=scroller.scrollTop){
  if(expanded&&expanded.trigger!==trigger)detachFolder()
  if(!expanded){
   if(!path.length)return
   const grid=trigger.parentElement
   const panel=make('div','t-content',grid)
   trigger.after(panel)
   expanded={grid,trigger,panel}
   positionGrid(grid)
  }
  const {panel,animation}=expanded
  const before=panel.getBoundingClientRect().height
  const opacity=animation?Number(getComputedStyle(panel).opacity):1
  const current=path.at(-1)
  const toggled=(trigger.getAttribute('aria-expanded')==='true')!==!!current
  const moving=animate&&motion()
  const frames=folding.stop(toggled&&moving)
  animation?.cancel()
  expanded.animation=null
  trigger.setAttribute('aria-expanded',String(!!current))
  let child
  // Reversing a close of the same folder can keep its grid and decoded
  // images. Navigating to a parent or a different folder still rebuilds it.
  if(current&&(!panel.inert||expanded.folder!==current)){
   expanded.folder=current
   viewport.removeGrid(panel.lastElementChild)
   panel.replaceChildren()
   if(path.length>1){
    const close=button(panel,tileName(current),e=>back(e.detail===0),'t-header')
    close.setAttribute('aria-description','返回上一级文件夹')
    close.innerHTML=icon('left')
    close.append(tileName(current))
   }else{
    const title=button(panel,'命名文件夹',()=>renameFolder(title,current),'t-header')
    folderHeading(title,current)
   }
   const nested=make('div','t-grid',panel)
   drawIcon.share?.(trigger)
   layoutFolder(nested,current)
   // The previous grid can be the entire scroll height. Restore its anchor
   // after measuring its replacement, before choosing the visible children.
   if(!animate||path.length>1||returning)scroller.scrollTop=top
   windowPins(true,undefined,returning?.previous.uid)
   if(returning){
    child=[...nested.children].find(b=>b.site===returning.previous)
    child?.focus({preventScroll:true})
   }
  }else if(!current){
   trigger.focus({preventScroll:true})
   if(returning?.keyboard)trigger.scrollIntoView({block:'nearest',behavior:'instant'})
   panel.inert=true
  }
  const after=current?panel.getBoundingClientRect().height:0
  function reveal(){
   // Returning to a nested entry can put it many screens from the header.
   // Once the panel has its full height, reveal the keyboard target instead.
   if(returning&&child){
    const before=scroller.scrollTop
    child.scrollIntoView({block:'nearest',behavior:'instant'})
    if(scroller.scrollTop!==before)windowPins()
    return
   }
   const bounds=scroller.getBoundingClientRect()
   const line=trigger.getBoundingClientRect()
   const firstRow=36+Math.min(after-36,2*pitch)
   const delta=Math.max(0,panel.getBoundingClientRect().top+firstRow+8-bounds.bottom)
   if(line.top<bounds.top||delta)scroller.scrollBy({
    top:Math.min(line.top-bounds.top-8,delta),behavior:motion()?'smooth':'instant'
   })
  }
  if(current){
   panel.inert=false
   scroller.scrollTop=top
  }
  if(moving&&toggled)folding.play(trigger,panel,!!current,model.columns,pitch,frames)
  if(moving&&(Math.abs(after-before)>1||current&&opacity<1)){
   const tween=expanded.animation=panel.animate(
    [{height:before+'px',opacity},{height:after+'px',opacity:current?1:0}],
    {duration:current?215:155,delay:current&&toggled&&before===0?65:0,fill:'both',easing:settle})
   tween.onfinish=()=>{
    if(expanded?.animation!==tween)return
    expanded.animation=null
    tween.cancel()
    if(current){windowPins(true);reveal()}
    else detachFolder()
   }
  }else if(!current)detachFolder()
  else if(animate)reveal()
 }
 // Disclosure and descriptions belong to the group, independent of its
 // pins' dimensions and the number of columns that fit the window.
 let disclosureId=0
 function updateDisclosure(section){
  const g=section.group,head=section.firstElementChild,grid=section.lastElementChild
  grid.hidden=!!g.bookCollapsed
  head.classList.toggle('t-folded',grid.hidden)
  head.classList.toggle('t-unnamed',!g.name)
  if(!section.disclosure){
   const toggle=button(head,'',()=>{
    if(drag.current)return
    if(g.bookCollapsed)delete g.bookCollapsed
    else g.bookCollapsed=true
    const close=expanded?.grid===grid&&g.bookCollapsed
    transitions.disclosure(section,()=>save(!close),()=>windowPins(true))
   },'t-group-toggle')
   grid.id||='t-book-group-'+(++disclosureId)
   toggle.setAttribute('aria-controls',grid.id)
   head.insertBefore(toggle,head.querySelector('.t-grip'))
   section.disclosure=toggle
  }
  const toggle=section.disclosure
  const title=head.querySelector('.t-header')
  if(!grid.hidden&&g.pins.length)title.dataset.count=String(g.pins.length)
  else delete title.dataset.count
  toggle.setAttribute('aria-expanded',String(!grid.hidden))
  toggle.setAttribute('aria-label',toggle.title=(grid.hidden?'展开':'收起')+(g.name||'分组'))
  toggle.textContent=grid.hidden?String(g.pins.length):''
  if(g.live||editing){
   if(!section.liveButton){
    const edit=button(head,'设置动态磁贴',()=>editLive(section),'t-live-action')
    edit.setAttribute('aria-haspopup','dialog')
    edit.innerHTML=liveGroupIcon
    head.insertBefore(edit,toggle)
    section.liveButton=edit
   }
   section.liveButton.title=g.live?'编辑动态磁贴 · '+liveEffects[g.live.effect]:'设置动态磁贴'
   section.liveButton.classList.toggle('is-set',!!g.live)
  }else if(section.liveButton){
   section.liveButton.remove()
   section.liveButton=null
  }
 }
 // One transient detail bubble for the board. Don't add hidden copies of
 // long descriptions and links to every tile in a large bookmark collection.
 let hint,owner,timer,nativeTitle
 function hideBookHint(){
  if(!owner)return
  clearTimeout(timer)
  if(!owner.title)owner.title=nativeTitle
  owner.removeAttribute('aria-describedby')
  owner=null
  hint?.remove()
 }
 function bookHint(e){
  if(catalog.active||editing||drag.current||!pop.hidden)return
  const focused=e.type==='focusin'
  if(focused?!e.target.matches(':focus-visible'):e.pointerType!=='mouse'||e.buttons)return
  const tile=e.target.closest('.t-grid>.t-pin:not(.t-widget)')
  if(!tile?.site?.url||tile===owner)return
  hideBookHint()
  owner=tile
  nativeTitle=tile.title
  tile.removeAttribute('title')
  const reveal=()=>{
   if(owner!==tile||!tile.isConnected||drag.current||!pop.hidden||!tile.getClientRects().length)return hideBookHint()
   const box=tile.getBoundingClientRect()
   hint??=document.createElement('div')
   hint.className='t-book-hint'
   hint.id='t-book-hint'
   tile.setAttribute('aria-describedby',hint.id)
   hint.setAttribute('role','tooltip')
   hint.replaceChildren()
   if(!tile.querySelector('.t-copy')){
    make('div','',hint).textContent=tileName(tile.site)
    const note=tile.site.description?.trim()||autoNote(tile.site)
    if(note)make('div','',hint).textContent=note
   }
   for(const part of tile.querySelectorAll('.t-name,.t-detail')){
    if(!part.getClientRects().length||part.scrollWidth>part.clientWidth+1||part.scrollHeight>part.clientHeight+1)
     make('div','',hint).textContent=part.textContent
   }
   make('div','t-address',hint).textContent=tile.site.url
   root.append(hint)
   const {width,height}=hint.getBoundingClientRect()
   hint.style.left=Math.max(10,Math.min(innerWidth-width-10,box.left+(box.width-width)/2))+'px'
   hint.style.top=Math.max(10,box.bottom+height+20<=innerHeight?box.bottom+8:box.top-height-8)+'px'
  }
  if(focused)reveal()
  else timer=setTimeout(reveal,520)
 }
 function leaveBook(e){
  if(owner&&(!(e.relatedTarget instanceof Node)||!owner.contains(e.relatedTarget)))hideBookHint()
 }
 board.addEventListener('pointerover',bookHint)
 board.addEventListener('pointerout',leaveBook)
 board.addEventListener('focusin',bookHint)
 board.addEventListener('focusout',leaveBook)
 board.addEventListener('pointerdown',hideBookHint,true)
 document.addEventListener('visibilitychange',()=>{
  hideBookHint()
  if(document.hidden)cancelRefill()
 },{signal})
 signal.addEventListener('abort',hideBookHint,{once:true})
 function iconScale(){
  const scale=model.scale/100
  const side=2*pitch-gap
  const unit=Math.round(Math.max(19,side*.32)*scale)
  // Full rows use the largest mark (1.42 units). Share a small amount of
  // headroom across all sizes without measuring hundreds of DOM nodes.
  drawIcon.setLargeBoard?.(sites.length>windowThreshold,scroller,Math.max(32,1.5*unit))
  root.style.setProperty('--unit-t',unit+'px')
  root.style.setProperty('--mini-t',(50*scale)+'%')
 }
 // Use the available width of the actual scroll area, including browser
 // zoom and scrollbar space. Opening a folder never feeds back into sizing.
 function laneMetrics(previewLanes){
  const lanes=previewLanes||(pages.lanes||groups.length)
  const width=board.clientWidth
  settings.width=width
  return planTileLanes(model,width,innerWidth,lanes,gap)
 }
 function measure({count,w,space}=laneMetrics()){
  const cols=model.columns*2
  board.style.setProperty('--lane-gap',space+'px')
  pitch=(w+gap)/cols
  root.style.setProperty('--gap',gap+'px')
  root.style.setProperty('--cols',cols)
  root.style.setProperty('--step',(pitch-gap)+'px')
  // Each span has one geometry across the whole board. Resolve caption
  // breakpoints here once, never in an independent query container per pin.
  const side=2*pitch-gap
  root.style.setProperty('--tile-lines',side<78?1:2)
  root.style.setProperty('--folder-lines',side<140?1:2)
  root.style.setProperty('--large-folder-lines',4*pitch-gap<140?1:2)
  const pad=Math.min(16,Math.max(5,.28*(pitch-gap)))
  root.style.setProperty('--book-width',w+'px')
  root.style.setProperty('--row-pad',pad+'px')
  root.classList.toggle('t-wrap-title',side>=65)
  root.classList.toggle('t-book-room',side>=82)
  root.classList.toggle('t-tight-row',w-2*pad<285)
  iconScale()
  board.style.gridTemplateColumns='repeat('+count+','+w+'px)'
  return count
 }
 function compactStarter(count){
  return model.starter&&!pages.lanes&&count===3&&groups.length===4
 }
 function laneOf(group,index,count){
  // At three columns the search and clock already fill the left column.
  // Flow the last sample below the folders without writing viewport geometry.
  if(group.lane==null&&index===3&&compactStarter(count))return 1
  return (group.lane??index)%count
 }
 function settleFolder(){
  if(expanded){
   expanded.animation?.cancel()
   expanded.animation=null
   folding.stop()
   if(!path.length)detachFolder()
  }
 }
 function reflow(){
  if(catalog.active)return
  transitions.stopDisclosure()
  living?.interrupt()
  hideBookHint()
  const atEnd=viewport.atEnd()
  const count=measure()
  if(count!==board.childElementCount){
   board.querySelector('.t-head input,.t-folder-name')?.blur()
   const sections=new Map(Array.from(board.querySelectorAll('.t-section'),el=>[el.group,el]))
   const columns=Array.from({length:count},()=>make('div','t-column',board))
   groups.forEach((group,i)=>columns[laneOf(group,i,count)].append(sections.get(group)))
   board.replaceChildren(...columns)
  }
  settleFolder()
  if(atEnd)scroller.scrollTop=scroller.scrollHeight
  windowPins(true)
 }
 function previewSetting(key,n){
  if(model[key]===n)return
  living?.interrupt()
  model[key]=n
  if(key==='shade')previewShade(n)
  else if(key==='tileFrame'){frame(catalog.active);reflow()}
  else if(key==='scale')iconScale()
  else if(key==='bookCorners')root.dataset.bookCorners=n
  else if(key==='glass'||key==='tileBackground')previewShade(model.shade)
  else if(key==='labelAlign')root.style.setProperty('--tile-label-align',n)
  else if(key==='labels')board.querySelectorAll('.t-pin:not(.t-widget)').forEach(updateName)
  else if(key==='listColumns'||key==='left'){if(catalog.active)catalog.layout()}
  else reflow()
 }
 function editLive(section,sections){
  if(drag.current)return
  living?.interrupt()
  return openTileEditor('group',{root,section,sections,allGroups:sections&&model.groups,anchor:sections&&livePage,icon,photos,signal,motion,current,
   commit(value){
    // Commit once for all pages. Inactive pages must also survive a failed save.
    if(!section.isConnected||!groups.includes(section.group))return false
    if(sections){
     if(value&&value.source!=='wallpaper')return false
     const originals=pages.combine()
     const all=originals.map(g=>{
      const copy={...g}
      if(value)copy.live={...value}
      else delete copy.live
      return copy
     })
     if(!change(JSON.stringify({...model,groups:all}),value?'已为全部分组设置动态磁贴':'已关闭全部动态磁贴'))return false
     for(const [i,g] of originals.entries()){
      const live=all[i].live
      if(live)g.live=live
      else delete g.live
     }
     committed=JSON.stringify(groups)
     paint()
     return true
    }
    if(value)section.group.live=value
    else delete section.group.live
    return save(false,null,value?'已更新动态磁贴':'已关闭动态磁贴')
   }})
 }
 async function editFromSettings(kind,index){
  if(signal.aborted||drag.current)return false
  const top=scroller.scrollTop,origin=catalog.active&&catalogOrigin
  if(origin)show(false,true)
  let section
  try{
   if(kind==='picture')return await photos?.edit()
   const target=model.groups[index]
   if(target&&!groups.includes(target))openPage(pages.owner(target),true)
   section=[...board.querySelectorAll('.t-section')].find(el=>el.group===target)
   if(!section)return false
   // The preview needs the actual cells. Reveal a folded group temporarily
   // without changing its saved disclosure state or its place in the board.
   section.lastElementChild.hidden=false
   section.scrollIntoView({block:'start',inline:'nearest'})
   windowPins(true)
   return await editLive(section)
  }finally{
   if(section?.isConnected){
    updateDisclosure(section)
    scroller.scrollTop=top
    windowPins(true)
   }
   if(origin&&!signal.aborted){
    show(true,true)
    catalogOrigin=origin
    scroller.scrollTop=top
    catalog.scroll()
   }
  }
 }
 function newSection(g,column){
  const section=make('section','t-section t-book-group',column)
  section.group=g
  const head=make('div','t-head',section)
  const title=button(head,g.name||'命名组',()=>rename(g,head),'t-header')
  make('span','',title)
  const grip=button(head,'移动分组',e=>{if(!e.detail)grip.oncontextmenu(e)},'t-grip')
  for(const el of [title,grip]){
   bindDrag(el,g)
   el.setAttribute('aria-haspopup','menu')
   el.oncontextmenu=e=>{
    e.preventDefault()
    if(drag.current)return
    menus.begin()
    action(pop,'重命名','edit',()=>rename(g,head))
    pageRail.offerMove(g,el)
    const content=g.pins.filter(p=>!p.card)
    const sites=content.filter(p=>!items.get(p.uid).items)
    if(sites.length){
     const selected=sites.every(p=>p.size===sites[0].size)?sites[0].size:null
     offerSizes('网站布局',{m:'方形图标',short:siteSizes.short,strip:siteSizes.strip,full:siteSizes.full},selected,size=>{
      const watch=new Set([g]),before=positions(watch)
      arrangeSites(g,sites,size,model.columns*2)
      save(false,null,'已调整本组网站布局')
      slideFrom(before,watch)
     })
    }
    if(descriptions&&sites.length)action(pop,'补全本组简介','book',()=>describeTiles(sites))
    if(content.length&&content.every(p=>fitsFolder(items.get(p.uid))))
     action(pop,'转为文件夹','folder',()=>withIcons(section.lastElementChild,()=>groupToFolder(g)))
    const live=action(pop,'动态磁贴','grid',()=>editLive(section))
    live.firstChild.innerHTML=liveGroupIcon
    live.setAttribute('aria-haspopup','dialog')
    if(g.live)make('small','t-live-state',live).textContent=liveEffects[g.live.effect]
    if(photos)offerMedia(pop,g)
    present(el,e)
   }
  }
  head.oncontextmenu=e=>{
   if(section.disclosure&&(e.target===head||section.disclosure.contains(e.target)||section.liveButton?.contains(e.target)))title.oncontextmenu(e)
  }
  make('div','t-grid',section)
  return section
 }
 function paint(rolledBack=false){
  if(catalog.active)return
  // Parsing the committed groups replaces every pin identity. Hand the
  // mounted artwork to the new buttons before the old sections disappear.
  if(rolledBack)return withIcons(board,paintBoard)
  // The open grid uses temporary entries. Reuse decoded pixels by site when
  // removing a member rebuilds the grid and changes the folder thumbnail.
  if(expanded&&drawIcon.reuse){
   const {trigger,panel}=expanded
   const retiring=[panel]
   if(trigger.refreshPreview||trigger.site!==items.get(trigger.site.uid))retiring.push(trigger)
   return drawIcon.reuse(retiring,paintBoard)
  }
  paintBoard()
 }
 function paintBoard(){
  living?.dispose()
  living=null
  hideBookHint()
  const count=measure()
  livePage.hidden=!groups.length
  batch.hidden=!groups.some(g=>g.pins.some(p=>!p.card))
  const top=scroller.scrollTop
  viewport.clear()
  detachFolder()
  const large=groups.reduce((n,g)=>n+g.pins.length,0)>windowThreshold
  const sections=new Map(),pins=new Map()
  for(const section of board.querySelectorAll('.t-section')){
   sections.set(section.group,section)
   for(const el of section.lastElementChild.children)if(el.entry)pins.set(el.entry,el)
  }
  // Stable lanes prevent other groups jumping sideways when a tile changes size.
  const columns=Array.from({length:count},(_,i)=>board.children[i]||make('div','t-column',board))
  const lanes=columns.map(()=>[])
  let selected,liveSections
  for(const [index,g] of groups.entries()){
   const lane=laneOf(g,index,count)
   const section=sections.get(g)||newSection(g,columns[lane])
   lanes[lane].push(section)
   const title=section.firstElementChild.firstElementChild.firstElementChild
   const name=g.name||(editing?'命名组':'')
   if(title.textContent!==name)title.textContent=name
   updateDisclosure(section)
   if(g.live&&!g.bookCollapsed)(liveSections??=[]).push(section)
   const grid=section.lastElementChild,buttons=[]
   grid.style.gridTemplateRows=''
   grid.cells=closeEmptyRows(tileLayout(g.pins,model.columns*2))
   if(large){
    registerGrid(grid,g)
    continue
   }
   grid.style.minHeight=''
   for(const p of g.pins){
    const b=buildPin(grid,g,p,pins.get(p))
    buttons.push(b)
    if(b.site&&path[0]===b.site)selected=b
   }
   arrange(grid,buttons)
   positionGrid(grid)
  }
  for(const [i,column] of columns.entries())arrange(column,lanes[i])
  arrange(board,columns)
  if(large){
   scroller.scrollTop=top
   windowPins(true,pins,path[0]?.uid)
   if(path.length)selected=[...board.querySelectorAll('.t-pin[aria-expanded]')].find(b=>b.site===path[0])
  }
  photos?.release()
  cards.tick()
  if(selected)syncFolder(selected,false,undefined,top)
  if(!groups.length)action(columns[0],'固定网站','plus',()=>show(true)).className='t-new'
  scroller.scrollTop=top
  if(liveSections)living=watchLiveTileGroups({root,sections:liveSections,photos,signal,motion,
   blocked:()=>busy()||catalog.active||expanded||parked||root.classList.contains('expanded')})
 }
 function resizePin(g,p,b,size){
  const grid=b.parentElement,cols=model.columns*2
  const watch=new Set([g]),before=positions(watch)
  const slot=grid.cells.get(p),span=footprint(size,cols)
  const target={x:Math.min(slot.x,cols-span.w),y:slot.y,...span}
  p.size=size
  storeCells(g,closeEmptyRows(makeRoom(grid.cells,p,target,cols,false)))
  save()
  slideFrom(before,watch)
  for(const el of board.querySelectorAll('.t-pin'))if(el.entry===p){
   el.focus({preventScroll:true})
   if(before){
    const a=before.get(p),r=el.getBoundingClientRect()
    el.animate([{transformOrigin:'0 0',scale:(a.width/r.width)+' '+(a.height/r.height)},{transformOrigin:'0 0',scale:'1'}],
     {duration:180,easing:settle})
   }
  }
 }

 const drag=createTileDrag({
  root,board,scroller,signal,motion,settle,viewport,gap,laneMetrics,measure,
  holdEntrance:transitions.holdEntrance,
  get pitch(){return pitch},get cols(){return model.columns*2},get editing(){return editing},
  get expanded(){return expanded},get folder(){return path.at(-1)},
  dismiss,settleFolder,prepareFolder,commitDrop,skipClick(){skip=true},
  hold(el,g,p,nested){
   if(nested)siteMenu(el,el.site)
   else menu(el,g,p)
  }
 })
 const {bindDrag,cancel,positions,slideFrom}=drag
 // Keep both tiles intact during the drag. Build the mosaic only on
 // release, reusing the decoded images for the opening animation.
 function prepareFolder(d,button){
  const base=button.querySelector('.t-mark')
  const preview=document.createElement('span')
  preview.className='t-mark is-folder'
  preview.classList.toggle('t-four',previewCount===4)
  preview.setAttribute('aria-hidden','true')
  function addMiniature(el,site){
   const cell=make('i','',preview)
   if(!TileArt.mark(cell,site,model.art,true))cell.append(...el.childNodes)
  }
  if(button.site.items)preview.append(...base.querySelectorAll('i'))
  else addMiniature(base,button.site)
  if(preview.childElementCount<previewCount&&!containsSite(button.site,d.p.uid))
   addMiniature(d.mark,d.el.site)
  button.folderPreview=preview
 }
 function moveInFolder(d,drop){
  const {grid,folder}=d.inner
  const original=grid.cells.get(d.p)
  if(original.x===drop.x&&original.y===drop.y)return
  const previous=folderCells.get(folder.uid)
  folderCells.set(folder.uid,folderCoordinates(drop.cells))
  const folders=pinnedFolders(model.groups)
  if(!change(JSON.stringify({...model,folders}),true)){
   if(previous)folderCells.set(folder.uid,previous)
   else folderCells.delete(folder.uid)
   return
  }
  model.folders=folders
  grid.cells=drop.cells
  if(viewport.hasGrid(grid)){
   registerGrid(grid,null)
   windowPins(true)
  }
  positionGrid(grid)
  arrange(grid,[...grid.children].sort((a,b)=>a.cellY-b.cellY||a.cellX-b.cellX))
 }
 function moveFromFolder(d,drop,dest,lane,next){
  const {trigger}=d.inner
  const {empty,undo}=extractChild(d.p.uid,path)
  // The same site may also have been pinned from All sites. Moving it out
  // leaves one standalone pin, at the chosen spot, even after a reload.
  const previous=model.groups.find(g=>g.pins.some(p=>p.uid===d.p.uid))
  if(previous&&!groups.includes(previous)){undo();return}
  const duplicate=previous?.pins.find(p=>p.uid===d.p.uid)
  if(!dest||empty||duplicate)rememberLanes()
  if(!dest){
   dest={name:'',pins:[],lane}
   const at=groups.indexOf(next)
   groups.splice(at<0?groups.length:at,0,dest)
  }
  const cells=drop.cells?new Map(drop.cells):new Map([[d.p,{x:drop.x,y:0}]])
  function remove(group,entry){
   if(group===dest)group.pins.splice(group.pins.indexOf(entry),1)
   else unpin(group,entry)
   cells.delete(entry)
  }
  if(duplicate)remove(previous,duplicate)
  if(empty)remove(d.g,trigger.entry)
  else if(d.inner.folder===trigger.site){
   const old=children(trigger.site),index=old.findIndex(child=>child.uid===d.p.uid)
   if(index>=0&&old.length>1&&old.length<=previewCount){
    const mark=trigger.querySelector('.is-folder')
    mark.children[index]?.remove()
    trigger.folderPreview=mark
   }
  }
  // Reserve the original for the dragged pin. If the same site moves
  // into its parent's preview, that preview may borrow a copy only.
  d.mark.remove()
  drawIcon.share?.(d.mark)
  carriedMarks.set(d.p,d.mark)
  dest.pins.push(d.p)
  storeCells(dest,closeEmptyRows(cells))
  try{return save(false,undo)?dest:null}
  finally{
   // A pin outside the virtual window can't claim its mark yet. Retire
   // just its artwork, never the detached wrapper or the old folder.
   if(carriedMarks.delete(d.p))withIcons(d.mark,()=>{})
  }
 }
 function commitDrop(d,drop,dest,watch){
  let entry=d.p
  const lane=drop.lane.index,next=drop.next?.group
  if(drop.lane.extra){
   rememberLanes()
   if(!lane)for(const g of groups)g.lane++
   pages.lanes++
  }
  if(drop.inside)moveInFolder(d,drop)
  else if(drop.join){
   if(joinFolder(d,drop.join.entry))entry=drop.join.entry
  }else if(d.inner){
   const created=moveFromFolder(d,drop,dest,lane,next)
   if(created)watch.add(created)
  }else if(d.p){
   const original=d.source.parentElement.cells.get(d.p)
   // The only tile cannot split into a new group before itself.
   const sameHeader=next===d.g&&d.g.pins.length===1
   if(!sameHeader&&(dest!==d.g||original.x!==drop.x||original.y!==drop.y)){
    const cells=drop.cells||new Map([[d.p,{x:drop.x,y:0}]])
    const created=moveToGroup(d.g,d.p,dest,cells,lane,next)
    if(created)watch.add(created)
   }
  }else{
   rememberLanes()
   groups.splice(groups.indexOf(d.g),1)
   d.g.lane=lane
   groups.splice(next?groups.indexOf(next):groups.length,0,d.g)
   save()
  }
  return entry
 }
 let blankDown=false
 const blank=el=>el.matches('.t-board,.t-scroll,.t-column,.t-section,.t-grid')
 document.addEventListener('pointerdown',e=>{
  skip=false
  blankDown=path.length>0&&e.button===0&&blank(e.target)&&pop.hidden&&!root.classList.contains('expanded')&&
   !root.querySelector('.t-head input,.t-pin-name,.t-folder-name')
  menus.outside(e.target)
  if(!rail.contains(e.target)){root.classList.remove('expanded');expand.setAttribute('aria-expanded','false')}
 },{signal,capture:true})
 root.addEventListener('click',e=>{
  if(skip&&e.detail){e.preventDefault();e.stopImmediatePropagation()}
  else if(blankDown&&path.length&&blank(e.target)&&!editing&&!catalog.active)back()
  blankDown=false
  skip=false
 },true)
 document.addEventListener('keydown',e=>{
  if(e.isComposing||e.target.closest('.t-head input,.t-pin-name,.t-folder-name')||document.querySelector('dialog[open],#deskMenu:not([hidden])'))return
  if(owner){
   const visible=hint?.isConnected
   hideBookHint()
   if(visible&&e.key==='Escape'){e.preventDefault();return}
  }
  if(catalog.handleKey(e))return
  if((e.key==='ContextMenu'||e.shiftKey&&e.key==='F10')&&root.contains(e.target)&&e.target.oncontextmenu){
   e.preventDefault()
   e.target.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))
   return
  }
  if(e.key==='/'&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.target.matches('input,textarea,select')&&!e.target.isContentEditable){
   e.preventDefault();dismiss();show(true)
  }
  if(e.key!=='Escape')return
  // The empty query field can be the drag handle and still own focus.
  if(drag.current)cancel()
  else if(e.target.closest('.t-query')&&e.target.value)return
  else if(!pop.hidden)menus.escape()
  else if(root.classList.contains('expanded')){
   root.classList.remove('expanded')
   expand.setAttribute('aria-expanded','false')
   expand.focus({preventScroll:true})
  }
  else if(catalog.active)exitCatalog()
  else if(path.length)back(true)
  else if(editing)setEditing(false)
  else if(closeMenu?.()){e.preventDefault();return}
  else return
  e.preventDefault()
 },{signal,capture:true})
 function resizeView(){
  if(parked){parked.resized=true;return}
  cancelRefill()
  const origin=document.activeElement?.closest('.t-menu')?menus.owner:null
  dismiss()
  // The initial observation after remounting is not itself a resize.
  const field=root.querySelector('.t-pin-name')
  if(field&&(field.openedWidth!==scroller.clientWidth||field.openedHeight!==scroller.clientHeight))field.blur()
  if(drag.current)cancel()
  if(catalog.active)catalog.layout()
  else{
   reflow()
   settings.updateLimit?.()
  }
  origin?.focus({preventScroll:true})
 }
 const resize=new ResizeObserver(resizeView)
 show(false)
 resize.observe(scroller)
 function busy(){
  return editing||drag.current||menus.owner||expanded?.animation||document.querySelector('dialog[open]')||
   root.querySelector('.t-head input,.t-pin-name,.t-folder-name')
 }
 function trimRows(){
  // Only inspect mounted rows. Actual bounds include the open folder and
  // subpixel rounding accumulated across thousands of grid tracks.
  let bounds
  function visible(row){
   bounds??=scroller.getBoundingClientRect()
   if(!bounds.height)return true
   const r=row.getBoundingClientRect()
   return r.bottom>bounds.top&&r.top<bounds.bottom
  }
  if(!catalog.active)return viewport.releasePins(visible)
  const trimmed=catalog.releaseRows(scroller.hidden?undefined:visible)
  viewport.releasePins()
  return trimmed&&!scroller.hidden
 }
 function refillWhenIdle(){
  // The visible rows are already interactive. A scroll can take over
  // immediately, including on browsers without an idle callback.
  if(document.hidden||!window.requestIdleCallback||!window.cancelIdleCallback)return
  refill=requestIdleCallback(deadline=>{
   refill=undefined
   if(signal.aborted||document.hidden||parked||deadline.timeRemaining()<6||busy())return
   updateRows()
  })
 }
 // The host may restore a folder and focus in the same turn as mounting.
 // An already sleeping tab must release those final rows, not just the top.
 if(watchStandby)queueMicrotask(()=>watchStandby({
  sleep(){
   living?.interrupt()
   cancelRefill()
   if(busy())return
   parked={trimmed:trimRows(),resized:false,scrolled:false}
   photos?.release(true)
  },
  wake(){
   if(!parked)return
   const {trimmed,resized,scrolled}=parked
   parked=null
   living?.interrupt()
   // Keep an unchanged view on the existing measured tracks. Observers
   // delivered later will take the ordinary resize or scroll path.
   if(resized)resizeView()
   else if(scrolled)updateRows()
   else if(trimmed)refillWhenIdle()
   photos?.resume()
  }
 }))
 function captureView({localEdit=false}={}){
  const active=root.contains(document.activeElement)?document.activeElement:null
  const draft=active?.renameTarget&&{...active.renameTarget,value:active.value,
   selection:[active.selectionStart,active.selectionEnd,active.selectionDirection]}
  return {editing,tilePage:pages.id,top:scroller.scrollTop,folders:path.map(folder=>folder.uid),
   draft,searches:cards.captureSearch(active,localEdit),catalog:catalog.active,...catalog.capture(),
   origin:catalogOrigin?.position,...pinRef(active)}
 }
 function reopenName(draft){
  if(draft.group){
   const found=[...board.querySelectorAll('.t-section')].filter(el=>groupKey(el.group)===draft.group)
   if(found.length===1)return rename(found[0].group,found[0].firstElementChild)
   return
  }
  const item=items.get(draft.uid)
  if(!item||item.name!==draft.name||tileName(item)!==draft.caption)return
  if(draft.kind==='folder'){
   if(path.length===1&&path[0].uid===item.uid)return renameFolder(expanded.panel.firstElementChild,item)
   return
  }
  const tile=[...board.querySelectorAll('.t-pin')].find(b=>
   b.site?.uid===item.uid&&!!b.closest('.t-content')===(draft.kind==='child'))
  if(tile)return renameTile(tile,item)
 }
 function restoreView(view){
  if(view.tilePage&&view.tilePage!==pages.id)openPage(view.tilePage,true)
  if(view.editing)setEditing(true)
  if(!view.catalog)scroller.scrollTop=view.top
  // The saved position can be deep inside a folder that has no height yet.
  // Mount its opener even when that row is outside the initial window.
  if(!view.catalog||view.folders.length)windowPins(false,undefined,view.folders[0])
  if(view.folders.length){
   const trigger=[...board.querySelectorAll('.t-pin[aria-expanded]')].find(b=>b.site.uid===view.folders[0])
   if(trigger){
    path=[trigger.site]
    for(const uid of view.folders.slice(1)){
     const child=children(path.at(-1)).find(item=>item.items&&item.uid===uid)
     if(!child)break
     path.push(child)
    }
    syncFolder(trigger,false,undefined,view.top)
   }
  }
  catalog.query=view.query
  if(view.catalog){
   show(true,true)
   if(view.origin)catalogOrigin={position:view.origin}
  }
  scroller.scrollTop=view.top
  if(view.catalog)catalog.scroll()
  else windowPins()
  cards.restoreSearch(view.searches)
  // Rerendering the desktop for Ctrl+Z should not send the next keystroke
  // into a text field or focus a separate copy of an open folder's pin.
  if(view.draft&&(view.draft.kind!=='child'||path.length===view.folders.length)){
   const input=reopenName(view.draft)
   if(input){
    input.value=view.draft.value
    input.setSelectionRange(...view.draft.selection)
   }
  }else if(view.catalog)catalog.restoreFocus(view)
  else mountedPin(view)?.focus({preventScroll:true})
 }
 return {enter:transitions.enter,leave:transitions.leave,reopen:transitions.reopen,captureView,restoreView,restoreHistory,
  busy:()=>!!(busy()||expanded||root.classList.contains('expanded')||catalog.active&&catalog.query),
  cleanup(){
  cancelRefill()
  transitions.clearExit()
  photos?.dispose()
  resize.disconnect();dismiss();cancel();detachFolder()
  // Chromium can retain the last focused input for autofill. Disconnect
  // its parent chain and callbacks before removing the whole desktop.
  for(const input of root.querySelectorAll('input')){
   input.oninput=input.onkeydown=input.onblur=input.onchange=null
   input.remove()
  }
  viewport.clear()
  catalog.clear()
  board.replaceChildren()
  settings.release()
 }}
}
