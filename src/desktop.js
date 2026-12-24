const pages=$('#pages'),layer=$('#folderLayer'),inside=$('#inside')
let opened=null,organizing=false,drag=null,frame,resizeTimer
let openedPath=[]
const folderOffsets=new WeakMap()
const current=()=>state.pages[state.page]
const foldersOn=p=>p.items.filter(x=>x.items)
const slots=items=>items.map((x,i)=>({...x,slot:i}))
// Free coordinates are never rounded in storage. Remember the projected cell
// only for this view so moving a neighbour doesn't pull icons into its hole.
const gridProjection=new WeakMap()
// Use the same measurements in the settings preview and the launcher, even
// when the shortcuts plugin is off and the plane has no client rect.
function desktopGrid(widgets=Minimal.desktopWidgets(),page=current()){
 const {w,h}=tileSize()
 const measure=regions=>DeskGrid.measure({viewport:innerWidth,height:innerHeight,w,h,columns:state.gridColumns,rows:state.gridRows,
  widgets:regions,limitWidth:state.limitWidth,iconSpacing:state.iconSpacing})
 const regular=measure(widgets.filter(r=>!r.homeOnly))
 if(page!==state.pages[homeIndex()]||!widgets.some(r=>r.homeOnly))return regular
 const home=measure(widgets)
 if(!home.capacity||regular.capacity===home.capacity)return home
 let part=state.home?.part||0
 if(part){
  // A larger window may remove a continuation. Keep the saved home so
  // narrowing the window can restore it without changing the user's choice.
  const list=DeskGrid.partition(home,page.items.filter(x=>x.hidden!=='tablet'))
  part=(list.findLast(s=>s.part<=part)||list[0]).part
 }
 return DeskGrid.withHome(regular,home,part)
}
const homeGrid=()=>desktopGrid(undefined,state.pages[homeIndex()])
let layoutKey=''
const gridKey=m=>[m.width,m.height,m.w,m.h,m.cols,m.rows,...m.blocked].join('/')
function scheduleDeskLayout(){
 if(!state.full)return
 clearTimeout(resizeTimer)
 resizeTimer=setTimeout(()=>{
  if(!drag&&(!state.snapGrid||state.layout!=='tablet'||layoutKey!==gridKey(homeGrid())))renderDesk()
 },70)
}
function tileSize(){
 const style=getComputedStyle(document.body)
 const w=parseInt(style.getPropertyValue('--tile'))||108,h=parseInt(style.getPropertyValue('--unit'))||99
 return {w,h}
}
function metrics(el,container){
 const {w,h}=tileSize()
 const width=el.clientWidth,inner=el===inside
 const padding=inner?0:el.parentElement.inset||0
 const span=Math.min(1036,width),cols=Math.max(1,Math.min(inner?5:7,Math.floor(span/w)))
 if(state.snapGrid!==false){
  const items=container.items.filter(x=>x.hidden!==state.layout)
  const count=Math.max(1,items.length,...items.map(x=>(x.slot??-1)+1))
  const visibleRows=inner?1:Math.max(1,Math.floor((pages.clientHeight-padding-12)/(h+8)))
  const rows=Math.max(visibleRows,Math.ceil(count/cols))
  const pitch=inner?h+14:Math.max(h+8,Math.min(148,(pages.clientHeight-padding-12)/visibleRows))
  const surface=inner?el:el.parentElement
  surface.style.height=Math.max(Math.ceil(rows*pitch)+12+padding,inner?126:pages.clientHeight)+'px'
  return {width,span,height:el.clientHeight,w,h,cols,rows,pitch,top:inner?8:6+(pitch-h)/2,
   cells:new Map(),occupied:new Map(),placed:new Map(),tiles:new Map(),items}
 }
 const n=container.capacity=Math.max(container.capacity||1,...container.items.map(x=>x.pos?0:(x.slot??-1)+1))
 const rows=Math.ceil(n/cols)
 const minHeight=rows*(h+(inner?14:8))+12
 if(inner)el.style.height=Math.max(minHeight,126)+'px'
 else el.parentElement.style.height=Math.max(minHeight+padding,pages.clientHeight)+'px'
 const height=el.clientHeight
 const pitch=inner?h+14:Math.min(148,Math.max(h+8,(height-14)/Math.max(3,rows)))
 return {width,span,height,w,h,cols,pitch,top:inner?8:Math.max(6,(pitch-h)/2)}
}
function point(x,m){
 if(m.size){
  const n=(m.cells?.get(x)??x.slot)%m.size
  return {x:(n%m.cols+.5)*m.width/m.cols-m.w/2,y:m.top+Math.floor(n/m.cols)*m.pitch}
 }
 if(m.placed?.has(x))return m.placed.get(x)
 if(x.pos)return {x:x.pos[0]*(m.width-m.w),y:x.pos[1]*(m.height-m.h)}
 const n=x.slot||0
 return {x:(m.width-m.span)/2+(n%m.cols+.5)*m.span/m.cols-m.w/2,y:m.top+Math.floor(n/m.cols)*m.pitch}
}
function gridCell(p,m){
 const col=Math.floor(((p.x+m.w/2)-(m.width-m.span)/2)*m.cols/(m.span||1))
 const row=Math.round((p.y-m.top)/m.pitch)
 return (m.base||0)+Math.max(0,Math.min(m.cols-1,col))+m.cols*Math.max(0,Math.min(m.rows-1,row))
}
function projectGrid(m,container){
 const claim=(item,n)=>{
  if(n==null||m.occupied.has(n))return false
  m.occupied.set(n,item)
  m.cells.set(item,n)
  m.placed.set(item,point({slot:n},m))
  return true
 }
 // Explicit slots always win. Never compact the array to fill holes.
 for(const item of m.items)claim(item,item.slot)
 const shape=[m.width,m.height,m.cols,m.pitch].join('/')
 for(const item of m.items){
  const prior=gridProjection.get(item)
  if(!m.cells.has(item)&&prior?.container===container&&prior.shape===shape&&prior.pos===item.pos)
   claim(item,prior.n)
 }
 // Older layouts may contain overlapping free coordinates after a resize.
 // Find the nearest available cell, skipping complete rows.
 const free=new Map()
 for(const item of m.items){
  if(m.cells.has(item))continue
  const p=point(item,m)
  let n=gridCell(p,m)
  if(m.occupied.has(n)){
   if(!free.size){
    for(let i=0;i<m.rows*m.cols;i++){
     if(m.occupied.has(i))continue
     const row=Math.floor(i/m.cols)
     if(!free.has(row))free.set(row,new Set())
     free.get(row).add(i)
    }
   }
   let best=Infinity
   for(const [row,options] of free){
    const dy=(m.top+row*m.pitch-p.y)**2
    if(dy>best)continue
    for(const i of options){
     const dist=dy+(point({slot:i},m).x-p.x)**2
     if(dist<best){best=dist;n=i}
    }
   }
  }
  const row=Math.floor(n/m.cols)
  const options=free.get(row)
  if(options){options.delete(n);if(!options.size)free.delete(row)}
  claim(item,n)
  gridProjection.set(item,{container,shape,n,pos:item.pos})
 }
 return m
}
// Keep the original coordinates. A smaller window can require a temporary
// offset, which must never be written back as a user's drag.
function adapt(el,container){
 const m=metrics(el,container)
 if(m.cells)return projectGrid(m,container)
 const occupied=container.items.filter(x=>!x.pos).map(x=>point(x,m))
 const clear=p=>!occupied.some(q=>intersects(p,q,m))
 m.placed=new Map()
 for(const item of container.items.filter(x=>x.pos)){
  let p=point(item,m)
  if(!clear(p)){
   let best=Infinity,free
   for(let y=0;y<=m.height-m.h;y+=8)for(let x=0;x<=m.width-m.w;x+=8){
    const dist=(x-p.x)**2+(y-p.y)**2
    if(dist<best&&clear({x,y})){best=dist;free={x,y}}
   }
   if(!free){
    const y=m.height+4
    m.height+=m.h+10
    const surface=el===inside?el:el.parentElement
    surface.style.height=m.height+(surface.inset||0)+'px'
    free={x:p.x,y}
   }
   p=free
  }
  m.placed.set(item,p);occupied.push(p)
 }
 return m
}
function place(el,p){el.style.left=p.x+'px';el.style.top=p.y+'px'}
// These bundled marks already include the app tile background.
const edgeIcons=new Set(['zhihu','xiaohongshu','douban','mdn','npm'])
function previewCell(item,appendIcon){
 const cell=document.createElement('i')
 cell.previewItem=item
 appendIcon(cell,item)
 return cell
}
function iconFor(item,appendIcon){
 const glyph=document.createElement('b')
 glyph.className='glyph'
 if(item.items){
  glyph.classList.add('stack')
  for(const child of item.items.slice(0,4))glyph.append(previewCell(child,appendIcon))
  if(!item.items.length)glyph.innerHTML=icon('folder')
 }else{
  if(edgeIcons.has(item.id))glyph.classList.add('edgeIcon')
  appendIcon(glyph,item)
 }
 return glyph
}
function layout(el,container,grid=null,appendIcon=siteIcon.renderer(el)){
 el.replaceChildren()
 const m=grid||adapt(el,container)
 el.model=container;el.metrics=m
 for(const x of grid?.items||container.items){
  if(x.hidden===state.layout)continue
  const tile=makeTile(el,container,x,appendIcon)
  if(m.cells)m.tiles.set(m.cells.get(x),tile)
  place(tile,point(x,m));el.append(tile)
 }
}
function makeTile(el,container,x,appendIcon){
 const tile=document.createElement('div')
 tile.className='app';tile.item=x
 const b=document.createElement(x.url?'a':'button')
 configure(b,x)
 b.draggable=false;b.className='launch'
 const caption=document.createElement('span')
 caption.className='caption';caption.textContent=x.name
 b.append(iconFor(x,appendIcon),caption)
 b.onpointerdown=e=>{if(!choosing)beginDrag(e,tile,el)}
 b.oncontextmenu=e=>{e.preventDefault();if(!drag?.moved){cancelDrag();Directory.context(e,container,x)}}
 b.onclick=e=>{
  if(e.detail&&performance.now()<skipClick&&tile===lastDragged){e.preventDefault();return}
  activate(e,b,x,container)
 }
 tile.append(b)
 return tile
}
// Resolve from the model rather than a click history. The directory view can
// open a nested folder directly and the editor can change its parent.
function deskPathTo(target){
 const path=[]
 function walk(parent){
  path.push(parent)
  if(parent===target)return true
  for(const child of parent.items)if(child.items&&walk(child))return true
  path.pop()
  return false
 }
 return target&&state.pages.some(walk)?path:[]
}
function canPlaceIn(container,item){
 const path=deskPathTo(container)
 if(!path.length||path.includes(item))return false
 // Core.validate counts the page at depth zero. Check the deepest child
 // before detaching anything so an invalid move cannot lose a subtree.
 const fits=(node,depth)=>depth<12&&(!node?.items||node.items.every(x=>fits(x,depth+1)))
 return fits(item,path.length)
}
function rememberFolder(){
 if(opened&&!layer.hidden&&inside.model===opened)folderOffsets.set(opened,inside.parentElement.scrollTop)
}
const tray=$('#tray')
let trayMotion,shadeMotion,folderOrigin
function stopTray(){
 if(trayMotion)trayMotion.onfinish=null
 trayMotion?.cancel();shadeMotion?.cancel()
 trayMotion=shadeMotion=null
 layer.inert=false
 layer.style.pointerEvents=''
}
function folderButton(region,item){
 return [...region.querySelectorAll('.launch,.siteLink')].find(b=>b.member===item)
}
function folderSource(button){
 const r=(button?.querySelector('.glyph')||button)?.getBoundingClientRect()
 return r?.width&&r.height?r:null
}
// Express both endpoints relative to the final, untransformed tray. Reversing
// mid-flight uses the visible rect, even if the source tile has moved.
function moveTray(from,to,opacity,closing){
 const base=tray.getBoundingClientRect()
 const frame=r=>{
  if(!r)return {transform:'translate(0px,0px) scale(1,1)'}
  const {x,y}=centerDelta(r,base)
  return {transform:'translate('+x+'px,'+y+'px) scale('+r.width/base.width+','+r.height/base.height+')'}
 }
 const options={duration:closing?155:205,easing:motionEase,fill:closing?'forwards':'none'}
 trayMotion=tray.animate([frame(from),frame(to)],options)
 shadeMotion=layer.animate([{opacity},{opacity:closing?0:1}],options)
 if(closing){
  layer.inert=true
  layer.style.pointerEvents='none'
  trayMotion.onfinish=()=>{layer.hidden=true;stopTray()}
 }
}
function openFolder(x,trigger=null){
 const path=deskPathTo(x)
 if(path.length<2||path[0]!==current()||path.slice(1).some(p=>p.hidden===state.layout))return
 const animate=trigger&&motionEnabled()
 const visible=!layer.hidden
 const from=animate&&(visible?tray.getBoundingClientRect():folderSource(trigger))
 const opacity=animate&&visible?getComputedStyle(layer).opacity:0
 if(trigger&&!layer.contains(trigger))folderOrigin=trigger
 stopTray()
 rememberFolder()
 hidePanel()
 openedPath=path.slice(1)
 opened=x;layer.hidden=false;pages.inert=true;$('#directory').inert=true;$('#dock').inert=true;$('#pager').inert=true
 const parent=openedPath.at(-2),back=$('#folderBack')
 back.hidden=!parent
 back.title=parent?'返回「'+parent.name+'」':'返回上级'
 back.setAttribute('aria-label',back.title)
 $('#folderTitle').innerHTML=esc(x.name)+icon('edit')
 $('#folderTitle').title='编辑文件夹 · '+openedPath.map(f=>f.name).join(' / ')
 // Small folders fit their visible rows. Keep manual gaps and free coordinates intact.
 const columns=state.snapGrid?Math.min(5,Math.max(3,x.items.length,...x.items.map(item=>(item.slot??0)+1))):5
 $('#tray').style.setProperty('--folder-width',Math.ceil(columns*Math.max(115,tileSize().w)+36)+'px')
 layout(inside,x);inside.parentElement.scrollTop=folderOffsets.get(x)||0
 ;(parent?back:$('#folderClose')).focus({preventScroll:true})
 if(from)moveTray(from,null,opacity,false)
}
function folderBack(){
 const previous=opened,parent=openedPath.at(-2)
 if(parent){
  openFolder(parent,$('#folderBack'))
  folderButton(inside,previous)?.focus({preventScroll:true})
 }else closeFolder(true)
}
function closeFolder(dismiss=false){
 const region=state.layout==='directory'?$('#directory'):pages
 const button=dismiss&&opened?(folderOrigin?.isConnected?folderOrigin:folderButton(region,openedPath[0])):null
 const to=button&&motionEnabled()&&folderSource(button)
 const from=to&&tray.getBoundingClientRect()
 const opacity=to&&getComputedStyle(layer).opacity
 stopTray()
 rememberFolder()
 opened=null;openedPath=[];folderOrigin=null
 pages.inert=false;$('#directory').inert=false;$('#dock').inert=false;$('#pager').inert=false
 if(to)moveTray(from,to,opacity,true)
 else layer.hidden=true
 button?.focus({preventScroll:true})
}
function retainedFolder(){
 if(!opened)return null
 // If a folder was deleted or hidden, return to its nearest visible parent.
 const path=deskPathTo(opened)
 const candidates=path[0]===current()?path.slice(1):openedPath
 let parent=current()
 for(const child of candidates){
  if(!parent.items.includes(child)||child.hidden===state.layout)break
  parent=child
 }
 return parent===current()?null:parent
}
// User-created desktops stay in storage. Extra screens are a projection of
// that desktop at the current resolution and can disappear on resize.
const parts=new WeakMap()
let sheetIndex=0
const currentPart=()=>parts.get(current())||0
function updateDock(active=sheetIndex){
 const rail=$('#pager')
 for(const [i,b] of Array.from(rail.children).entries()){
  b.classList.toggle('current',i===active);b.setAttribute('aria-current',String(i===active))
  if(i!==active)continue
  if(state.horizontal)rail.scrollLeft=b.offsetLeft+(b.offsetWidth-rail.clientWidth)/2
  else rail.scrollTop=b.offsetTop+(b.offsetHeight-rail.clientHeight)/2
 }
}
// Long grids keep their scroll geometry and drop slots. Create the tiles
// before a navigation or drop, or as the sheet scrolls into view.
function mountSheet(sheet,appendIcon){
 if(!sheet?.pending)return
 sheet.pending=false
 nearby.unobserve(sheet)
 const plane=sheet.firstElementChild
 layout(plane,plane.model,plane.metrics,appendIcon)
}
const nearby=new IntersectionObserver(entries=>{
 for(const entry of entries)if(entry.target.isConnected&&entry.intersectionRatio>0)mountSheet(entry.target)
},{root:pages,threshold:.01})
// Keep one real search field and clock. Moving the same nodes with the
// home sheet preserves the query, focus handling and editor bindings.
let widgetSheet
function syncPageWidgets(){
 const follows=state.full&&state.layout==='tablet'&&widgetSheet?.isConnected
 const horizontal=state.horizontal
 let x=0,y=0,away=false
 if(follows&&(!state.clockEverywhere||!state.searchEverywhere)){
  const rect=widgetSheet.getBoundingClientRect()
  x=rect.left
  y=rect.top-pages.parentElement.getBoundingClientRect().top
  away=horizontal?rect.right<=.5||x>=pages.clientWidth-.5:y+rect.height<=.5||y>=pages.clientHeight-.5
 }
 function position(el,pinned){
  const hide=away&&!pinned
  if(hide!==el.inert){
   if(hide&&el===q.form){
    hidePanel()
    if(el.contains(document.activeElement))document.activeElement.blur()
   }
   el.inert=hide
  }
  const shift=(x||y)&&!pinned&&!hide?x+'px'+(y?' '+y+'px':''):''
  if(el.style.translate!==shift)el.style.translate=shift
 }
 position($('#clock'),state.clockEverywhere)
 position(q.form,state.searchEverywhere)
}
function focusSearch(){
 if(state.full&&state.layout==='tablet'&&!state.searchEverywhere){
  const rect=q.form.getBoundingClientRect()
  if(q.form.inert||!isHomeScreen()||rect.bottom<=0||rect.top>=innerHeight)goPage(homeSheet(),false)
 }
 q.focus({preventScroll:true})
}
function selectSheet(i){
 const sheet=pages.children[i]
 mountSheet(sheet)
 sheetIndex=i
 if(state.pages[sheet.page]){
  state.page=sheet.page
  parts.set(current(),sheet.screenPart)
 }
 updateDock()
}
function goPage(i,smooth=true){
 pageSwipe.stop()
 if(state.layout==='directory'){
  if(!state.pages[i])return
  LiveBar.leave();closeFolder();state.page=i;renderDirectory();updateDock();save();return
 }
 const sheet=pages.children[i]
 if(!sheet)return
 closeFolder()
 selectSheet(i)
 const panel=sheet.getBoundingClientRect(),viewport=pages.getBoundingClientRect()
 const pos=state.horizontal?{left:Math.round(panel.left-viewport.left+pages.scrollLeft),top:0}:
  {top:Math.round(panel.top-viewport.top+pages.scrollTop)}
 pages.scrollTo({...pos,behavior:smooth&&state.motion&&!matchMedia('(prefers-reduced-motion: reduce)').matches?'smooth':'instant'})
 syncPageWidgets()
 if(smooth&&!drag)save()
}
function renderDesk(){
 pageSwipe.stop()
 nearby.disconnect()
 Directory.cancelResize()
 Directory.dismiss()
 if(!LiveBar.available())LiveBar.leave()
 if(!state.full||state.layout==='directory'){
  widgetSheet=null
  syncPageWidgets()
 }
 if(!state.full||!document.body.classList.contains('full'))return
 const directory=state.layout==='directory'
 const keep=retainedFolder()
 const rail=$('#pager')
 const grid=!directory&&state.snapGrid?homeGrid():null
 layoutKey=grid?gridKey(grid):''
 document.body.classList.toggle('deskGrid',!!grid?.capacity)
 $('#directory').hidden=!directory;pages.hidden=directory;rail.hidden=directory
 if(directory){
  closeFolder();renderDirectory();updateDock()
  if(keep)openFolder(keep)
  return
 }
 const appendIcon=siteIcon.renderer(pages)
 pages.replaceChildren();rail.replaceChildren()
 pages.classList.toggle('horizontal',state.horizontal)
 rail.classList.toggle('horizontal',state.horizontal)
 rail.classList.toggle('atLeft',!state.horizontal&&state.dotsLeft)
 goPage(renderDeskPages(grid,appendIcon),false)
 if(keep)openFolder(keep)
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
function nextSlot(container){
 const used=new Set(container.items.map(x=>x.slot))
 let i=0;while(used.has(i))i++
 const el=Array.from(document.querySelectorAll('.plane,#inside')).find(e=>e.model===container&&e.clientWidth)
 if(el){
  const m=el.metrics
  if(m?.cells){
   for(const n of m.cells.values())used.add(m.size?DeskGrid.slotOf(m,n):n)
   if(m.size)i=DeskGrid.slotStart(m,parts.get(container)||0)
   while(used.has(i))i++
   return i
  }
  while(used.has(i)||container.items.some(x=>x.pos&&intersects(point(x,m),point({slot:i},m),m)))i++
 }
 return i
}
function insert(container,item){
 delete item.pos;delete item.anchor
 item.slot=nextSlot(container)
 if(state.snapGrid&&state.layout==='tablet'&&state.pages.includes(container)){
  const grid=desktopGrid(undefined,container)
  if(grid.capacity)parts.set(container,DeskGrid.partOf(grid,item.slot))
 }
 container.items.push(item)
}
function removeFrom(container,x){
 const n=container.items.indexOf(x)
 if(n>=0)container.items.splice(n,1)
}
function snapshot(before=state.page,folder=opened,part=parts.get(state.pages[before])||0){
 rememberFolder()
 // Clone the open folder together with the tree to retain object identity.
 const saved=structuredClone({pages:state.pages,folder})
 if(folder)folderOffsets.set(saved.folder,folderOffsets.get(folder)||0)
 return ()=>{closeFolder();state.pages=saved.pages;state.page=before;parts.set(current(),part);opened=saved.folder}
}
function finish(text,undo){
 if(!draw())return false
 dlg.close()
 if(text)msg(text,undo)
 return true
}
icons.home='M3 10.5 12 3l9 7.5V21h-6v-7H9v7H3Z'
const homeIndex=()=>state.home?Math.max(0,state.pages.findIndex(p=>p.uid===state.home.uid)):0
const pageName=p=>p.toolbar?'收藏夹栏副本':'第 '+state.pages.slice(0,state.pages.indexOf(p)+1).filter(x=>!x.toolbar).length+' 页'
const pageLabel=p=>pageName(p)+(p===state.pages[homeIndex()]?' · 主屏':'')
function homeSheet(){
 const page=homeIndex(),part=state.home?.part??0
 // Match renderDeskPages when a wider grid reduces the number of screens.
 let target=-1
 for(const [i,s] of Array.from(pages.children).entries()){
  if(s.page===page&&(target<0||s.screenPart<=part))target=i
 }
 return target
}
function isHomeScreen(){
 return state.layout==='directory'?state.page===homeIndex():sheetIndex===homeSheet()
}
function setCurrentHome(){
 if(isHomeScreen())return
 state.home={uid:current().uid,part:state.layout==='directory'?0:currentPart()}
 draw()
}
function createDesktop(){
 if(state.pages.length>=250)return msg('桌面数量已达上限')
 if(!state.barOnly||state.layout!=='directory')state.page=state.pages.push({uid:Core.uid(),items:[]})-1
 delete state.barOnly
 draw()
}
function pageRemoval(p){
 if(p.toolbar)return '移除副本'
 if(state.pages.length>1||LiveBar.available())return '删除页面'
 return p.items.length?'清空页面':''
}
// Only references from state.pages are accepted here. A live folder can never
// enter this flow, even if a browser bookmark has the same id as a local page.
function deleteDesktop(p=current()){
 const label=pageRemoval(p)
 if(!label||!state.pages.includes(p))return
 const before=state,version=saved,name=pageName(p)
 function apply(){
  if(state!==before||version!==saved||localStorage.getItem(storeKey)!==version||!state.pages.includes(p))
   return reportSaveError('其他页面已修改配置，请重试。')
  const oldPages=state.pages,oldIndex=state.page,oldHome=state.home
  const previousPart=parts.get(oldPages[0])
  const active=current(),removedHome=p===oldPages[homeIndex()]
  const undo=()=>{
   LiveBar.leave()
   delete state.barOnly
   state.pages=oldPages
   state.page=oldIndex
   if(previousPart!==undefined)parts.set(oldPages[0],previousPart)
   if(oldHome)state.home=oldHome
   else delete state.home
  }
  if(choosing)toggleSelect()
  organize(false)
  closeFolder()
  moveUndo=null
  state.pages=oldPages.filter(x=>x!==p)
  if(!state.pages.length){
   state.pages.push({uid:Core.uid(),items:[]})
   if(LiveBar.available())state.barOnly=true
  }
  if(removedHome){
   delete state.home
   parts.set(state.pages[0],0)
  }
  state.page=active!==p?state.pages.indexOf(active):removedHome?0:Math.max(0,oldIndex-1)
  if(!finish((label==='清空页面'?'已清空':'已移除')+name,undo))return
  if(state.barOnly&&!LiveBar.active())LiveBar.resume()
 }
 if(!p.items.length)return apply()
 let urls=0,dirs=0
 function count(folder){
  for(const x of folder.items){
   if(x.items){dirs++;count(x)}
   else urls++
  }
 }
 count(p)
 const detail=[urls&&urls+' 个网址',dirs&&dirs+' 个文件夹'].filter(Boolean).join('、')
 const title=p.toolbar?'移除收藏夹栏副本？':(label==='清空页面'?'清空':'删除')+name+'？'
 pop(title,'<p id="pageSummary">'+detail+' 将从本地移除。<br>浏览器书签不受影响。</p>'+
  '<div class="line"><button class="btn" id="cancelPage">取消</button><button class="btn warn" id="confirmPage">'+label+'</button></div>')
 $('#cancelPage').onclick=()=>dlg.close()
 $('#confirmPage').onclick=apply
 $('#cancelPage').focus()
}
function appendSheet(p,page,m,draft=false,appendIcon,defer=false){
 const sheet=document.createElement('section'),plane=document.createElement('div'),nav=document.createElement('button')
 const index=pages.childElementCount
 const label=draft?'新桌面':p.toolbar?'收藏夹栏副本'+(m?.part?' · '+(m.part+1):''):'第 '+(index+1)+' 屏'
 sheet.page=page;sheet.screenPart=m?.part||0
 sheet.className='sheet';sheet.setAttribute('aria-label',label);plane.className='plane'
 if(m)plane.style.width=m.width+'px'
 else{
  if(state.limitWidth)plane.style.maxWidth=DeskGrid.planeWidth(innerWidth)+'px'
  const inset=Minimal.sheetInset(page===homeIndex())
  sheet.inset=inset.top+inset.bottom
  sheet.style.paddingBlock=inset.top+'px '+inset.bottom+'px'
 }
 sheet.append(plane);pages.append(sheet)
 if(defer){
  sheet.pending=true
  plane.model=p;plane.metrics=m
  nearby.observe(sheet)
 }else layout(plane,p,m,appendIcon)
 nav.innerHTML='<b></b>';nav.setAttribute('aria-label',label);nav.onclick=()=>goPage(index)
 nav.classList.toggle('draft',draft)
 $('#pager').append(nav)
 return index
}
function renderDeskPages(grid,appendIcon){
 const defer=grid?.capacity&&state.pages.reduce((n,p)=>n+p.items.length,0)>4*grid.capacity
 const homePage=homeIndex()
 let active=0
 for(const [i,p] of state.pages.entries()){
  const metrics=i===homePage?grid:grid?.profile?.regular||grid
  const list=grid?.capacity?DeskGrid.partition(metrics,p.items.filter(x=>x.hidden!==state.layout)):[null]
  for(const [j,m] of list.entries()){
   const index=appendSheet(p,i,m,false,appendIcon,defer)
   if(state.page===i&&(!j||m.part<=currentPart()))active=index
  }
 }
 mountSheet(pages.children[active],appendIcon)
 const home=homeSheet()
 widgetSheet=pages.children[home]
 if(home>=0){
  const nav=$('#pager').children[home]
  nav.firstElementChild.classList.add('homeMark')
  nav.title='主屏'
  nav.setAttribute('aria-label',nav.getAttribute('aria-label')+'，主屏')
 }
 return active
}
let skipClick=0,lastDragged=null,moveUndo=null
function intersects(a,b,m){return Math.abs(a.x-b.x)<m.h*.72&&Math.abs(a.y-b.y)<m.h*.91}
function beginDrag(e,tile,el){
 if(e.button!==0||drag)return
 const r=tile.getBoundingClientRect()
 drag={id:e.pointerId,timeStamp:e.timeStamp,tile,el,item:tile.item,src:el.model,x:e.clientX,y:e.clientY,dx:e.clientX-r.left,dy:e.clientY-r.top,start:state.page,startSheet:sheetIndex,startPart:currentPart(),folder:opened}
 if(e.pointerType==='touch'){
  drag.touch=true
  drag.timer=setTimeout(()=>{if(drag&&!drag.moved){drag.lifted=true;tile.classList.add('lifted')}},260)
 }
}
function clearMark(){
 document.querySelectorAll('.merge,#pager .over').forEach(t=>t.classList.remove('merge','over'))
}
// The pointer ghost leaves in the same frame that the real glyph takes
// over. A folder preview has its own destination for each visible member.
function settleDrop(d,folder){
 if(!d.lastRect||!motionEnabled())return
 const region=opened?inside:pages.children[sheetIndex]
 if(!region)return
 const button=folderButton(region,folder||d.item)
 if(!button)return
 const target=folder?[...button.querySelectorAll('.stack i')].find(i=>i.previewItem?.uid===d.item.uid):button.querySelector('.glyph')
 if(!target)return
 const dest=target.getBoundingClientRect()
 if(!dest.width||dest.right<=0||dest.left>=innerWidth||dest.bottom<=0||dest.top>=innerHeight)return
 const {x,y}=centerDelta(d.lastRect,dest)
 const duration=Math.min(195,110+Math.hypot(x,y)*.24)
 target.animate([{translate:x+'px '+y+'px',scale:d.lastRect.width/dest.width},
  {translate:'0px 0px',scale:1}],{duration,easing:motionEase})
}
function cancelDrag(revert=true){
 const d=drag;if(!d)return
 if(deferredSync)queueMicrotask(resumeSync)
 drag=null;clearTimeout(d.timer);clearTimeout(d.edge);clearMark();d.tile.classList.remove('lifted')
 if(d.moved){
  lastDragged=d.tile;skipClick=performance.now()+240
  document.body.classList.remove('dragging')
  if(motionEnabled())d.lastRect=d.ghost.querySelector('.glyph').getBoundingClientRect()
  d.ghost.remove();d.preview?.remove();d.tile.classList.remove('source')
  if(revert){if(d.startSheet!==sheetIndex)goPage(d.startSheet,false);if(d.folder&&opened!==d.folder)openFolder(d.folder)}
  if(d.draft){pages.lastElementChild.remove();$('#pager').lastElementChild.remove()}
  if(revert)settleDrop(d)
 }
}
// A drag can visit one new screen. It has no place in storage until a valid
// drop, so Escape, pointer cancellation and returning to another page are safe.
function flipWhileDragging(d,next){
 if(d!==drag||opened||state.layout!=='tablet'||next<0)return
 if(next===pages.childElementCount&&!d.draft&&state.pages.length<250){
  d.draft={uid:Core.uid(),items:[]}
  const grid=state.snapGrid&&homeGrid().capacity?desktopGrid(undefined,d.draft):null
  appendSheet(d.draft,state.pages.length,grid?.capacity?DeskGrid.partition(grid,[])[0]:null,true)
 }
 if(!pages.children[next])return
 goPage(next,false)
 clearMark()
 updateDrop(d)
}
function hoverEdge(d,dot){
 const {x,y}=d.pointer
 const step=y>innerHeight-36||x>innerWidth-24?1:y<36||x<24?-1:0
 const zone=opened||state.layout!=='tablet'?null:dot||step
 // Only turn once until the user leaves this edge. Holding a pointer still
 // should not carry an icon through every page or create extra desktops.
 if(d.zone===zone)return
 clearTimeout(d.edge);d.zone=zone
 if(!zone)return
 const next=dot?[...$('#pager').children].indexOf(dot):sheetIndex+step
 if(next!==sheetIndex)d.edge=setTimeout(()=>flipWhileDragging(d,next),380)
}
function track(e){
 const d=drag;if(!d||e.pointerId!==d.id)return
 const x=e.clientX,y=e.clientY
 if(!d.moved){
  if(Math.hypot(x-d.x,y-d.y)<6)return
  const delta=state.horizontal?x-d.x:y-d.y,cross=state.horizontal?y-d.y:x-d.x
  if(d.touch&&!organizing&&!d.lifted&&!opened&&Math.abs(delta)>Math.abs(cross)){
   e.preventDefault()
   cancelDrag();lastDragged=d.tile;skipClick=performance.now()+500
   if(pageSwipe.start(e,{clientX:d.x,clientY:d.y,timeStamp:d.timeStamp}))pageSwipe.move(e)
   return
  }
  clearTimeout(d.timer);d.moved=true
  d.ghost=d.tile.cloneNode(true);d.ghost.id='dragItem';document.body.append(d.ghost)
  document.body.classList.add('dragging');d.tile.classList.add('source')
  document.body.setPointerCapture(e.pointerId)
 }
 e.preventDefault();clearMark()
 const left=x-d.dx,top=y-d.dy
 place(d.ghost,{x:left,y:top})
 if(opened){
  const r=$('#tray').getBoundingClientRect()
  if(x<r.left||x>r.right||y<r.top||y>r.bottom)closeFolder()
 }
 const dot=document.elementFromPoint(x,y)?.closest('#pager button')
 d.pointer={x,y}
 hoverEdge(d,dot)
 updateDrop(d,dot)
}
function updateDrop(d,dot=document.elementFromPoint(d.pointer.x,d.pointer.y)?.closest('#pager button')){
 // The directory does not have a plane or grid metrics. Its row labels and
 // tabs are explicit destinations when a bookmark is dragged out of the tray.
 if(opened||state.layout==='directory'){
  const hit=document.elementFromPoint(d.pointer.x,d.pointer.y)
  const back=opened&&hit?.closest('#folderBack:not([hidden])')
  if(back||!opened){
   const tab=hit?.closest('#directory nav button[data-page]')
   const page=tab?Number(tab.dataset.page):-1
   const link=hit?.closest('#directory .siteLink')
   const row=hit?.closest('#directory .groupLine')
   const label=link?.member?.items?link:row?.querySelector('.dirHeading')
   const target=back?openedPath.at(-2):state.pages[page]||
    (label?.member?.items?label.member:current())
   const invalid=!canPlaceIn(target,d.item)
   if(!invalid)(back||tab||label)?.classList.add('merge')
   d.preview?.remove()
   d.ghost.classList.toggle('blocked',invalid)
   d.drop={target,invalid,page,append:true,back:!!back}
   return
  }
 }
 dot?.classList.add('over')
 const el=opened?inside:pages.children[sheetIndex].firstElementChild
 const r=el.getBoundingClientRect(),m=el.metrics
 const left=d.pointer.x-d.dx,top=d.pointer.y-d.dy
 const pos={x:Math.max(0,Math.min(m.width-m.w,left-r.left)),y:Math.max(0,Math.min(m.height-m.h,top-r.top))}
 const slot=m.cells?gridCell(pos,m):null
 const near=m.cells?[m.tiles.get(slot)].filter(t=>t&&t.item!==d.item):
  Array.from(el.children).filter(t=>t.item!==d.item&&intersects(point(t.item,m),pos,m))
 const other=near[0],pt=other&&point(other.item,m)
 const merge=!dot&&near.length===1&&(other.item.items||!d.item.items)&&
  Math.hypot(left-r.left-pt.x,top-r.top-pt.y)<m.h*.35
 if(merge)other.classList.add('merge')
 const reserved=m.size&&m.blocked.has(slot%m.size)
 const invalid=reserved||near.length&&!merge
 if(m.cells&&!invalid&&!near.length&&!dot){
  const preview=d.preview??=document.createElement('div')
  preview.className='gridPreview';preview.setAttribute('aria-hidden','true')
  preview.style.width=m.w+'px';preview.style.height=m.h+'px'
  place(preview,point({slot},m))
  if(preview.parentElement!==el)el.append(preview)
 }else d.preview?.remove()
 d.ghost.classList.toggle('blocked',!!invalid&&!dot)
 const sheet=dot?[...$('#pager').children].indexOf(dot):-1
 d.drop={other:merge?other.item:null,invalid,reserved,target:el.model,slot,m,
  coords:[pos.x/Math.max(1,m.width-m.w),pos.y/Math.max(1,m.height-m.h)],
  sheet,page:dot?pages.children[sheet].page:-1}
}
// A drop within the open folder must not close the layer, restart its
// entrance animation or replace unrelated tiles (including pending icons).
function refreshFolderDrop(other){
 const remaining=new Set(opened.items.filter(x=>x.hidden!==state.layout))
 const appendIcon=other?siteIcon.renderer(inside):null
 const m=inside.metrics=adapt(inside,opened)
 const position=tile=>{
  if(m.cells)m.tiles.set(m.cells.get(tile.item),tile)
  place(tile,point(tile.item,m))
 }
 for(const tile of [...inside.children]){
  if(!remaining.delete(tile.item)){tile.remove();continue}
  if(tile.item===other)refreshStack(tile)
  position(tile)
 }
 for(const x of remaining){
  const tile=makeTile(inside,opened,x,appendIcon||siteIcon.renderer(inside))
  position(tile)
  inside.append(tile)
 }
 // Keep the folder preview behind the layer in sync with its first four items.
 if(state.layout==='directory')renderDirectory()
 else{
  const parent=[...pages.querySelectorAll('.app')].find(tile=>tile.item===opened)
  if(parent)refreshStack(parent)
 }
}
function refreshStack(tile){
 const stack=tile.querySelector('.stack')
 const cells=new Map([...stack.querySelectorAll('i')].map(cell=>[cell.previewItem,cell]))
 const preview=tile.item.items.slice(0,4)
 if(preview.length===cells.size&&preview.every((x,i)=>stack.children[i].previewItem===x))return
 const appendIcon=siteIcon.renderer(stack)
 stack.replaceChildren(...preview.map(x=>cells.get(x)||previewCell(x,appendIcon)))
}
function release(e){
 const d=drag;if(!d||e.pointerId!==d.id)return
 if(!d.moved){
  cancelDrag()
  if(d.lifted){lastDragged=d.tile;skipClick=performance.now()+500;organize(true)}
  return
 }
 track(e)
 const {other,invalid,reserved,target,coords,page,slot,append,back,m,sheet}=d.drop
 const item=d.item,dest=page>=0?(state.pages[page]||d.draft):(other?.items?other:target)
 const create=!!d.draft&&dest===d.draft
 if(page<0&&reserved){cancelDrag();msg('此处有小组件，请换个空位');return}
 if(page<0&&((target===d.src&&(append||slot===d.el.metrics.cells?.get(item)))||other===d.src)){cancelDrag();return}
 if(invalid&&!append&&page<0){cancelDrag();msg('这里有图标，换个空位或拖到网站正中合并');return}
 if(repeatBlocked(other&&!other.items?[other]:dest.items,item.url,item)){
  cancelDrag();msg('此位置已有该网址');return
 }
 const child=other&&!other.items?{items:[other,item]}:item
 if(!create&&!canPlaceIn(dest,child)){
  cancelDrag();msg('不能移入自身或子文件夹，请检查文件夹层级');return
 }
 const to=pages.children[sheet]
 mountSheet(to)
 const destGrid=to?.firstElementChild.metrics
 let free
 if(destGrid?.size){
  if(to.page===d.start&&to.screenPart===d.startPart&&dest===d.src){cancelDrag();return}
  free=destGrid.available.find(n=>!destGrid.tiles.has(n+destGrid.base))
  if(free==null){cancelDrag();msg('这一屏已满，请换一屏');return}
 }
 const undo=snapshot(d.start,d.folder,d.startPart)
 // Once a user makes a deliberate move, preserve the projected neighbours
 // and the empty cell left behind, including on an imported free layout.
 for(const grid of new Set([d.el.metrics,m,destGrid])){
  if(grid?.size)for(const [x,n] of grid.cells)x.slot=DeskGrid.slotOf(grid,n)
 }
 cancelDrag(false)
 if(create)state.page=state.pages.push(d.draft)-1
 removeFrom(d.src,item);delete item.anchor
 if(page>=0){
  state.page=page
  if(destGrid?.size){
   parts.set(current(),to.screenPart);delete item.pos
   pinToCell(item,destGrid,free+destGrid.base);current().items.push(item)
  }else insert(current(),item)
 }else if(append){
  insert(target,item)
  if(back)opened=target
 }else if(other){
  if(other.items)insert(other,item)
  else{
   const f={uid:Core.uid(),name:'新文件夹',slot:slot??other.slot,pos:other.pos,items:slots([other,item])}
   if(m?.size)pinToCell(f,m,slot)
   for(const x of f.items){delete x.pos;delete x.anchor}
   target.items[target.items.indexOf(other)]=f
   d.createdFolder=f
  }
 }else if(slot!==null){
  // A free position belongs to its original surface, never the destination.
  if(target!==d.src)delete item.pos
  if(m.size)pinToCell(item,m,slot)
  else item.slot=slot
  target.items.push(item)
 }else{
  delete item.slot;item.pos=coords;target.items.push(item)
 }
 const inFolder=d.el===inside&&opened===d.src&&target===opened&&page<0&&!append
 if(!commitView(inFolder?()=>refreshFolderDrop(other):paint))return
 settleDrop(d,d.createdFolder||other)
 if(other)msg(other.items?'已移入「'+other.name+'」':'已创建文件夹，点击名称可改名',undo)
 else{
  clearTimeout(notice);$('#msg').hidden=true
  moveUndo={undo,model:state,pages:JSON.stringify(state.pages)}
 }
}
function organize(on){
 if(on&&choosing)toggleSelect()
 if(!on&&organizing){
  Minimal.cancelGesture()
  Directory.cancelResize()
 }
 organizing=on
 if(on){
  hidePanel()
  Directory.dismiss()
 }
 document.body.classList.toggle('managing',on)
 for(const el of [q,$('#go'),$('#engine'),$('#cornerSettings'),$('#nowPlaying'),$('#folderTitle'),$('#folderAdd')])el.inert=on
 syncMenuPlugins()
 const toggle=$('#editMode')
 toggle.setAttribute('aria-pressed',String(on))
 toggle.innerHTML=icon(on?'check':'edit')+(on?'退出编辑模式':'编辑模式')
}
function deskKeys(e){
 if(e.key==='Escape'&&pageSwipe.active()){e.preventDefault();pageSwipe.cancel();return true}
 if(e.key==='Escape'&&organizing&&!opened&&!drag){
  e.preventDefault();organize(false);return true
 }
 if(!state.full)return false
 if((e.ctrlKey||e.metaKey)&&e.code==='KeyZ'&&!e.shiftKey&&!e.altKey&&!drag&&
    !e.target.closest('input,textarea,select,[contenteditable]')&&moveUndo){
  const last=moveUndo;moveUndo=null
  if(last.model===state&&last.pages===JSON.stringify(state.pages)){
   e.preventDefault();last.undo();draw();return true
  }
 }
 if(e.key==='Escape'){
  if(drag){cancelDrag();return true}
  if(opened){e.preventDefault();folderBack();return true}
 }
 if(e.altKey&&e.code==='KeyM')cancelDrag()
 if(opened||!sug.hidden||e.target===q)return false
 if(e.key==='Home'&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!drag){
  e.preventDefault()
  if(state.barOnly&&LiveBar.active())LiveBar.enter()
  else goPage(Math.max(0,state.layout==='directory'?homeIndex():homeSheet()))
  return true
 }
 if(['PageUp','PageDown'].includes(e.key)){
  e.preventDefault()
  const delta=e.key==='PageDown'?1:-1
  if(state.layout==='directory')Directory.stepPage(delta)
  else goPage(sheetIndex+delta)
  return true
 }
 return false
}
function setupDesk(){
 $('#bookmarks').insertAdjacentHTML('afterbegin',icon('book'))
 $('#bookmarks').onclick=openLibrary
 $('#quickFolder').innerHTML=icon('folder')+'新建文件夹'
 $('#quickFolder').onclick=()=>editItem(current(),null,true)
 $('#add').onclick=addMenu
 organize(false)
 $('#folderClose').onclick=()=>closeFolder(true);layer.onclick=e=>{if(e.target===layer)closeFolder(true)}
 $('#folderBack').onclick=folderBack
 $('#folderTitle').onclick=()=>editItem(parentOf(opened),opened)
 $('#folderAdd').onclick=()=>editItem(opened)
}
// Pointer and release share one scroll position. While the pointer owns the
// track, turn native snapping off so even a one-pixel reversal is visible.
const pageSwipe=(()=>{
 let gesture,animation
 const clamp=(n,lo,hi)=>Math.max(lo,Math.min(n,hi))
 function show(g,position){
  const offset=clamp(position,g.low,g.high)
  g.position=position
  pages[g.axis]=offset
  const visible=g.index+(offset<g.first-g.size/2?-1:offset>g.last+g.size/2?1:0)
  if(visible!==g.visible){g.visible=visible;updateDock(visible)}
  // Home widgets follow edge resistance too. Pinned widgets stay put.
  const pull=motionEnabled()?42*Math.tanh((offset-position)/145):0
  pages.style.translate=pull?(g.horizontal?pull+'px 0':'0 '+pull+'px'):''
  syncPageWidgets()
 }
 function stop(){
  if(!gesture)return
  const g=gesture
  gesture=null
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
  const size=horizontal?pages.clientWidth:pages.clientHeight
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
  const first=Math.round(sheet.getBoundingClientRect()[edge]-pages.getBoundingClientRect()[edge]+start)
  // A free-layout sheet can be taller than the viewport. Allow scrolling
  // within that sheet before crossing either boundary to its neighbour.
  const last=first+(horizontal?0:Math.max(0,sheet.offsetHeight-size))
  const low=index?first-size:first
  const high=index+1<pages.childElementCount?last+size:last
  const coord=horizontal?'clientX':'clientY'
  gesture={horizontal,axis,size,index,first,last,low,high,position,coord,visible:index,
   id:e.pointerId,anchor:origin[coord],cross:horizontal?origin.clientY:origin.clientX,start:position,samples:[{t:origin.timeStamp,p:position}]}
  if(e.buttons&1)pages.setPointerCapture(e.pointerId)
  return true
 }
 function move(e){
  const g=gesture
  if(!g||g.id!==e.pointerId)return
  const p=g.start+g.anchor-e[g.coord]
  if(p===g.position)return
  if(p<g.first)mountSheet(pages.children[g.index-1])
  if(p>g.last)mountSheet(pages.children[g.index+1])
  show(g,p)
  g.samples.push({t:e.timeStamp,p})
  while(g.samples.length>2&&g.samples[1].t<e.timeStamp-85)g.samples.shift()
 }
 function settle(g,index,end,velocity){
  cancelAnimationFrame(animation)
  g.id=null
  const from=g.position,distance=end-from
  const finish=()=>{
   show(g,end)
   if(index!==sheetIndex){selectSheet(index);save()}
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
  const sample=g.samples[0],elapsed=e.timeStamp-sample.t
  const velocity=e.timeStamp-g.samples.at(-1).t>85?0:(g.position-sample.p)/Math.max(12,elapsed)
  const rest=clamp(g.position,g.first,g.last)
  const delta=g.position-rest,dir=Math.sign(delta)
  const speed=velocity*dir
  const reversing=delta*(g.position-g.start)<0
  const far=Math.abs(delta)>=(reversing?g.size/2:Math.min(110,g.size*.22))
  const across=(g.horizontal?e.clientY:e.clientX)-g.cross
  const flick=Math.abs(delta)>=20&&speed>.45&&Math.abs(g.position-g.start)>Math.abs(across)
  const turn=(flick||far&&speed>-.45)&&pages.children[g.index+dir]
  settle(g,turn?g.index+dir:g.index,turn?rest+dir*g.size:rest,velocity)
 }
 function cancel(){
  const g=gesture
  if(!g)return
  if(g.id!=null&&pages.hasPointerCapture(g.id))pages.releasePointerCapture(g.id)
  settle(g,g.index,clamp(g.start,g.first,g.last),0)
 }
 function bind(signal){
  $('main').addEventListener('pointerdown',e=>{
   if(e.button!==0||drag||e.target.closest('button,a,form,#clock,#pager,#dock,#directory,#folderLayer'))return
   start(e)
  },{signal})
  document.addEventListener('pointermove',move,{signal})
  document.addEventListener('pointerup',release,{signal})
  document.addEventListener('pointercancel',e=>{if(gesture?.id===e.pointerId)cancel()},{signal})
  pages.addEventListener('lostpointercapture',e=>{
   if(e.target===pages&&gesture?.id===e.pointerId)cancel()
  },{signal})
  window.addEventListener('blur',()=>{if(gesture?.id!=null)cancel()},{signal})
  window.addEventListener('resize',stop,{signal})
 }
 return {start,move,cancel,stop,bind,active:()=>!!gesture}
})()
// Scope drag, swipe, scrolling and resize handlers to the running desktop.
let deskEvents
let deskCleanup
function syncDesktop(on){
 clearTimeout(deskCleanup)
 if(!on){
  pageSwipe.stop()
  nearby.disconnect()
  deskEvents?.abort()
  deskEvents=null
  clearTimeout(resizeTimer)
  cancelAnimationFrame(frame)
  if(drag)cancelDrag()
  if(organizing)organize(false)
  closeFolder()
  const clear=()=>{for(const el of [pages,$('#directory'),$('#pager'),inside])el.replaceChildren()}
  // Keep the inert tiles painted until the exit transition ends.
  if(installed('full')&&motionEnabled()&&document.body.classList.contains('switching'))deskCleanup=setTimeout(clear,130)
  else clear()
  moveUndo=null
  return
 }
 if(deskEvents)return
 deskEvents=new AbortController()
 const {signal}=deskEvents
 pageSwipe.bind(signal)
 pages.addEventListener('scroll',()=>{
  if(!pageSwipe.active())syncPageWidgets()
  if(drag||pageSwipe.active())return
  cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{
   if(!state.full||drag||pageSwipe.active()||state.layout==='directory')return
   const bounds=pages.getBoundingClientRect()
   const mid=state.horizontal?bounds.left+bounds.width/2:bounds.top+bounds.height/2
   const i=Array.from(pages.children).findIndex(el=>el.getBoundingClientRect()[state.horizontal?'right':'bottom']>mid)
   if(i>=0&&sheetIndex!==i){selectSheet(i);save()}
  })
 },{signal})
 let wheelLock=0
 window.addEventListener('wheel',e=>{
  if(e.defaultPrevented||state.layout==='directory'||!state.full||!sug.hidden||!engineRow.hidden||opened||dlg.open||$('#studio')?.open||
   $('#deskMenu:not([hidden])')||window.TablayOmni?.active?.()||e.ctrlKey||e.target.closest('#pager'))return
  if(pageSwipe.active()){e.preventDefault();return}
  if(drag){
   e.preventDefault()
   if(drag.moved&&Math.abs(e.deltaY)>4&&performance.now()>(drag.wheelLock||0)){
    clearTimeout(drag.edge)
    drag.wheelLock=performance.now()+450
    flipWhileDragging(drag,sheetIndex+Math.sign(e.deltaY))
   }
   return
  }
  if(state.horizontal){
   if(Math.abs(e.deltaX)>Math.abs(e.deltaY)&&pages.contains(e.target))return
   const sheet=pages.children[sheetIndex]
   if(pages.contains(e.target)&&sheet?.offsetHeight>pages.clientHeight+1)return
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
 document.addEventListener('pointermove',track,{passive:false,signal})
 document.addEventListener('pointerup',release,{signal})
 document.addEventListener('pointercancel',()=>cancelDrag(),{signal})
 document.addEventListener('dragstart',e=>{if(e.target.closest('.app'))e.preventDefault()},{signal})
 window.addEventListener('blur',()=>cancelDrag(),{signal})
 window.addEventListener('resize',()=>{cancelDrag();clearTimeout(resizeTimer);resizeTimer=setTimeout(renderDesk,100)},{signal})
}
