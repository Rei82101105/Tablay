const pages=$('#pages'),layer=$('#folderLayer'),inside=$('#inside')
let frame,resizeTimer
let openedPath=[]
const folderOffsets=new WeakMap()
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
function scheduleDeskLayout(){
 if(!state.full||desktopSession?.responsive)return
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
 if(state.snapGrid!==false||state.layout==='directory'){
  const items=container.items.filter(x=>!Core.tileHidden(x,state.layout))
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
 if(!x.pos&&m.spots?.[x.slot])return m.spots[x.slot]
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
// The free canvas uses the same coordinate space as the page widgets.
// Only their actual rectangles block drops. Manual positions take priority
// over automatic placement and are never rewritten on rotation.
function freeCanvas(el,page){
 const size=tileSize(),width=Math.max(4,el.clientWidth),h=size.h
 const phone=innerWidth<=480
 const w=phone?Math.min(size.w,Math.floor(width/4)):Math.min(width,size.w)
 const cols=Math.max(1,Math.min(16,Math.floor(width/(w+(phone?0:10)))))
 const {pitch,top}=phone?DeskGrid.phoneRows(innerHeight,h):{pitch:h+18,top:54}
 const area=PhoneEdit.rect(pages)
 const left=(innerWidth-width)/2
 const blocks=Minimal.desktopWidgets().filter(r=>!r.target||page.uid===r.target.uid)
 const blocked=p=>blocks.some(r=>p.x+left<r.right+6&&p.x+left+w>r.left-6&&
  p.y+area.top<r.bottom+6&&p.y+area.top+h>r.top-6)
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
 const m={width,height,w,h,cols,span:width,pitch,top,blocked,placed:new Map(),spots}
 // Bucket by row instead of probing every pixel against every icon.
 const rows=new Map()
 const clear=p=>{
  if(blocked(p))return false
  const band=Math.floor(p.y/h)
  for(let i=band-1;i<=band+1;i++)if(rows.get(i)?.some(q=>intersects(p,q,m)))return false
  return true
 }
 let bottom=height
 function placeAt(item,p){
  m.placed.set(item,p)
  const row=Math.floor(p.y/h)
  if(!rows.has(row))rows.set(row,[])
  rows.get(row).push(p)
  if(p.y+h>height+.01)bottom=Math.max(bottom,p.y+h+26)
 }
 const pending=[]
 for(const item of [...manual,...auto]){
  const p=point(item,m)
  if(clear(p))placeAt(item,p)
  else pending.push(item)
 }
 let cursor=0
 for(const item of pending){
  while(true){
   if(cursor>=spots.length)nextRow()
   const p=spots[cursor++]
   if(p&&clear(p)){placeAt(item,p);break}
  }
 }
 el.parentElement.style.height=Math.ceil(bottom)+'px'
 return m
}
// Keep the original coordinates. A smaller window can require a temporary
// offset, which must never be written back as a user's drag.
function adapt(el,container){
 if(!state.snapGrid&&el!==inside)return freeCanvas(el,container)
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
function iconFor(item,appendIcon){
 const glyph=document.createElement('b')
 glyph.className='glyph'
 if(item.items){
  glyph.classList.add('stack')
  for(const child of item.items.filter(x=>!Core.tileHidden(x,state.layout)).slice(0,4))glyph.append(previewCell(child,appendIcon))
  if(!glyph.childElementCount)glyph.innerHTML=icon('folder')
 }else fillIcon(glyph,item,appendIcon)
 return glyph
}
function layout(el,container,grid=null,appendIcon=siteIcon.renderer(el)){
 el.replaceChildren()
 const m=grid||adapt(el,container)
 el.model=container;el.metrics=m
 appendTiles(el,grid?.items||container.items,appendIcon)
}
function appendTiles(el,items,appendIcon){
 const {model:container,metrics:m}=el
 for(const x of items){
  if(Core.tileHidden(x,state.layout))continue
  const tile=makeTile(el,container,x,appendIcon)
  if(m.cells)m.tiles.set(m.cells.get(x),tile)
  place(tile,point(x,m));el.append(tile)
 }
}
// Via intercepts a long press on an anchor before the tile drag can finish.
const viaTouchTiles=Core.via&&(navigator.maxTouchPoints>0||matchMedia('(pointer:coarse)').matches)
function makeTile(el,container,x,appendIcon){
 const tile=document.createElement('div')
 tile.className='app';tile.item=x
 if(el.metrics.size||el.metrics.spots)tile.style.width=el.metrics.w+'px'
 const b=document.createElement(x.url&&!viaTouchTiles?'a':'button')
 if(viaTouchTiles&&x.url)b.setAttribute('role','link')
 configure(b,x)
 b.draggable=false;b.className='launch'
 b.setAttribute('aria-label',x.name)
 const caption=document.createElement('span')
 caption.className='caption';caption.textContent=x.name
 b.append(iconFor(x,appendIcon),caption)
 b.onpointerdown=e=>{
  // Suppress compatibility mouse focus, leaving click and pointer tracking intact.
  if(viaTouchTiles&&e.pointerType==='touch')e.preventDefault()
  if(!choosing)beginDrag(e,tile,el)
 }
 b.oncontextmenu=e=>{
  e.preventDefault()
  e.stopPropagation()
  if(drag?.touch||drag?.moved)return
  cancelDrag()
  Directory.context(e,container,x)
 }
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
   if(origin){
    origin.lastElementChild.textContent=name
    configure(origin,opened)
   }
  }
 }
 showFolderName()
 if(focus)folderTitle.focus({preventScroll:true})
}
function openFolder(x,trigger=null){
 const path=deskPathTo(x)
 if(path.length<2||path[0]!==current()||path.slice(1).some(p=>Core.tileHidden(p,state.layout)))return
 const animate=trigger&&motionEnabled()
 const visible=!layer.hidden
 const from=animate&&(visible?tray.getBoundingClientRect():folderSource(trigger))
 const opacity=animate&&visible?getComputedStyle(layer).opacity:0
 if(opened!==x)finishRename(false)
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
 showFolderName()
 // Small folders fit their visible rows. Keep manual gaps and free coordinates intact.
 const columns=state.snapGrid||state.layout==='directory'?Math.min(5,Math.max(3,x.items.length,...x.items.map(item=>(item.slot??0)+1))):5
 $('#tray').style.setProperty('--folder-width',Math.ceil(columns*Math.max(115,tileSize().w)+36)+'px')
 layout(inside,x);inside.parentElement.scrollTop=folderOffsets.get(x)||0
 if(folderRename.hidden)(parent?back:$('#folderClose')).focus({preventScroll:true})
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
 finishRename(dismiss)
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
  if(!parent.items.includes(child)||Core.tileHidden(child,state.layout))break
  parent=child
 }
 return parent===current()?null:parent
}
// User-created desktops stay in storage. Extra screens are a projection of
// that desktop at the current resolution and can disappear on resize.
const parts=new WeakMap()
let sheetIndex=0
const currentPart=()=>parts.get(current())||0
function updateDock(active=sheetIndex,preview=false){
 if(organizing&&!preview)PhoneEdit.sync(active)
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
 const size=movement?.size||(horizontal?innerWidth:PhoneEdit.height())
 for(const [id,el] of pageWidgets){
  if(el.classList.contains('movingWidget'))continue
  const sheet=widgetScreen(id)
  if(!movement&&organizing&&PhoneEdit.landing(sheet))continue
  const home=origins?.get(sheet)
  const x=home?home.x+(horizontal?movement?.shift||0:0):0
  const y=home?home.y+(horizontal?0:movement?.shift||0):0
  const carried=PhoneEdit.sorting()&&el.classList.contains('carried')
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
// The viewed screen is transient. save() persists only the chosen home
// screen, so serializing the whole desktop on each turn is unnecessary.
function goPage(i,smooth=true){
 pageSwipe.stop()
 if(state.layout==='directory'){
  if(!state.pages[i])return
  LiveBar.leave();closeFolder();state.page=i;renderDirectory();updateDock();return
 }
 const sheet=pages.children[i]
 if(!sheet)return
 closeFolder()
 selectSheet(i)
 scrollSheet(sheet,smooth)
}
function sheetPosition(sheet){
 const panel=PhoneEdit.rect(sheet),viewport=PhoneEdit.rect(pages)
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
function renderDesk(){
 cancelWarmup()
 unmountStyle()
 pageSwipe.stop()
 nearby.disconnect()
 Directory.cancelResize()
 Directory.dismiss()
 if(!LiveBar.available())LiveBar.leave()
 if(!state.full||state.layout!=='tablet'){
  widgetSheet=null
  assignedSheets.clear()
  syncPageWidgets()
 }
 if(!state.full||!document.body.classList.contains('full')){
  if(parkedPhone&&(state!==parkedPhone.model||!Core.canView(state,'tablet')||parkedPhone.hiddenVersion!==saved))clearDesktop()
  return
 }
 const keep=retainedFolder()
 // A soft keyboard changes the viewport. Reflow without closing the active editor.
 if(!keep)closeFolder()
 const rail=$('#pager')
 const m=Core.desktopFor(state.layout)
 const phone=m.layout==='tablet'
 $('#directory').hidden=m.layout!=='directory'
 pages.hidden=rail.hidden=!phone
 if(!phone){parkedPhone=null;pages.replaceChildren();rail.replaceChildren()}
 if(m.layout!=='directory')$('#directory').replaceChildren()
 if(!phone)document.body.classList.remove('deskGrid')
 moduleFor(m.id).render(rail)
 if(keep)openFolder(keep)
 DeskBatch.sync()
}
function renderNavigation(){
 renderDirectory();updateDock()
}
function renderPhone(rail){
 const grid=state.snapGrid?homeGrid():null
 layoutKey=grid?.capacity?gridKey(grid):''
 document.body.classList.toggle('deskGrid',!!grid?.capacity)
 const previous=parkedPhone
 parkedPhone=null
 if(previous&&previous.model===state&&previous.version===saved&&previous.grid===layoutKey&&
    previous.width===innerWidth&&previous.height===innerHeight&&previous.iconsAllowed===Platform.icons.allowed&&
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
 return LayoutHistory.capture('pages',before,folder,part)
}
icons.home='M3 10.5 12 3l9 7.5V21h-6v-7H9v7H3Z'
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
 const undo=snapshot()
 state.home={uid:current().uid,part:state.layout==='directory'?0:currentPart()}
 if(draw())LayoutHistory.record(undo)
}
function createDesktop(){
 const undo=snapshot()
 if(state.pages.length>=250)return msg('桌面数量已达上限')
 if(!state.barOnly||state.layout!=='directory')state.page=state.pages.push({uid:Core.uid(),items:[]})-1
 delete state.barOnly
 if(draw())LayoutHistory.record(undo)
}
function editableEmptyPage(){
 if(!organizing||currentStyleId()!=='tablet'||state.pages.length<2||drag||opened)return
 const sheet=pages.children[sheetIndex],p=current()
 // Editor end caps and continuation screens aren't separate stored desktops.
 if(sheet?.page===state.page&&!p.toolbar&&!p.items.length&&!DesktopWidgets.count(p))return p
}
function pageRemoval(p){
 if(p.toolbar)return '移除副本'
 if(state.pages.length>1||LiveBar.available())return '删除页面'
 return p.items.length||DesktopWidgets.count(p)?'清空页面':''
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
  if(p!==editableEmptyPage())organize(false)
  closeFolder()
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
 const widgets=DesktopWidgets.count(p)
 if(!p.items.length&&!widgets)return apply()
 let urls=0,dirs=0
 function count(folder){
  for(const x of folder.items){
   if(x.items){dirs++;count(x)}
   else urls++
  }
 }
 count(p)
 const detail=[urls&&urls+' 个网址',dirs&&dirs+' 个文件夹',widgets&&widgets+' 个组件'].filter(Boolean).join('、')
 const title=p.toolbar?'移除收藏夹栏副本？':(label==='清空页面'?'清空':'删除')+name+'？'
 pop(title,'<p id="pageSummary">'+detail+' 将从本地移除。<br>浏览器书签不受影响。</p>'+
  '<div class="line"><button class="btn" id="cancelPage">取消</button><button class="btn warn" id="confirmPage">'+label+'</button></div>')
 $('#cancelPage').onclick=()=>dlg.close()
 $('#confirmPage').onclick=apply
 $('#cancelPage').focus()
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
 }else layout(plane,p,m,appendIcon)
 nav.innerHTML='<b></b>';nav.setAttribute('aria-label',label);nav.onclick=()=>goPage([...pages.children].indexOf(sheet))
 nav.setAttribute('aria-current','false')
 nav.classList.toggle('draft',draft)
 if(!draft)nav.oncontextmenu=e=>Directory.screenMenu(e,sheet)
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
let skipClick=0,lastDragged=null
function intersects(a,b,m){return Math.abs(a.x-b.x)<m.h*.72&&Math.abs(a.y-b.y)<m.h*.91}
function beginDrag(e,tile,el){
 if(e.button!==0||drag||!e.isPrimary)return
 const r=tile.getBoundingClientRect()
 drag={id:e.pointerId,timeStamp:e.timeStamp,tile,el,item:tile.item,src:el.model,x:e.clientX,y:e.clientY,dx:e.clientX-r.left,dy:e.clientY-r.top,start:state.page,startSheet:sheetIndex,startPart:currentPart(),folder:opened}
 drag.batch=DeskBatch.selected(tile.item)
 if(e.pointerType==='touch'){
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
 d.mark?.classList.remove('merge','over')
 d.mark=target
 target?.classList.add(kind)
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
 target.animate([{translate:x/PhoneEdit.scale()+'px '+y/PhoneEdit.scale()+'px',scale:d.lastRect.width/dest.width},
  {translate:'0px 0px',scale:1}],{duration,easing:motionEase})
}
function cancelDrag(revert=true){
 const d=drag;if(!d)return
 if(deferredSync)queueMicrotask(resumeSync)
 resetShift(d)
 cancelAnimationFrame(d.frame)
 if(d.turn){
  cancelAnimationFrame(d.turn.frame)
  pages.classList.remove('panning')
 }
 drag=null;clearTimeout(d.timer);clearTimeout(d.edge);markDrop(d);d.tile.classList.remove('lifted')
 if(d.moved){
  lastDragged=d.tile;skipClick=performance.now()+240
  document.body.classList.remove('dragging')
  if(motionEnabled())d.lastRect=d.ghost.querySelector('.glyph').getBoundingClientRect()
  d.ghost.remove();d.preview?.remove();d.tile.classList.remove('source')
  if(revert){if(d.turn||d.startSheet!==sheetIndex)goPage(d.startSheet,false);if(d.folder&&opened!==d.folder)openFolder(d.folder)}
  if(d.draft){pages.lastElementChild.remove();$('#pager').lastElementChild.remove()}
  if(revert){settleDrop(d);syncAddSheets()}
 }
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
 const turn=d.turn={next,home:widgetOrigin(horizontal,start),horizontal,size:horizontal?innerWidth:PhoneEdit.height()}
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
function liftTile(d){
 if(!d.batch)DeskBatch.clear()
 clearTimeout(d.timer)
 syncAddSheets(false)
 d.startSheet=sheetIndex
 d.bounds=document.querySelector('main').getBoundingClientRect()
 d.moved=true
 d.tile.classList.remove('lifted')
 d.ghost=d.tile.cloneNode(true);d.ghost.id='dragItem'
 if(d.batch)DeskBatch.stack(d)
 place(d.ghost,{x:0,y:0})
 document.body.append(d.ghost)
 document.body.classList.add('dragging');d.tile.classList.add('source')
 document.body.setPointerCapture(d.id)
}
function track(e){
 const d=drag;if(!d||d.released||e.pointerId!==d.id)return
 const x=e.clientX,y=e.clientY
 if(!d.moved&&!d.scroll){
  if(Math.hypot(x-d.x,y-d.y)<(d.touch?10:6))return
  if(d.touch&&(!organizing||DeskBatch.active()&&!d.batch)&&!d.lifted){
   // Motion before the hold belongs to scrolling, even on a diagonal.
   e.preventDefault()
   clearTimeout(d.timer)
   lastDragged=d.tile;skipClick=performance.now()+500
   if(opened||state.horizontal&&Math.abs(y-d.y)>Math.abs(x-d.x)&&pages.children[sheetIndex].offsetHeight>PhoneEdit.height()+1){
    d.scroll=opened?inside.parentElement:pages
    d.scrollTop=d.scroll.scrollTop
   }else{
    cancelDrag()
    const horizontal=Math.abs(x-d.x)>Math.abs(y-d.y)
    if(horizontal===state.horizontal&&pageSwipe.start(e,{clientX:d.x,clientY:d.y,timeStamp:d.timeStamp}))pageSwipe.move(e)
    return
   }
  }else liftTile(d)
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
  if(x<r.left||x>r.right||y<r.top||y>r.bottom)closeFolder()
 }
 // Hit-test and read the plane before writing the ghost's transform.
 const hit=document.elementFromPoint(x,y)
 d.pointer={x,y}
 hoverEdge(d,hit?.closest('#pager button'))
 if(!d.turn)updateDrop(d,hit)
 d.ghost.style.translate=(x-d.dx)+'px '+(y-d.dy)+'px'
}
// Predict the insertion on this sheet without mutating slots or moving DOM nodes.
// Prefer the gap left by the dragged tile; skip cells occupied by widgets.
function planShift(d,el,other,slot){
 const m=el.metrics
 if(!m.cells){
  if(el!==d.el)return
  const from=point(d.item,m),to=point(other.item,m)
  const coords=p=>[p.x/Math.max(1,m.width-m.w),Math.min(1,p.y/Math.max(1,m.height-m.h))]
  return {moves:[{tile:other,to:from,coords:coords(from)}],coords:coords(to)}
 }
 const first=m.base||0,end=first+m.cols*m.rows
 const origin=m.cells.get(d.item)
 const direction=origin>=first&&origin<slot?-1:1
 for(const step of [direction,-direction]){
  const moves=[]
  let tile=other
  for(let n=slot+step;n>=first&&n<end;n+=step){
   if(m.size&&m.blocked.has(n-first))continue
   moves.push({tile,slot:n,to:point({slot:n},m)})
   tile=m.tiles.get(n)
   if(!tile||tile.item===d.item||tile.item===d.src&&d.src.items.length===1)return {moves}
  }
 }
 // A full destination can still exchange a tile with the vacated desktop cell.
 // Never send another app into a folder or create a duplicate behind the user's back.
 const source=d.el.metrics,from=source?.cells?.get(d.item)
 if(el===d.el||!source?.size||from==null||!state.pages.includes(d.src))return
 if(el.model!==d.src&&repeatBlocked(d.src.items,other.item.url,other.item))return
 const a=PhoneEdit.rect(d.el),b=PhoneEdit.rect(el),p=point(d.item,source)
 const to={x:p.x+a.left-b.left,y:p.y+a.top-b.top}
 return {moves:[{tile:other,slot:from,to,swap:true}]}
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
   if(animate)move.animation=tile.animate([{translate:'0px 0px'},{translate}],{duration:150,easing:motionEase})
  }
  updateDrop(d)
 },500)
}
// Only remove folders emptied by this move. Hidden children still count.
function pruneDragSource(folder){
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
 const dot=hit?.closest('#pager button')
 const el=opened?inside:pages.children[sheetIndex].firstElementChild
 const r=el.getBoundingClientRect(),m=el.metrics
 const left=r.left+(d.pointer.x-d.dx-r.left)/PhoneEdit.scale(),top=r.top+(d.pointer.y-d.dy-r.top)/PhoneEdit.scale()
 const pos={x:Math.max(0,Math.min(m.width-m.w,left-r.left)),y:Math.max(0,Math.min(m.height-m.h,top-r.top))}
 const slot=m.cells?gridCell(pos,m):null
 const near=m.cells?[m.tiles.get(slot)].filter(t=>t&&t.item!==d.item):
  Array.from(el.children).filter(t=>t.item&&t.item!==d.item&&intersects(point(t.item,m),pos,m))
 const other=near[0],pt=other&&point(other.item,m)
 const reserved=m.size?m.blocked.has(slot%m.size):m.spots&&m.blocked(pos)
 const centered=!dot&&!reserved&&near.length===1&&Math.hypot(left-r.left-pt.x,top-r.top-pt.y)<m.h*.35
 const shift=!d.batch&&hoverShift(d,el,centered?other:null,slot)
 const merge=centered&&!shift&&(d.batch?other.item.items&&!DeskBatch.selected(other.item):other.item.items||!d.item.items)
 markDrop(d,dot||(merge?other:null),dot?'over':'merge')
 const outside=d.batch&&!dot&&!el.parentElement.contains(hit)
 const invalid=outside||reserved||near.length&&!merge&&!shift
 if((m.cells||m.spots)&&!invalid&&(!near.length||shift)&&!dot){
  const preview=d.preview??=document.createElement('div')
  if(m.spots||preview.parentElement!==el||preview.slotIndex!==slot){
   preview.slotIndex=slot
   preview.className='gridPreview';preview.setAttribute('aria-hidden','true')
   preview.style.width=m.w+'px';preview.style.height=m.h+'px'
   place(preview,m.spots?pos:point({slot},m))
   if(preview.parentElement!==el)el.append(preview)
  }
 }else d.preview?.remove()
 d.ghost.classList.toggle('blocked',!!invalid&&!dot)
 const sheet=dot?[...$('#pager').children].indexOf(dot):-1
 d.drop={other:merge?other.item:null,invalid,outside,reserved,target:el.model,slot,m,shift,
  coords:[pos.x/Math.max(1,m.width-m.w),pos.y/Math.max(1,m.height-m.h)],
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
 const preview=tile.item.items.filter(x=>!Core.tileHidden(x,state.layout)).slice(0,4)
 if(preview.length===cells.size&&preview.every((x,i)=>stack.children[i].previewItem===x))return
 const appendIcon=siteIcon.renderer(stack)
 stack.replaceChildren(...preview.map(x=>cells.get(x)||previewCell(x,appendIcon)))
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
function release(e){
 const d=drag;if(!d||e.pointerId!==d.id)return
 if(!d.moved){
  if(d.scroll){
   d.scroll.scrollTop=d.scrollTop+d.y-e.clientY
   lastDragged=d.tile;skipClick=performance.now()+500
  }
  cancelDrag()
  if(d.lifted){lastDragged=d.tile;skipClick=performance.now()+500;organize(true)}
  return
 }
 if(d.released)return
 cancelAnimationFrame(d.frame)
 track(e)
 // Dropping directly on a dot can beat the edge timer. Remember that
 // exact button even if the pager recentres during the transition.
 if(d.zone instanceof Element){
  d.releaseDot=d.zone
  const next=[...$('#pager').children].indexOf(d.releaseDot)
  if(next!==(d.turn?.next??sheetIndex))flipWhileDragging(d,next)
 }
 if(d.turn){
  clearTimeout(d.edge)
  d.released=true
  return
 }
 dropTile(d)
}
function dropTile(d){
 if(d.batch)return DeskBatch.drop(d)
 const {other,invalid,reserved,target,coords,page,slot,append,back,m,sheet,shift}=d.drop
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
 // Without a remaining anchor, partition() compacts the source as if
 // it were a fresh import. Keep its vacant slot on this grid shape.
 const source=d.el.metrics
 if(source?.size&&dest!==d.src&&!shift?.moves.some(move=>move.swap)){
  const peer=d.src.items.find(x=>source.cells.has(x)&&!x.anchor)
  if(peer&&!d.src.items.some(x=>x.anchor?.[0]===source.cols&&x.anchor[1]===source.rows)){
   pinToCell(peer,source,source.cells.get(peer))
  }
 }
 for(const move of shift?.moves||[]){
  const peer=move.tile.item
  if(move.swap){
   if(target!==d.src){removeFrom(target,peer);d.src.items.push(peer);delete peer.pos}
   pinToCell(peer,d.el.metrics,move.slot)
  }else if(m.size)pinToCell(peer,m,move.slot)
  else if(m.cells)peer.slot=move.slot
  else{delete peer.slot;peer.pos=move.coords}
 }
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
  delete item.slot;item.pos=shift?.coords||coords;target.items.push(item)
 }
 pruneDragSource(d.src)
 const inFolder=d.el===inside&&opened===d.src&&target===opened&&page<0&&!append
 const samePlane=d.el.metrics===m&&page<0&&!other&&!append
 const render=inFolder?()=>refreshFolderDrop(other):samePlane&&m?.size?()=>refreshGridDrop(d):
  samePlane&&m?.spots?()=>{
   // A free drop changes locations, not the tile nodes or their decoded images.
   const plane=d.el
   plane.metrics=freeCanvas(plane,plane.model)
   for(const tile of plane.children){
    const p=point(tile.item,plane.metrics),old=point(tile.item,m)
    if(p.x!==old.x||p.y!==old.y)place(tile,p)
   }
   syncAddSheets()
  }:paint
 if(!commitView(render))return
 settleDrop(d,d.createdFolder||other)
 if(other)msg(other.items?'已移入「'+other.name+'」':'已创建文件夹',undo)
 else{
  clearTimeout(notice);$('#msg').hidden=true
  LayoutHistory.record(undo)
 }
}
function deskKeys(e){
 if(e.key==='Escape'&&pageSwipe.active()){e.preventDefault();pageSwipe.cancel();return true}
 if(e.key==='Escape'&&organizing&&!opened&&!drag){
  e.preventDefault();organize(false);return true
 }
 if(!state.full||Core.desktopFor(state.layout).community)return false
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
  if(drag?.moved&&state.layout==='tablet'){
   clearTimeout(drag.edge)
   if(!e.repeat)flipWhileDragging(drag,(drag.turn?.next??sheetIndex)+delta)
   return true
  }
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
 folderTitle.onclick=()=>{
  if(!opened||organizing||drag)return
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
function widgetOrigin(horizontal,offset){
 const origins=new Map()
 const top=PhoneEdit.rect(pages.parentElement).top
 for(const [id] of pageWidgets){
  const sheet=widgetScreen(id)
  if(!sheet||origins.has(sheet))continue
  const rect=PhoneEdit.rect(sheet)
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
  if(g.sorting)PhoneEdit.finish(false)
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
  const viewport=horizontal?innerWidth:PhoneEdit.height()
  const size=PhoneEdit.stride(viewport)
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
  const first=Math.round(PhoneEdit.rect(sheet)[edge]-PhoneEdit.rect(pages)[edge]+start)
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
  if(PhoneEdit.scale()!==1&&origin===e){
   const target=e.target.closest('.sheet')
   if(target&&target!==sheet)g.neighbour=[...pages.children].indexOf(target)
   else if(target===sheet&&target.page!=null&&state.pages.length>1&&!DeskBatch.active()){
    g.hold=setTimeout(()=>{
     if(g===gesture&&g.id!=null&&Math.abs(g.start-g.first)<2&&PhoneEdit.lift(sheet)){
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
  if(g.sorting){PhoneEdit.slide(delta,e[g.coord]);return}
  if(g.hold||g.neighbour!=null){
   if(Math.hypot(delta,(g.horizontal?e.clientY:e.clientX)-g.cross)<9)return
   clearTimeout(g.hold)
   g.hold=null
   delete g.neighbour
  }
  const p=g.start-delta/PhoneEdit.scale()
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
   PhoneEdit.finish(true)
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
// Scope drag, swipe, scrolling and resize handlers to the running desktop.
let deskEvents
// Only an explicit, short trip to minimal mode may reuse this DOM. Compare
// the actual committed configuration on return, including icon settings,
// and reject replaced models even when a backup has identical contents.
let deskCleanup,parkedPhone
function parkPhone(){
 if(!state.full||state.layout!=='tablet'||!layoutKey||!widgetSheet?.isConnected||
    pages.childElementCount>100||pages.querySelectorAll('.app').length>128)return
 parkedPhone={model:state,version:saved,page:current(),sheet:pages.children[sheetIndex],
  home:widgetSheet,grid:layoutKey,query:enhanced(),width:innerWidth,height:innerHeight,iconsAllowed:Platform.icons.allowed}
}
function clearDesktop(){
 clearTimeout(deskCleanup)
 parkedPhone=null
 for(const el of [pages,$('#directory'),$('#pager'),inside])el.replaceChildren()
 inside.model=inside.metrics=null
 lastDragged=null
 $('#extras').classList.remove('parked')
 siteIcon.releaseDetached()
}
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
  cancelWarmup()
  if(parkedPhone){
   $('#extras').classList.add('parked')
   parkedPhone.hiddenVersion=saved
   inside.replaceChildren()
   inside.model=inside.metrics=null
   deskCleanup=setTimeout(clearDesktop,30000)
  }else if(hasDesktop()&&motionEnabled()&&document.body.classList.contains('switching')){
   deskCleanup=setTimeout(clearDesktop,130)
  }else clearDesktop()
  return
 }
 $('#extras').classList.remove('parked')
 if(deskEvents)return
 deskEvents=new AbortController()
 const {signal}=deskEvents
 pageSwipe.bind(signal)
 bindExtraTouch(signal)
 pages.addEventListener('scroll',()=>{
  if(!pageSwipe.active()&&!drag?.turn)syncPageWidgets()
  if(drag||pageSwipe.active())return
  cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{
   if(!state.full||drag||pageSwipe.active()||state.layout!=='tablet')return
   const bounds=PhoneEdit.rect(pages)
   const mid=state.horizontal?bounds.left+bounds.width/2:bounds.top+bounds.height/2
   const i=layoutKey?Math.round((state.horizontal?pages.scrollLeft:pages.scrollTop)/PhoneEdit.stride(state.horizontal?bounds.width:bounds.height)):
    Array.from(pages.children).findIndex(el=>PhoneEdit.rect(el)[state.horizontal?'right':'bottom']>mid)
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
   if(pages.contains(e.target)&&sheet?.offsetHeight>PhoneEdit.height()+1)return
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
 document.addEventListener('pointercancel',e=>{if(e.pointerId===drag?.id)cancelDrag()},{signal})
 document.addEventListener('dragstart',e=>{if(e.target.closest('.app'))e.preventDefault()},{signal})
 window.addEventListener('blur',()=>cancelDrag(),{signal})
 window.addEventListener('resize',()=>{cancelDrag();clearTimeout(resizeTimer);if(!desktopSession?.responsive)resizeTimer=setTimeout(renderDesk,100)},{signal})
}
