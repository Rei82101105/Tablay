// Selection references live page members only. It never owns browser bookmarks
// or persists transient state in the desktop tree.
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
    [['移动','movePage'],['建文件夹','addFolder'],['隐藏','conceal']].map(([name,symbol])=>
     '<button title="'+name+'" aria-label="'+name+'">'+icon(symbol)+'<span>'+name+'</span></button>').join('')
   const [cancel,move,folder,hide]=bar.children
   cancel.onclick=clear
   move.onclick=chooseScreen
   folder.onclick=group
   hide.onclick=conceal
   document.body.append(bar)
  }
  bar.hidden=false
  bar.querySelector('span').textContent=picked.size
  bar.children[2].disabled=picked.size<2
  document.body.classList.add('batchPicking')
 }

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

 function plan(sheet){
  const plane=sheet.firstElementChild,page=plane.model,m=plane.metrics
  const here=new Set(m.size?m.items:page.items)
  const items=[...picked.keys()].filter(x=>!here.has(x))
  if(!items.length)return {reason:'已在此屏'}
  if(m.size&&m.capacity-here.size<items.length)return {reason:'空位不足'}
  // A continuation shares its page's URL set. Moving between its screens
  // creates no new copies. Hidden members still count as existing URLs.
  if(repeated(items.filter(x=>picked.get(x)!==page),page.items))return {reason:'网址重复'}
  return {page,items,part:sheet.screenPart,m}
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
 function placeFree(page,items,m){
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
 function moveTo({page,items,part,m}){
  const moving=new Set(items)
  commit('已移动 '+items.length+' 项',sources=>{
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
   if(!sources.has(page))freezeVisibleCells(page)
   state.page=state.pages.indexOf(page)
   parts.set(page,part)
   if(!state.snapGrid)return placeFree(page,items,m)
   if(!m.size){
    for(const item of items)insert(page,item)
    return
   }
   const used=new Set(page.items.filter(x=>!Core.tileHidden(x,'tablet')).map(x=>x.slot))
   let slot=DeskGrid.slotStart(m,part)
   for(const item of items){
    while(used.has(slot))slot++
    delete item.pos
    pinToCell(item,m,DeskGrid.cellAt(m,slot++))
    page.items.push(item)
   }
  })
 }
 return {toggle,clear,sync,active}
})()
