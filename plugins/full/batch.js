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
// Checking a large selection against its source must not rescan a whole
// imported page once per shortcut. Keep indexes local to one check so a
// subsequent edit, undo or page switch sees the current item identities.
function batchMembership(count){
 if(count<32)return (page,item)=>page?.items.includes(item)
 const pages=new Map()
 return (page,item)=>{
  if(!page)return false
  if(!pages.has(page))pages.set(page,new Set(page.items))
  return pages.get(page).has(item)
 }
}
const DeskBatch=(()=>{
 Object.assign(icons,{
  movePage:'M11 4H3v16h8m-2-8h12m-5-5 5 5-5 5',
  addFolder:'M3 5h7l2 3h9v12H3ZM12 11v6m-3-3h6',
  conceal:'m3 3 18 18M10 5q7-1 12 7l-3 4M6 6l-4 6q6 10 15 6M9 9a4 4 0 0 0 6 6'
 })
 const picked=new Map()
 let bar,framing=false
 const active=()=>picked.size>0
 const free=()=>state.full&&state.layout==='tablet'&&!state.snapGrid
 const editing=()=>state.full&&state.layout==='tablet'&&(organizing||free()&&active())
 const itemOf=el=>el?.item||DesktopWidgets.item(el)
 const hasWidgets=()=>[...picked.keys()].some(item=>item.type&&state.placements?.includes(item))
 function widgets(sheet=pages.children[sheetIndex]){
  if(!free())return []
  return pageWidgets.filter(([id,el])=>widgetScreen(id)===sheet&&!el.hidden&&!el.inert&&
    el.isConnected&&sheet.firstElementChild?.metrics?.widgets?.has(itemOf(el))).map(([,el])=>el)
 }
 // A right release may end capture before its contextmenu reaches the
 // selection menu. Resolve that gesture before registering the menu.
 for(const type of ['contextmenu','pointerup','click'])window.addEventListener(type,interruptRight,true)
 const arrange=createFreeTools({picked,clear,select,free,widgets,itemOf,hasWidgets,framing:()=>framing,
  commands:()=>hasWidgets()?[['取消选择','close',clear]]:[
  picked.size>1&&['合并为文件夹','addFolder',group],
  ['移动到…','movePage',chooseScreen],
  free()&&picked.size===1&&['重命名','desktopName',()=>WindowsDesk.rename([...picked.keys()][0]),'F2'],
  free()&&['剪切','desktopCut',()=>DeskClipboard.cutItems([...picked.keys()]),'Ctrl + X'],
  ['复制','copy',()=>DeskClipboard.copyItems([...picked.keys()]),'Ctrl + C'],
  ['在此布局隐藏','conceal',conceal],
  ['移除','trash',removePicked,'Delete'],
  ['取消选择','close',clear]
 ]})
 function mark(tile,on){
  tile.classList.toggle('batchSelected',on)
  tile.querySelector('.folderSelect')?.setAttribute('aria-pressed',String(on))
  const launch=tile.querySelector('.launch')
  if(on)launch?.setAttribute('aria-current','true')
  else launch?.removeAttribute('aria-current')
 }
 function clear(){
  arrange.close()
  if(!active())return
  // Escape and Ctrl-click deselect. A focus left on the old link would
  // otherwise let Delete, F2 or Cut operate on a now invisible selection.
  const launch=free()&&document.activeElement?.closest('#pages .launch')
  if(launch){
   const item=launch.member
   launch.blur()
   // A keyboard move clears then reselects the same members in one commit.
   // A real deselection must still leave the old shortcut unfocused.
   if(picked.has(item))queueMicrotask(()=>{
    if(document.activeElement!==document.body||!picked.has(item)||picked.get(item)!==current())return
    const tile=pages.children[sheetIndex]?.firstElementChild?.metrics?.tileOf?.get(item)
    tile?.querySelector('.launch')?.focus({preventScroll:true})
   })
  }
  picked.clear()
  for(const tile of document.querySelectorAll('#pages .batchSelected,[data-placement].batchSelected'))mark(tile,false)
  if(bar)bar.hidden=true
  document.body.classList.remove('batchPicking','freePicking')
 }
 function sync(){
  DeskClipboard.sync()
  arrange.close()
  if(!active())return
  // During a batch drag the visible sheet can already be the drop target.
  const owner=drag?.batch?drag.src:current()
  if(!editing()||!organizing&&[...picked.values()].some(page=>page!==owner))return clear()
  const visible=widgets()
  const rows=new Set(visible.map(itemOf)),memberOf=batchMembership(picked.size)
  for(const [item,page] of picked){
   if(rows.has(item)&&page===current())continue
   if(!state.pages.includes(page)||!memberOf(page,item)||Core.tileHidden(item,'tablet'))return clear()
  }
  for(const tile of [...pages.querySelectorAll('.app'),...visible]){
   const selected=picked.has(itemOf(tile))
   if(selected||tile.classList.contains('batchSelected'))mark(tile,selected)
  }
  updateBar()
 }
 function member(tile){
  const item=itemOf(tile)
  if(!item)return
  if(!tile.item){
   if(widgets().includes(tile))return [item,current()]
   return
  }
  const page=tile.parentElement?.model
  if(page&&pages.contains(tile)&&state.pages.includes(page)&&!Core.tileHidden(item,'tablet'))return [item,page]
 }
 function select(tiles,add=false){
  if(!organizing&&!free())return
  if(!add)clear()
  for(const tile of tiles){
   const pair=member(tile)
   if(!pair)continue
   picked.set(...pair)
   mark(tile,true)
  }
  if(active())updateBar()
 }
 function toggle(tile){
  if(!editing()&&!free())return
  const entry=member(tile)
  if(!entry)return
  const [item,page]=entry
  if(picked.has(item)){
   if(picked.size===1)return clear()
   picked.delete(item)
  }else picked.set(item,page)
  mark(tile,picked.has(item))
  updateBar()
 }
 function updateBar(){
  document.body.classList.toggle('freePicking',free())
  document.body.classList.toggle('batchPicking',!free())
  if(free()){
   if(bar)bar.hidden=true
   return
  }
  if(!bar){
   bar=document.createElement('div')
   bar.id='deskBatch'
   bar.setAttribute('role','group')
   bar.setAttribute('aria-label','整理所选图标')
   bar.innerHTML='<button title="取消选择">'+icon('close')+'<span aria-live="polite"></span></button>'+
    [['移动','movePage'],['建文件夹','addFolder'],['隐藏','conceal'],['复制','copy'],['移除','trash']].map(([name,symbol])=>
     '<button title="'+name+'" aria-label="'+name+'">'+icon(symbol)+'<span>'+name+'</span></button>').join('')
   const [cancel,move,folder,hide,copy,remove]=bar.children
   cancel.onclick=clear
   move.onclick=chooseScreen
   folder.onclick=group
   hide.onclick=conceal
   copy.onclick=()=>DeskClipboard.copyItems([...picked.keys()])
   remove.className='danger'
   remove.onclick=removePicked
   document.body.append(bar)
  }
  bar.hidden=false
  bar.querySelector('span').textContent=picked.size
  bar.children[2].disabled=picked.size<2
 }

 // In free layout the primary mouse button always frames a rectangle.
 // Grid editing keeps its modifier. Touch, the pager and the wheel still page.
 pages.addEventListener('pointerdown',e=>{
  // A stationary touch on the selection is the editor's right-click.
  // Lifting, scrolling or releasing the tile already cancels d.timer.
  const d=drag
  if(free()&&organizing&&d?.touch&&d.id===e.pointerId&&picked.has(d.item)){
   d.timer=setTimeout(()=>{
    if(d!==drag||d.moved||d.scroll||!organizing||!picked.has(d.item))return
    cancelDrag()
    suppressDragClick(d.tile,750)
    arrange.open(d.x,d.y,d.tile.querySelector('.launch'),false,true)
   },480)
   return
  }
  if(e.pointerType!=='mouse'||e.button!==0||!e.isPrimary||framing||drag||opened||pageSwipe.active()||
   choosing||studio.open||dlg.open||e.altKey||arrange.visible())return
  const add=e.ctrlKey||e.metaKey
  if(!free()&&!(editing()&&add))return
  let sheet=pages.children[sheetIndex]
  if(sheet?.page==null||!(e.target===sheet||e.target===sheet.firstElementChild||e.target===pages))return
  e.preventDefault()
  e.stopPropagation()
  // Taking pointer capture suppresses the browser's usual focus change.
  if(q.form.contains(document.activeElement)||free()&&document.activeElement?.closest('#pages .launch'))document.activeElement.blur()
  hidePanel()
  const {clientX:x,clientY:y,pointerId:id}=e
  const model=sheet.firstElementChild.model,part=sheet.screenPart,wasEditing=organizing
  function measure(){
   const plane=sheet.firstElementChild,m=plane.metrics
   // All Windows cells use one glyph size. Measuring each individual
   // offscreen label would force layout of the entire bookmark library.
   const sample=plane.classList.contains('longDesktop')&&state.desktopIconsVisible!==false&&plane.querySelector('.app:not(:hover)')
   const ref=sample&&settledGlyphBounds(sample)
   const origin=sample&&m.placed.get(sample.item),scale=phoneScale()
   function bounds(tile){
    const p=origin&&tile.item&&m.placed.get(tile.item)
    if(!p)return tile.item?settledGlyphBounds(tile):tile.getBoundingClientRect()
    const left=ref.left+(p.x-origin.x)*scale,top=ref.top+(p.y-origin.y)*scale
    return {left,top,right:left+ref.width,bottom:top+ref.height}
   }
   return [...sheet.querySelectorAll('.app'),...widgets(sheet)].filter(el=>(!el.item||!free()||state.desktopIconsVisible!==false)&&(!add||!picked.has(itemOf(el))))
    .map(tile=>({tile,r:bounds(tile),inside:tile.classList.contains('inMarquee')}))
  }
  const originalTop=pages.scrollTop,viewport=pages.getBoundingClientRect(),hadSelection=free()&&active()
  let tiles,measuredAt,pointer,scroller,changes
  // A delayed resize or icon refresh can rebuild the sheet while the
  // pointer stays captured by its parent. Only follow the same page.
  function connected(){
   const current=pages.children[sheetIndex]
   if(wasEditing!==organizing||!editing()&&!free()||!model||current?.firstElementChild?.model!==model||
    current.screenPart!==part||studio.open||dlg.open||opened)return false
   if(sheet!==current){
    sheet=current
    tiles=null
   }
   return true
  }
  const rect=document.createElement('div')
  rect.id='deskMarquee'
  rect.setAttribute('aria-hidden','true')
  const ctl=new AbortController(),opts={signal:ctl.signal}
  pages.setPointerCapture(id)
  framing=true
  // A stationary pointer produces no move after a layout refresh. Watch
  // only the three owner lists during an actual drag, never icon contents.
  function refresh(){
   if(ctl.signal.aborted||!pointer)return
   if(!connected())return finish(pointer)
   tiles=null
   update(pointer)
  }
  function update(event){
   if(event.pointerId!==id)return
   if(!connected())return finish(event)
   if(changes?.takeRecords().length)tiles=null
   // Keep the origin on the canvas. Only the visible portion of the
   // marquee is painted, while offscreen icons remain in the selection.
   const moved=pages.scrollTop-originalTop
   const dx=event.clientX,dy=event.clientY+moved,left=Math.min(x,dx),top=Math.min(y,dy)
   const right=Math.max(x,dx),bottom=Math.max(y,dy)
   if(!rect.isConnected){
    if(Math.hypot(dx-x,dy-y)<4)return
    document.body.append(rect)
    if(free())scroller=WindowsDesk.edgeScroll()
   }
   if(!tiles){
    changes??=new MutationObserver(refresh)
    changes.disconnect()
    for(const owner of [pages,sheet,sheet.firstElementChild])changes.observe(owner,{childList:true})
    tiles=measure()
    measuredAt=moved
   }
   if(pointer!==event){pointer=event;scroller?.move(dx,event.clientY)}
   const onTop=Math.max(viewport.top,top-moved),onBottom=Math.min(viewport.bottom,bottom-moved)
   Object.assign(rect.style,{left:left+'px',top:onTop+'px',width:(right-left)+'px',height:Math.max(0,onBottom-onTop)+'px'})
   for(const entry of tiles){
    const r=entry.r
    const inside=r.right>left&&r.bottom+measuredAt>top&&r.left<right&&r.top+measuredAt<bottom
    if(inside!==entry.inside)entry.tile.classList.toggle('inMarquee',entry.inside=inside)
   }
  }
  function finish(event){
   if(event.pointerId!=null&&event.pointerId!==id)return
   if(event.type==='keydown'&&event.key!=='Escape')return
   const menu=event.type==='contextmenu',right=menu||event.type==='pointerup'&&event.button===2
   // A captured replacement is cancelled in place. Without a previous
   // selection the desktop menu owns the click at the visible position.
   const cancelRight=right&&hadSelection&&pages.hasPointerCapture(id)
   if(cancelRight&&!menu)cancelledMenu=id
   if(event.type==='keydown'||cancelRight&&menu){
    event.preventDefault()
    event.stopPropagation()
   }
   const apply=event.type==='pointerup'&&event.button===0&&connected()
   if(apply)update(event)
   scroller?.stop()
   changes?.disconnect()
   ctl.abort()
   if(!apply&&(!right||cancelRight)&&free()&&connected())pages.scrollTop=originalTop
   framing=false
   if(pages.hasPointerCapture(id))pages.releasePointerCapture(id)
   const drawn=rect.isConnected
   rect.remove()
   tiles??=[]
   for(const {tile,inside} of tiles)if(inside)tile.classList.remove('inMarquee')
   if(apply&&(drawn||!add)){
    select(tiles.filter(t=>t.inside).map(t=>t.tile),add)
    if(active()&&document.activeElement?.matches('input,textarea'))document.activeElement.blur()
   }
  }
  pages.addEventListener('pointermove',update,opts)
  for(const type of ['pointerup','pointercancel','lostpointercapture'])pages.addEventListener(type,finish,opts)
  if(free())pages.addEventListener('scroll',()=>{if(pointer)update(pointer)},opts)
  else window.addEventListener('wheel',finish,{...opts,capture:true})
  // A secondary click can open a menu without releasing the primary button.
  for(const type of ['blur','resize','keydown','contextmenu'])window.addEventListener(type,finish,{...opts,capture:true})
 })
 // Normal-mode selection stays at the original scale. While it is active,
 // a click changes the selection and must never launch the underlying URL.
 pages.addEventListener('click',e=>{
  if(organizing||!free()||choosing||opened||drag||(!active()&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey))return
  const tile=e.target.closest('.app')
  if(!tile)return
  if(!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!picked.has(tile.item))return clear()
  e.preventDefault()
  e.stopImmediatePropagation()
  if(arrange.visible()||isDragClick(e,tile))return
  if(active()&&(e.ctrlKey||e.metaKey||e.shiftKey))toggle(tile)
  else select([tile])
 },true)
 document.addEventListener('pointerdown',e=>{
  if(!active()||drag||!free()||e.target.closest('#freeArrange,#modal'))return
  const widget=e.target.closest('[data-placement]')
  if(widget&&(picked.has(itemOf(widget))||e.ctrlKey||e.metaKey))return
  if(pages.contains(e.target)){
   if(e.button===2){
    const tile=e.target.closest('.app')
    if(tile&&!picked.has(tile.item))clear()
    return
   }
   // Keep the previous selection until a blank click or marquee commits.
   if(e.button===0&&e.isPrimary&&e.pointerType==='mouse'&&!e.altKey&&e.target.matches('#pages,.sheet,.plane'))return
   if(e.target.closest('.app')||e.shiftKey||e.ctrlKey||e.metaKey||organizing&&e.button===0)return
  }
  if(!organizing)clear()
  else arrange.close()
 },true)
 // Handle modifier clicks before the placement's native controls. A plain
 // click on an unselected search field, link or calendar still belongs to it.
 let suppress,cancelledMenu
 // A cancelled press below the drag threshold can still dispatch a click.
 function interruptPress(e){
  if(!free()||!drag||!pages.contains(drag.tile)||drag.moved)return
  if(e.type==='blur'&&e.target!==window||e.type==='resize'&&planeFitsViewport()||
     e.type==='pointercancel'&&e.pointerId!==drag.id)return
  suppress=drag.tile
 }
 for(const type of ['blur','resize','pointercancel'])window.addEventListener(type,interruptPress,true)
 function interruptRight(e){
  // If the primary button comes up first, its click precedes pointerup.
  const earlyClick=e.type==='click'&&(e.buttons&2)
  if(!earlyClick&&e.button!==2||e.pointerType!=='mouse'||!free())return
  if(e.type==='contextmenu'&&cancelledMenu===e.pointerId){
   cancelledMenu=null
  }else if(drag&&pages.contains(drag.tile)&&drag.id===e.pointerId){
   if(!earlyClick)interruptPress(e)
   cancelDrag()
  }else if(suppress?.hasPointerCapture(e.pointerId)){
   // Mixed icon/widget movement owns capture on the original node.
   suppress.releasePointerCapture(e.pointerId)
  }else return
  if(e.type!=='contextmenu')cancelledMenu=e.pointerId
  if(earlyClick)suppress=null
  e.preventDefault()
  e.stopImmediatePropagation()
 }
 window.addEventListener('pointerdown',e=>{
  suppress=cancelledMenu=null
  if(!free()||drag||opened||choosing||studio.open||dlg.open||framing||!e.isPrimary||
     e.button!==0||e.pointerType!=='mouse'||e.target.closest('.sizeEdge,#suggest,#engineRow'))return
  const tile=e.target.closest('#pages .app,[data-placement]')
  if(!tile)return
  if(!tile.item&&(e.ctrlKey||e.metaKey)){
   if(!widgets().includes(tile))return
   e.preventDefault();e.stopPropagation()
   suppress=tile
   hidePanel()
   document.activeElement?.blur()
   toggle(tile)
   return
  }
  if(e.ctrlKey||e.metaKey||e.shiftKey||!hasWidgets()||!picked.has(itemOf(tile)))return
  if(arrange.startMove(e,tile))suppress=tile
 },true)
 window.addEventListener('click',e=>{
  const tile=suppress
  suppress=null
  if(!tile||!e.detail||!tile.contains(e.target))return
  e.preventDefault()
  e.stopImmediatePropagation()
 },true)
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
 function removePicked(){
  if(!active()||dlg.open)return
  const items=[...picked.keys()],version=saved
  const contents=items.some(x=>x.items?.length)
  function apply(){
   const memberOf=batchMembership(items.length)
   if(saved!==version||items.length!==picked.size||items.some(x=>!memberOf(picked.get(x),x)))
    return reportSaveError('桌面已变化，请重新选择')
   // Work by identity, never by URL. Other shortcuts may point at the
   // same site, including hidden ones or ones in a different library.
   if(commit('已移除 '+items.length+' 项',sources=>{
    for(const page of sources)page.items=page.items.filter(x=>!picked.has(x))
   }))dlg.close()
  }
  if(items.length===1&&!contents)return apply()
  pop('移除所选 '+items.length+' 项？','<p>'+(contents?'所选文件夹及其中的内容会一起移除。<br>':'')+
   '使用同一来源的桌面也会移除这些网站，浏览器书签不受影响。</p>'+
   '<div class="line"><button class="btn" id="cancelBatchRemove">取消</button><button class="btn warn" id="confirmBatchRemove">移除</button></div>')
  $('#cancelBatchRemove').onclick=()=>dlg.close()
  $('#confirmBatchRemove').onclick=apply
  $('#cancelBatchRemove').focus()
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
   for(const key of ['slot','anchor','pos','posHeight','desktopCell','desktopCols'])if(first[key]!=null)folder[key]=first[key]
   for(const src of sources)src.items=src.items.filter(x=>x===first||!picked.has(x))
   page.items[page.items.indexOf(first)]=folder
   items.forEach((item,i)=>{delete item.anchor;clearFreePoint(item);item.slot=i})
   state.page=state.pages.indexOf(page)
   const grid=desktopGrid(undefined,page)
   if(state.snapGrid&&grid.capacity)parts.set(page,DeskGrid.partOf(grid,folder.slot))
  })
 }

 const selected=item=>picked.size>1&&picked.has(item)&&!hasWidgets()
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
 // Reserve actual cells in one pass. Hidden sites and projected legacy
 // positions must not turn a large paste into a pairwise collision scan.
 function placeFree(page,items,m,coords,source){
  const occupied=new Set()
  for(const item of page.items){
   if(!Core.tileHidden(item,'tablet'))occupied.add(m.key(point(item,m)))
  }
  let origin=coords&&!page.autoArrange?FreeArrange.snap(m,point({pos:coords},m)):null
  // desktopCell belongs to the original window. Move the painted selection
  // as a unit, including automatic slots mixed in with hand-placed icons.
  // Pure ratio-only backups keep their original coordinates on a plain move.
  const from=source&&pages.children[state.pages.indexOf(source)]?.firstElementChild
  if(!page.autoArrange&&from&&from.model===source&&source!==page&&
     (items.some(item=>item.desktopCell)||items.length>1&&(origin||items.some(item=>!item.pos)))){
   const points=items.map(item=>from.metrics.placed?.get(item))
   if(points.every(Boolean)){
    const first=points[0],box=FreeArrange.bounds(m,points)
    function placeAt(p){
     const dx=p.x-first.x,dy=p.y-first.y
     if(box.left+dx<0||box.top+dy<m.top||box.right+dx>m.width+.01||box.bottom+dy>m.height+.01)return false
     const edits=new Map()
     for(const [i,at] of points.entries()){
      const q={x:at.x+dx,y:at.y+dy}
      if(occupied.has(m.key(q))||m.blocked(q))return false
      edits.set(items[i],freeCoords(m,q))
     }
     const plane=pages.children[state.pages.indexOf(page)]?.firstElementChild
     if(plane?.model===page)stableFreeEdits(plane,m,edits)
     for(const [item,pos] of edits)setFreePoint(item,pos,m)
     for(const item of items){
      delete item.anchor
      delete item.slot
      page.items.push(item)
     }
     return true
    }
    if(origin){
     // A context-menu paste or drag has an explicit lead cell.
     if(placeAt(origin))return
    }else{
     const x=first.x+Math.min(0,m.width-box.right)
     const y=first.y+Math.min(0,Math.floor((m.height-box.bottom+.01)/m.pitch))*m.pitch
     // Try nearby translations before splitting up a group. Bound the
     // search independently of the number of rows in a large import.
     for(let d=0;d<=3;d++)for(let dx=-d;dx<=d;dx++){
      const dy=d-Math.abs(dx)
      if(placeAt({x:x+dx*m.stepX,y:y+dy*m.pitch})||
         dy&&placeAt({x:x+dx*m.stepX,y:y-dy*m.pitch}))return
     }
     origin=FreeArrange.snap(m,first)
    }
   }
  }
  const distance=p=>(p.x-origin.x)**2+(p.y-origin.y)**2
  const nearby=origin?m.spots.map((p,slot)=>({p,slot})).sort((a,b)=>distance(a.p)-distance(b.p)):[]
  let near=0,slot=0
  for(const item of items){
   delete item.anchor
   let p
   if(!origin&&!page.autoArrange&&item.pos){
    const old=FreeArrange.snap(m,point(item,m),true)
    if(old.y+m.h<=m.height+.01&&!m.blocked(old)&&!occupied.has(m.key(old)))p=old
   }
   if(p){
    delete item.slot
    if(item.desktopCell)setFreePoint(item,freeCoords(m,p),m)
   }else if(origin&&item===items[0]&&!occupied.has(m.key(origin))&&!m.blocked(origin)){
    p=origin
    delete item.slot
    setFreePoint(item,freeCoords(m,p),m)
   }else{
    clearFreePoint(item)
    while(near<nearby.length&&occupied.has(m.key(nearby[near].p)))near++
    if(near<nearby.length)item.slot=nearby[near++].slot
    else{
     while(occupied.has(m.key(m.spot(slot))))slot++
     item.slot=slot++
    }
    p=m.spot(item.slot)
   }
   occupied.add(m.key(p))
   page.items.push(item)
  }
 }
 function moveTo({page,items,part,m,cells,coords,draft}){
  const moving=new Set(items),source=picked.get(items[0])
  return commit('已移动 '+items.length+' 项',sources=>{
   for(const src of sources)src.items=src.items.filter(x=>!moving.has(x))
   if(!page){
    page={uid:Core.uid(),items:[]}
    state.page=state.pages.push(page)-1
    delete state.barOnly
    if(!state.snapGrid){
     const sheets=[...pages.querySelectorAll('.sheet:not(.addSheet)')]
     const regular=sheets.find(sheet=>sheet.page!==homeIndex())||sheets[0]
     placeFree(page,items,freeCanvas(regular.firstElementChild,page,true),null,source)
    }else{
     items.forEach((item,i)=>{delete item.anchor;clearFreePoint(item);item.slot=i})
     page.items=items
    }
    return
   }
   if(draft)state.pages.push(page)
   else if(!sources.has(page))freezeVisibleCells(page)
   state.page=state.pages.indexOf(page)
   parts.set(page,part)
   if(!state.snapGrid)return placeFree(page,items,m,coords,source)
   if(!m.size){
    for(const item of items)insert(page,item)
    return
   }
   for(const item of items){
    clearFreePoint(item)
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
  if(d.drop.selection){
   const {positions}=d.drop
   if(!positions)return reject('没有足够的空位，已保留原位置')
   cancelDrag(false)
   arrange.commit(d.el,positions,'已移动所选图标')
   syncAddSheets()
   return
  }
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
 // A pending marquee can restore the old selection. Don't expose it to
 // desktop commands such as Enter and Delete until the gesture finishes.
 const selection=()=>framing&&free()||hasWidgets()?[]:[...picked.keys()]
 return {toggle,clear,sync,active,selected,stack,drop,placeFree,arrange,hasWidgets,removePicked,selection}
})()

// Desktop copies are local snapshots, never system clipboard contents.
// Each paste receives fresh identities, even for a nested folder tree.
const DeskClipboard=(()=>{
 Object.assign(icons,{
  copy:'M9 9h12v12H9ZM5 15H3V3h12v2',
  paste:'M9 5H5v16h14V5h-4M9 3h6v4H9ZM9 12h6M9 16h4'
 })
 let content,owner,button,cut
 const has=()=>!!content&&owner===state&&(!cut||windowsDesktop())
 const editing=()=>(organizing||windowsDesktop())&&currentStyleId()==='tablet'&&!drag&&(!opened||windowsDesktop())&&!dlg.open&&!studio.open&&
  !choosing&&!pageSwipe.active()&&!PhoneEdit.sorting()&&pages.children[sheetIndex]?.page!=null
 function cancelCut(){
  if(!cut)return false
  if(document.activeElement?.closest('#pages .desktopCut .launch'))document.activeElement.blur()
  for(const tile of pages.querySelectorAll('.desktopCut'))tile.classList.remove('desktopCut')
  if($('#msg').textContent===cut.note)$('#msg').hidden=true
  content=owner=cut=null
  return true
 }
 function sync(){
  if(cut){
   const memberOf=batchMembership(cut.items.length)
   if(!windowsDesktop()||owner!==state||!state.pages.includes(cut.page)||cut.items.some(item=>!memberOf(cut.page,item)))return cancelCut()
   const marked=new Set(cut.items)
   for(const tile of pages.querySelectorAll('.app'))tile.classList.toggle('desktopCut',marked.has(tile.item))
  }
  if(!content||owner===state)return
  content=owner=null
  button?.remove()
 }
 function cutItems(items){
  const memberOf=batchMembership(items.length)
  if(!windowsDesktop()||!items.length||!editing()||items.some(item=>!memberOf(current(),item)))return
  cancelCut()
  cut={page:current(),items,note:'已剪切 '+items.length+' 项，按 Esc 取消'}
  owner=state
  content={items}
  DeskBatch.clear()
  sync()
  msg(cut.note)
 }
 function copy(data){
  if(!editing())return
  cancelCut()
  content=structuredClone(data)
  owner=state
  DeskBatch.clear()
  if(windowsDesktop()){msg('已复制 '+(data.items?.length||1)+' 项');return}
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
 function paste(x,y,folder){
  sync()
  if(!has()||!editing())return
  folder=folder||opened
  if(folder&&content.widget)return
  if(content.widget)return DesktopWidgets.add(structuredClone(content.widget),x,y)
  if(!cut&&count(state.pages)+count(content.items)>10000)return msg('已达到桌面项目数量上限')
  const sheet=pages.children[sheetIndex],page=current()
  const target=folder||page
  if(folder&&deskPathTo(folder)[0]!==page)return
  const relocate=cut&&target===cut.page
  if(content.items.some(item=>!canPlaceIn(target,item)))return msg('不能移入自身或子文件夹，请检查文件夹层级')
  if(cut&&!relocate&&!state.allowRepeats){
   const seen=new Set(target.items.map(item=>item.url))
   for(const item of content.items)if(item.url){
    if(seen.has(item.url))return msg('此位置已有该网址')
    seen.add(item.url)
   }
  }
  mountSheet(sheet)
  const plane=sheet.firstElementChild,m=plane.metrics
  if(plane.model!==page||!m)return
  const source=cut?.page
  const items=cut?cut.items:structuredClone(content.items)
  if(!source)for(const item of items){
   duplicate(item)
   delete item.anchor
   clearFreePoint(item)
   delete item.slot
  }
  const r=plane.getBoundingClientRect(),scale=PhoneEdit.scale()
  let origin=Number.isFinite(x)&&Number.isFinite(y)?{
   x:Math.max(0,Math.min(m.width-m.w,(x-r.left)/scale-m.w/2)),
   y:Math.max(0,Math.min(m.height-m.h,(y-r.top)/scale-m.h/2))
  }:null
  if(origin&&m.stepX)origin=FreeArrange.snap(m,origin)
  if(relocate){
   if(!origin)return msg('已在当前桌面。右键点击目标空位后选择「粘贴」。')
   const points=new Map(items.map(item=>[item,m.placed.get(item)]))
   if([...points.values()].some(p=>!p))return msg('桌面已变化，请重新剪切')
   const first=points.get(items[0])
   const dest=FreeArrange.move(m,points,origin.x-first.x,origin.y-first.y)
   if(!dest||m.key(dest.get(items[0]))!==m.key(origin))return msg('此处空间不足，换个空位粘贴')
   if(m.key(first)===m.key(origin))return cancelCut()
   return LayoutHistory.commit('已移动 '+items.length+' 项',()=>{
    const edits=new Map([...dest].map(([item,p])=>[item,freeCoords(m,p)]))
    if(page.autoArrange)pinFreePositions(page,m,m.placed)
    else stableFreeEdits(plane,m,edits)
    for(const [item,pos] of edits)setFreePoint(item,pos,m)
    cancelCut()
   })
  }
  // Plan the whole paste before taking a history checkpoint. A full
  // screen spills to its next continuation without displacing neighbours.
  if(m.size){
   const cells=reserveCells(m,items,origin,true)
   if(!cells)return msg('此页空间不足，请换一页粘贴')
   for(const item of items)pinToCell(item,m,cells.get(item))
  }
  return LayoutHistory.commit((source?'已移动 ':'已粘贴 ')+items.length+' 项',()=>{
   if(source){
    const moving=new Set(items)
    source.items=source.items.filter(item=>!moving.has(item))
    cancelCut()
   }
   if(folder){
    for(const item of items)insert(folder,item)
   }else if(m.size){
    freezeVisibleCells(page,m)
    page.items.push(...items)
    parts.set(page,DeskGrid.partOf(m,items[0].slot))
   }else if(!state.snapGrid){
    DeskBatch.placeFree(page,items,m,origin?freeCoords(m,origin):null,source)
   }else for(const item of items)insert(page,item)
  })
 }
 document.addEventListener('keydown',e=>{
  if(!(e.ctrlKey||e.metaKey)||e.altKey||e.shiftKey||e.defaultPrevented||e.isComposing||
   !['KeyC','KeyV','KeyX'].includes(e.code)||!editing()||e.target.closest('input,textarea,select,[contenteditable]')||
   e.code==='KeyX'&&!windowsDesktop()||window.TablayOmni?.active?.())return
  if(opened&&(e.code!=='KeyV'||!canPasteInto(opened)))return
  if(e.code==='KeyV'){
   if(!has())return
   e.preventDefault()
   if(!e.repeat)paste()
   return
  }
  if(DeskBatch.hasWidgets())return
  const items=DeskBatch.selection()
  const tile=e.target.closest('#pages .app')
  const widget=DesktopWidgets.selected()
  if(!items.length&&!tile&&!widget)return
  if(e.code==='KeyX'){
   if(items.length||tile){e.preventDefault();if(!e.repeat)cutItems(items.length?items:[tile.item])}
   return
  }
  e.preventDefault()
  if(items.length)copyItems(items)
  else if(widget)copy({widget})
  else copyItems([tile.item])
 })
 const canPasteInto=folder=>has()&&!content.widget&&!content.items.some(item=>!canPlaceIn(folder,item))
 return {actions,has,paste,canPasteInto,pasteInto:folder=>paste(null,null,folder),copyItems,cutItems,cancelCut,sync}
})()
