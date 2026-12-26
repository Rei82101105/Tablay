// Selection references live page members only. It never owns browser bookmarks
// or persists transient state in the desktop tree.
// Budget real grid cells before changing the model. Batch moves must fit
// their target screen; pastes can continue onto subsequent screens.
function reserveCells(m,items,origin,spill=false){
 const moving=new Set(items),used=new Set(),result=new Map()
 for(const item of spill?m.cells.keys():m.items){
  if(moving.has(item))continue
  for(const cell of m.large.get(item)||[m.cells.get(item)])used.add(cell)
 }
 const regular=m.profile?.regular||m
 const expand=items.some(x=>x.largeFolder)&&regular.available.some(n=>DeskGrid.footprint(regular,n))
 for(const big of [true,false]){
  let part=m.part,candidates=[],cursor=0
  for(const item of items){
   if(!!(expand&&item.items&&item.largeFolder)!==big)continue
   for(;;){
    if(cursor===candidates.length){
     if(part>m.part&&!spill||DeskGrid.slotStart(m,part)>20000)return
     const shape=DeskGrid.forPart(m,part)
     candidates=shape.available.map(n=>n+part*m.size)
     if(part===m.part&&origin){
      const distance=n=>{const p=point({slot:n},m);return Math.hypot(p.x-origin.x,p.y-origin.y)}
      candidates.sort((a,b)=>distance(a)-distance(b))
     }
     cursor=0
     part++
     if(!candidates.length)continue
    }
    const n=candidates[cursor++]
    if(used.has(n))continue
    const cells=big?DeskGrid.footprint(m,n):[n]
    if(!cells||cells.some(k=>used.has(k)))continue
    if(DeskGrid.slotOf(m,n)>20000)return
    for(const cell of cells)used.add(cell)
    result.set(item,n)
    break
   }
  }
 }
 return result
}
const DeskBatch=(()=>{
 Object.assign(icons,{
  movePage:'M11 4H3v16h8m-2-8h12m-5-5 5 5-5 5',
  addFolder:'M3 5h7l2 3h9v12H3ZM12 11v6m-3-3h6',
  conceal:'m3 3 18 18M10 5q7-1 12 7l-3 4M6 6l-4 6q6 10 15 6M9 9a4 4 0 0 0 6 6'
 })
 const picked=new Map()
 let bar
 const active=()=>picked.size>0
 const editing=()=>organizing&&state.full&&state.layout==='tablet'
 function mark(tile,on){
  tile.classList.toggle('batchSelected',on)
  tile.querySelector('.folderSelect')?.setAttribute('aria-pressed',String(on))
  const launch=tile.querySelector('.launch')
  if(on)launch.setAttribute('aria-current','true')
  else launch.removeAttribute('aria-current')
 }
 function clear(){
  if(!active())return
  picked.clear()
  for(const tile of pages.querySelectorAll('.batchSelected'))mark(tile,false)
  bar.hidden=true
  document.body.classList.remove('batchPicking')
 }
 function sync(){
  DeskClipboard.sync()
  if(!active())return
  if(!editing())return clear()
  for(const [item,page] of picked){
   if(!state.pages.includes(page)||!page.items.includes(item)||Core.tileHidden(item,'tablet'))return clear()
  }
  for(const tile of pages.querySelectorAll('.app')){
   if(picked.has(tile.item))mark(tile,true)
  }
 }
 function toggle(tile){
  if(!editing()||!pages.contains(tile))return
  const page=tile.parentElement.model,item=tile.item
  if(!state.pages.includes(page)||!page.items.includes(item)||Core.tileHidden(item,'tablet'))return
  if(picked.has(item)){
   if(picked.size===1)return clear()
   picked.delete(item)
  }else picked.set(item,page)
  mark(tile,picked.has(item))
  if(!bar){
   bar=document.createElement('div')
   bar.id='deskBatch'
   bar.setAttribute('role','group')
   bar.setAttribute('aria-label','整理所选图标')
   bar.innerHTML='<button title="取消选择">'+icon('close')+'<span aria-live="polite"></span></button>'+
    [['移动','movePage'],['建文件夹','addFolder'],['隐藏','conceal'],['复制','copy']].map(([name,symbol])=>
     '<button title="'+name+'" aria-label="'+name+'">'+icon(symbol)+'<span>'+name+'</span></button>').join('')
   const [cancel,move,folder,hide,copy]=bar.children
   cancel.onclick=clear
   move.onclick=chooseScreen
   folder.onclick=group
   hide.onclick=conceal
   copy.onclick=()=>DeskClipboard.copyItems([...picked.keys()])
   document.body.append(bar)
  }
  bar.hidden=false
  bar.querySelector('span').textContent=picked.size
  bar.children[2].disabled=picked.size<2
  document.body.classList.add('batchPicking')
 }

 // Keep unmodified drags for paging. A modifier on empty space adds
 // icons to the current selection without disturbing selections on other pages.
 pages.addEventListener('pointerdown',e=>{
  if(!editing()||e.pointerType!=='mouse'||e.button||!(e.ctrlKey||e.metaKey)||drag||opened||pageSwipe.active())return
  let sheet=pages.children[sheetIndex]
  if(sheet?.page==null||!(e.target===sheet||e.target===sheet.firstElementChild))return
  e.preventDefault()
  e.stopPropagation()
  const {clientX:x,clientY:y,pointerId:id}=e
  const model=sheet.firstElementChild.model,part=sheet.screenPart
  const measure=()=>[...sheet.querySelectorAll('.app')].filter(el=>!picked.has(el.item))
   .map(tile=>({tile,r:tile.querySelector('.glyph').getBoundingClientRect(),inside:false}))
  let tiles=measure()
  // A delayed resize or icon refresh can rebuild the sheet while the
  // pointer stays captured by its parent. Only follow the same page.
  function connected(){
   const current=pages.children[sheetIndex]
   if(!editing()||!model||current?.firstElementChild?.model!==model||current.screenPart!==part)return false
   if(sheet!==current){
    sheet=current
    tiles=measure()
   }
   return true
  }
  const rect=document.createElement('div')
  rect.id='deskMarquee'
  document.body.append(rect)
  const ctl=new AbortController(),opts={signal:ctl.signal}
  pages.setPointerCapture(id)
  function update(event){
   if(event.pointerId!==id)return
   if(!connected())return finish(event)
   const dx=event.clientX,dy=event.clientY,left=Math.min(x,dx),top=Math.min(y,dy)
   const right=Math.max(x,dx),bottom=Math.max(y,dy)
   Object.assign(rect.style,{left:left+'px',top:top+'px',width:(right-left)+'px',height:(bottom-top)+'px'})
   for(const entry of tiles){
    const r=entry.r
    const inside=r.right>left&&r.bottom>top&&r.left<right&&r.top<bottom
    if(inside!==entry.inside)entry.tile.classList.toggle('inMarquee',entry.inside=inside)
   }
  }
  function finish(event){
   if(event.pointerId!=null&&event.pointerId!==id)return
   if(event.type==='keydown'){
    if(event.key!=='Escape')return
    event.preventDefault()
    event.stopPropagation()
   }
   const apply=event.type==='pointerup'&&connected()
   if(apply)update(event)
   ctl.abort()
   if(pages.hasPointerCapture(id))pages.releasePointerCapture(id)
   rect.remove()
   for(const {tile,inside} of tiles){
    tile.classList.remove('inMarquee')
    if(apply&&inside&&!picked.has(tile.item))toggle(tile)
   }
  }
  pages.addEventListener('pointermove',update,opts)
  for(const type of ['pointerup','pointercancel','lostpointercapture'])pages.addEventListener(type,finish,opts)
  for(const type of ['blur','resize','wheel','keydown'])window.addEventListener(type,finish,{...opts,capture:true})
 })
 function repeated(items,target=[]){
  if(state.allowRepeats)return false
  const seen=new Set(target.map(x=>x.url))
  for(const item of items){
   if(!item.url)continue
   if(seen.has(item.url))return true
   seen.add(item.url)
  }
  return false
 }
 function commit(text,change){
  sync()
  if(!active())return
  const sources=new Set(picked.values())
  return LayoutHistory.commit(text,()=>{
   for(const page of sources)freezeVisibleCells(page)
   change(sources)
  })
 }
 function conceal(){
  commit('已隐藏 '+picked.size+' 项',()=>{
   for(const item of picked.keys())Core.setTileHidden(item,'tablet',true)
  })
 }
 function group(){
  if(picked.size<2)return
  const items=[...picked.keys()],first=items[0],page=picked.get(first)
  const folder={uid:Core.uid(),name:'新文件夹',items}
  if(repeated(items))return msg('所选项目含有重复网址')
  if(!canPlaceIn(page,folder))return msg('文件夹层级过深，无法合并')
  commit('已合并为文件夹',sources=>{
   // Replace the first selection in place, retaining its position in both
   // layouts. Anchors on the desktop cannot travel into nested folders.
   for(const key of ['slot','anchor','pos'])if(first[key]!=null)folder[key]=first[key]
   for(const src of sources)src.items=src.items.filter(x=>x===first||!picked.has(x))
   page.items[page.items.indexOf(first)]=folder
   items.forEach((item,i)=>{delete item.anchor;delete item.pos;item.slot=i})
   state.page=state.pages.indexOf(page)
   const grid=desktopGrid(undefined,page)
   if(state.snapGrid&&grid.capacity)parts.set(page,DeskGrid.partOf(grid,folder.slot))
  })
 }

 const selected=item=>picked.size>1&&picked.has(item)
 function stack(d){
  const launch=d.ghost.querySelector('.launch')
  launch.dataset.count=picked.size
  d.version=saved
  let count=0
  for(const tile of pages.querySelectorAll('.batchSelected')){
   if(tile===d.tile)continue
   const copy=tile.querySelector('.glyph').cloneNode(true)
   copy.classList.add('batchLayer')
   launch.append(copy)
   if(++count===2)break
  }
 }

 function plan(sheet,lead,landing){
  const plane=sheet.firstElementChild,page=plane.model,m=plane.metrics
  const here=new Set(m.size?m.items:page.items)
  const incoming=[...picked.keys()].filter(x=>!here.has(x))
  if(!lead&&!incoming.length)return {reason:'已在此屏'}
  if(m.size&&m.capacity-here.size<incoming.length)return {reason:'空位不足'}
  const items=lead?[lead,...[...picked.keys()].filter(x=>x!==lead)]:incoming
  // A continuation shares its page's URL set. Moving between its screens
  // creates no new copies. Hidden members still count as existing URLs.
  if(repeated(items.filter(x=>picked.get(x)!==page),page.items))return {reason:'网址重复'}
  const origin=landing!=null?point({slot:landing},m):null
  const cells=m.size&&reserveCells(m,items,origin)
  if(m.size&&!cells)return {reason:'空位不足'}
  return {page,items,part:sheet.screenPart,m,cells}
 }
 function chooseScreen(){
  if(!active())return
  const list=[...pages.querySelectorAll('.sheet:not(.addSheet)')]
  const version=saved,duplicate=repeated(picked.keys())
  pop('移动到',list.map((sheet,i)=>{
   const {reason}=plan(sheet)
   return '<button class="action" data-sheet="'+i+'" '+(reason?'disabled':'')+'>'+icon('full')+
    esc(sheet.getAttribute('aria-label'))+(reason?'<span class="spacer"></span>'+reason:'')+'</button>'
  }).join('')+(state.pages.length<250?'<button class="action" data-sheet="-1" '+(duplicate?'disabled':'')+'>'+icon('plus')+'新建桌面'+(duplicate?' · 网址重复':'')+'</button>':''))
  for(const button of box.querySelectorAll('[data-sheet]'))button.onclick=()=>{
   const i=Number(button.dataset.sheet),sheet=list[i]
   if(!active()||saved!==version||i>=0&&!pages.contains(sheet)){
    dlg.close();return msg('桌面已变化，请重新选择')
   }
   const target=sheet?plan(sheet):{items:[...picked.keys()],part:0}
   if(target.reason)return chooseScreen()
   dlg.close()
   moveTo(target)
  }
 }
 // Keep free coordinates when they fit. Reserve existing manual positions
 // before filling gaps, so a second incoming icon can't displace a neighbour.
 function placeFree(page,items,m,coords){
  if(coords){
   const [lead,...rest]=items
   delete lead.anchor
   delete lead.slot
   lead.pos=coords
   page.items.push(lead)
   // Fill the nearest clear spots first, without moving existing neighbours.
   const origin=point({pos:coords},m)
   const distance=p=>Math.hypot(p.x-origin.x,p.y-origin.y)
   const spots=m.spots.map((p,slot)=>({p,slot})).sort((a,b)=>distance(a.p)-distance(b.p))
   const occupied=[origin,...page.items.slice(0,-1).map(item=>point(item,m))]
   let i=0
   for(const {p,slot} of spots){
    if(i===rest.length)break
    if(occupied.some(q=>intersects(p,q,m)))continue
    const item=rest[i++]
    delete item.anchor
    delete item.pos
    item.slot=slot
    page.items.push(item)
    occupied.push(p)
   }
   items=rest.slice(i)
  }
  const occupied=page.items.map(item=>point(item,m))
  const collides=p=>m.blocked?.(p)||occupied.some(q=>Math.abs(p.x-q.x)<m.w&&Math.abs(p.y-q.y)<m.h)
  let slot=0
  for(const item of items){
   delete item.anchor
   if(item.pos&&!collides(point(item,m))){
    delete item.slot
   }else{
    delete item.pos
    while(collides(point({slot},m)))slot++
    item.slot=slot++
   }
   occupied.push(point(item,m))
   page.items.push(item)
  }
 }
 function moveTo({page,items,part,m,cells,coords,draft}){
  const moving=new Set(items)
  return commit('已移动 '+items.length+' 项',sources=>{
   for(const src of sources)src.items=src.items.filter(x=>!moving.has(x))
   if(!page){
    page={uid:Core.uid(),items:[]}
    state.page=state.pages.push(page)-1
    delete state.barOnly
    if(!state.snapGrid){
     const sheets=[...pages.querySelectorAll('.sheet:not(.addSheet)')]
     const regular=sheets.find(sheet=>sheet.page!==homeIndex())||sheets[0]
     placeFree(page,items,regular.firstElementChild.metrics)
    }else{
     items.forEach((item,i)=>{delete item.anchor;delete item.pos;item.slot=i})
     page.items=items
    }
    return
   }
   if(draft)state.pages.push(page)
   else if(!sources.has(page))freezeVisibleCells(page)
   state.page=state.pages.indexOf(page)
   parts.set(page,part)
   if(!state.snapGrid)return placeFree(page,items,m,coords)
   if(!m.size){
    for(const item of items)insert(page,item)
    return
   }
   for(const item of items){
    delete item.pos
    pinToCell(item,m,cells.get(item))
    page.items.push(item)
   }
  })
 }
 function drop(d){
  const {other,invalid,outside,reserved,sheet,slot,m,coords}=d.drop
  function reject(reason){
   cancelDrag()
   if(reason)msg(reason)
  }
  sync()
  if(!selected(d.item)||saved!==d.version)return reject('桌面已变化，请重新选择')
  const dot=sheet>=0
  const to=pages.children[dot?sheet:sheetIndex]
  if(!dot){
   if(outside)return reject()
   if(reserved)return reject('此处有小组件，请换个空位')
   if(invalid)return reject('请拖到空位或文件夹中')
   if(d.el.metrics===m&&(m.cells?slot===m.cells.get(d.item):
     Math.hypot(d.pointer.x-d.x,d.pointer.y-d.y)<12))return reject()
  }
  let target
  if(!dot&&other){
   if(repeated(picked.keys(),other.items))return reject('此位置已有该网址')
   if([...picked.keys()].some(item=>!canPlaceIn(other,item)))return reject('不能移入自身或子文件夹，请检查文件夹层级')
  }else{
   mountSheet(to)
   target=plan(to,dot?null:d.item,dot?null:slot)
   if(target.reason)return reject(target.reason)
   if(!dot)target.coords=coords
   target.draft=target.page===d.draft
  }
  // Page turns during a drag are transient. Start the history entry where
  // the gesture began, including its overflow screen.
  cancelDrag(false)
  state.page=d.start
  parts.set(current(),d.startPart)
  const ok=target?moveTo(target):commit('已移入「'+other.name+'」',sources=>{
   for(const page of sources)page.items=page.items.filter(item=>!picked.has(item))
   for(const item of picked.keys())insert(other,item)
   state.page=to.page
   parts.set(current(),to.screenPart)
  })
  if(ok)settleDrop(d,target?null:other)
  else syncAddSheets()
 }
 return {toggle,clear,sync,active,selected,stack,drop,placeFree,selection:()=>[...picked.keys()]}
})()

// Desktop copies are local snapshots, never system clipboard contents.
// Each paste receives fresh identities, even for a nested folder tree.
const DeskClipboard=(()=>{
 Object.assign(icons,{
  copy:'M9 9h12v12H9ZM5 15H3V3h12v2',
  paste:'M9 5H5v16h14V5h-4M9 3h6v4H9ZM9 12h6M9 16h4'
 })
 let content,owner,button
 const has=()=>!!content&&owner===state
 const editing=()=>organizing&&currentStyleId()==='tablet'&&!drag&&!opened&&!dlg.open&&!studio.open&&
  !pageSwipe.active()&&!PhoneEdit.sorting()&&pages.children[sheetIndex]?.page!=null
 function sync(){
  if(!content||owner===state)return
  content=owner=null
  button.remove()
 }
 function copy(data){
  if(!editing())return
  content=structuredClone(data)
  owner=state
  DeskBatch.clear()
  if(!button){
   button=document.createElement('button')
   button.id='phonePaste'
   button.title='粘贴'
   button.setAttribute('aria-label','粘贴')
   button.innerHTML=icon('paste')
   button.onclick=()=>paste()
  }
  if(!button.isConnected)$('#phoneWidgets').after(button)
  msg('已复制 '+(data.items?.length||1)+' 项')
 }
 function copyItems(items){if(items.length)copy({items})}
 function actions(target,add,x,y){
  if(!editing())return
  const tile=target?.closest('#pages .app')
  const widget=target&&DesktopWidgets.item(target)
  if(tile)add('复制','copy',()=>copyItems([tile.item]))
  else if(widget)add('复制','copy',()=>copy({widget}))
  else if(has())add('粘贴','paste',()=>paste(x,y))
 }
 function count(list){
  let size=list.length
  for(const item of list)if(item.items)size+=count(item.items)
  return size
 }
 function duplicate(item){
  item.uid=Core.uid()
  // A copied shortcut does not represent the browser bookmark original.
  delete item.bookmarkId
  delete item.bookmarkSource
  delete item.bookmarkFolder
  if(item.items)item.items.forEach(duplicate)
 }
 function paste(x,y){
  if(!has()||!editing())return
  if(content.widget)return DesktopWidgets.add(structuredClone(content.widget),x,y)
  if(count(state.pages)+count(content.items)>10000)return msg('已达到桌面项目数量上限')
  const sheet=pages.children[sheetIndex],page=current()
  mountSheet(sheet)
  const plane=sheet.firstElementChild,m=plane.metrics
  if(plane.model!==page||!m)return
  const items=structuredClone(content.items)
  for(const item of items){
   duplicate(item)
   delete item.anchor
   delete item.pos
   delete item.slot
  }
  const r=plane.getBoundingClientRect(),scale=PhoneEdit.scale()
  const origin=Number.isFinite(x)&&Number.isFinite(y)?{
   x:Math.max(0,Math.min(m.width-m.w,(x-r.left)/scale-m.w/2)),
   y:Math.max(0,Math.min(m.height-m.h,(y-r.top)/scale-m.h/2))
  }:null
  // Plan the whole paste before taking a history checkpoint. A full
  // screen spills to its next continuation without displacing neighbours.
  if(m.size){
   const cells=reserveCells(m,items,origin,true)
   if(!cells)return msg('此页空间不足，请换一页粘贴')
   for(const item of items)pinToCell(item,m,cells.get(item))
  }
  return LayoutHistory.commit('已粘贴 '+items.length+' 项',()=>{
   if(m.size){
    freezeVisibleCells(page,m)
    page.items.push(...items)
    parts.set(page,DeskGrid.partOf(m,items[0].slot))
   }else if(!state.snapGrid){
    const open=origin&&!m.blocked(origin)&&![...m.placed.values()].some(p=>intersects(p,origin,m))
    const coords=open?[origin.x/Math.max(1,m.width-m.w),origin.y/Math.max(1,m.height-m.h)]:null
    DeskBatch.placeFree(page,items,m,coords)
   }else for(const item of items)insert(page,item)
  })
 }
 document.addEventListener('keydown',e=>{
  if(!(e.ctrlKey||e.metaKey)||e.altKey||e.shiftKey||e.defaultPrevented||e.isComposing||
   !['KeyC','KeyV'].includes(e.code)||!editing()||e.target.closest('input,textarea,select,[contenteditable]'))return
  if(e.code==='KeyV'){
   if(!has())return
   e.preventDefault()
   if(!e.repeat)paste()
   return
  }
  const items=DeskBatch.selection()
  const tile=e.target.closest('#pages .app')
  const widget=DesktopWidgets.selected()
  if(!items.length&&!tile&&!widget)return
  e.preventDefault()
  if(items.length)copyItems(items)
  else if(widget)copy({widget})
  else copyItems([tile.item])
 })
 return {actions,has,paste,copyItems,sync}
})()
