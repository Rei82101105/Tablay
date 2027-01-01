// The folder tray and the page model are shared by the built-in layouts.
// Only a layout with a paged icon surface supplies these optional operations.
let desktopPlane
const activePlane=()=>desktopPlane?.layout===state.layout?desktopPlane:null
const deskBar=()=>typeof LiveBar==='undefined'?null:LiveBar
function activeDeskBar(){
 const bar=deskBar()
 return bar?.active()?bar:null
}
const deskBatch=()=>typeof DeskBatch==='undefined'?null:DeskBatch
const responsiveDesktop=()=>(typeof desktopSession!=='undefined'&&desktopSession?.responsive)||
 (!opened&&moduleFor(Core.desktopFor(state.layout)?.id)?.responsive)
const deskScale=()=>activePlane()?.scale()??1
const pages=$('#pages'),layer=$('#folderLayer'),inside=$('#inside')
let resizeTimer
let planeWidth,planeHeight,planeDensity
function planeFitsViewport(){
 if(opened||planeWidth!==innerWidth||planeHeight!==innerHeight||planeDensity!==devicePixelRatio)return false
 const plane=activePlane()
 return !!plane&&(!state.snapGrid||plane.unchanged())
}
let openedPath=[]
const folderOffsets=new WeakMap()
const foldersOn=p=>p.items.filter(x=>x.items)
const slots=items=>items.map((x,i)=>({...x,slot:i}))
const {point,setFreePoint,clearFreePoint,gridCell,projectGrid,adaptFree,intersects,planShift}=createDesktopGeometry({
 folderBox:m=>activePlane().folderBox(m),
 swap:(drag,sheet,tile)=>drag.plane?.swap(drag,sheet,tile)
})
function scheduleDeskLayout(){
 if(!state.full||responsiveDesktop())return
 clearTimeout(resizeTimer)
 resizeTimer=setTimeout(()=>{
  if(!drag&&activePlane()?.unchanged()!==true)renderDesk()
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
 const maxCols=inner?(windowsDesktop()?folderColumns(container):5):7
 const span=Math.min(1036,width),cols=Math.max(1,Math.min(maxCols,Math.floor(span/w)))
 if(state.snapGrid!==false||state.layout==='directory'||inner&&windowsDesktop()){
  const items=container.items.filter(x=>!Core.tileHidden(x,state.layout))
  const count=Math.max(1,items.length,...items.map(x=>(x.slot??-1)+1))
  const visibleRows=inner?1:Math.max(1,Math.floor((pages.clientHeight-padding-12)/(h+8)))
  const rows=Math.max(visibleRows,Math.ceil(count/cols))
  const pitch=inner?h+14:Math.max(h+8,Math.min(148,(pages.clientHeight-padding-12)/visibleRows))
  const surface=inner?el:el.parentElement
  const minHeight=inner?(windowsDesktop()?0:126):pages.clientHeight
  surface.style.height=Math.max(Math.ceil(rows*pitch)+12+padding,minHeight)+'px'
  return {width,span,height:el.clientHeight,w,h,cols,rows,pitch,top:inner?8:6+(pitch-h)/2,
   cells:new Map(),occupied:new Map(),placed:new Map(),tiles:new Map(),items}
 }
 const n=Math.max(container.capacity||1,...container.items.map(x=>x.pos?0:(x.slot??-1)+1))
 const rows=Math.ceil(n/cols)
 const minHeight=rows*(h+(inner?14:8))+12
 if(inner)el.style.height=Math.max(minHeight,126)+'px'
 else el.parentElement.style.height=Math.max(minHeight+padding,pages.clientHeight)+'px'
 const height=el.clientHeight
 const pitch=inner?h+14:Math.min(148,Math.max(h+8,(height-14)/Math.max(3,rows)))
 return {width,span,height,w,h,cols,pitch,top:inner?8:Math.max(6,(pitch-h)/2)}
}
function adapt(el,container){
 const m=metrics(el,container)
 if(m.cells)return projectGrid(m,container)
 const height=m.height
 adaptFree(m,container)
 // Apply the final height once, after projecting all the displaced icons.
 if(m.height!==height){
  const surface=el===inside?el:el.parentElement
  surface.style.height=m.height+(surface.inset||0)+'px'
 }
 return m
}
function place(el,p){el.style.left=p.x+'px';el.style.top=p.y+'px'}
// These bundled marks already include the app tile background.
const edgeIcons=new Set(['zhihu','xiaohongshu','douban','mdn','npm'])
function fillIcon(face,item,appendIcon){
 if(edgeIcons.has(item.id))face.classList.add('edgeIcon')
 appendIcon(face,item)
}
function previewCell(item,appendIcon){
 const cell=document.createElement('i')
 cell.previewItem=item
 fillIcon(cell,item,appendIcon)
 return cell
}
function folderContents(folder){
 const visible=folder.items.filter(x=>!Core.tileHidden(x,state.layout))
 // Tray drops append to the backing array. The cover follows the grid,
 // leaving the original bookmark order untouched.
 if(windowsDesktop())visible.sort((a,b)=>(a.slot??Infinity)-(b.slot??Infinity))
 return visible
}
function iconFor(item,appendIcon,large=false){
 const glyph=document.createElement('b')
 glyph.className='glyph'
 if(item.items){
  glyph.classList.add('stack')
  const visible=folderContents(item)
  if(large)activePlane().preview(glyph,visible,appendIcon)
  else for(const child of visible.slice(0,4))glyph.append(previewCell(child,appendIcon))
  if(!glyph.childElementCount)glyph.innerHTML=icon('folder')
 }else fillIcon(glyph,item,appendIcon)
 return glyph
}
function layout(el,container,grid=null,appendIcon=siteIcon.renderer(el)){
 el.replaceChildren()
 const m=grid||adapt(el,container)
 el.model=container;el.metrics=m
 // A free desktop can contain thousands of imported links. Dispatch the
 // three actions once per plane. Tray and phone previews own their links.
 if(m.spots)el.onpointerdown=el.oncontextmenu=el.onclick=shortcutAction
 appendTiles(el,grid?.items||container.items,appendIcon)
}
function appendTiles(el,items,appendIcon){
 const {model:container,metrics:m}=el
 for(const x of items){
  if(Core.tileHidden(x,state.layout))continue
  const tile=makeTile(el,container,x,appendIcon)
  if(m.tileOf)m.tileOf.set(x,tile)
  if(m.cells){
   const cells=m.large?.get(x)||[m.cells.get(x)]
   for(const n of cells)m.tiles.set(n,tile)
  }
  place(tile,point(x,m));el.append(tile)
 }
}
// Via intercepts a long press on an anchor before the tile drag can finish.
const viaTouchTiles=Core.via&&(navigator.maxTouchPoints>0||matchMedia('(pointer:coarse)').matches)
function makeTile(el,container,x,appendIcon){
 const tile=document.createElement('div')
 tile.className='app';tile.item=x
 if(el.metrics.size||el.metrics.spots)tile.style.width=el.metrics.w+'px'
 const large=el.metrics.large?.has(x)
 if(large)activePlane().sizeFolder(tile,el.metrics)
 const b=document.createElement(x.url&&!viaTouchTiles?'a':'button')
 if(viaTouchTiles&&x.url)b.setAttribute('role','link')
 configure(b,x)
 b.draggable=false;b.className='launch'
 b.setAttribute('aria-label',x.name)
 const caption=document.createElement('span')
 caption.className='caption';caption.textContent=x.name
 b.append(iconFor(x,appendIcon,large),caption)
 if(!el.metrics.spots)b.onpointerdown=b.oncontextmenu=b.onclick=shortcutAction
 tile.append(b)
 if(large)activePlane().folderLinks(tile)
 if(x.items&&el!==inside)activePlane()?.folderSelect(tile)
 return tile
}
function shortcutAction(e){
 const owner=e.currentTarget
 const b=owner.metrics?.spots?e.target.closest('.launch'):owner
 const tile=b?.closest('.app'),el=tile?.parentElement
 if(!el||owner!==b&&owner!==el)return
 const x=tile.item,container=el.model
 if(e.type==='pointerdown'){
  // Suppress compatibility mouse focus, leaving click and pointer tracking intact.
  if(viaTouchTiles&&e.pointerType==='touch')e.preventDefault()
  if(!choosing)beginDrag(e,tile,el)
 }else if(e.type==='contextmenu'){
  e.preventDefault()
  e.stopPropagation()
  if(drag?.touch||drag?.moved)return
  cancelDrag()
  if(typeof DeskContext!=='undefined')DeskContext.context(e,container,x)
 }else{
  if(isDragClick(e,tile)){e.preventDefault();return}
  activate(e,b,x,container)
 }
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
 if(opened&&layer&&!layer.hidden&&inside.model===opened)folderOffsets.set(opened,inside.parentElement.scrollTop)
}
const tray=$('#tray'),folderShade=layer?.querySelector('.folderShade')
let trayMotion,shadeMotion,folderOrigin
const trayContents=[tray?.querySelector('.line'),tray?.querySelector('.trayScroll')].filter(Boolean)
let trayDetails=[]
function stopTray(){
 const painted=trayMotion&&!layer.hidden?{
  shade:getComputedStyle(folderShade).opacity,
  card:getComputedStyle(tray).opacity,
  detail:Number(getComputedStyle(trayContents[0]).opacity)
 }:null
 if(trayMotion)trayMotion.onfinish=null
 trayMotion?.cancel();shadeMotion?.cancel()
 for(const a of trayDetails)a.cancel()
 trayDetails=[]
 trayMotion=shadeMotion=null
 layer.inert=false
 layer.style.pointerEvents=''
 return painted
}
function folderButton(region,item){
 return region&&[...region.querySelectorAll('.launch,.siteLink')].find(b=>b.member===item)
}
function folderSource(button){
 const r=(button?.querySelector('.glyph')||button)?.getBoundingClientRect()
 return r?.width&&r.height?r:null
}
// Express both endpoints relative to the final, untransformed tray. Reversing
// mid-flight uses the visible rect, even if the source tile has moved.
function moveTray(from,to,painted,direction=0){
 const closing=!!to
 const base=tray.getBoundingClientRect()
 const frame=r=>{
  if(!r)return {transform:'translate(0px,0px) scale(1,1)'}
  const {x,y}=centerDelta(r,base)
  const scale=deskScale()
  return {transform:'translate('+x/scale+'px,'+y/scale+'px) scale('+r.width/base.width+','+r.height/base.height+')'}
 }
 const {open,move,tint,exit,press}=UIMotion.time
 // Reverse from the painted frame. Don't replay a full journey for the last
 // few pixels, or show squeezed text as the card contracts into its icon.
 const target=to||base
 const remaining=Math.min(1,Math.hypot(from.x-target.x,from.y-target.y,from.width-target.width,from.height-target.height)/base.width)
 const duration=direction?move:Math.round(tint+((closing?exit:open)-tint)*Math.sqrt(remaining))
 const options={duration,fill:closing?'forwards':'none'}
 trayMotion=UIMotion.play(tray,[frame(from),frame(to)],options)
 // Dim the desktop independently. The card is opaque before its labels
 // appear, and yields to the source icon only at the end of the return.
 const initial=closing||direction?1:0
 shadeMotion=UIMotion.play(folderShade,[{opacity:painted?.shade??initial},{opacity:closing?0:1}],
  closing?{...options,easing:'ease-in'}:{duration:move})
 if(direction){
  trayDetails=trayContents.map(el=>UIMotion.play(el,[{translate:direction*14+'px 0',opacity:.4},{translate:'0 0',opacity:1}]))
 }else{
  const start=painted?.detail??initial
  const timing=closing?{duration:duration*.64,fill:'forwards'}:
   {delay:start===0?duration*.17:0,duration:duration*.62,fill:'backwards'}
  trayDetails=trayContents.map(el=>UIMotion.play(el,[{opacity:start},{opacity:closing?0:1}],timing))
 }
 const card=painted?.card??initial
 if(closing||Number(card)<1){
  const fade=closing?{duration:press,delay:duration-press,easing:'ease-in',fill:'both'}:{duration:duration*.17}
  trayDetails.push(UIMotion.play(tray,[{opacity:card},{opacity:closing?0:1}],fade))
 }
 if(closing){
  layer.inert=true
  layer.style.pointerEvents='none'
  trayMotion.onfinish=hideTray
 }
}
const folderTitle=$('#folderTitle'),folderRename=$('#folderRename')
function showFolderName(){
 folderTitle.textContent=opened.name
 folderTitle.title='重命名 · '+openedPath.map(f=>f.name).join(' / ')
}
function finishRename(commit,focus=false){
 if(folderRename.hidden)return
 folderRename.hidden=true
 folderTitle.hidden=false
 if(!opened)return
 const before=opened.name,name=folderRename.value.trim()
 if(commit&&name&&name!==before){
  const undo=snapshot()
  opened.name=name
  if(!save())opened.name=before
  else{
   LayoutHistory.record(undo)
   // Keep the tray, its scroll position and the next click intact on blur.
   const origin=folderButton(state.layout==='directory'?$('#directory'):pages,opened)
   activePlane()?.renameShortcut(opened,name)
   if(origin){
    origin.lastElementChild.textContent=name
    configure(origin,opened)
    if(origin.classList.contains('launch')){
     origin.setAttribute('aria-label',name)
     origin.parentElement.querySelector('.folderSelect')?.setAttribute('aria-label','选择文件夹 · '+name)
    }
   }
  }
 }
 showFolderName()
 if(focus)folderTitle.focus({preventScroll:true})
}
function folderColumns(folder){
 let count=0,columns=3
 for(const item of folder.items){
  if(Core.tileHidden(item,state.layout))continue
  columns=Math.max(columns,++count,(item.slot??0)+1)
  if(columns>=5)return 5
 }
 return columns
}
function openFolder(x,trigger=null){
 if(!layer)return
 const path=deskPathTo(x)
 if(path.length<2||path[0]!==current()||path.slice(1).some(p=>Core.tileHidden(p,state.layout)))return
 const animate=trigger&&motionEnabled()
 const visible=!layer.hidden
 const direction=opened&&opened!==x&&layer.contains(trigger)?Math.sign(path.length-1-openedPath.length):0
 const from=animate&&(visible?tray.getBoundingClientRect():folderSource(trigger))
 if(opened!==x)finishRename(false)
 if(trigger&&!layer.contains(trigger))folderOrigin=trigger
 const painted=stopTray()
 rememberFolder()
 hidePanel()
 openedPath=path.slice(1)
 opened=x;layer.hidden=false
 for(const el of folderBackground)el.inert=true
 const parent=openedPath.at(-2),back=$('#folderBack')
 back.hidden=!parent
 desktopPlane?.folderSize(x,!parent)
 back.title=parent?'返回「'+parent.name+'」':'返回上级'
 back.setAttribute('aria-label',back.title)
 showFolderName()
 // Small folders fit their visible rows. Keep manual gaps and free coordinates intact.
 const columns=folderColumns(x)
 $('#tray').style.setProperty('--folder-width',Math.ceil(columns*Math.max(115,tileSize().w)+36)+'px')
 layout(inside,x);inside.parentElement.scrollTop=folderOffsets.get(x)||0
 if(folderRename.hidden)(parent?back:$('#folderClose')).focus({preventScroll:true})
 if(from)moveTray(from,null,painted,direction)
}
function folderBack(){
 const previous=opened,parent=openedPath.at(-2)
 if(parent){
  openFolder(parent,$('#folderBack'))
  folderButton(inside,previous)?.focus({preventScroll:true})
 }else closeFolder(true)
}
const folderBackground=[pages,$('#directory'),$('#dock'),$('#pager')].filter(Boolean)
function releaseHiddenTray(){
 if(!layer.hidden||!inside.model||drag?.el===inside)return
 siteIcon.retire?.(inside)
 clearTray()
 siteIcon.releaseDetached?.()
}
function hideTray(){
 layer.hidden=true
 if(trayMotion)stopTray()
 releaseHiddenTray()
}
function closeFolder(dismiss=false){
 if(!layer)return
 finishRename(dismiss)
 const region=state.layout==='directory'?$('#directory'):pages
 const button=dismiss&&opened?(folderOrigin?.isConnected?folderOrigin:folderButton(region,openedPath[0])):null
 const to=button&&motionEnabled()&&folderSource(button)
 const from=to&&tray.getBoundingClientRect()
 const painted=stopTray()
 rememberFolder()
 opened=null;openedPath=[];folderOrigin=null
 for(const el of folderBackground)el.inert=false
 if(to)moveTray(from,to,painted)
 else hideTray()
 button?.focus({preventScroll:true})
}
function retainedFolder(){
 if(!opened)return null
 // If a folder was deleted or hidden, return to its nearest visible parent.
 const path=deskPathTo(opened)
 const candidates=path[0]===current()?path.slice(1):openedPath
 let parent=current()
 for(const child of candidates){
  if(!parent.items.includes(child)||Core.tileHidden(child,state.layout))break
  parent=child
 }
 return parent===current()?null:parent
}
// User-created desktops stay in storage. Extra screens are a projection of
// that desktop at the current resolution and can disappear on resize.
const parts=new WeakMap()
const currentPart=()=>parts.get(current())||0
// The viewed screen is transient. save() persists only the chosen home
// screen, so serializing the whole desktop on each turn is unnecessary.
function goPage(i,smooth=true,top=false){
 if(state.layout==='directory'){
  if(!state.pages[i]||typeof renderDirectory!=='function')return
  deskBar()?.leave()
  closeFolder()
  state.page=i
  renderDirectory()
 }else activePlane()?.goPage(i,smooth,top)
}
function renderDesk(){
 clearTimeout(resizeTimer)
 if(typeof unmountStyle==='function')unmountStyle()
 if(typeof renderDirectory==='function')Directory.cancelResize()
 if(typeof DeskContext!=='undefined')DeskContext.dismiss()
 const bar=deskBar()
 if(bar&&!bar.available())bar.leave()
 const visible=state.full&&document.body.classList.contains('full')
 desktopPlane?.prepare(visible)
 if(!visible)return
 const m=Core.desktopFor(state.layout)
 if(!m)return
 const keep=retainedFolder()
 // A soft keyboard changes the viewport. Reflow without closing the active editor.
 if(!keep)closeFolder()
 const directory=$('#directory')
 if(directory){
  directory.hidden=m.layout!=='directory'
  if(directory.hidden&&typeof Directory!=='undefined')Directory.clear()
 }
 moduleFor(m.id).render($('#pager'))
 // A desktop made entirely of bundled icons never starts a new observer.
 // Retire any invisible rows left behind by the previous layout now.
 siteIcon.releaseDetached?.()
 planeWidth=innerWidth;planeHeight=innerHeight;planeDensity=devicePixelRatio
 if(keep)openFolder(keep)
 deskBatch()?.sync()
}
function nextSlot(container){
 const used=new Set(container.items.map(x=>x.slot))
 let i=0;while(used.has(i))i++
 const el=Array.from(document.querySelectorAll('.plane,#inside')).find(e=>e.model===container&&e.clientWidth)
 if(el){
  const m=el.metrics
  if(m?.cells){
   if(m.size)return activePlane().nextSlot(m,container,used)
   for(const n of m.cells.values())used.add(n)
   while(used.has(i))i++
   return i
  }
  if(m.atCell){
   while(used.has(i)||m.atCell.has(m.key(m.spot(i))))i++
  }else while(used.has(i)||container.items.some(x=>x.pos&&intersects(point(x,m),point({slot:i},m),m)))i++
 }
 return i
}
function insert(container,item){
 clearFreePoint(item);delete item.anchor
 item.slot=nextSlot(container)
 if(state.snapGrid&&state.pages.includes(container))activePlane()?.inserted(container,item)
 container.items.push(item)
}
function removeFrom(container,x){
 const n=container.items.indexOf(x)
 if(n>=0)container.items.splice(n,1)
}
function snapshot(before=state.page,folder=opened,part=parts.get(state.pages[before])||0){
 return LayoutHistory.capture('pages',before,folder,part)
}
icons.home='M3 10.5 12 3l9 7.5V21h-6v-7H9v7H3Z'
const pageName=p=>p.toolbar?'收藏夹栏副本':p.name&&(windowsDesktop()||state.fileSources?.[Core.siteSource(state)])?p.name:'第 '+state.pages.slice(0,state.pages.indexOf(p)+1).filter(x=>!x.toolbar).length+' 页'
const pageLabel=p=>pageName(p)+(p===state.pages[homeIndex()]?' · 主屏':'')
function isHomeScreen(){
 return activePlane()?.isHome()??state.page===homeIndex()
}
function setCurrentHome(){
 if(isHomeScreen())return
 const undo=snapshot()
 state.home={uid:current().uid,part:activePlane()?currentPart():0}
 if(draw())LayoutHistory.record(undo)
}
function createDesktop(){
 const undo=snapshot()
 if(state.pages.length>=250)return msg('桌面数量已达上限')
 if(!state.barOnly||state.layout!=='directory')state.page=state.pages.push({uid:Core.uid(),items:[]})-1
 delete state.barOnly
 if(draw())LayoutHistory.record(undo)
}
const pageWidgetCount=page=>state.placements?.filter(row=>row.page===page.uid).length||0
function pageRemoval(p){
 if(p.toolbar)return '移除副本'
 if(state.pages.length>1||deskBar()?.available())return '删除页面'
 return p.items.length||pageWidgetCount(p)?'清空页面':''
}
// Only references from state.pages are accepted here. A live folder can never
// enter this flow, even if a browser bookmark has the same id as a local page.
function deleteDesktop(p=current()){
 const label=pageRemoval(p)
 if(!label||!state.pages.includes(p))return
 const before=state,version=saved,name=pageName(p)
 function apply(){
  if(state!==before||version!==saved||readDesktop()!==version||!state.pages.includes(p))
   return reportSaveError('其他页面已修改配置，请重试。')
  const oldPages=state.pages,oldIndex=state.page,undo=snapshot()
  const active=current(),removedHome=p===oldPages[homeIndex()]
  if(choosing)toggleSelect()
  if(p!==activePlane()?.editableEmptyPage())organize(false)
  closeFolder()
  state.pages=oldPages.filter(x=>x!==p)
  if(state.placements)state.placements=state.placements.filter(row=>row.page!==p.uid)
  if(!state.pages.length){
   state.pages.push({uid:Core.uid(),items:[]})
   if(deskBar()?.available())state.barOnly=true
  }
  if(removedHome){
   delete state.home
   parts.set(state.pages[0],0)
  }
  state.page=active!==p?state.pages.indexOf(active):removedHome?0:Math.max(0,oldIndex-1)
  if(!finish((label==='清空页面'?'已清空':'已移除')+name,undo))return
  const bar=deskBar()
  if(state.barOnly&&bar&&!bar.active())bar.resume()
 }
 const widgets=pageWidgetCount(p)
 if(!p.items.length&&!widgets)return apply()
 let urls=0,dirs=0,hasHidden=false
 function count(folder){
  for(const x of folder.items){
   if(Core.tileHidden(x,state.layout))hasHidden=true
   if(x.items){dirs++;count(x)}
   else urls++
  }
 }
 count(p)
 const detail=[urls&&urls+' 个网址',dirs&&dirs+' 个文件夹',widgets&&widgets+' 个组件'].filter(Boolean).join('、')
 const title=p.toolbar?'移除收藏夹栏副本？':(label==='清空页面'?'清空':'删除')+name+'？'
 pop(title,'<p id="pageSummary">'+detail+' 将从本地移除。'+(hasHidden?'此页的隐藏项也会一并移除。':'')+'<br>浏览器书签不受影响。</p>'+
  '<div class="line"><button class="btn" id="cancelPage">取消</button><button class="btn warn" id="confirmPage">'+label+'</button></div>')
 $('#cancelPage').onclick=()=>dlg.close()
 $('#confirmPage').onclick=apply
 $('#cancelPage').focus()
}
// Suppress only the last gesture's synthetic click without retaining its old sheet.
let skipClick=0,dragVersion=0
function suppressDragClick(tile,duration){
 tile.dragVersion=++dragVersion
 skipClick=performance.now()+duration
}
function isDragClick(e,tile){
 return e.detail&&tile.dragVersion===dragVersion&&performance.now()<skipClick
}
function beginDrag(e,tile,el){
 if(e.button!==0||drag||!e.isPrimary)return
 const r=tile.getBoundingClientRect()
 drag={id:e.pointerId,timeStamp:e.timeStamp,tile,el,item:tile.item,src:el.model,x:e.clientX,y:e.clientY,dx:e.clientX-r.left,dy:e.clientY-r.top,start:state.page,plane:activePlane(),startPart:currentPart(),folder:opened}
 drag.batch=deskBatch()?.selected(tile.item)
 if(e.pointerType==='touch'&&!windowsDesktop()){
  const d=drag
  d.touch=true
  if(!organizing)d.timer=setTimeout(()=>{
   if(drag===d&&!d.moved){d.lifted=true;tile.classList.add('lifted')}
  },380)
 }
}
// Only one drop target can be active. Keep its animation running while
// the finger moves inside it, without scanning all desktop and folder tiles.
function markDrop(d,target,kind='merge'){
 if(d.mark===target)return
 if(d.mark?.classList.contains('exchanging')){
  d.mark.style.removeProperty('--swap-return')
  d.tile.classList.remove('swapping')
 }
 d.mark?.classList.remove('merge','over','exchanging')
 d.mark=target
 d.ghost?.classList.toggle('overFolder',kind==='merge'&&!!target?.item?.items)
 // Move the live peer into the vacated cell. Hit tests still use the
 // original slot map, so revisiting either cell cannot oscillate.
 if(target&&kind==='exchanging'){
  const m=d.el.metrics,from=point(d.item,m),to=point(target.item,m)
  target.style.setProperty('--swap-return',(from.x-to.x)+'px '+(from.y-to.y)+'px')
  d.tile.classList.add('swapping')
 }
 target?.classList.add(kind)
}
// The pointer ghost leaves in the same frame that the real glyph takes
// over. A folder preview has its own destination for each visible member.
// The glyph flies independently of its link. Hit testing needs its final
// bounds even if a new gesture starts during the spring back.
const glyphLandings=new WeakMap()
function settledGlyphBounds(tile){
 const glyph=tile.querySelector('.glyph'),landing=glyphLandings.get(glyph)
 if(!landing)return glyph.getBoundingClientRect()
 const {button,anchor,dest}=landing,now=button.getBoundingClientRect()
 const dx=now.left-anchor.left,dy=now.top-anchor.top
 return {left:dest.left+dx,right:dest.right+dx,top:dest.top+dy,bottom:dest.bottom+dy,
  width:dest.width,height:dest.height}
}
function settleDrop(d,folder){
 if(!d.lastRect||!motionEnabled())return
 const region=opened?inside:d.plane?.sheet()
 if(!region)return
 const button=folderButton(region,folder||d.item)
 if(!button)return
 const target=folder?[...button.querySelectorAll('.stack i')].find(i=>i.previewItem?.uid===d.item.uid):button.querySelector('.glyph')
 if(!target)return
 const dest=target.getBoundingClientRect()
 if(!dest.width||dest.right<=0||dest.left>=innerWidth||dest.bottom<=0||dest.top>=innerHeight)return
 const {x,y}=centerDelta(d.lastRect,dest)
 const duration=Math.min(UIMotion.time.move,UIMotion.time.tint+Math.hypot(x,y)*.2)
 const scale=deskScale()
 const anchor=!folder&&!opened&&button.getBoundingClientRect()
 const flight=UIMotion.play(target,[{translate:x/scale+'px '+y/scale+'px',scale:d.lastRect.width/dest.width},
  {translate:'0px 0px',scale:1}],{duration,easing:UIMotion.settle})
 if(anchor){
  const landing={button,anchor,dest}
  glyphLandings.set(target,landing)
  const clear=()=>{if(glyphLandings.get(target)===landing)glyphLandings.delete(target)}
  flight.finished.then(clear,clear)
 }
}
function cancelDrag(revert=true){
 const d=drag;if(!d)return
 if(deferredSync)queueMicrotask(resumeSync)
 resetShift(d)
 cancelAnimationFrame(d.frame)
 d.plane?.cancelTurn(d)
 drag=null;clearTimeout(d.timer);clearTimeout(d.edge);markDrop(d);d.tile.classList.remove('lifted')
 if(d.moved){
  suppressDragClick(d.tile,240)
  document.body.classList.remove('dragging')
  if(motionEnabled())d.lastRect=d.ghost.querySelector('.glyph').getBoundingClientRect()
  d.ghost.remove();d.preview?.remove();d.tile.classList.remove('source')
  d.plane?.restoreDrag(d,revert)
  if(revert){
   if(d.folder&&opened!==d.folder)openFolder(d.folder)
   settleDrop(d)
   d.plane?.syncAddSheets()
  }
 }
 // A drop can still read d.el.metrics in this task. A cancelled drag
 // may instead have reopened the folder, reusing the same tray.
 if(d.el===inside&&layer.hidden)queueMicrotask(releaseHiddenTray)
}
function liftTile(d,x=d.x,y=d.y){
 if(!d.batch)deskBatch()?.clear()
 clearTimeout(d.timer)
 d.plane?.startDrag(d)
 d.moved=true
 d.tile.classList.remove('lifted')
 d.ghost=d.tile.cloneNode(true);d.ghost.id='dragItem'
 if(opened)d.ghost.classList.add('onTray')
 if(d.batch)deskBatch().stack(d)
 place(d.ghost,{x:0,y:0})
 // Touch hit testing is coalesced into the next frame. A lifted tile must
 // already be under the finger, even if the gesture is canceled before it.
 if(d.touch)d.ghost.style.translate=(x-d.dx)+'px '+(y-d.dy)+'px'
 document.body.append(d.ghost)
 document.body.classList.add('dragging');d.tile.classList.add('source')
 document.body.setPointerCapture(d.id)
}
function track(e){
 const d=drag;if(!d||d.released||e.pointerId!==d.id)return
 const x=e.clientX,y=e.clientY
 if(!d.moved&&!d.scroll){
  if(Math.hypot(x-d.x,y-d.y)<(d.touch?10:6))return
  if(d.touch&&(!organizing||deskBatch()?.active()&&!d.batch)&&!d.lifted){
   // Motion before the hold belongs to scrolling, even on a diagonal.
   e.preventDefault()
   clearTimeout(d.timer)
   suppressDragClick(d.tile,500)
   if(opened||d.plane?.canScroll(x-d.x,y-d.y)){
    d.scroll=opened?inside.parentElement:pages
    d.scrollTop=d.scroll.scrollTop
   }else{
    cancelDrag()
    d.plane?.startSwipe(e,d)
    return
   }
  }else liftTile(d,x,y)
 }
 e.preventDefault()
 if(d.touch&&e.type==='pointermove'){
  d.pointer={x,y}
  d.frame??=requestAnimationFrame(()=>{
   d.frame=null
   if(d!==drag)return
   if(d.scroll)d.scroll.scrollTop=d.scrollTop+d.y-d.pointer.y
   else moveTile(d,d.pointer.x,d.pointer.y)
  })
 }else moveTile(d,x,y)
}
function moveTile(d,x,y){
 if(opened){
  const r=$('#tray').getBoundingClientRect()
  if(x<r.left||x>r.right||y<r.top||y>r.bottom){
   closeFolder()
   d.ghost.classList.remove('onTray')
  }
 }
 // Hit-test and read the plane before writing the ghost's transform.
 const hit=document.elementFromPoint(x,y)
 d.pointer={x,y}
 d.plane?.hoverEdge(d,hit?.closest('#pager button'))
 if(!d.turn)updateDrop(d,hit)
 d.ghost.style.translate=(x-d.dx)+'px '+(y-d.dy)+'px'
}
function resetShift(d){
 const intent=d.intent
 if(!intent)return
 clearTimeout(intent.timer)
 for(const move of intent.plan?.moves||[]){
  move.animation?.cancel()
  move.tile.style.translate=''
 }
 d.intent=null
}
function hoverShift(d,el,other,slot){
 if(d.intent?.tile!==other)resetShift(d)
 if(!other)return
 if(d.intent)return d.intent.plan
 const intent=d.intent={tile:other}
 intent.timer=setTimeout(()=>{
  if(d!==drag||d.intent!==intent||!el.isConnected)return
  const plan=planShift(d,el,other,slot)
  if(!plan)return
  intent.plan=plan
  const animate=motionEnabled()
  for(const move of plan.moves){
   const {tile,to}=move,from=point(tile.item,el.metrics)
   const translate=(to.x-from.x)+'px '+(to.y-from.y)+'px'
   tile.style.translate=translate
   if(animate)move.animation=UIMotion.play(tile,[{translate:'0px 0px'},{translate}],{duration:UIMotion.time.exit})
  }
  updateDrop(d)
 },500)
}
// Only remove folders emptied by this move or deletion. Hidden children still count.
function pruneEmptyFolders(folder){
 while(!folder.items.length&&!state.pages.includes(folder)){
  const parent=parentOf(folder)
  if(!parent)break
  removeFrom(parent,folder)
  folder=parent
 }
}
function updateDrop(d,hit=document.elementFromPoint(d.pointer.x,d.pointer.y)){
 // The directory does not have a plane or grid metrics. Its row labels and
 // tabs are explicit destinations when a bookmark is dragged out of the tray.
 if(opened||state.layout==='directory'){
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
   markDrop(d,invalid?null:back||tab||label)
   d.preview?.remove()
   d.ghost.classList.toggle('blocked',invalid)
   resetShift(d)
   d.drop={target,invalid,page,append:true,back:!!back}
   return
  }
 }
 const dot=d.plane&&hit?.closest('#pager button')
 const el=opened?inside:d.plane?.sheet()?.firstElementChild
 if(!el)return cancelDrag()
 const r=el.getBoundingClientRect(),m=el.metrics
 const scale=deskScale()
 const left=r.left+(d.pointer.x-d.dx-r.left)/scale,top=r.top+(d.pointer.y-d.dy-r.top)/scale
 const big=d.tile.classList.contains('largeFolder')&&m.cols>=2&&(!!m.spots||m.rows>=2)
 const {w,h}=big?d.plane.folderBox(m):m
 let pos={x:Math.max(0,Math.min(m.width-w,left-r.left)),y:Math.max(0,Math.min(m.height-h,top-r.top))}
 if(big)Object.assign(pos,{w,h})
 if(m.stepX)pos=d.plane.snap(m,pos)
 const slot=m.cells?gridCell(pos,m):null
 const square=big&&m.size?d.plane.footprint(m,slot):null
 const reserved=m.size?(big?!square:m.blocked.has(slot%m.size)):m.spots&&m.blocked(pos)
 // A large folder can displace single icons. Never let its footprint
 // straddle a widget, another large folder, or an adjacent screen.
 const candidates=m.atCell?[m.tileOf.get(m.atCell.get(m.key(pos)))]:m.cells?(square||[slot]).map(n=>m.tiles.get(n)):
  Array.from(el.children).filter(t=>t.item&&intersects(point(t.item,m),pos,m))
 const near=candidates.filter(t=>t&&t.item!==d.item&&(!big||m.large?.has(t.item)))
 const other=near[0],pt=other&&point(other.item,m)
 const overFolder=other&&m.large?.has(other.item)
 const centered=!dot&&!reserved&&!big&&near.length===1&&(windowsDesktop()||(overFolder?
  m.size||left-r.left+w/2>=pt.x&&left-r.left+w/2<=pt.x+pt.w&&top-r.top+h/2>=pt.y&&top-r.top+h/2<=pt.y+pt.h:
  Math.hypot(left-r.left-pt.x,top-r.top-pt.y)<m.h*.35))
 // Windows resolves intent from the target, never from a dwell timer.
 const shift=!d.batch&&(windowsDesktop()?centered&&!other.item.items&&el===d.el&&
  (m.cells?{moves:[{tile:other,slot:m.cells.get(d.item)}]}:planShift(d,el,other,slot)):
  hoverShift(d,el,centered&&!overFolder?other:null,slot))
 const merge=centered&&!shift&&(d.batch?other.item.items&&!deskBatch().selected(other.item):
  other.item.items||!windowsDesktop()&&!d.item.items)
 const swap=windowsDesktop()&&shift
 markDrop(d,dot||(merge||swap?other:null),dot?'over':swap?'exchanging':'merge')
 const outside=d.batch&&!dot&&!el.parentElement.contains(hit)
 if(d.batch&&m.spots&&!outside&&!dot&&!merge&&deskBatch().arrange.previewMove(d,el,pos))return
 if(d.preview?.classList.contains('batchFootprint')){d.preview.remove();d.preview=null}
 const invalid=outside||reserved||near.length&&!merge&&!shift
 if(!dot&&(m.stepX&&!merge||(m.cells||m.spots)&&!invalid&&(!near.length||shift))){
  const preview=d.preview??=document.createElement('div')
  if(m.spots||preview.parentElement!==el||preview.slotIndex!==slot){
   preview.slotIndex=slot
   preview.className='gridPreview';preview.setAttribute('aria-hidden','true')
   if(windowsDesktop())preview.classList.add(invalid?'blockedTarget':shift?'swapTarget':'openTarget')
   if(big)d.plane.sizeFolder(preview,m)
   else{preview.style.width=m.w+'px';preview.style.height=m.h+'px'}
   place(preview,m.spots?pos:point({slot},m))
   if(preview.parentElement!==el)el.append(preview)
  }
 }else d.preview?.remove()
 d.ghost.classList.toggle('blocked',!!invalid&&!dot)
 const sheet=dot?d.plane.indexOfDot(dot):-1
 d.drop={other:merge?other.item:null,invalid,outside,reserved,target:el.model,slot,m,shift,
  coords:[pos.x/Math.max(1,m.width-w),pos.y/Math.max(1,m.height-h)],
  sheet,page:dot?pages.children[sheet].page:-1}
}
// A drop within the open folder must not close the layer, restart its
// entrance animation or replace unrelated tiles (including pending icons).
function refreshFolderDrop(other){
 const remaining=new Set(opened.items.filter(x=>!Core.tileHidden(x,state.layout)))
 const appendIcon=other?siteIcon.renderer(inside):null
 const m=inside.metrics=adapt(inside,opened)
 const position=tile=>{
  if(m.cells)m.tiles.set(m.cells.get(tile.item),tile)
  place(tile,point(tile.item,m))
 }
 for(const tile of [...inside.children]){
  if(!remaining.delete(tile.item)){tile.remove();continue}
  // The incoming thumbnail still belongs to the tray, not the target stack.
  if(tile.item===other)refreshStack(tile,appendIcon)
  position(tile)
 }
 for(const x of remaining){
  const tile=makeTile(inside,opened,x,appendIcon||siteIcon.renderer(inside))
  position(tile)
  inside.append(tile)
 }
 // Keep the preview and any direct shortcut targets in sync with the tray.
 if(state.layout==='directory'&&typeof renderDirectory==='function')renderDirectory()
 else if(pages){
  const parent=[...pages.querySelectorAll('.app')].find(tile=>tile.item===opened)
  if(parent)refreshStack(parent)
 }
}
function refreshStack(tile,appendIcon){
 const stack=tile.querySelector('.stack')
 if(tile.classList.contains('largeFolder')){
  stack.replaceWith(iconFor(tile.item,appendIcon||siteIcon.renderer(tile),true))
  activePlane().folderLinks(tile)
  return
 }
 const cells=new Map([...stack.querySelectorAll('i')].map(cell=>[cell.previewItem,cell]))
 const preview=folderContents(tile.item).slice(0,4)
 if(preview.length===cells.size&&preview.every((x,i)=>stack.children[i].previewItem===x))return
 appendIcon??=siteIcon.renderer(stack)
 if(!preview.length)stack.innerHTML=icon('folder')
 else stack.replaceChildren(...preview.map(x=>cells.get(x)||previewCell(x,appendIcon)))
}
function release(e){
 const d=drag;if(!d||e.pointerId!==d.id)return
 if(!d.moved){
  if(d.scroll){
   d.scroll.scrollTop=d.scrollTop+d.y-e.clientY
   suppressDragClick(d.tile,500)
  }
  cancelDrag()
  if(d.lifted){suppressDragClick(d.tile,500);organize(true)}
  return
 }
 if(d.released)return
 cancelAnimationFrame(d.frame)
 track(e)
 if(d!==drag||d.plane?.releaseTurn(d))return
 dropTile(d)
}
function dropTile(d){
 if(d.batch)return deskBatch().drop(d)
 const {other,invalid,reserved,target,coords,page,slot,append,back,m,shift}=d.drop
 const item=d.item,dest=page>=0?(state.pages[page]||d.draft):(other?.items?other:target)
 const create=!!d.draft&&dest===d.draft
 if(page<0&&reserved){cancelDrag();msg('此处有小组件，请换个空位');return}
 if(page<0&&((target===d.src&&(append||slot===d.el.metrics.cells?.get(item)))||other===d.src)){cancelDrag();return}
 if(invalid&&!append&&page<0){cancelDrag();msg(windowsDesktop()?'请拖到空位或文件夹上':'这里有图标，换个空位或拖到网站正中合并');return}
 if(m?.stepX&&target===d.src&&page<0&&!shift&&!other){
  const origin=point(item,m)
  if(Math.abs(origin.x-coords[0]*(m.width-m.w))<.01&&Math.abs(origin.y-coords[1]*(m.height-m.h))<.01)return cancelDrag()
 }
 if(repeatBlocked(other&&!other.items?[other]:dest.items,item.url,item)){
  cancelDrag();msg('此位置已有该网址');return
 }
 const child=other&&!other.items?{items:[other,item]}:item
 if(!create&&!canPlaceIn(dest,child)){
  cancelDrag();msg('不能移入自身或子文件夹，请检查文件夹层级');return
 }
 const landing=d.plane?.landing(d,dest)
 if(landing===false)return
 const undo=snapshot(d.start,d.folder,d.startPart)
 d.plane?.saveSlots(d,landing)
 cancelDrag(false)
 if(create)state.page=state.pages.push(d.draft)-1
 removeFrom(d.src,item);delete item.anchor
 d.plane?.anchorSource(d,dest)
 for(const move of shift?.moves||[]){
  const peer=move.tile.item
  if(move.swap){
   if(target!==d.src){removeFrom(target,peer);d.src.items.push(peer);clearFreePoint(peer)}
   d.plane.pinToCell(peer,d.el.metrics,move.slot)
  }else if(m.size)d.plane.pinToCell(peer,m,move.slot)
  else if(m.cells)peer.slot=move.slot
  else{delete peer.slot;setFreePoint(peer,move.coords,m)}
 }
 if(page>=0){
  state.page=page
  if(landing)landing.insert(item)
  else insert(current(),item)
 }else if(append){
  insert(target,item)
  if(back)opened=target
 }else if(other){
  if(other.items)insert(other,item)
  else{
   const f={uid:Core.uid(),name:'新文件夹',slot:slot??other.slot,pos:other.pos,items:slots([other,item])}
   if(other.pos&&other.posHeight)f.posHeight=other.posHeight
   if(other.desktopCell)f.desktopCell=other.desktopCell
   if(other.desktopCols)f.desktopCols=other.desktopCols
   if(m?.size)d.plane.pinToCell(f,m,slot)
   for(const x of f.items){clearFreePoint(x);delete x.anchor}
   target.items[target.items.indexOf(other)]=f
   d.createdFolder=f
  }
 }else if(slot!==null){
  // A free position belongs to its original surface, never the destination.
  if(target!==d.src)clearFreePoint(item)
  if(m.size)d.plane.pinToCell(item,m,slot)
  else item.slot=slot
  target.items.push(item)
 }else{
  delete item.slot;setFreePoint(item,shift?.coords||coords,m);target.items.push(item)
 }
 pruneEmptyFolders(d.src)
 const inFolder=d.el===inside&&opened===d.src&&target===opened&&page<0&&!append
 const render=inFolder?()=>refreshFolderDrop(other):d.plane?.dropRenderer(d)||paint
 if(!commitView(render))return
 settleDrop(d,d.createdFolder||other)
 if(other)msg(other.items?'已移入「'+other.name+'」':'已创建文件夹',undo)
 else{
  clearTimeout(notice);$('#msg').hidden=true
  LayoutHistory.record(undo)
 }
}
function deskKeys(e){
 if(e.key==='Escape'&&activePlane()?.cancelSwipe()){e.preventDefault();return true}
 if(e.key==='Escape'&&organizing&&!opened&&!drag){
  e.preventDefault();organize(false);return true
 }
 const layout=Core.desktopFor(state.layout)
 if(!state.full||!layout||layout.community)return false
 if(e.key==='Escape'){
  if(drag){cancelDrag();return true}
  if(opened){e.preventDefault();folderBack();return true}
 }
 if(e.altKey&&e.code==='KeyM')cancelDrag()
 if(opened||!sug.hidden||e.target.closest('input,select,textarea,[contenteditable]'))return false
 if(e.key==='Home'&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!drag){
  e.preventDefault()
  if(state.barOnly&&deskBar()?.active())deskBar().enter()
  else goPage(Math.max(0,activePlane()?.homeSheet()??homeIndex()),true,true)
  return true
 }
 if(['PageUp','PageDown'].includes(e.key)){
  e.preventDefault()
  const delta=e.key==='PageDown'?1:-1
  if(state.layout==='directory'&&typeof renderDirectory==='function')Directory.stepPage(delta)
  else activePlane()?.step(delta,e.repeat)
  return true
 }
 return false
}
function setupDesk(){
 const bookmarks=$('#bookmarks'),quickFolder=$('#quickFolder'),add=$('#add')
 if(bookmarks&&typeof openLibrary==='function'){
  bookmarks.insertAdjacentHTML('afterbegin',icon('book'))
  bookmarks.onclick=openLibrary
 }
 if(quickFolder&&typeof editItem==='function'){
  quickFolder.innerHTML=icon('folder')+'新建文件夹'
  quickFolder.onclick=()=>editItem(current(),null,true)
 }
 if(add&&typeof addMenu==='function')add.onclick=addMenu
 organize(false)
 if(!layer)return
 $('#folderClose').onclick=()=>closeFolder(true);layer.onclick=e=>{if(e.target===layer)closeFolder(true)}
 $('#folderBack').onclick=folderBack
 folderTitle.onclick=()=>{
  if(!opened||drag||organizing&&!activePlane())return
  folderRename.value=opened.name
  folderTitle.hidden=true
  folderRename.hidden=false
  folderRename.focus({preventScroll:true})
  folderRename.select()
 }
 folderRename.onblur=()=>finishRename(true)
 folderRename.onkeydown=e=>{
  e.stopPropagation()
  if(e.isComposing||e.keyCode===229)return
  if(e.key==='Enter'||e.key==='Escape'){
   e.preventDefault()
   finishRename(e.key==='Enter',true)
  }
 }
}
// Only shared handlers belong to the desktop lifetime. Layout-specific
// gestures are bound to the lifetime of the corresponding renderer.
let deskEvents,deskCleanup
function clearTray(){
 if(!inside)return
 inside.replaceChildren()
 inside.model=inside.metrics=null
}
function clearDesktop(){
 clearTimeout(deskCleanup)
 desktopPlane?.clear()
 if(typeof Directory!=='undefined')Directory.clear()
 clearTray()
 skipClick=0
 siteIcon.releaseDetached?.()
}
function syncDesktop(on){
 clearTimeout(deskCleanup)
 if(!on){
  deskBatch()?.clear()
  // Release the outgoing grid before measuring the restored clock and search.
  if(typeof unmountStyle==='function')unmountStyle()
  desktopPlane?.stop()
  deskEvents?.abort()
  deskEvents=null
  clearTimeout(resizeTimer)
  if(drag)cancelDrag()
  if(organizing)organize(false)
  closeFolder()
  if(desktopPlane?.hold()){
   clearTray()
   deskCleanup=setTimeout(clearDesktop,30000)
  }else if(hasDesktop()&&motionEnabled()&&document.body.classList.contains('switching')){
   // A busy frame can delay the first painted transition past a wall-clock
   // timeout. Keep outgoing cells until the actual fade ends or reverses.
   const fade=$('#extras').getAnimations().find(a=>a.transitionProperty==='opacity')
   if(fade){
    const timer=deskCleanup=setTimeout(clearDesktop,2000)
    const release=()=>{if(!state.full&&deskCleanup===timer)clearDesktop()}
    fade.finished.then(release,release)
   }else clearDesktop()
  }else clearDesktop()
  return
 }
 if(deskEvents)return
 deskEvents=new AbortController()
 const {signal}=deskEvents
 document.addEventListener('pointermove',track,{passive:false,signal})
 document.addEventListener('pointerup',release,{signal})
 document.addEventListener('pointercancel',e=>{if(e.pointerId===drag?.id)cancelDrag()},{signal})
 // Implicit capture moves from the original touch target to the body.
 // Only a loss by that owner, before pointerup, interrupts the drag.
 document.body.addEventListener('lostpointercapture',e=>{
  if(e.target===document.body&&drag?.moved&&e.pointerId===drag.id&&!drag.released)cancelDrag()
 },{signal})
 document.addEventListener('dragstart',e=>{if(e.target.closest('.app'))e.preventDefault()},{signal})
 window.addEventListener('blur',()=>cancelDrag(),{signal})
 window.addEventListener('resize',()=>{
  // A late event can describe the viewport already used by renderDesk.
  // Keep the current edit target and any pointer capture in that case.
  if(planeFitsViewport())return
  cancelDrag()
  clearTimeout(resizeTimer)
  if(state.full&&!opened&&!state.snapGrid&&activePlane()?.resizeFree?.()){
   planeWidth=innerWidth;planeHeight=innerHeight;planeDensity=devicePixelRatio
   return
  }
  if(!responsiveDesktop())resizeTimer=setTimeout(()=>{if(!planeFitsViewport())renderDesk()},100)
 },{signal})
}
