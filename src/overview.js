// One card per saved desktop. Overflow sheets and the editor's two add
// buttons are viewport projections, never separate records to reorder.
const DeskOverview=(()=>{
 // The pager cancels its swipe on the second contact. Observe only two
 // fresh touches on the current sheet, leaving tile and widget gestures alone.
 let first,second,distance
 function reset(){first=second=null}
 function available(){
  return organizing&&currentStyleId()==='tablet'&&!drag&&!opened&&!dlg.open&&!studio.open&&
   !DeskBatch.active()&&!PhoneEdit.sorting()&&$('#deskMenu').hidden
 }
 document.addEventListener('pointerdown',e=>{
  if(e.pointerType!=='touch')return
  if(e.isPrimary)reset()
  const sheet=e.target.closest('#pages .editingCurrent')
  if(!available()||sheet?.page==null||!(e.target===sheet||e.target.matches('.plane'))||second)return reset()
  const contact={id:e.pointerId,x:e.clientX,y:e.clientY,sheet}
  if(e.isPrimary)first=contact
  else if(first?.sheet===sheet){
   second=contact
   distance=Math.hypot(first.x-second.x,first.y-second.y)
   if(distance<72)return reset()
   first.start={x:first.x,y:first.y}
   second.start={x:second.x,y:second.y}
  }
 },true)
 document.addEventListener('pointermove',e=>{
  if(!first)return
  const finger=e.pointerId===first.id?first:e.pointerId===second?.id?second:null
  if(!finger)return
  if(!second){
   if(Math.hypot(first.x-e.clientX,first.y-e.clientY)>12)reset()
   return
  }
  finger.x=e.clientX;finger.y=e.clientY
  const contraction=distance-Math.hypot(first.x-second.x,first.y-second.y)
  if(contraction<Math.max(32,distance*.24))return
  // A parallel pan can deliver the leading pointer's move first.
  const drift=Math.hypot(first.x+second.x-first.start.x-second.start.x,first.y+second.y-first.start.y-second.start.y)
  if(drift>contraction*.85)return
  const sheet=first.sheet
  reset()
  if(available()&&sheet.isConnected&&sheet.classList.contains('editingCurrent'))open()
 },true)
 for(const type of ['pointerup','pointercancel'])document.addEventListener(type,e=>{
  if(e.pointerType==='touch')reset()
 },true)
 window.addEventListener('blur',reset)
 window.addEventListener('resize',reset)

 function preview(page,thumb,sheet,regions){
  // Even deferred grid sheets have metrics. Use the exact part the jump
  // opens, including free-canvas collision adjustments and sparse cells.
  const m=sheet?.firstElementChild?.metrics
  const visible=m?.items||page.items.filter(x=>!Core.tileHidden(x,'tablet'))
  const widgets=regions.filter(r=>r.id&&(!r.target||widgetScreen(r.uid)===sheet))
  if(!m||!visible.length&&!widgets.length){
   thumb.textContent=page.items.length&&!page.items.some(x=>!Core.tileHidden(x,'tablet'))?'图标已隐藏':'空白桌面'
   return
  }
  const cells=document.createElement('span')
  cells.className='overviewIcons'
  cells.setAttribute('aria-hidden','true')
  const width=Math.max(innerWidth,m.width)
  let height=m.height
  if(m.spots)for(const p of m.placed.values())height=Math.max(height,p.y+m.h)
  cells.style.setProperty('--size','min(21px,'+80*m.w/width+'cqw,'+86*m.h/height+'cqh)')
  for(const item of visible){
   const {x,y}=point(item,m)
   const cell=document.createElement('i')
   cell.style.left=(50+100*(x+(m.w-m.width)/2)/width)+'%'
   cell.style.top=(100*(y+m.h/2)/height)+'%'
   if(item.items)cell.innerHTML=icon('folder')
   else if(byId[item.id]?.icon)cell.innerHTML=img(byId[item.id])
   else cell.textContent=Array.from(item.name||'?')[0]
   cells.append(cell)
  }
  thumb.append(cells)
  if(!widgets.length)return
  const layer=document.createElement('span')
  layer.className='overviewWidgets'
  layer.setAttribute('aria-hidden','true')
  for(const r of widgets){
   const el=document.createElement('b')
   el.className='preview-'+r.id
   el.style.left=100*r.left/innerWidth+'%'
   el.style.top=100*r.top/height+'%'
   el.style.width=100*(r.right-r.left)/innerWidth+'%'
   el.style.height=100*(r.bottom-r.top)/height+'%'
   if(r.id==='clock')el.textContent=$('#clock time').textContent||$('#date').textContent
   if(r.id==='music')el.innerHTML=icon('music')
   if(r.id==='brand'){
    const logo=new Image()
    logo.alt=''
    logo.src=Brand.source(r.mode)
    el.append(logo)
   }
   layer.append(el)
  }
  thumb.append(layer)
 }
 function open(){
  if(!organizing||currentStyleId()!=='tablet'||drag||opened||dlg.open)return
  const owner=state
  let version=saved,activeDrag
  pop('桌面总览','<div id="overviewGrid"></div>')
  const grid=$('#overviewGrid')
  function valid(){
   if(!dlg.open||!grid.isConnected||!organizing||currentStyleId()!=='tablet')return false
   try{
    if(owner===state&&version===saved&&localStorage.getItem(storeKey)===version)return true
   }catch{return reportSaveError('读取配置失败，请检查存储权限后重试。')}
   reportSaveError('桌面已在其他页面更新，请关闭后重试。')
   return false
  }
  function change(label,apply,focus){
   if(!valid()||!LayoutHistory.commit(label,apply))return
   version=saved
   if(focus)render(focus)
   else dlg.close()
  }
  function reorder(from,to){
   if(!valid()||!reorderDesktop(from,to,'已调整桌面顺序'))return
   version=saved
   render([to,'.overviewOrder'])
  }
  function start(e,card,index){
   if(!e.isPrimary||e.button!==0||activeDrag)return
   const handle=e.currentTarget
   handle.setPointerCapture(e.pointerId)
   const first=box.scrollTop,rect=box.getBoundingClientRect()
   let target,frame,x=e.clientX,y=e.clientY,moving=false
   function update(){
    const delta=y<rect.top+28?-9:y>rect.bottom-28?9:0
    const before=box.scrollTop
    if(delta)box.scrollTop+=delta
    const hit=document.elementFromPoint(x,y)?.closest('.overviewCard')
    const next=hit&&hit!==card&&grid.contains(hit)?hit:null
    if(target!==next){
     target?.classList.remove('dropBefore','dropAfter')
     target=next
     if(target)target.classList.add(Number(target.dataset.index)<index?'dropBefore':'dropAfter')
    }
    card.style.translate=(x-e.clientX)+'px '+(y-e.clientY+box.scrollTop-first)+'px'
    if(before!==box.scrollTop)frame=requestAnimationFrame(update)
   }
   function move(event){
    if(event.pointerId!==e.pointerId)return
    x=event.clientX;y=event.clientY
    if(!moving&&Math.hypot(x-e.clientX,y-e.clientY)<5)return
    moving=true
    card.classList.add('moving')
    cancelAnimationFrame(frame)
    frame=requestAnimationFrame(update)
   }
   function finish(event){
    if(event&&event.pointerId!==e.pointerId)return
    if(moving&&event?.type==='pointerup'){
     x=event.clientX;y=event.clientY
     cancelAnimationFrame(frame)
     update()
    }
    const to=target&&Number(target.dataset.index)
    cancelAnimationFrame(frame)
    target?.classList.remove('dropBefore','dropAfter')
    card.style.translate=''
    card.classList.remove('moving')
    handle.onpointermove=handle.onpointerup=handle.onlostpointercapture=handle.onpointercancel=null
    if(handle.hasPointerCapture(e.pointerId))handle.releasePointerCapture(e.pointerId)
    activeDrag=null
    if(event?.type==='pointerup'&&to!=null)reorder(index,to)
   }
   activeDrag=finish
   handle.onpointermove=move
   handle.onpointerup=handle.onlostpointercapture=handle.onpointercancel=finish
  }
  function render(focus){
   const list=Array.from(pages.children),regions=Minimal.desktopWidgets()
   const sheets=state.pages.map(()=>[])
   for(const [index,sheet] of list.entries())sheets[sheet.page]?.push(index)
   const home=homeIndex()
   grid.replaceChildren()
   for(const [i,page] of state.pages.entries()){
    const name=pageName(page),group=sheets[i]
    const card=document.createElement('div')
    card.className='overviewCard'
    card.dataset.index=i
    function button(cls,title,html=''){
     const b=document.createElement('button')
     b.className=cls
     b.setAttribute('aria-label',title)
     b.title=title
     b.innerHTML=html
     card.append(b)
     return b
    }
    const jump=button('overviewJump','打开'+name)
    jump.setAttribute('aria-current',String(i===state.page))
    preview(page,jump,list[destination()],regions)
    if(group.length>1){
     const badge=document.createElement('span')
     badge.className='overviewCount'
     badge.textContent=group.length+' 屏'
     jump.append(badge)
    }
    function destination(){
     const part=parts.get(page)??(i===home?state.home?.part:0)??0
     return group.findLast(n=>list[n].screenPart<=part)??group[0]??-1
    }
    jump.onclick=()=>{
     if(!valid())return
     const dest=destination()
     if(dest<0)return
     dlg.close()
     goPage(dest,false)
    }
    const order=button('overviewOrder','拖动或用方向键移动'+name,icon('grip')+'<span>'+esc(name)+'</span>')
    order.disabled=state.pages.length===1
    order.onpointerdown=e=>start(e,card,i)
    order.onkeydown=e=>{
     const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-1,ArrowDown:1}[e.key]
     if(!delta||activeDrag)return
     e.preventDefault()
     reorder(i,i+delta)
    }
    const pin=button('overviewHome',i===home?name+'已是主屏':name+'设为主屏',icon('home'))
    pin.setAttribute('aria-pressed',String(i===home))
    pin.onclick=()=>{
     if(i===home)return
     change('已设为主屏',()=>{
      state.home={uid:page.uid,part:pages.children[destination()]?.screenPart||0}
     },[i,'.overviewHome'])
    }
    if(!page.items.length&&!DesktopWidgets.count(page)&&!page.toolbar&&state.pages.length>1){
     button('overviewDelete','删除空白桌面 · '+name,icon('trash')).onclick=()=>{
      if(page.items.length||DesktopWidgets.count(page)||page.toolbar||state.pages.length<=1)return
      const next=Math.min(i,state.pages.length-2)
      change('已删除空白桌面',()=>{
       const currentPage=current()
       state.pages.splice(i,1)
       state.page=currentPage===page?next:state.pages.indexOf(currentPage)
       if(home===i){delete state.home;parts.set(state.pages[0],0)}
      },[next,'.overviewJump'])
     }
    }
    grid.append(card)
   }
   if(state.pages.length<250){
    const add=document.createElement('button')
    add.id='overviewAdd'
    add.setAttribute('aria-label','新建桌面')
    add.title='新建桌面'
    add.innerHTML=icon('plus')
    add.onclick=()=>change('已新建桌面',()=>{
     state.page=state.pages.push({uid:Core.uid(),items:[]})-1
     delete state.barOnly
    })
    grid.append(add)
   }
   const [index,key]=focus||[state.page,'.overviewJump']
   const selected=grid.children[index]?.querySelector(key)
   selected?.focus({preventScroll:true})
   selected?.scrollIntoView({block:'nearest'})
  }
  dlg.addEventListener('close',()=>{
   activeDrag?.()
   grid.remove()
  },{once:true})
  render()
 }
 return {open}
})()
