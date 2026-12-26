// Paged launcher for the full plugin. Folder editing and browser imports
// can use the shared desktop model without loading this script.
const pageWidgets=[]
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
  widgets:regions,horizontal:state.horizontal,limitWidth:state.limitWidth,iconSpacing:state.iconSpacing})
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
// The free canvas uses the same coordinate space as the page widgets.
// Only their actual rectangles block drops. Manual positions take priority
// over automatic placement and are never rewritten on rotation.
function freeCanvas(el,page){
 const size=tileSize(),width=Math.max(4,el.clientWidth),h=size.h
 const phone=innerWidth<=480
 const w=phone?Math.min(size.w,Math.floor(width/4)):Math.min(width,size.w)
 const cols=Math.max(1,Math.min(16,Math.floor(width/(w+(phone?0:10)))))
 const {pitch,top}=phone?DeskGrid.phoneRows(innerHeight,h):{pitch:h+18,top:54}
 const area=phoneRect(pages)
 const left=(innerWidth-width)/2
 const blocks=Minimal.desktopWidgets().filter(r=>!r.target||page.uid===r.target.uid)
 const blocked=p=>blocks.some(r=>p.x+left<r.right+6&&p.x+left+(p.w??w)>r.left-6&&
  p.y+area.top<r.bottom+6&&p.y+area.top+(p.h??h)>r.top-6)
 const visible=page.items.filter(x=>!Core.tileHidden(x,'tablet'))
 const manual=visible.filter(x=>x.pos)
 const auto=DeskGrid.ordered(visible.filter(x=>!x.pos))
 // Keep normal rows together, then use the pockets alongside a widget.
 const spots=[],side=[]
 let row=0
 function nextRow(){
  const y=top+row++*pitch,open=[]
  for(let i=0;i<cols;i++){
   const p={x:(i+.5)*width/cols-w/2,y}
   if(!blocked(p))open.push(p)
  }
  if(open.length===cols)spots.push(...open)
  else side.push(...open)
 }
 while(top+row*pitch+h+26<=area.height)nextRow()
 spots.push(...side)
 const base=spots.length
 const count=Math.max(visible.length,...auto.map(x=>(x.slot??0)+1))
 while(spots.length<count)nextRow()
 const height=Math.max(area.height,(spots.length>base?spots.at(-1).y+h+26:0),h+26)
 const large=new Set(visible.filter(x=>cols>=2&&x.items&&x.largeFolder))
 const m={width,height,w,h,cols,span:width,pitch,top,blocked,placed:new Map(),spots,large}
 const box=folderBox(m)
 const bounds=(p,big)=>big?{x:Math.min(p.x,width-box.w),y:p.y,...box}:p
 // Bucket by row instead of probing every pixel against every icon.
 const rows=new Map()
 const clear=p=>{
  if(blocked(p))return false
  const band=Math.floor(p.y/h)
  for(let i=band-1;i<=Math.floor((p.y+(p.h??h))/h);i++)if(rows.get(i)?.some(q=>intersects(p,q,m)))return false
  return true
 }
 let bottom=height
 function placeAt(item,p){
  m.placed.set(item,p)
  const end=p.y+(p.h??h)
  for(let row=Math.floor(p.y/h);row<=Math.floor((end-.01)/h);row++){
   if(!rows.has(row))rows.set(row,[])
   rows.get(row).push(p)
  }
  if(end>height+.01)bottom=Math.max(bottom,end+26)
 }
 const order=[...manual,...auto]
 function arrange(big){
  const pending=[]
  for(const item of order){
   if(large.has(item)!==big)continue
   const p=bounds(point(item,m),big)
   if(clear(p))placeAt(item,p)
   else pending.push(item)
  }
  let cursor=0
  for(const item of pending){
   while(true){
    if(cursor>=spots.length){nextRow();continue}
    const p=bounds(spots[cursor++],big)
    if(clear(p)){placeAt(item,p);break}
   }
  }
 }
 if(large.size)arrange(true)
 arrange(false)
 el.parentElement.style.height=Math.ceil(bottom)+'px'
 return m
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
   if(e.detail&&performance.now()<skipClick&&tile===lastDragged){e.preventDefault();return}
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
 if(state.horizontal)rail.scrollLeft=button.offsetLeft+(button.offsetWidth-rail.clientWidth)/2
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
 const horizontal=state.horizontal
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
 sheetIndex=i
 pages.classList.toggle('addingPage',sheet.classList.contains('addSheet'))
 if(state.pages[sheet.page]){
  state.page=sheet.page
  parts.set(current(),sheet.screenPart)
 }
 updateDock()
 warmNeighbours()
}
function goPhonePage(i,smooth){
 pageSwipe.stop()
 const sheet=pages.children[i]
 if(!sheet)return
 closeFolder()
 selectSheet(i)
 scrollSheet(sheet,smooth)
}
function sheetPosition(sheet){
 const panel=phoneRect(sheet),viewport=phoneRect(pages)
 return state.horizontal?{left:Math.round(panel.left-viewport.left+pages.scrollLeft),top:0}:
  {top:Math.round(panel.top-viewport.top+pages.scrollTop)}
}
function scrollSheet(sheet,smooth){
 pages.scrollTo({...sheetPosition(sheet),behavior:smooth&&state.motion&&!matchMedia('(prefers-reduced-motion: reduce)').matches?'smooth':'instant'})
 syncPageWidgets()
}
// The two end caps belong only to the editor. They never enter state.pages
// or participate in a drag, backup, home-screen lookup or grid partition.
function syncAddSheets(show=organizing){
 if(!state.full||state.layout!=='tablet'||!pages.childElementCount)return
 const rail=$('#pager')
 const present=pages.firstElementChild.classList.contains('addSheet')
 const wanted=show&&state.pages.length<250&&!drag?.moved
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
  i!==homeSheet()&&['设为主屏','home',onPage(setCurrentHome)],
  p.items.length&&['自动整理','layout',onPage(tidyDesktop)],
  pageRemoval(p)&&[pageRemoval(p),'trash',onPage(()=>deleteDesktop(p)),true]
 ])
}
function renderPhone(rail){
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
 pages.classList.toggle('horizontal',state.horizontal)
 rail.classList.toggle('horizontal',state.horizontal)
 rail.classList.toggle('atLeft',!state.horizontal&&state.dotsLeft)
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
function editableEmptyPage(){
 if(!organizing||currentStyleId()!=='tablet'||state.pages.length<2||drag||opened)return
 const sheet=pages.children[sheetIndex],p=current()
 // Editor end caps and continuation screens aren't separate stored desktops.
 if(sheet?.page===state.page&&!p.toolbar&&!p.items.length&&!pageWidgetCount(p))return p
}
function screenLabel(p,part,number){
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
 sheet.className='sheet';sheet.setAttribute('aria-label',label);plane.className='plane'
 if(m)plane.style.width=m.width+'px'
 else{
  if(state.limitWidth)plane.style.maxWidth=DeskGrid.planeWidth(innerWidth)+'px'
  if(!state.snapGrid){
   plane.style.width='calc(100% - '+(state.horizontal?20:42)+'px)'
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
  nav.title='主屏'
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
 const horizontal=state.horizontal,axis=horizontal?'scrollLeft':'scrollTop'
 pages.classList.add('panning')
 const start=pages[axis],end=sheetPosition(sheet)[horizontal?'left':'top']
 const turn=d.turn={next,home:widgetOrigin(horizontal,start),horizontal,size:horizontal?innerWidth:phoneHeight()}
 const started=performance.now()
 function tick(now){
  if(d!==drag||turn!==d.turn)return
  const t=Math.max(0,(now-started)/250)
  if(t<1){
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
  if(horizontal)pages.scrollTop=0
  syncPageWidgets()
  updateDrop(d,d.releaseDot)
  if(d.released)dropTile(d)
 }
 if(!motionEnabled()||Math.abs(end-start)<1)tick(started+250)
 else turn.frame=requestAnimationFrame(tick)
}
function hoverEdge(d,dot){
 const {x,y}=d.pointer
 const step=state.horizontal?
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
 d.bounds=document.querySelector('main').getBoundingClientRect()
}
function cancelPhoneTurn(d){
 if(!d.turn)return
 cancelAnimationFrame(d.turn.frame)
 pages.classList.remove('panning')
}
function restorePhoneDrag(d,revert){
 if(revert&&(d.turn||d.startSheet!==sheetIndex))goPage(d.startSheet,false)
 if(d.draft){pages.lastElementChild.remove();$('#pager').lastElementChild.remove()}
}
function startTileSwipe(e,d){
 const horizontal=Math.abs(e.clientX-d.x)>Math.abs(e.clientY-d.y)
 if(horizontal===state.horizontal&&pageSwipe.start(e,{clientX:d.x,clientY:d.y,timeStamp:d.timeStamp}))pageSwipe.move(e)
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
 if(!m?.size)return
 if(to.page===d.start&&to.screenPart===d.startPart&&dest===d.src){cancelDrag();return false}
 const free=m.available.find(n=>{
  const origin=n+m.base
  if(!item.largeFolder||m.cols<2||m.rows<2)return !m.tiles.has(origin)
  return DeskGrid.footprint(m,origin)?.every(i=>!m.tiles.has(i))
 })
 if(free==null){cancelDrag();msg('这一屏已满，请换一屏');return false}
 return {grid:m,insert(item){
  parts.set(current(),to.screenPart)
  delete item.pos
  pinToCell(item,m,free+m.base)
  current().items.push(item)
 }}
}
function savePhoneSlots(d,landing){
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
  const visible=g.index+(offset<g.first-g.size/2?-1:offset>g.last+g.size/2?1:0)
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
  pages.classList.remove('panning')
  syncPageWidgets()
  if(g.visible!==sheetIndex)updateDock()
 }
 function start(e,origin=e){
  if(!e.isPrimary||gesture?.id!=null||state.layout!=='tablet'||!state.full||opened||pages.childElementCount<2)return false
  const horizontal=state.horizontal
  const axis=horizontal?'scrollLeft':'scrollTop'
  const viewport=horizontal?innerWidth:phoneHeight()
  const size=phoneStride(viewport)
  if(!size)return false
  const start=pages[axis]
  const position=gesture?.position??start
  cancelAnimationFrame(animation)
  cancelAnimationFrame(frame)
  pages.classList.add('panning')
  pages[axis]=start
  // If another swipe catches the glide beyond the midpoint, the nearer
  // screen becomes its anchor. Two quick strokes can then cross two pages.
  let index=sheetIndex
  if(gesture){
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
  // A late reversal should brake the glide even after a fast outward stroke.
  // Drop samples from the previous direction once the reversal is deliberate.
  const last=g.samples.at(-1),first=g.samples[0]
  if((p-last.p)*(last.p-first.p)<0&&Math.abs(p-last.p)>=6)g.samples=[last]
  g.samples.push({t:e.timeStamp,p})
  while(g.samples.length>2&&g.samples[0].t<e.timeStamp-85)g.samples.shift()
 }
 function settle(g,index,end,velocity){
  cancelAnimationFrame(animation)
  g.id=null
  if(g.queued){g.queued=false;show(g,g.position)}
  const from=g.position,distance=end-from
  const finish=()=>{
   show(g,end)
   if(index!==sheetIndex)selectSheet(index)
   stop()
  }
  if(!motionEnabled()||Math.abs(distance)<1){finish();return}
  // Start at release velocity, slow down to zero at the exact page edge.
  const duration=clamp(145+155*Math.abs(distance)/g.size-25*Math.abs(velocity),115,300)
  const speed=clamp(velocity*duration/distance,0,3)
  const start=performance.now()
  function tick(now){
   const t=clamp((now-start)/duration,0,1)
   if(t>=1){finish();return}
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
  const reversing=delta*(g.position-g.start)<0
  const far=Math.abs(delta)>=(reversing?g.size/2:Math.min(110,g.size*.22))
  const across=(g.horizontal?e.clientY:e.clientX)-g.cross
  const flick=Math.abs(delta)>=20&&speed>.45&&Math.abs(g.position-g.start)>Math.abs(across)
  const onAxis=e.pointerType!=='touch'||Math.abs(g.position-g.start)>=Math.abs(across)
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
 return {start,move,cancel,stop,bind,active:()=>!!gesture,holding:()=>!!gesture?.hold||!!gesture?.sorting}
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
   lastDragged=d.tile;skipClick=performance.now()+600
   cancelDrag()
   return
  }
  if(opened||state.layout!=='tablet'||d.extra)return
  if(!d.moved){
   liftTile(d)
   d.ghost.style.translate=(d.x-d.dx)+'px '+(d.y-d.dy)+'px'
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
  const delta=state.horizontal?dx:dy
  if(Math.abs(delta)<48||Math.abs(delta)<Math.abs(state.horizontal?dy:dx))return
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
 pages.addEventListener('scroll',()=>{
  if(!pageSwipe.active()&&!drag?.turn)syncPageWidgets()
  if(drag||pageSwipe.active())return
  cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{
   if(!state.full||drag||pageSwipe.active()||state.layout!=='tablet')return
   const bounds=phoneRect(pages)
   const mid=state.horizontal?bounds.left+bounds.width/2:bounds.top+bounds.height/2
   const i=layoutKey?Math.round((state.horizontal?pages.scrollLeft:pages.scrollTop)/phoneStride(state.horizontal?bounds.width:bounds.height)):
    Array.from(pages.children).findIndex(el=>phoneRect(el)[state.horizontal?'right':'bottom']>mid)
   if(pages.children[i]&&sheetIndex!==i)selectSheet(i)
  })
 },{signal})
 let wheelLock=0
 window.addEventListener('wheel',e=>{
  if(e.defaultPrevented||state.layout!=='tablet'||!state.full||!sug.hidden||!engineRow.hidden||opened||dlg.open||$('#studio')?.open||
   $('#deskMenu:not([hidden])')||window.TablayOmni?.active?.()||e.ctrlKey||e.target.closest('#pager'))return
  if(pageSwipe.active()){e.preventDefault();return}
  if(drag){
   e.preventDefault()
   if(drag.moved&&Math.abs(e.deltaY)>4&&performance.now()>(drag.wheelLock||0)){
    clearTimeout(drag.edge)
    drag.wheelLock=performance.now()+450
    flipWhileDragging(drag,(drag.turn?.next??sheetIndex)+Math.sign(e.deltaY))
   }
   return
  }
  if(state.horizontal){
   if(Math.abs(e.deltaX)>Math.abs(e.deltaY)&&pages.contains(e.target))return
   const sheet=pages.children[sheetIndex]
   if(pages.contains(e.target)&&sheet?.offsetHeight>phoneHeight()+1)return
   e.preventDefault()
   const delta=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY
   if(Math.abs(delta)>2&&performance.now()>wheelLock){
    wheelLock=performance.now()+350
    goPage(sheetIndex+Math.sign(delta))
   }
   return
  }
  if(!pages.contains(e.target)&&Math.abs(e.deltaY)>2){e.preventDefault();pages.scrollBy({top:e.deltaY,behavior:state.motion&&!matchMedia('(prefers-reduced-motion: reduce)').matches?'smooth':'instant'})}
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
 layout:'tablet',prepare:preparePhone,stop:stopPhone,clear:clearPhone,hold:holdPhone,
 unchanged:()=>state.snapGrid&&layoutKey===gridKey(homeGrid()),
 goPage:goPhonePage,sheet:()=>pages.children[sheetIndex],homeSheet,isHome:()=>sheetIndex===homeSheet(),
 step:stepPhone,cancelSwipe(){if(pageSwipe.active()){pageSwipe.cancel();return true}},
 screenMenu:phoneScreenMenu,folderAction:item=>[folderSizeLabel(item),'grid',()=>resizeFolder(item)],
 folderBox,sizeFolder,preview:largePreview,folderLinks,renameShortcut,
 folderSelect(tile){if(deskBatch())phoneEditor()?.folderSelect(tile)},
 folderSize:(item,root)=>phoneEditor()?.folderSize(item,root),
 editableEmptyPage,scale:phoneScale,nextSlot:nextGridSlot,inserted:showInsertedItem,
 cancelTurn:cancelPhoneTurn,restoreDrag:restorePhoneDrag,syncAddSheets,startDrag:startPhoneDrag,
 canScroll:(dx,dy)=>state.horizontal&&Math.abs(dy)>Math.abs(dx)&&pages.children[sheetIndex]?.offsetHeight>phoneHeight()+1,
 startSwipe:startTileSwipe,hoverEdge,swap:swapAcrossSheets,footprint:DeskGrid.footprint,
 indexOfDot:dot=>[...$('#pager').children].indexOf(dot),releaseTurn:releasePhoneTurn,
 landing:phoneLanding,saveSlots:savePhoneSlots,anchorSource:anchorDragSource,pinToCell,dropRenderer:phoneDropRenderer
}
