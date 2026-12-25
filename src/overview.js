// One card per saved desktop. Overflow sheets and the editor's two add
// buttons are viewport projections, never separate records to reorder.
const DeskOverview=(()=>{
 function preview(page,thumb){
  const visible=page.items.filter(x=>!Core.tileHidden(x,'tablet'))
  if(!visible.length){
   thumb.textContent=page.items.length?'图标已隐藏':'空白桌面'
   return
  }
  // Do not probe the network or mount off-screen sheets for a thumbnail.
  const cells=document.createElement('span')
  cells.className='overviewIcons'
  cells.setAttribute('aria-hidden','true')
  const ordered=DeskGrid.ordered(visible)
  for(const item of ordered.slice(0,12)){
   const cell=document.createElement('i')
   const src=byId[item.id]?.icon
   if(item.items)cell.innerHTML=icon('folder')
   else if(src)cell.innerHTML=img(byId[item.id])
   else cell.textContent=Array.from(item.name||'?')[0]
   cells.append(cell)
  }
  if(ordered.length>12)cells.lastChild.textContent='+'+(ordered.length-11)
  thumb.append(cells)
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
   if(to===from||!state.pages[to])return
   change('已调整桌面顺序',()=>{
    const currentPage=current()
    // The implicit home is the first page. Pin its identity before sorting.
    if(!state.home)state.home={uid:state.pages[0].uid,part:0}
    const [page]=state.pages.splice(from,1)
    state.pages.splice(to,0,page)
    state.page=state.pages.indexOf(currentPage)
   },[to,'.overviewOrder'])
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
   const list=Array.from(pages.children)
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
    preview(page,jump)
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
    if(!page.items.length&&!page.toolbar&&state.pages.length>1){
     button('overviewDelete','删除空白桌面 · '+name,icon('trash')).onclick=()=>{
      if(page.items.length||page.toolbar||state.pages.length<=1)return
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
