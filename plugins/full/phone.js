// Paged launcher for the full plugin. Folder editing and browser imports
// can use the shared desktop model without loading this script.
const pageWidgets=[]
// Desktop switching is explicit on Windows. Its scroll track always runs
// vertically inside a desktop, independent of the phone paging preference.
const horizontalSheets=()=>!state.snapGrid||state.horizontal
let frame
const phoneEditor=()=>typeof PhoneEdit==='undefined'?null:PhoneEdit
const phoneRect=el=>phoneEditor()?.rect(el)??el.getBoundingClientRect()
const phoneHeight=()=>phoneEditor()?.height()??pages.clientHeight
const phoneStride=size=>phoneEditor()?.stride(size)??size
const phoneScale=()=>phoneEditor()?.scale()??1
// Use the same measurements in the settings preview and the launcher, even
// when the shortcuts plugin is off and the plane has no client rect.
function desktopGrid(widgets=Minimal.desktopWidgets(),page=current()){
 const {w,h}=tileSize()
 const measure=regions=>DeskGrid.measure({viewport:innerWidth,height:innerHeight,w,h,columns:state.gridColumns,rows:state.gridRows,
  widgets:regions,horizontal:horizontalSheets(),iconSpacing:state.iconSpacing})
 const shared=widgets.filter(r=>!r.target),regular=measure(shared)
 const local=widgets.filter(r=>r.target?.uid===page.uid)
 if(!local.length||!regular.capacity)return regular
 const groups=new Map()
 // Every placement occupies its own part, even if all icons alone would
 // fit on fewer screens. Partition keeps parts with widgets alive.
 for(const region of local){
  const part=region.target.part
  if(!groups.has(part))groups.set(part,shared.slice())
  groups.get(part).push(region)
 }
 const shapes=[]
 for(const [part,list] of groups){
  const shape=measure(list)
  if(!shape.capacity)return shape
  shapes.push([part,shape])
 }
 return DeskGrid.withParts(regular,shapes)
}
const homeGrid=()=>desktopGrid(undefined,state.pages[homeIndex()])
let layoutKey=''
const gridKey=m=>[m.width,m.height,m.w,m.h,m.cols,m.rows,...m.blocked].join('/')
// Windows desktop. Folders and websites share the same footprint, even when
// the phone view stores an expanded folder. Widgets reserve their real bounds.
function freeCanvas(el,page,measureOnly=false){
 const size=tileSize(),available=Math.max(4,el.parentElement.clientWidth-20),h=size.h
 const gap=innerWidth<=480?4:({compact:4,balanced:8,wide:18}[state.iconSpacing]??8)
 const w=Math.max(1,Math.min(available,size.w,innerWidth<=480&&state.desktopIconSize!=='large'?Math.floor((available+gap)/4)-gap:available))
 const stepX=w+gap,pitch=h+gap,top=12
 const visible=page.items.filter(x=>!Core.tileHidden(x,'tablet'))
 const manual=page.autoArrange?[]:visible.filter(x=>x.pos)
 const {width,cols,column,projected}=FreeArrange.lattice(available,w,gap,manual)
 const area=phoneRect(pages)
 const left=(innerWidth-width)/2
 const widgets=new Map(),records=new Map((state.placements||[]).map(row=>[row.uid,row]))
 const pad=Math.min(16,innerWidth*.035)
 const widgetArea={left:pad-left,top:Math.min(68,innerHeight*.1)-area.top,
  right:innerWidth-pad-left,bottom:innerHeight-20-area.top}
 const blocks=Minimal.desktopWidgets().filter(r=>!r.target||page.uid===r.target.uid).map(r=>{
  const item=records.get(r.uid),p={x:r.left-left,y:r.top-area.top,w:r.right-r.left,h:r.bottom-r.top,widget:true}
  if(item)widgets.set(item,p)
  return {item,p}
 })
 function avoidWidgets(p,except){
  const gap=p.widget?20:6,right=p.x+(p.w??w),bottom=p.y+(p.h??h)
  if(p.widget&&(p.x<widgetArea.left-.01||right>widgetArea.right+.01||
     p.y<widgetArea.top-.01||bottom>widgetArea.bottom+.01))return Infinity
  let y=p.y
  for(const {item,p:q} of blocks){
   if(!except?.has(item)&&p.x<q.x+q.w+gap-.01&&right>q.x-gap+.01&&
      p.y<q.y+q.h+gap-.01&&bottom>q.y-gap+.01)y=Math.max(y,q.y+q.h+gap)
  }
  return y
 }
 const blocked=(p,except)=>avoidWidgets(p,except)>p.y
 const auto=DeskGrid.ordered(page.autoArrange?visible:visible.filter(x=>!x.pos))
 const rows=Math.max(1,Math.floor((area.height-2*top+gap)/pitch))
 // Allow the last line to scroll clear of the desktop switcher. A short
 // column at the far left still uses the whole height of the viewport.
 const rail=state.pages.length>1?Math.min(.72*innerWidth,6+state.pages.reduce((n,p)=>n+(p.name||p.toolbar?114:39),0)):0
 const spots=[]
 let strip=0
 function more(){
  // Fill down the left edge, then to the right. A full viewport continues
  // below it instead of silently adding or switching desktops.
  const first=strip++*rows
  for(let c=0;c<cols;c++)for(let r=first;r<first+rows;r++){
   const p={x:c*stepX,y:top+r*pitch}
   if(!blocked(p))spots.push(p)
  }
 }
 more()
 const last=auto.reduce((n,x)=>Math.max(n,(x.slot??0)+1),0)
 const compact=page.autoArrange||last>Math.max(visible.length*2,spots.length*4,64)
 const count=compact?visible.length:Math.max(visible.length,last)
 while(spots.length<count)more()
 const positionHeight=manual.length?page.freeHeight||0:0
 // An old canvas height only locates legacy items. Deleting the last row
 // must also remove its empty scroll range.
 const height=Math.max(area.height,h+top*2)
 const m={width,height,w,h,cols,stepX,span:width,pitch,top,visibleRows:rows,blocked,projected,placed:new Map(),spots,large:new Set(),
  widgets,widgetArea,left,offsetY:area.top,viewport:area.height,positionHeight,scrollable:true}
 const key=p=>Math.round((p.y-top)/pitch)*cols+Math.round(p.x/stepX)
 const occupied=m.atCell=new Map()
 m.tileOf=new Map()
 m.spot=index=>{
  while(index>=spots.length)more()
  return spots[index]
 }
 m.key=key
 function placeAt(item,p){
  m.placed.set(item,p)
  occupied.set(key(p),item)
  const nearRail=rail&&p.x+w>(width-rail)/2&&p.x<(width+rail)/2
  m.height=Math.max(m.height,p.y+h+(nearRail?48:top))
 }
 // Old backups use proportional coordinates. Keep hand-placed runs together
 // on narrow screens, align to the closest column and never edit on resize.
 const points=manual.map(item=>{
  const p=point(item,m)
  if(item.desktopCell)p.x=column(item)*stepX
  return [item,p]
 })
 const shape={width:cols*stepX,w:stepX,h:pitch}
 const tails=new Map()
 for(const line of FreeArrange.manualLines(shape,points)){
  const cells=line.map(([item,p])=>[item,FreeArrange.snap(m,p,true)])
  let dy=0
  for(const [,p] of cells)dy=Math.max(dy,(tails.get(p.x)??p.y)-p.y)
  while(cells.some(([,p])=>blocked({x:p.x,y:p.y+dy})))dy+=pitch
  for(const [item,p] of cells){
   const target={x:p.x,y:p.y+dy}
   // An imported pair can straddle a floating point rounding boundary.
   while(occupied.has(key(target))||blocked(target))target.y+=pitch
   const desired=item.desktopCell?point(item,m):FreeArrange.snap(m,point(item,m),true)
   if(target.x!==desired.x||target.y!==desired.y)m.projected=true
   placeAt(item,target)
   tails.set(p.x,target.y+pitch)
  }
 }
 // Claim still-valid automatic slots before filling holes. Moving one icon
 // must not shuffle other shortcuts before or after release.
 const pending=[]
 for(const [i,item] of auto.entries()){
  const p=spots[compact?i:item.slot]
  if(p&&!occupied.has(key(p)))placeAt(item,p)
  else pending.push(item)
 }
 m.projected||=!!pending.length||compact
 let cursor=0
 for(const item of pending){
  while(cursor>=spots.length||occupied.has(key(spots[cursor]))){
   if(cursor>=spots.length)more()
   else cursor++
  }
  placeAt(item,spots[cursor++])
 }
 if(!measureOnly)applyCanvas(el,m)
 return m
}
function applyCanvas(el,m){
 // The sheet centres this exact span. Rendering, hit-testing, previews and
 // persisted ratios all share the same local zero and the same last cell.
 el.style.width=m.width+'px'
 el.parentElement.style.height=Math.ceil(m.height)+'px'
 el.classList.toggle('longDesktop',m.placed.size>Math.max(240,m.cols*m.visibleRows*2))
}
// Both one-shot and persistent arrangement use the same unobstructed cells.
function freeOrder(page,m,compare){
 const items=DeskGrid.ordered(page.items.filter(x=>!Core.tileHidden(x,'tablet')))
 if(compare)items.sort(compare)
 return new Map(items.map((item,i)=>[item,m.spots[i]]))
}
function freeCoords(m,p){
 const ratio=(n,max)=>Math.max(0,Math.min(1,n/Math.max(1,max)))
 return [ratio(p.x,m.width-(p.w??m.w)),ratio(p.y,m.height-(p.h??m.h))]
}
function pinFreePositions(page,m,positions){
 const bottom=FreeArrange.bounds(m,positions).bottom
 if(bottom>m.height+.01)page.freeHeight=Math.ceil(bottom)
 const target={...m,height:Math.max(m.height,Math.ceil(bottom))}
 for(const [item,p] of positions)setFreePoint(item,freeCoords(target,p),target)
 delete page.autoArrange
 return target
}
// Check a drop against the projected layout before saving. Moving one icon
// after a resize must not convert every automatic bookmark into a fixed cell.
function stableFreeEdits(el,m,edits){
 if(!m.projected)return edits
 const page=el.model
 for(let pass=0;pass<2;pass++){
  const items=page.items.map(item=>edits.has(item)?setFreePoint({...item},edits.get(item),m):item)
  // A shortcut dragged out of a folder is not a top-level item yet.
  for(const [item,pos] of edits)if(!m.placed.has(item))items.push(setFreePoint({...item},pos,m))
  const next=freeCanvas(el,{...page,items},true)
  const before=edits.size
  for(const [item,p] of m.placed){
   if(edits.has(item))continue
   const q=next.placed.get(item)
   if(q?.x!==p.x||q.y!==p.y)edits.set(item,freeCoords(m,p))
  }
  if(edits.size===before)return edits
 }
 // Mixed legacy rows can displace a second row on every pass. Bound the
 // work, keeping normal automatic slots dynamic even in this fallback.
 for(const [item,p] of m.placed)if(!edits.has(item)&&(item.pos||m.spots[item.slot]!==p))
  edits.set(item,freeCoords(m,p))
 return edits
}
// Sorting only changes positions. Reuse the same validated relayout as a
// resize, retaining decoded artwork, focus and the current scroll offset.
function commitDesktopOrder(){
 return commitView(()=>{if(!windowsDesktop()||!resizeFree())paint()})
}
function setFreeAuto(on){
 const page=current()
 if(state.snapGrid||!page||state.layout!=='tablet'||drag||opened)return false
 const undo=snapshot()
 if(on)page.autoArrange=true
 else delete page.autoArrange
 DeskBatch.clear()
 if(!commitDesktopOrder())return false
 if(studio.open)LayoutHistory.record(undo)
 else msg(on?'已开启自动排列':'已恢复手动布局',undo)
 return true
}
function tidyFreeOnce(compare){
 const el=pages.children[sheetIndex]?.firstElementChild,page=current()
 if(state.snapGrid||el?.model!==page||drag||opened)return
 const m=el.metrics,next=freeOrder(page,m,compare)
 if(!next?.size)return
 const undo=snapshot()
 DeskBatch.clear()
 pinFreePositions(page,m,next)
 if(commitDesktopOrder())msg('已整理当前桌面',undo)
}
function folderSizeLabel(x){return x.largeFolder?'缩小文件夹':'放大文件夹'}
function resizeFolder(x){
 const page=current()
 if(drag||!state.full||state.layout!=='tablet'||!x.items||!page.items.includes(x))return
 const undo=snapshot()
 if(opened)closeFolder()
 if(typeof freezeVisibleCells==='function')freezeVisibleCells(page)
 if(x.largeFolder)delete x.largeFolder
 else x.largeFolder=true
 // If the surrounding widgets leave no 2×2 space, follow the folder
 // onto its continuation rather than leaving the user on an empty sheet.
 if(state.snapGrid){
  const grid=desktopGrid(undefined,page)
  const sheets=DeskGrid.partition(grid,page.items.filter(item=>!Core.tileHidden(item,'tablet')))
  const host=sheets.find(s=>s.items.includes(x))
  if(host)parts.set(page,host.part)
 }
 if(!draw())return
 const tile=folderButton(pages.children[sheetIndex],x)?.closest('.app')
 const compact=x.largeFolder&&!tile?.classList.contains('largeFolder')
 msg(compact?'可用空间不足，暂时按小文件夹显示':x.largeFolder?'已放大文件夹':'已缩小文件夹',undo)
}
function folderBox(m){
 return {w:m.w+m.width/m.cols,h:m.h+m.pitch}
}
function sizeFolder(el,m){
 const {w,h}=folderBox(m)
 el.classList.add('largeFolder')
 el.style.width=w+'px'
 el.style.height=h+'px'
 el.style.setProperty('--folder-edge',Math.min(w-8,h-25)+'px')
}
function largePreview(glyph,visible,appendIcon){
 const children=state.snapGrid?DeskGrid.ordered(visible):visible
 for(const child of children.slice(0,8))glyph.append(previewCell(child,appendIcon))
 if(children.length>8){
  const more=document.createElement('span')
  more.className='folderMore'
  more.setAttribute('aria-hidden','true')
  // Render the first overflow site on top. The whole stack opens the
  // folder, so none of the smaller marks become accidental launch links.
  for(const child of children.slice(8,11).reverse())more.append(previewCell(child,appendIcon))
  glyph.append(more)
 }
}
// Keep real links outside the folder button. In edit and multi-search
// modes the entire face returns to being a single folder target.
function folderLinks(tile){
 tile.querySelector('.folderQuick')?.remove()
 const b=tile.querySelector('.launch')
 const quick=document.createElement('div')
 quick.className='folderQuick'
 for(const cell of b.querySelectorAll('.stack>i')){
  const child=cell.previewItem
  const link=document.createElement(child.url&&!viaTouchTiles?'a':'button')
  if(viaTouchTiles&&child.url)link.setAttribute('role','link')
  configure(link,child)
  link.draggable=false
  link.setAttribute('aria-label',child.name)
  link.onpointerdown=b.onpointerdown
  link.oncontextmenu=b.oncontextmenu
  link.onclick=e=>{
   if(isDragClick(e,tile)){e.preventDefault();return}
   activate(e,link,child,tile.item)
  }
  quick.append(link)
 }
 if(quick.childElementCount)tile.append(quick)
}
function renameShortcut(item,name){
 const quick=[...pages.querySelectorAll('.folderQuick>*')].find(b=>b.member===item)
 if(quick){quick.setAttribute('aria-label',name);configure(quick,item)}
}
let sheetIndex=0
// One free desktop can be many viewports tall. Keep a separate offset
// per source and desktop, including across sync's replacement of the model.
// Never persist a scroll gesture to the user's configuration.
const freeScroll=new Map()
function rememberFreeScroll(){
 const sheet=pages.children[sheetIndex]
 // Only the grid editor scales its sheets. A free desktop keeps its
 // scrollable canvas while widgets are being edited.
 if(!sheet?.freeKey||drag||pages.hidden||!pages.clientHeight)return
 const view=phoneRect(pages),rect=phoneRect(sheet)
 // Don't record a half-visible page during a swipe or a smooth jump.
 if(Math.abs(view.left-rect.left)>1||rect.top>view.top+1||rect.bottom<view.bottom-1)return
 const top=Math.max(0,Math.round(view.top-rect.top))
 freeScroll.delete(sheet.freeKey)
 if(top)freeScroll.set(sheet.freeKey,top)
 if(freeScroll.size>250)freeScroll.delete(freeScroll.keys().next().value)
}
function freeScrollTop(sheet){
 const saved=sheet.freeKey&&freeScroll.get(sheet.freeKey)
 return saved?Math.min(saved,Math.max(0,sheet.offsetHeight-phoneHeight())):0
}
function updateDock(active=sheetIndex,preview=false){
 if(organizing&&!preview)phoneEditor()?.sync(active)
 const rail=$('#pager'),button=rail.children[active]
 const previous=rail.querySelector('.current')
 if(previous!==button){
  previous?.classList.remove('current')
  previous?.setAttribute('aria-current','false')
  button?.classList.add('current')
  button?.setAttribute('aria-current','true')
 }
 if(!button)return
 if(horizontalSheets())rail.scrollLeft=button.offsetLeft+(button.offsetWidth-rail.clientWidth)/2
 else rail.scrollTop=button.offsetTop+(button.offsetHeight-rail.clientHeight)/2
}
// Long grids keep their scroll geometry and drop slots. Create the tiles
// before a navigation or drop, or as the sheet scrolls into view.
function mountSheet(sheet,appendIcon,limit=Infinity){
 if(!sheet?.pending)return
 const plane=sheet.firstElementChild,items=plane.metrics.items
 // Deferred sheets are grids with visible items only. A swipe can finish
 // an idle batch immediately without replacing any tiles already prepared.
 const start=plane.childElementCount
 appendTiles(plane,items.slice(start,start+limit),appendIcon||siteIcon.renderer())
 if(plane.childElementCount<items.length)return
 sheet.pending=false
 nearby.unobserve(sheet)
}
const nearby=new IntersectionObserver(entries=>{
 for(const entry of entries)if(state.full&&entry.target.isConnected&&entry.intersectionRatio>0)mountSheet(entry.target)
},{root:pages,threshold:.01})
// Home only selects the start screen. Every placement travels with its own sheet.
let widgetSheet
const assignedSheets=new Map()
function widgetScreen(id){return assignedSheets.get(id)}
function resolveWidgetScreens(){
 assignedSheets.clear()
 const byPage=new Map()
 for(const sheet of pages.children){
  if(sheet.page==null)continue
  const key=state.pages[sheet.page].uid
  if(!byPage.has(key))byPage.set(key,[])
  byPage.get(key).push(sheet)
 }
 for(const row of state.placements||[]){
  const list=byPage.get(row.page)
  if(list)assignedSheets.set(row.uid,list.findLast(s=>s.screenPart<=row.part)||list[0])
 }
}
function syncPageWidgets(movement){
 const follows=state.full&&state.layout==='tablet'&&widgetSheet?.isConnected
 const horizontal=horizontalSheets()
 const origins=follows?(movement?.home||widgetOrigin(horizontal,0)):null
 const size=movement?.size||(horizontal?innerWidth:phoneHeight())
 for(const [id,el] of pageWidgets){
  if(el.classList.contains('movingWidget'))continue
  const sheet=widgetScreen(id)
  if(!movement&&organizing&&phoneEditor()?.landing(sheet))continue
  const home=origins?.get(sheet)
  const x=home?home.x+(horizontal?movement?.shift||0:0):0
  const y=home?home.y+(horizontal?0:movement?.shift||0):0
  const carried=phoneEditor()?.sorting()&&el.classList.contains('carried')
  const hide=!!home&&!carried&&(horizontal?x+home.width<=.5||x>=size-.5:y+home.height<=.5||y>=size-.5)
  if(hide!==el.inert){
   if(hide&&el===q.form){
    hidePanel()
    if(el.contains(document.activeElement))document.activeElement.blur()
   }
   el.inert=hide
  }
  if(carried)continue
  const shift=(x||y)&&!hide?x+'px'+(y?' '+y+'px':''):''
  if(el.style.translate!==shift)el.style.translate=shift
 }
}
// Prepare at most one adjacent grid per idle slice. Avoid building a whole
// screen on the first touch move. A fast gesture can still mount on demand.
let warmTask
function cancelWarmup(){
 if(warmTask!=null)cancelIdleCallback(warmTask)
 warmTask=null
}
function warmNeighbours(){
 cancelWarmup()
 if(!window.requestIdleCallback)return
 const sheet=pages.children[sheetIndex]
 const pending=[sheet?.nextElementSibling,sheet?.previousElementSibling].filter(s=>s?.pending)
 if(!pending.length)return
 const until=performance.now()+2400
 function next(deadline){
  warmTask=null
  if(!state.full||drag||pageSwipe.active()||pages.children[sheetIndex]!==sheet||document.hidden)return
  // A high-refresh display may never have a four-millisecond idle window.
  // Use short gaps for a few icons and always yield before the next batch.
  const budget=deadline.timeRemaining()
  if(deadline.didTimeout||budget>=.5)mountSheet(pending[0],null,deadline.didTimeout?4:Math.min(12,Math.ceil(budget*2)))
  if(!pending[0].pending)pending.shift()
  if(pending.length&&performance.now()<until)warmTask=requestIdleCallback(next,{timeout:120})
 }
 warmTask=requestIdleCallback(next,{timeout:120})
}
function selectSheet(i){
 const sheet=pages.children[i]
 mountSheet(sheet)
 // Tab must reach the switcher, not focus a link on a hidden desktop
 // and force the browser to scroll horizontally to reveal that link.
 if(!state.snapGrid){
  const previous=pages.children[sheetIndex]
  if(previous&&previous!==sheet)previous.inert=true
  sheet.inert=false
 }
 const changed=i!==sheetIndex
 sheetIndex=i
 pages.classList.toggle('addingPage',sheet.classList.contains('addSheet'))
 if(state.pages[sheet.page]){
  state.page=sheet.page
  parts.set(current(),sheet.screenPart)
 }
 if(changed&&!drag&&deskBatch()?.active()){
  // A cancelled drag returns to the selection's owner. Validate against
  // the destination before dropping a normal desktop's selection.
  if(!organizing)DeskBatch.sync()
  else if(DeskBatch.hasWidgets())DeskBatch.clear()
  else DeskBatch.arrange.close()
 }
 updateDock()
 warmNeighbours()
}
function goPhonePage(i,smooth,top=false){
 const sheet=pages.children[i]
 if(!sheet)return
 // Removing panning restores native snap. Preserve the actual interrupted
 // frame so a second key press or pager click continues from that position.
 const from=smooth&&pageSwipe.active()?pages[horizontalSheets()?'scrollLeft':'scrollTop']:undefined
 pageSwipe.stop()
 rememberFreeScroll()
 if(top||i===sheetIndex)freeScroll.delete(sheet.freeKey)
 closeFolder()
 selectSheet(i)
 scrollSheet(sheet,smooth,from)
}
function sheetPosition(sheet){
 const panel=phoneRect(sheet),viewport=phoneRect(pages)
 return horizontalSheets()?{left:Math.round(panel.left-viewport.left+pages.scrollLeft),top:0}:
  {top:Math.round(panel.top-viewport.top+pages.scrollTop)}
}
function scrollSheet(sheet,smooth,from){
 const pos=sheetPosition(sheet)
 pos.top+=freeScrollTop(sheet)
 // A horizontal turn should never fly through a long column of bookmarks.
 if(horizontalSheets()&&Math.abs(pos.top-pages.scrollTop)>1)smooth=false
 if(smooth&&motionEnabled())return pageSwipe.glide(horizontalSheets()?pos.left:pos.top,from)
 pages.scrollTo({...pos,behavior:'instant'})
 syncPageWidgets()
}
// The two end caps belong only to the editor. They never enter state.pages
// or participate in a drag, backup, home-screen lookup or grid partition.
function syncAddSheets(show=organizing){
 if(!state.full||state.layout!=='tablet'||!pages.childElementCount)return
 const rail=$('#pager')
 const present=pages.firstElementChild.classList.contains('addSheet')
 const wanted=state.snapGrid&&show&&state.pages.length<250&&!drag?.moved
 if(present===wanted)return
 pageSwipe.stop()
 if(wanted){
  for(const before of [true,false]){
   const label=before?'在最前面新建桌面':'在最后面新建桌面'
   const sheet=document.createElement('section')
   sheet.className='sheet addSheet'
   const add=document.createElement('button')
   add.title=label
   add.setAttribute('aria-label',label)
   add.innerHTML=icon('plus')
   add.onclick=()=>{
    if(!organizing||drag||!sheet.isConnected||state.pages.length>=250)return
    const undo=snapshot()
    const page={uid:Core.uid(),items:[]}
    if(before){
     state.home??={uid:state.pages[0].uid,part:0}
     state.pages.unshift(page)
     state.page=0
    }else state.page=state.pages.push(page)-1
    delete state.barOnly
    if(draw())LayoutHistory.record(undo)
   }
   sheet.append(add)
   const nav=document.createElement('button')
   nav.className='addDot'
   nav.setAttribute('aria-current','false')
   nav.setAttribute('aria-label',label)
   nav.innerHTML=icon('plus')
   nav.onclick=()=>goPage(before?0:pages.childElementCount-1)
   if(before){pages.prepend(sheet);rail.prepend(nav)}
   else{pages.append(sheet);rail.append(nav)}
  }
  sheetIndex++
 }else{
  for(const el of [pages,rail]){
   el.firstElementChild.remove()
   el.lastElementChild.remove()
  }
  sheetIndex=Math.max(0,Math.min(pages.childElementCount-1,sheetIndex-1))
 }
 selectSheet(sheetIndex)
 scrollSheet(pages.children[sheetIndex],false)
}
function phoneScreenMenu(e,sheet){
 const p=state.pages[sheet.page]
 const i=[...pages.children].indexOf(sheet)
 if(!p||i<0||drag||opened)return
 const onPage=fn=>()=>{
  if(!sheet.isConnected||state.pages[sheet.page]!==p)return
  goPage(i,false)
  fn()
 }
 DeskContext.show(e,[
  ['新建桌面','newScreen',createDesktop],
  !state.snapGrid&&!p.toolbar&&['重命名桌面','desktopName',()=>WindowsDesk.renamePage(p)],
  i!==homeSheet()&&['设为主屏','home',onPage(setCurrentHome)],
  !state.snapGrid&&i>0&&['向左移动','left',()=>reorderDesktop(i,i-1)],
  !state.snapGrid&&i+1<state.pages.length&&['向右移动','right',()=>reorderDesktop(i,i+1)],
  state.snapGrid&&p.items.length&&['自动整理','layout',onPage(tidyDesktop)],
  !state.snapGrid&&!p.autoArrange&&p.items.some(x=>!Core.tileHidden(x,'tablet'))&&
   ['整理一次','layout',onPage(tidyFreeOnce)],
  !state.snapGrid&&[p.autoArrange?'关闭自动排列':'自动排列图标','grid',onPage(()=>setFreeAuto(!p.autoArrange))],
  !state.snapGrid&&p.items.filter(x=>!Core.tileHidden(x,'tablet')).length>1&&
   ['整理本屏…','layout',onPage(()=>DeskBatch.arrange.tidy(e))],
  pageRemoval(p)&&[pageRemoval(p),'trash',onPage(()=>deleteDesktop(p)),true]
 ])
}
// On resize a free page still owns the same tiles. Keep decoded icons,
// focus, and the current scroll position instead of recreating the launcher.
function resizeFree(){
 if(pages.hidden||pageSwipe.active()||pages.children.length!==state.pages.length||
    !pages.children[sheetIndex]||document.body.classList.contains('deskGrid'))return false
 const sheets=[...pages.children]
 if(sheets.some((sheet,i)=>!sheet.freeKey||sheet.firstElementChild?.model!==state.pages[i]))return false
 rememberFreeScroll()
 const plans=sheets.map(sheet=>{
  const el=sheet.firstElementChild
  return freeCanvas(el,el.model,true)
 })
 for(const [i,sheet] of sheets.entries()){
  const el=sheet.firstElementChild,m=plans[i]
  if(el.childElementCount!==m.placed.size)return false
  for(const tile of el.children){
   if(!m.placed.has(tile.item)||m.large.has(tile.item)!==el.metrics.large.has(tile.item))return false
  }
 }
 for(const [i,sheet] of sheets.entries()){
  const el=sheet.firstElementChild,m=plans[i]
  const previous=el.metrics
  el.metrics=m
  applyCanvas(el,m)
  for(const tile of el.children){
   m.tileOf.set(tile.item,tile)
   if(m.large.has(tile.item))sizeFolder(tile,m)
   else if(previous.w!==m.w)tile.style.width=m.w+'px'
   const from=previous.placed.get(tile.item),to=m.placed.get(tile.item)
   if(from?.x!==to.x||from.y!==to.y)place(tile,to)
  }
 }
 updateDock()
 scrollSheet(sheets[sheetIndex],false)
 return true
}
function renderPhone(rail){
 rememberFreeScroll()
 const grid=state.snapGrid?homeGrid():null
 layoutKey=grid?.capacity?gridKey(grid):''
 document.body.classList.toggle('deskGrid',!!grid?.capacity)
 const previous=parkedPhone
 parkedPhone=null
 if(previous&&previous.model===state&&previous.version===saved&&previous.grid===layoutKey&&
    previous.width===innerWidth&&previous.height===innerHeight&&previous.iconsAllowed===Platform.icons?.allowed&&
    previous.page===current()&&previous.sheet===pages.children[sheetIndex]){
  widgetSheet=previous.home
  resolveWidgetScreens()
  for(const sheet of pages.children)if(sheet.pending)nearby.observe(sheet)
  if(previous.query!==enhanced())refreshActions()
  selectSheet(sheetIndex)
  scrollSheet(previous.sheet,false)
  syncAddSheets()
  return
 }
 const appendIcon=siteIcon.renderer(pages)
 pages.replaceChildren();rail.replaceChildren()
 pages.classList.toggle('horizontal',horizontalSheets())
 rail.classList.toggle('horizontal',horizontalSheets())
 rail.classList.toggle('atLeft',!horizontalSheets()&&state.dotsLeft)
 const index=renderDeskPages(grid,appendIcon)
 selectSheet(index)
 scrollSheet(pages.children[index],false)
 syncAddSheets()
}
function tidyDesktop(){
 const undo=snapshot()
 const page=current()
 DeskGrid.ordered(page.items).forEach((item,i)=>{
  delete item.anchor
  item.slot=i
 })
 parts.set(page,0)
 if(draw())msg('已整理当前桌面',undo)
}
function pinToCell(item,m,n){
 item.slot=DeskGrid.slotOf(m,n)
 item.anchor=[m.cols,m.rows,n]
}
function nextGridSlot(m,container,used){
 for(const n of m.cells.values())used.add(DeskGrid.slotOf(m,n))
 if(m.covered)for(const n of m.covered.keys())used.add(DeskGrid.slotOf(m,n))
 let i=DeskGrid.slotStart(m,parts.get(container)||0)
 while(used.has(i))i++
 return i
}
function showInsertedItem(container,item){
 const grid=desktopGrid(undefined,container)
 if(grid.capacity)parts.set(container,DeskGrid.partOf(grid,item.slot))
}
function homeSheet(){
 const page=homeIndex(),part=state.home?.part??0
 // Match renderDeskPages when a wider grid reduces the number of screens.
 let target=-1
 for(const [i,s] of Array.from(pages.children).entries()){
  if(s.page===page&&(target<0||s.screenPart<=part))target=i
 }
 return target
}
function blankPageLabel(p){
 if(!p||p.toolbar||state.pages.length<2||pageWidgetCount(p))return ''
 if(!p.items.length)return '删除空白桌面'
 // A legacy edit-mode removal could leave the whole page hidden. Offer
 // deletion with a warning, never silently discard those hidden items.
 return p.items.every(item=>Core.tileHidden(item,'tablet'))?'删除桌面（含隐藏项）':''
}
function editableEmptyPage(){
 if(!organizing||currentStyleId()!=='tablet'||drag||opened)return
 const sheet=pages.children[sheetIndex],p=current()
 // Editor end caps and continuation screens aren't separate stored desktops.
 if(sheet?.page===state.page&&blankPageLabel(p))return p
}
function screenLabel(p,part,number){
 if(!state.snapGrid&&!p.toolbar)return p.name||'桌面 '+number
 return p.toolbar?'收藏夹栏副本'+(part?' · '+(part+1):''):'第 '+number+' 屏'
}
// A desktop and all its continuation screens move as one. Keep mounted
// tiles, pending grids, the home sheet and the current screen by identity.
function reorderDesktop(from,to,label=''){
 if(from===to||!state.pages[from]||!state.pages[to])return false
 const currentPage=current(),cards=[...pages.children],selected=cards[sheetIndex]
 const rail=$('#pager'),dots=[...rail.children]
 const anchor=from<to?cards.findLastIndex(s=>s.page===to)+1:cards.findIndex(s=>s.page===to)
 return LayoutHistory.commit(label,()=>{
  state.home??={uid:state.pages[0].uid,part:0}
  const [page]=state.pages.splice(from,1)
  state.pages.splice(to,0,page)
  state.page=state.pages.indexOf(currentPage)
 },()=>{
  for(const [i,sheet] of cards.entries()){
   if(sheet.page!==from)continue
   pages.insertBefore(sheet,cards[anchor]??null)
   rail.insertBefore(dots[i],dots[anchor]??null)
  }
  const indices=new Map(state.pages.map((p,i)=>[p,i]))
  let number=0
  for(const [i,sheet] of [...pages.children].entries()){
   if(sheet.page==null)continue
   const model=sheet.firstElementChild.model
   sheet.page=indices.get(model)
   const name=screenLabel(model,sheet.screenPart,++number)
   sheet.setAttribute('aria-label',name)
   rail.children[i].setAttribute('aria-label',name+(sheet===widgetSheet?'，主屏':''))
   if(!state.snapGrid)WindowsDesk.nameButton(rail.children[i],model,i)
  }
  selectSheet([...pages.children].indexOf(selected))
  scrollSheet(selected,false)
 })
}
function appendSheet(p,page,m,draft=false,appendIcon,defer=false){
 const sheet=document.createElement('section'),plane=document.createElement('div'),nav=document.createElement('button')
 const index=pages.childElementCount
 const label=draft?'新桌面':screenLabel(p,m?.part,index+1)
 sheet.page=page;sheet.screenPart=m?.part||0
 if(!state.snapGrid){
  sheet.inert=true
  if(!draft)sheet.freeKey=Core.siteSource(state)+'/'+p.uid
 }
 sheet.className='sheet';sheet.setAttribute('aria-label',label);plane.className='plane'
 if(m)plane.style.width=m.width+'px'
 else{
  if(!state.snapGrid){
   plane.style.width='calc(100% - '+(horizontalSheets()?20:42)+'px)'
  }
  sheet.inset=0
 }
 sheet.append(plane);pages.append(sheet)
 if(defer){
  sheet.pending=true
  plane.model=p;plane.metrics=m
  nearby.observe(sheet)
 }else layout(plane,p,m||(!state.snapGrid?freeCanvas(plane,p):null),appendIcon)
 nav.innerHTML='<b></b>';nav.setAttribute('aria-label',label);nav.onclick=()=>goPage([...pages.children].indexOf(sheet))
 if(!state.snapGrid)WindowsDesk.nameButton(nav,p,index)
 nav.setAttribute('aria-current','false')
 nav.classList.toggle('draft',draft)
 if(!draft&&typeof DeskContext!=='undefined')nav.oncontextmenu=e=>DeskContext.screenMenu(e,sheet)
 $('#pager').append(nav)
 return index
}
function renderDeskPages(grid,appendIcon){
 const defer=grid?.capacity&&state.pages.reduce((n,p)=>n+p.items.length,0)>4*grid.capacity
 const homePage=homeIndex()
 const assigned=new Set((state.placements||[]).map(row=>row.page))
 const widgets=grid&&assigned.size?Minimal.desktopWidgets():null
 let active=0
 for(const [i,p] of state.pages.entries()){
  const metrics=i===homePage?grid:widgets&&assigned.has(p.uid)?desktopGrid(widgets,p):grid?.profile?.regular||grid
  const list=metrics?.capacity?DeskGrid.partition(metrics,p.items.filter(x=>!Core.tileHidden(x,state.layout))):[null]
  for(const [j,m] of list.entries()){
   const index=appendSheet(p,i,m,false,appendIcon,defer)
   if(state.page===i&&(!j||m.part<=currentPart()))active=index
  }
 }
 mountSheet(pages.children[active],appendIcon)
 const home=homeSheet()
 widgetSheet=pages.children[home]
 resolveWidgetScreens()
 if(home>=0){
  const nav=$('#pager').children[home]
  nav.firstElementChild.classList.add('homeMark')
  if(state.snapGrid)nav.title='主屏'
  nav.setAttribute('aria-label',nav.getAttribute('aria-label')+'，主屏')
 }
 return active
}
// A drag can visit one new screen. It has no place in storage until a valid
// drop, so Escape, pointer cancellation and returning to another page are safe.
function flipWhileDragging(d,next){
 if(d!==drag||d.released||opened||state.layout!=='tablet'||next<0||next===d.turn?.next)return
 if(next===pages.childElementCount&&!d.draft&&state.pages.length<250){
  d.draft={uid:Core.uid(),items:[]}
  const grid=state.snapGrid&&homeGrid().capacity?desktopGrid(undefined,d.draft):null
  appendSheet(d.draft,state.pages.length,grid?.capacity?DeskGrid.partition(grid,[])[0]:null,true)
 }
 const sheet=pages.children[next]
 if(!sheet)return
 // Scroll the live track underneath the pointer ghost. While the track
 // moves, cells passing under the pointer must not merge or shift.
 if(d.turn)cancelAnimationFrame(d.turn.frame)
 pageSwipe.stop()
 resetShift(d)
 markDrop(d)
 d.preview?.remove()
 d.ghost.classList.remove('blocked')
 mountSheet(sheet)
 const horizontal=horizontalSheets(),axis=horizontal?'scrollLeft':'scrollTop'
 pages.classList.add('panning')
 const start=pages[axis],end=sheetPosition(sheet)[horizontal?'left':'top']
 const turn=d.turn={next,home:widgetOrigin(horizontal,start),horizontal,size:horizontal?innerWidth:phoneHeight()}
 const started=performance.now()
 function tick(now){
  if(d!==drag||turn!==d.turn)return
  const t=Math.max(0,(now-started)/250)
  if(t<1&&motionEnabled()){
   const offset=start+(end-start)*t*t*(3-2*t)
   pages[axis]=offset
   turn.shift=-offset
   syncPageWidgets(turn)
   turn.frame=requestAnimationFrame(tick)
   return
  }
  d.turn=null
  pages[axis]=end
  pages.classList.remove('panning')
  selectSheet(next)
  if(horizontal)pages.scrollTop=freeScrollTop(sheet)
  syncPageWidgets()
  updateDrop(d,d.releaseDot)
  if(d.released)dropTile(d)
 }
 if(!motionEnabled()||Math.abs(end-start)<1)tick(started+250)
 else turn.frame=requestAnimationFrame(tick)
}
function hoverEdge(d,dot){
 const {x,y}=d.pointer
 if(!state.snapGrid){
  if(opened||d.turn||dot)return d.scroller?.stop()
  d.scroller??=WindowsDesk.edgeScroll(()=>{if(d===drag&&d.pointer)updateDrop(d)})
  d.scroller.move(x,y)
  return
 }
 const step=horizontalSheets()?
  (x>d.bounds.right-24?1:x<d.bounds.left+24?-1:0):
  (y>d.bounds.bottom-24?1:y<d.bounds.top+24?-1:0)
 const zone=opened||state.layout!=='tablet'?null:dot||step
 // Only turn once until the user leaves this edge. Holding a pointer still
 // should not carry an icon through every page or create extra desktops.
 if(d.zone===zone)return
 clearTimeout(d.edge);d.zone=zone
 if(!zone||d.extra)return
 const next=dot?[...$('#pager').children].indexOf(dot):(d.turn?.next??sheetIndex)+step
 if(next!==(d.turn?.next??sheetIndex))d.edge=setTimeout(()=>flipWhileDragging(d,next),380)
}
function startPhoneDrag(d){
 syncAddSheets(false)
 d.startSheet=sheetIndex
 if(!state.snapGrid)d.startScroll=pages.scrollTop
 d.bounds=document.querySelector('main').getBoundingClientRect()
}
function cancelPhoneTurn(d){
 d.scroller?.stop()
 if(!d.turn)return
 cancelAnimationFrame(d.turn.frame)
 pages.classList.remove('panning')
}
function restorePhoneDrag(d,revert){
 if(revert&&(d.turn||d.startSheet!==sheetIndex))goPage(d.startSheet,false)
 if(revert&&d.startScroll!=null)pages.scrollTop=d.startScroll
 if(d.draft){pages.lastElementChild.remove();$('#pager').lastElementChild.remove()}
}
function startTileSwipe(e,d){
 const horizontal=Math.abs(e.clientX-d.x)>Math.abs(e.clientY-d.y)
 if(horizontal===horizontalSheets()&&pageSwipe.start(e,{clientX:d.x,clientY:d.y,timeStamp:d.timeStamp}))pageSwipe.move(e)
}
function swapAcrossSheets(d,el,other){
 // A full destination can still exchange a tile with the vacated desktop cell.
 // Never send another app into a folder or create a duplicate behind the user's back.
 const source=d.el.metrics,from=source?.cells?.get(d.item)
 if(el===d.el||!source?.size||from==null||!state.pages.includes(d.src))return
 if(el.model!==d.src&&repeatBlocked(d.src.items,other.item.url,other.item))return
 const a=phoneRect(d.el),b=phoneRect(el),p=point(d.item,source)
 const to={x:p.x+a.left-b.left,y:p.y+a.top-b.top}
 return {moves:[{tile:other,slot:from,to,swap:true}]}
}
// Reordering within the same grid changes only these cells. Keep the
// buttons, decoded icons and the other sheets mounted throughout the drop.
function refreshGridDrop(d){
 const {m,slot,shift}=d.drop
 const moves=[{tile:d.tile,slot},...(shift?.moves||[])]
 for(const {tile} of moves)m.tiles.delete(m.cells.get(tile.item))
 for(const {tile,slot} of moves){
  m.cells.set(tile.item,slot)
  m.tiles.set(slot,tile)
  place(tile,point(tile.item,m))
 }
 syncAddSheets()
}
function releasePhoneTurn(d){
 // Dropping directly on a dot can beat the edge timer. Remember that
 // exact button even if the pager recentres during the transition.
 if(d.zone instanceof Element){
  d.releaseDot=d.zone
  const next=[...$('#pager').children].indexOf(d.releaseDot)
  if(next!==(d.turn?.next??sheetIndex))flipWhileDragging(d,next)
 }
 if(!d.turn)return false
 clearTimeout(d.edge)
 d.released=true
 return true
}
function phoneLanding(d,dest){
 const {item}=d,to=pages.children[d.drop.sheet]
 mountSheet(to)
 const m=to?.firstElementChild.metrics
 if(to&&to.page===d.start&&to.screenPart===d.startPart&&dest===d.src){cancelDrag();return false}
 if(!m?.size)return
 const free=m.available.find(n=>{
  const origin=n+m.base
  if(!item.largeFolder||m.cols<2||m.rows<2)return !m.tiles.has(origin)
  return DeskGrid.footprint(m,origin)?.every(i=>!m.tiles.has(i))
 })
 if(free==null){cancelDrag();msg('这一屏已满，请换一屏');return false}
 return {grid:m,insert(item){
  parts.set(current(),to.screenPart)
  clearFreePoint(item)
  pinToCell(item,m,free+m.base)
  current().items.push(item)
 }}
}
function savePhoneSlots(d,landing){
 // An explicit free drop starts manual placement from the visible order.
 // Keep adding/removing items and changing widgets fully automatic.
 const {target,m,other,page,coords,shift}=d.drop
 if(m?.spots&&m.projected&&!target.autoArrange&&page<0&&!other&&coords){
  const edits=new Map([[d.item,shift?.coords||coords]])
  for(const move of shift?.moves||[])edits.set(move.tile.item,move.coords)
  const moving=new Set(edits.keys())
  for(const [item,pos] of stableFreeEdits(pages.children[sheetIndex].firstElementChild,m,edits))
   if(!moving.has(item))setFreePoint(item,pos,m)
 }else if(m?.spots&&target.autoArrange&&page<0&&!other&&coords){
  const pinned=pinFreePositions(target,m,m.placed)
  const convert=(pair,item)=>{
   const h=m.large.has(item)?folderBox(m).h:m.h
   pair[1]=Math.max(0,Math.min(1,pair[1]*(m.height-h)/Math.max(1,pinned.height-h)))
  }
  convert(shift?.coords||coords,d.item)
  for(const move of shift?.moves||[])convert(move.coords,move.tile.item)
  m.height=pinned.height
 }
 // Once a user makes a deliberate move, preserve the projected neighbours
 // and the empty cell left behind, including on an imported free layout.
 for(const grid of new Set([d.el.metrics,d.drop.m,landing?.grid])){
  if(grid?.size)for(const [x,n] of grid.cells)x.slot=DeskGrid.slotOf(grid,n)
 }
}
function anchorDragSource(d,dest){
 // Without a remaining anchor, partition() compacts the source as if
 // it were a fresh import. Keep its vacant slot on this grid shape.
 const source=d.el.metrics
 if(source?.size&&dest!==d.src&&!d.drop.shift?.moves.some(move=>move.swap)){
  const peer=d.src.items.find(x=>source.cells.has(x)&&!x.anchor)
  if(peer&&!d.src.items.some(x=>x.anchor?.[0]===source.cols&&x.anchor[1]===source.rows)){
   pinToCell(peer,source,source.cells.get(peer))
  }
 }
}
function phoneDropRenderer(d){
 const {m,page,other,append}=d.drop
 if(d.el.metrics!==m||page>=0||other||append||m?.large?.has(d.item))return
 if(m?.size)return ()=>refreshGridDrop(d)
 if(m?.spots)return ()=>{
  // A free drop changes locations, not the tile nodes or their decoded images.
  const plane=d.el
  plane.metrics=freeCanvas(plane,plane.model)
  for(const tile of plane.children){
   plane.metrics.tileOf.set(tile.item,tile)
   const p=point(tile.item,plane.metrics),old=point(tile.item,m)
   if(p.x!==old.x||p.y!==old.y)place(tile,p)
  }
  syncAddSheets()
 }
}
function widgetOrigin(horizontal,offset){
 const origins=new Map()
 const top=phoneRect(pages.parentElement).top
 for(const [id] of pageWidgets){
  const sheet=widgetScreen(id)
  if(!sheet||origins.has(sheet))continue
  const rect=phoneRect(sheet)
  origins.set(sheet,{width:rect.width,height:rect.height,
   x:rect.left+(horizontal?offset:0),y:rect.top-top+(horizontal?0:offset)})
 }
 return origins
}
// Pointer and release share one scroll position. While the pointer owns the
// track, turn native snapping off so even a one-pixel reversal is visible.
const pageSwipe=(()=>{
 let gesture,animation
 const clamp=(n,lo,hi)=>Math.max(lo,Math.min(n,hi))
 function show(g,position){
  const offset=clamp(position,g.low,g.high)
  g.position=position
  if(g.offset!==offset){g.offset=offset;pages[g.axis]=offset}
  const visible=g.command?g.index:g.index+(offset<g.first-g.size/2?-1:offset>g.last+g.size/2?1:0)
  if(visible!==g.visible){g.visible=visible;updateDock(visible)}
  // The whole page follows edge resistance, including every placement.
  const pull=motionEnabled()?42*Math.tanh((offset-position)/145):0
  if(pull!==g.pull){
   g.pull=pull
   pages.style.translate=pull?(g.horizontal?pull+'px 0':'0 '+pull+'px'):''
  }
  g.shift=pull-offset
  syncPageWidgets(g)
 }
 function stop(){
  if(!gesture)return
  const g=gesture
  gesture=null
  clearTimeout(g.hold)
  if(g.sorting)phoneEditor()?.finish(false)
  cancelAnimationFrame(animation)
  if(g.id!=null&&pages.hasPointerCapture(g.id))pages.releasePointerCapture(g.id)
  pages.style.translate=''
  pages.classList.remove('panning','turning')
  syncPageWidgets()
  if(g.visible!==sheetIndex)updateDock()
 }
 // Keys and pager clicks already own a destination. Native smooth scrolling
 // emitted intermediate page selections, dropping rapid or reversed commands.
 function glide(end,from){
  const horizontal=horizontalSheets(),axis=horizontal?'scrollLeft':'scrollTop'
  const start=from??pages[axis],size=horizontal?innerWidth:phoneHeight()
  cancelAnimationFrame(frame)
  pages.classList.add('panning','turning')
  if(from!=null)pages[axis]=from
  gesture={command:true,horizontal,axis,size,index:sheetIndex,visible:sheetIndex,start,position:start,
   first:end,last:end,low:Math.min(start,end),high:Math.max(start,end),home:widgetOrigin(horizontal,start)}
  settle(gesture,sheetIndex,end,0)
 }
 function start(e,origin=e){
  if(!state.snapGrid)return false
  if(!e.isPrimary||gesture?.id!=null||state.layout!=='tablet'||!state.full||opened||pages.childElementCount<2)return false
  const horizontal=horizontalSheets()
  const axis=horizontal?'scrollLeft':'scrollTop'
  const viewport=horizontal?innerWidth:phoneHeight()
  const size=phoneStride(viewport)
  if(!size)return false
  const start=pages[axis]
  const position=gesture?.position??start
  cancelAnimationFrame(animation)
  cancelAnimationFrame(frame)
  pages.classList.add('panning')
  pages.classList.remove('turning')
  pages[axis]=start
  // If another swipe catches the glide beyond the midpoint, the nearer
  // screen becomes its anchor. Two quick strokes can then cross two pages.
  let index=sheetIndex
  if(gesture?.command){
   index=clamp(index+Math.round((start-gesture.first)/size),0,pages.childElementCount-1)
  }else if(gesture){
   const step=start<gesture.first-size/2?-1:start>gesture.last+size/2?1:0
   index=gesture.index+step
  }
  const sheet=pages.children[index]
  const edge=horizontal?'left':'top'
  const first=Math.round(phoneRect(sheet)[edge]-phoneRect(pages)[edge]+start)
  // A free-layout sheet can be taller than the viewport. Allow scrolling
  // within that sheet before crossing either boundary to its neighbour.
  const last=first+(horizontal?0:Math.max(0,sheet.offsetHeight-viewport))
  const low=index?first-size:first
  const high=index+1<pages.childElementCount?last+size:last
  // Measure once per swipe. Scroll and rubber-band displacement are known
  // during a frame, so following widgets need no layout reads after writes.
  const pull=gesture?.pull||0
  const home=widgetOrigin(horizontal,start-pull)
  const coord=horizontal?'clientX':'clientY'
  gesture={horizontal,axis,size,index,first,last,low,high,position,coord,visible:index,home,pull,
   id:e.pointerId,anchor:origin[coord],cross:horizontal?origin.clientY:origin.clientX,start:position,samples:[{t:origin.timeStamp,p:position}]}
  const g=gesture
  if(phoneScale()!==1&&origin===e){
   const target=e.target.closest('.sheet')
   if(target&&target!==sheet)g.neighbour=[...pages.children].indexOf(target)
   else if(target===sheet&&target.page!=null&&state.pages.length>1&&!deskBatch()?.active()){
    g.hold=setTimeout(()=>{
     if(g===gesture&&g.id!=null&&Math.abs(g.start-g.first)<2&&phoneEditor()?.lift(sheet)){
      g.sorting=true
      cancelAnimationFrame(animation)
     }
    },390)
   }
  }
  if(e.buttons&1)pages.setPointerCapture(e.pointerId)
  return true
 }
 function move(e){
  const g=gesture
  if(!g||g.id!==e.pointerId)return
  const delta=e[g.coord]-g.anchor
  if(g.sorting){phoneEditor()?.slide(delta,e[g.coord]);return}
  if(g.hold||g.neighbour!=null){
   if(Math.hypot(delta,(g.horizontal?e.clientY:e.clientX)-g.cross)<9)return
   clearTimeout(g.hold)
   g.hold=null
   delete g.neighbour
  }
  const p=g.start-delta/phoneScale()
  if(p===g.position)return
  if(p<g.first)mountSheet(pages.children[g.index-1])
  if(p>g.last)mountSheet(pages.children[g.index+1])
  g.position=p
  if(e.pointerType!=='touch')show(g,p)
  else if(!g.queued){
   g.queued=true
   animation=requestAnimationFrame(()=>{
    g.queued=false
    show(g,g.position)
   })
  }
  // Measure the reversal from the turning point, not the previous event.
  // A high-frequency pointer can travel the whole way back in 1–4 px steps.
  const sample={t:e.timeStamp,p},peak=g.peak||g.samples[0],travel=p-peak.p
  g.direction??=Math.sign(travel)
  if(travel*g.direction>=0)g.peak=sample
  else if(Math.abs(travel)>=6){
   g.samples=[peak]
   g.direction=-g.direction
   g.peak=sample
  }
  g.samples.push(sample)
  while(g.samples.length>2&&g.samples[0].t<e.timeStamp-85)g.samples.shift()
 }
 function settle(g,index,end,velocity){
  cancelAnimationFrame(animation)
  g.id=null
  if(g.queued){g.queued=false;show(g,g.position)}
  const from=g.position,distance=end-from
  const finish=()=>{
   show(g,end)
   if(index!==sheetIndex){
    selectSheet(index)
    if(g.horizontal)pages.scrollTop=freeScrollTop(pages.children[index])
   }
   stop()
  }
  if(!motionEnabled()||Math.abs(distance)<1){finish();return}
  // Start at release velocity, slow down to zero at the exact page edge.
  const duration=g.command?UIMotion.time.move:clamp(145+155*Math.abs(distance)/g.size-25*Math.abs(velocity),115,300)
  const speed=g.command?2.4:clamp(velocity*duration/distance,0,3)
  const start=performance.now()
  function tick(now){
   const t=clamp((now-start)/duration,0,1)
   if(t>=1||!motionEnabled()){finish();return}
   const progress=t*t*(3-2*t)+speed*t*(1-t)*(1-t)
   show(g,from+distance*progress)
   animation=requestAnimationFrame(tick)
  }
  animation=requestAnimationFrame(tick)
 }
 function release(e){
  const g=gesture
  if(!g||e.pointerId!==g.id)return
  move(e)
  clearTimeout(g.hold)
  if(g.sorting){
   g.sorting=false
   stop()
   phoneEditor()?.finish(true)
   return
  }
  if(g.neighbour!=null){goPage(g.neighbour);return}
  const sample=g.samples[0],elapsed=e.timeStamp-sample.t
  const velocity=e.timeStamp-g.samples.at(-1).t>85?0:(g.position-sample.p)/Math.max(12,elapsed)
  const rest=clamp(g.position,g.first,g.last)
  const delta=g.position-rest,dir=Math.sign(delta)
  const speed=velocity*dir
  // A tap that catches a glide inherits its offset, not its travel. Let it
  // stop at the closer page until the pointer makes a deliberate new stroke.
  const travel=g.position-g.start,tap=Math.abs(travel)<10
  const reversing=delta*travel<0
  const far=Math.abs(delta)>=(tap||reversing?g.size/2:Math.min(110,g.size*.22))
  const across=(g.horizontal?e.clientY:e.clientX)-g.cross
  const flick=!tap&&Math.abs(delta)>=20&&speed>.45&&Math.abs(travel)>Math.abs(across)
  const onAxis=e.pointerType!=='touch'||Math.abs(travel)>=Math.abs(across)
  const turn=onAxis&&(flick||far&&speed>-.45)&&pages.children[g.index+dir]
  settle(g,turn?g.index+dir:g.index,turn?rest+dir*g.size:rest,velocity)
 }
 function cancel(){
  const g=gesture
  if(!g)return
  clearTimeout(g.hold)
  if(g.sorting){stop();return}
  if(g.id!=null&&pages.hasPointerCapture(g.id))pages.releasePointerCapture(g.id)
  settle(g,g.index,clamp(g.start,g.first,g.last),0)
 }
 function bind(signal){
  // A pinch on the background cannot also commit a page turn.
  document.addEventListener('pointerdown',e=>{
   if(e.pointerType==='touch'&&!e.isPrimary&&gesture?.id!=null)cancel()
  },{capture:true,signal})
  $('main').addEventListener('pointerdown',e=>{
   if(e.button!==0||drag||!e.isPrimary||e.target.closest('button,a,form,#clock,#brand,[data-placement],#pager,#dock,#directory,#folderLayer'))return
   start(e)
  },{signal})
  // Suppress native fling only while the launcher owns a swipe. Otherwise
  // Chromium can swallow the very next tap on the add button or Done.
  pages.addEventListener('touchmove',e=>{
   if(e.cancelable&&(gesture?.id!=null||drag?.touch&&drag.moved))e.preventDefault()
  },{passive:false,signal})
  document.addEventListener('pointermove',move,{signal})
  document.addEventListener('pointerup',release,{signal})
  document.addEventListener('pointercancel',e=>{if(gesture?.id===e.pointerId)cancel()},{signal})
  pages.addEventListener('lostpointercapture',e=>{
   if(e.target===pages&&gesture?.id===e.pointerId)cancel()
  },{signal})
  window.addEventListener('blur',()=>{if(gesture?.id!=null)cancel()},{signal})
  window.addEventListener('resize',stop,{signal})
 }
 return {start,move,cancel,stop,glide,bind,active:()=>!!gesture,holding:()=>!!gesture?.hold||!!gesture?.sorting}
})()
// A second finger can turn a page while the first keeps its grip.
// Until a tile is lifted, a second contact cancels the pending press.
function bindExtraTouch(signal){
 document.addEventListener('pointerdown',e=>{
  const d=drag
  if(e.pointerType!=='touch'||e.isPrimary||!d?.touch||d.released)return
  e.preventDefault()
  e.stopPropagation()
  if(!d.moved&&!d.lifted){
   suppressDragClick(d.tile,600)
   cancelDrag()
   return
  }
  if(opened||state.layout!=='tablet'||d.extra)return
  if(!d.moved){
   liftTile(d)
   d.pointer={x:d.x,y:d.y}
  }
  document.body.setPointerCapture(e.pointerId)
  clearTimeout(d.edge)
  d.extra={id:e.pointerId,x:e.clientX,y:e.clientY}
 },{capture:true,passive:false,signal})
 document.addEventListener('pointermove',e=>{
  const d=drag,t=d?.extra
  if(!t||t.id!==e.pointerId||t.turned)return
  const dx=t.x-e.clientX,dy=t.y-e.clientY
  const delta=horizontalSheets()?dx:dy
  if(Math.abs(delta)<48||Math.abs(delta)<Math.abs(horizontalSheets()?dy:dx))return
  t.turned=true
  clearTimeout(d.edge)
  flipWhileDragging(d,(d.turn?.next??sheetIndex)+Math.sign(delta))
 },{signal})
 for(const event of ['pointerup','pointercancel'])document.addEventListener(event,e=>{
  if(drag?.extra?.id===e.pointerId)delete drag.extra
 },{signal})
}
// Only an explicit, short trip to minimal mode may reuse this DOM. Compare
// the actual committed configuration on return, including icon settings,
// and reject replaced models even when a backup has identical contents.
let parkedPhone,phoneEvents
function parkPhone(){
 if(!state.full||state.layout!=='tablet'||!layoutKey||!widgetSheet?.isConnected||
    pages.childElementCount>100||pages.querySelectorAll('.app').length>128)return
 parkedPhone={model:state,version:saved,page:current(),sheet:pages.children[sheetIndex],
  home:widgetSheet,grid:layoutKey,query:enhanced(),width:innerWidth,height:innerHeight,iconsAllowed:Platform.icons?.allowed}
}
function bindPhone(signal){
 pageSwipe.bind(signal)
 bindExtraTouch(signal)
 // Saving can replace the launch button before the dialog restores focus.
 // Follow only the original item on this desktop, never its old slot.
 pages.addEventListener('focusout',e=>{
  if(!windowsDesktop()||!dlg.open||!dlg.contains(e.relatedTarget)||!e.target.matches('.launch'))return
  const item=e.target.member,key=e.target.closest('.sheet')?.freeKey,owns=pop.owner()
  dlg.addEventListener('close',()=>{
   const sheet=pages.children[sheetIndex]
   if(!owns()||dlg.open||!key||sheet?.freeKey!==key)return
   // The closing animation may still hold focus on the Save button.
   if(document.activeElement!==document.body&&!dlg.contains(document.activeElement))return
   sheet.firstElementChild.metrics.tileOf.get(item)?.querySelector('.launch')?.focus({preventScroll:true})
  },{once:true,signal})
 },{signal})
 // The free desktop reserves mouse drags for selection, but an exposed
 // neighbour in the editor is still a clickable page preview.
 pages.addEventListener('click',e=>{
  if(!organizing||state.snapGrid||e.pointerType!=='mouse'||drag||pageSwipe.active())return
  const sheet=e.target
  if(sheet.parentElement===pages&&sheet.matches('.sheet:not(.editingCurrent)')){
   goPage([...pages.children].indexOf(sheet))
  }
 },{signal})
 pages.addEventListener('scroll',()=>{
  if(!pageSwipe.active()&&!drag?.turn)syncPageWidgets()
  if(drag||pageSwipe.active())return
  cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{
   if(!state.full||drag||pageSwipe.active()||state.layout!=='tablet')return
   const bounds=phoneRect(pages)
   const mid=horizontalSheets()?bounds.left+bounds.width/2:bounds.top+bounds.height/2
   const i=layoutKey?Math.round((horizontalSheets()?pages.scrollLeft:pages.scrollTop)/phoneStride(horizontalSheets()?bounds.width:bounds.height)):
    Array.from(pages.children).findIndex(el=>phoneRect(el)[horizontalSheets()?'right':'bottom']>mid)
   if(pages.children[i]&&sheetIndex!==i)selectSheet(i)
   rememberFreeScroll()
  })
 },{signal})
 let wheelLock=0
 window.addEventListener('wheel',e=>{
  if(e.defaultPrevented||state.layout!=='tablet'||!state.full||!sug.hidden||!engineRow.hidden||opened||dlg.open||$('#studio')?.open||
   $('#deskMenu:not([hidden]),#dirMenu:not([hidden]),#freeArrange:not([hidden])')||window.TablayOmni?.active?.()||e.ctrlKey)return
  const rail=e.target.closest('#pager')
  if(rail){
   if(!state.snapGrid&&rail.scrollWidth>rail.clientWidth&&Math.abs(e.deltaY)>Math.abs(e.deltaX)){
    e.preventDefault()
    rail.scrollLeft+=e.deltaY*(e.deltaMode===1?32:e.deltaMode===2?rail.clientWidth:1)
   }
   return
  }
  if(Minimal.widgetWheel(e))return
  if(pageSwipe.active()){e.preventDefault();return}
  if(!state.snapGrid){
   // A wheel over an icon must scroll only the active workspace.
   e.preventDefault()
   const limit=Math.max(0,(pages.children[sheetIndex]?.offsetHeight||0)-phoneHeight())
   const unit=e.deltaMode===1?32:e.deltaMode===2?phoneHeight():1
   pages.scrollTop=Math.max(0,Math.min(limit,pages.scrollTop+e.deltaY*unit))
   if(drag?.moved&&drag.pointer)updateDrop(drag)
   return
  }
  if(drag){
   e.preventDefault()
   if(drag.moved&&Math.abs(e.deltaY)>4&&performance.now()>(drag.wheelLock||0)){
    clearTimeout(drag.edge)
    drag.wheelLock=performance.now()+450
    flipWhileDragging(drag,(drag.turn?.next??sheetIndex)+Math.sign(e.deltaY))
   }
   return
  }
  if(horizontalSheets()){
   if(Math.abs(e.deltaX)>Math.abs(e.deltaY)&&pages.contains(e.target))return
   const sheet=pages.children[sheetIndex]
   const limit=sheet?.offsetHeight-phoneHeight()
   if(limit>1&&Math.abs(e.deltaY)>=Math.abs(e.deltaX)){
    // The horizontal track is as tall as its longest neighbour. Limit a
    // shorter desktop to its own last row, even with a high-speed wheel.
    if(!pages.contains(e.target)||pages.scrollHeight>sheet.offsetHeight+1){
     e.preventDefault()
     const unit=e.deltaMode===1?32:e.deltaMode===2?phoneHeight():1
     pages.scrollTop=Math.max(0,Math.min(limit,pages.scrollTop+e.deltaY*unit))
    }
    return
   }
   e.preventDefault()
   const delta=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY
   if(Math.abs(delta)>2&&performance.now()>wheelLock){
    wheelLock=performance.now()+350
    goPage(sheetIndex+Math.sign(delta))
   }
   return
  }
  if(!pages.contains(e.target)&&Math.abs(e.deltaY)>2){e.preventDefault();pages.scrollBy({top:e.deltaY,behavior:motionEnabled()?'smooth':'instant'})}
 },{passive:false,signal})
}
function resetPhone(){
 cancelWarmup()
 pageSwipe.stop()
 nearby.disconnect()
 cancelAnimationFrame(frame)
}
function stopPhone(){
 resetPhone()
 phoneEvents?.abort()
 phoneEvents=null
}
function clearPhone(){
 parkedPhone=null
 pages.replaceChildren()
 $('#pager').replaceChildren()
 $('#extras').classList.remove('parked')
 if(!state.full&&document.body.classList.contains('windowsDesktop'))applyIconStyle()
}
function holdPhone(){
 if(!parkedPhone)return false
 $('#extras').classList.add('parked')
 parkedPhone.hiddenVersion=saved
 return true
}
function preparePhone(visible){
 if(visible&&state.layout==='tablet'){
  resetPhone()
  $('#extras').classList.remove('parked')
  pages.hidden=$('#pager').hidden=false
  if(!phoneEvents){
   phoneEvents=new AbortController()
   bindPhone(phoneEvents.signal)
  }
  return
 }
 stopPhone()
 widgetSheet=null
 assignedSheets.clear()
 syncPageWidgets()
 if(!visible){
  if(parkedPhone&&(state!==parkedPhone.model||!Core.canView(state,'tablet')||parkedPhone.hiddenVersion!==saved))clearDesktop()
  return
 }
 clearPhone()
 pages.hidden=$('#pager').hidden=true
 document.body.classList.remove('deskGrid')
}
function stepPhone(delta,repeat){
 if(drag?.moved){
  clearTimeout(drag.edge)
  if(!repeat)flipWhileDragging(drag,(drag.turn?.next??sheetIndex)+delta)
 }else goPage(sheetIndex+delta)
}
// These operations are available to the shared tray only while this layout
// is installed. Rendering another layout releases the swipe and wheel listeners.
desktopPlane={
 layout:'tablet',prepare:preparePhone,stop:stopPhone,clear:clearPhone,hold:holdPhone,resizeFree,
 unchanged:()=>state.snapGrid&&layoutKey===gridKey(homeGrid()),
 goPage:goPhonePage,sheet:()=>pages.children[sheetIndex],homeSheet,isHome:()=>sheetIndex===homeSheet(),
 step:stepPhone,cancelSwipe(){if(pageSwipe.active()){pageSwipe.cancel();return true}},
 screenMenu:phoneScreenMenu,folderAction:item=>state.snapGrid&&[folderSizeLabel(item),'grid',()=>resizeFolder(item)],
 snap:FreeArrange.snap,folderBox,sizeFolder,preview:largePreview,folderLinks,renameShortcut,
 folderSelect(tile){if(state.snapGrid&&deskBatch())phoneEditor()?.folderSelect(tile)},
 folderSize:(item,root)=>phoneEditor()?.folderSize(item,root),
 editableEmptyPage,scale:phoneScale,nextSlot:nextGridSlot,inserted:showInsertedItem,
 cancelTurn:cancelPhoneTurn,restoreDrag:restorePhoneDrag,syncAddSheets,startDrag:startPhoneDrag,
 canScroll:(dx,dy)=>state.horizontal&&Math.abs(dy)>Math.abs(dx)&&pages.children[sheetIndex]?.offsetHeight>phoneHeight()+1,
 startSwipe:startTileSwipe,hoverEdge,swap:swapAcrossSheets,footprint:DeskGrid.footprint,
 indexOfDot:dot=>[...$('#pager').children].indexOf(dot),releaseTurn:releasePhoneTurn,
 landing:phoneLanding,saveSlots:savePhoneSlots,anchorSource:anchorDragSource,pinToCell,dropRenderer:phoneDropRenderer
}
