// A temporary selection is owned by the phone desktop. No selection or
// preview state goes into the website library, other desktops or backups.
function createFreeTools({picked,clear,select,free,framing,commands,widgets,itemOf,hasWidgets}){
 let panel,preview,moving,lastGap=0
 const plane=()=>pages.children[sheetIndex]?.firstElementChild
 const visible=()=>!!preview
 const labels={near:'就近对齐',grid:'按行列排列',row:'横向排列',column:'纵向排列'}
 const keys={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}
 const selectedNodes=el=>[...el.querySelectorAll('.batchSelected'),...widgets().filter(w=>picked.has(itemOf(w)))]
 function metrics(el){
  const m=el.metrics
  if(!hasWidgets())return m
  const placed=new Map(m.placed)
  for(const [item,p] of m.widgets)if(picked.has(item))placed.set(item,p)
  return {...m,placed}
 }
 const maps=m=>new Map([...picked.keys()].map(item=>[item,m.placed.get(item)]))
 const available=()=>!moving&&free()&&!framing()&&!opened&&!drag&&!choosing&&!dlg.open&&!studio.open&&!pageSwipe.active()&&
  !window.TablayOmni?.active?.()&&plane()?.model===current()&&!!plane().metrics?.spots
 function here(el){
  return el===plane()&&el.model===current()&&picked.size&&
   [...picked.keys()].every(item=>el.metrics.placed.has(item)||el.metrics.widgets.has(item))
 }
 function selectAll(){
  if(available()&&state.desktopIconsVisible!==false)select(plane().querySelectorAll('.app'))
 }
 function close(restore=false){
  if(!preview)return
  const {initial,origin,control,timer}=preview
  clearTimeout(timer)
  control.abort()
  for(const [tile,translate] of initial)tile.style.translate=translate
  preview=null
  UIMotion.dismiss(panel)
  document.body.classList.remove('arranging')
  if(restore&&origin?.isConnected)origin.focus({preventScroll:true})
 }
 // Preserve the grid's ordering and anchors. Only recheck automatic icons
 // displaced from their home slots when freeing space could make them jump.
 function commit(el,positions,message){
  if(!el?.isConnected||!here(el)||positions.size!==picked.size||
     [...picked.keys()].some(item=>!positions.has(item)))return false
  const m=metrics(el),tiles=[...el.querySelectorAll('.app')]
  const changed=(a,b)=>Math.abs(a.x-b.x)>.01||Math.abs(a.y-b.y)>.01
  if(![...positions].some(([item,p])=>changed(p,m.placed.get(item)))){
   close(true)
   return false
  }
  if(hasWidgets()||el.model.autoArrange||FreeArrange.bounds(m,positions).bottom>m.height+.01){
   // Placements use viewport centre percentages. Icons use ratios of the
   // usable width and height of their plane. Keep both in one history step.
   const icons=new Map(el.metrics.placed)
   for(const [item,p] of positions)if(!p.widget)icons.set(item,p)
   const pinAll=el.model.autoArrange||FreeArrange.bounds(m,icons).bottom>m.height+.01
   const ids=new Set([...positions.keys()].map(item=>item.uid))
   close()
   const ok=LayoutHistory.commit(message,()=>{
    for(const [item,p] of positions){
     if(p.widget){
      item.x=100*(m.left+p.x+p.w/2)/innerWidth
      item.y=100*(m.offsetY+p.y+p.h/2)/innerHeight
     }else if(!pinAll)setFreePoint(item,freeCoords(m,p),m)
    }
    if(pinAll&&[...positions.values()].some(p=>!p.widget))pinFreePositions(el.model,m,icons)
   })
   if(ok)select([...plane().querySelectorAll('.app'),...widgets()].filter(tile=>ids.has(itemOf(tile).uid)))
   return ok
  }
  const edits=stableFreeEdits(el,m,new Map([...positions].map(([item,p])=>[item,freeCoords(m,p)])))
  close()
  const ok=LayoutHistory.commit(message,()=>{
   for(const [item,pos] of edits)setFreePoint(item,pos,m)
  },()=>{
   // Keep loaded icons and the scroll position. Only coordinates changed.
   for(const tile of tiles){
    const pos=positions.get(tile.item)
    if(!pos)continue
    m.placed.set(tile.item,pos)
    place(tile,pos)
   }
   if(m.atCell){
    m.atCell.clear()
    for(const [item,p] of m.placed)m.atCell.set(m.key(p),item)
   }
  })
  if(ok)select(tiles.filter(tile=>positions.has(tile.item)))
  return ok
 }
 // Widgets live outside the shortcut plane. Translate the original nodes
 // together without routing them through website-only folder/drop actions.
 function startMove(e,tile){
  const el=plane()
  if(!available()||!here(el))return false
  const m=metrics(el),points=maps(m),nodes=selectedNodes(el)
  if(points.size!==nodes.length)return false
  e.preventDefault()
  e.stopPropagation()
  hidePanel()
  document.activeElement?.blur()
  const control=new AbortController(),opts={signal:control.signal,capture:true}
  const id=e.pointerId,version=saved,scale=phoneScale(),start=el.metrics
  // syncPageWidgets already translates fixed widgets by the sheet's
  // pixel offset. Icons scroll with the plane. Add the drag only once.
  const initial=nodes.map(node=>{
   const translate=node.style.translate
   const [x=0,y=0]=translate?translate.split(' ').map(parseFloat):[]
   return {node,translate,x,y}
  })
  let next,started=false
  moving=control
  tile.setPointerCapture(id)
  const current=()=>moving===control&&version===saved&&el.isConnected&&el===plane()&&
   el.metrics===start&&picked.size===points.size&&[...points.keys()].every(item=>picked.has(item))
  function move(event){
   if(event.pointerId!==id)return
   if(!current())return finish(event)
   const dx=(event.clientX-e.clientX)/scale,dy=(event.clientY-e.clientY)/scale
   if(!started&&Math.hypot(dx,dy)<4)return
   started=true
   next=FreeArrange.move(m,points,dx,dy)
   document.body.classList.add('freeMoving')
   document.body.classList.toggle('freeBlocked',!next)
   for(const {node,x,y} of initial){
    const item=itemOf(node),p=points.get(item),to=next?.get(item)
    node.style.translate=(x+(to?to.x-p.x:dx))+'px '+(y+(to?to.y-p.y:dy))+'px'
   }
  }
  function finish(event){
   if(event.pointerId!=null&&event.pointerId!==id)return
   if(event.type==='keydown'){
    if(event.key!=='Escape')return
    event.preventDefault();event.stopImmediatePropagation()
   }
   const apply=event.type==='pointerup'&&current()
   if(apply)move(event)
   control.abort()
   moving=null
   if(tile.hasPointerCapture(id))tile.releasePointerCapture(id)
   document.body.classList.remove('freeMoving','freeBlocked')
   for(const {node,translate} of initial)node.style.translate=translate
   if(apply&&started&&next)commit(el,next,'已移动 '+next.size+' 项')
  }
  window.addEventListener('pointermove',move,opts)
  for(const name of ['pointercancel','pointerup','lostpointercapture','blur','resize','wheel','keydown'])
   window.addEventListener(name,finish,opts)
  return true
 }
 function previewMove(d,el,pos){
  if(d.touch||!free()||el!==d.el||!here(el))return false
  const m=el.metrics
  if(!d.preview?.classList.contains('batchFootprint')){
   d.preview?.remove()
   const layer=d.preview=document.createElement('div')
   layer.className='batchFootprint'
   layer.setAttribute('aria-hidden','true')
   d.origins=maps(m)
   for(const p of d.origins.values()){
    const hint=document.createElement('i')
    hint.className='gridPreview'
    hint.style.width=(p.w??m.w)+'px';hint.style.height=(p.h??m.h)+'px'
    if(p.w)hint.classList.add('largeFolder')
    place(hint,p)
    layer.append(hint)
   }
   el.append(layer)
  }
  const lead=d.origins.get(d.item),dx=pos.x-lead.x,dy=pos.y-lead.y
  const positions=FreeArrange.move(m,d.origins,dx,dy),dest=positions?.get(d.item)??pos
  d.preview.style.translate=(dest.x-lead.x)+'px '+(dest.y-lead.y)+'px'
  d.preview.classList.toggle('noRoom',!positions)
  d.ghost.classList.toggle('blocked',!positions)
  d.drop={selection:true,positions}
  return true
 }
 function setup(){
  Object.assign(icons,{
   alignLocal:symbol20('M2 7V3h4M14 3h4v4M18 13v4h-4M6 17H2v-4M7 7h6v6H7Z'),
   alignGrid:symbol20('M2 2h6v6H2zM12 2h6v6h-6zM2 12h6v6H2zM12 12h6v6h-6z'),
   alignRow:symbol20('M2 5h3v10H2zM8.5 5h3v10h-3zM15 5h3v10h-3z'),
   alignColumn:symbol20('M5 2h10v3H5zM5 8.5h10v3H5zM5 15h10v3H5z'),
   alignMinus:symbol20('M3.6 10h12.8')
  })
  panel=document.createElement('div')
  panel.id='freeArrange'
  panel.className='uiMenu'
  panel.setAttribute('role','menu')
  panel.setAttribute('aria-label','所选图标')
  const stepper=(key,label)=>'<div class="arrangeStep" data-setting="'+key+'"><span>'+label+'</span>'+
   '<button tabindex="-1" data-step="-1" aria-label="减少'+label+'">'+icon('alignMinus')+'</button>'+
   '<span role="spinbutton" tabindex="-1" aria-label="'+label+'"></span>'+
   '<button tabindex="-1" data-step="1" aria-label="增加'+label+'">'+icon('plus')+'</button></div>'
  const names={near:'alignLocal',grid:'alignGrid',row:'alignRow',column:'alignColumn'}
  panel.innerHTML='<div class="arrangeTitle" role="status"></div><div class="arrangeChoices">'+
   Object.entries(labels).map(([id,label])=>'<button role="menuitem" tabindex="-1" data-arrange="'+id+'">'+icon(names[id])+label+'</button>').join('')+
   '<div role="separator"></div>'+stepper('columns','每行图标')+stepper('gap','图标间距')+
   '<button role="menuitem" tabindex="-1" data-apply hidden>'+icon('check')+'应用排列<kbd>Enter</kbd></button>'+
   '<div role="separator"></div></div><div class="batchActions"></div>'
  for(const button of panel.querySelectorAll('[data-arrange]')){
   const mode=button.dataset.arrange
   button.onclick=()=>apply(mode)
   button.onpointerenter=e=>{
    if(e.pointerType==='mouse'&&preview)preview.timer=setTimeout(()=>suggest(mode),140)
   }
   button.onpointerleave=resetSuggestion
  }
  for(const row of panel.querySelectorAll('[data-setting]')){
   for(const button of row.querySelectorAll('button'))button.onclick=()=>step(row,Number(button.dataset.step))
  }
  panel.querySelector('[data-apply]').onclick=()=>apply(preview.options.mode)
  panel.oncontextmenu=e=>e.preventDefault()
  document.body.append(panel)
 }
 function valid(){
  return preview&&available()&&preview.version===saved&&preview.el===plane()&&
   preview.el.metrics===preview.raw&&preview.editing===organizing&&preview.items.length===picked.size&&
   preview.items.every(item=>picked.has(item)&&(picked.get(item).items.includes(item)||preview.raw.widgets.has(item)))
 }
 function display(positions){
  const {m,initial}=preview
  for(const [tile,translate] of initial){
   const item=itemOf(tile),dest=positions?.get(item),p=m.placed.get(item)
   tile.style.translate=dest?(dest.x-p.x)+'px '+(dest.y-p.y)+'px':translate
  }
 }
 function status(blocked){
  const title=panel.querySelector('.arrangeTitle')
  title.textContent=blocked?'空位不足，请调整排列':'已选 '+picked.size+' 项'
  title.classList.toggle('noRoom',blocked)
 }
 function plan(mode){
  const {m,options}=preview
  return FreeArrange.plan(m,picked.keys(),{...options,mode,preservePitch:!preview.adjusted})
 }
 // Hover previews are disposable. Editing a value pins the custom preview
 // until the user chooses a command, clicks away or presses Escape.
 function suggest(mode){
  if(!valid())return close()
  const positions=plan(mode)
  display(positions)
  status(!positions)
 }
 function resetSuggestion(){
  if(!preview)return
  clearTimeout(preview.timer)
  display(preview.custom)
  status(preview.adjusted&&!preview.custom)
 }
 function apply(mode){
  if(!valid())return close()
  const positions=plan(mode)
  if(!positions)return status(true)
  const {el,options}=preview
  lastGap=options.gap
  commit(el,positions,'已整理 '+positions.size+' 项')
 }
 function step(row,direction){
  if(!valid())return close()
  const {options,max}=preview,key=row.dataset.setting,cols=key==='columns'
  const min=cols?1:0,limit=cols?max:3
  const value=Math.max(min,Math.min(limit,options[key]+direction))
  if(value===options[key])return
  options[key]=value
  preview.adjusted=true
  preview.custom=plan(options.mode)
  update()
  resetSuggestion()
 }
 function update(){
  const {options,max,adjusted,custom}=preview
  for(const row of panel.querySelectorAll('[data-setting]')){
   const key=row.dataset.setting,cols=key==='columns',value=options[key]
   const min=cols?1:0,limit=cols?max:3
   const label=row.querySelector('[role=spinbutton]')
   label.textContent=value+(cols?' 个':' 格')
   for(const [attr,v] of Object.entries({min,max:limit,now:value,text:label.textContent}))label.setAttribute('aria-value'+attr,v)
   row.querySelector('[data-step="-1"]').disabled=value===min
   row.querySelector('[data-step="1"]').disabled=value===limit
  }
  const applyButton=panel.querySelector('[data-apply]')
  applyButton.hidden=!adjusted
  applyButton.disabled=!custom
  // Keep the two steppers under the pointer at the bottom edge, too.
  if(adjusted&&panel.scrollHeight>panel.clientHeight)applyButton.scrollIntoView({block:'nearest'})
 }
 function actions(canArrange){
  const list=panel.querySelector('.batchActions')
  list.replaceChildren()
  panel.querySelector('.arrangeChoices').hidden=!canArrange
  for(const [label,symbol,fn,key] of commands().filter(Boolean)){
   const b=document.createElement('button')
   b.setAttribute('role','menuitem')
   if(key){
    b.setAttribute('aria-label',label)
    b.setAttribute('aria-keyshortcuts',key.replace('Ctrl + ','Control+'))
   }
   b.tabIndex=-1
   if(symbol==='trash')b.className='danger'
   b.innerHTML=icon(symbol)+esc(label)+(key?'<kbd>'+key+'</kbd>':'')
   b.onclick=()=>{
    const ok=valid()
    close(true)
    if(ok)fn()
   }
   list.append(b)
  }
 }
 function open(x,y,origin,keyboard=false,touch=false){
  if(!available()||!picked.size)return
  close()
  hidePanel()
  if(!panel)setup()
  const el=plane(),m=metrics(el),canArrange=picked.size>1&&here(el)
  const start=canArrange?maps(m):null
  const {max,columns}=canArrange?FreeArrange.limits(m,start):{max:1,columns:1}
  const options={mode:'grid',columns,gap:lastGap}
  const control=new AbortController()
  preview={el,m,max,options,control,origin,items:[...picked.keys()],editing:organizing,
   raw:el.metrics,initial:new Map(selectedNodes(el).map(tile=>[tile,tile.style.translate])),version:saved}
  actions(canArrange)
  status(false)
  update()
  UIMotion.reveal(panel)
  panel.scrollTop=0
  document.body.classList.add('arranging')
  const r=origin?.getBoundingClientRect()
  x=x??r?.right??innerWidth/2
  y=y??r?.top??innerHeight/2
  const width=panel.offsetWidth,height=panel.offsetHeight+(canArrange?34:0)
  let left=x+width+10<=innerWidth?x+2:x-width-2
  // A right-click near the end of a row should still leave its last
  // column visible. Never send a menu across a wide selection to do it.
  if(start){
   const bounds=FreeArrange.bounds(m,start),rect=el.getBoundingClientRect(),scale=phoneScale()
   const right=rect.left+bounds.right*scale+8,before=rect.left+bounds.left*scale-8
   if(right>=x&&right-x<=2*m.w*scale&&right+width<=innerWidth-8)left=right
   else if(x>=before&&x-before<=2*m.w*scale&&before-width>=8)left=before-width
  }
  panel.style.left=Math.max(8,Math.min(left,innerWidth-width-8))+'px'
  panel.style.top=Math.max(8,Math.min(y+2,innerHeight-height-8))+'px'
  UIMotion.anchor(panel,x,y)
  const first=controls()[0]
  first?.focus({preventScroll:true})
  if(keyboard&&first?.dataset.arrange)suggest(first.dataset.arrange)
  const opts={signal:control.signal,capture:true}
  // Keep the release of this long press from synthesizing a mouse focus
  // on the link underneath. Subsequent taps still belong to the menu.
  if(touch)window.addEventListener('touchend',e=>{
   if(origin?.contains(e.target)&&e.cancelable)e.preventDefault()
  },{...opts,once:true,passive:false})
  for(const type of ['resize','blur'])window.addEventListener(type,()=>close(),{signal:control.signal})
  for(const type of ['pointerdown','focusin','wheel','scroll'])window.addEventListener(type,e=>{
   if(!(e.target instanceof Node)||!panel.contains(e.target))close()
  },opts)
 }
 function tidy(event){
  selectAll()
  if(picked.size>=2)open(event?.clientX||null,event?.clientY||null,plane()?.querySelector('.batchSelected .launch'),!event?.detail)
 }
 function controls(){
  return [...panel.querySelectorAll('[role=menuitem]:enabled,[role=spinbutton]')].filter(b=>b.offsetWidth)
 }
 function menuKey(e){
  if(e.key==='Escape'||e.key==='Tab'){
   close(true)
   return
  }
  const row=e.target.closest('[data-setting]')
  if(row&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
   step(row,{ArrowLeft:-1,ArrowRight:1,Home:-Infinity,End:Infinity}[e.key])
   row.querySelector('[role=spinbutton]').focus()
   return
  }
  if(e.key==='Enter'||e.key===' '){
   if(e.repeat)return
   if(row&&preview.adjusted)apply(preview.options.mode)
   else e.target.closest('button')?.click()
   return
  }
  const list=controls(),n=list.indexOf(row?.querySelector('[role=spinbutton]')||e.target)
  const next={ArrowDown:n+1,ArrowUp:n-1,Home:0,End:list.length-1,PageUp:0,PageDown:list.length-1}[e.key]
  if(next==null)return
  const button=list[(next+list.length)%list.length]
  button.focus()
  resetSuggestion()
  if(button.dataset.arrange)suggest(button.dataset.arrange)
 }
 // Intercept only the active free selection. The ordinary item, folder,
 // widget and desktop context menus still own all their other right-clicks.
 window.addEventListener('contextmenu',e=>{
  if(panel?.contains(e.target)){e.preventDefault();e.stopPropagation();return}
  if(!picked.size||!available())return
  const tile=e.target.closest('#pages .app,[data-placement]')
  if(tile?!picked.has(itemOf(tile)):!e.target.matches('#pages,.plane,.sheet'))return
  e.preventDefault();e.stopPropagation()
  const origin=tile?.querySelector('.launch')||tile||selectedNodes(plane())[0]
  const keyboard=!e.clientX&&!e.clientY
  open(keyboard?null:e.clientX,keyboard?null:e.clientY,origin,keyboard)
 },true)
 window.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||e.keyCode===229)return
  if(visible()){
   if(!['Escape','Tab','ArrowLeft','ArrowRight','ArrowDown','ArrowUp','Home','End','PageUp','PageDown','Enter',' '].includes(e.key)){
    if(!['Control','Shift','Alt','Meta'].includes(e.key))close()
    return
   }
   e.preventDefault();e.stopPropagation()
   menuKey(e)
   return
  }
  if(!available()||$('#deskMenu:not([hidden]),#dirMenu:not([hidden])')||
     e.target.closest('input,textarea,select,[contenteditable]'))return
  if(picked.size&&(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10')){
   e.preventDefault();e.stopPropagation()
   if(!e.repeat)open(null,null,plane().querySelector('.batchSelected .launch'),true)
   return
  }
  if(e.key==='Escape'&&picked.size){
   e.preventDefault()
   clear()
   return
  }
  if(e.altKey)return
  if(e.ctrlKey||e.metaKey){
   if(e.code==='KeyA'&&!e.shiftKey){
    e.preventDefault()
    if(!e.repeat)selectAll()
   }
   return
  }
  if(!Object.hasOwn(keys,e.key)||!here(plane()))return
  e.preventDefault()
  const [x,y]=keys[e.key],m=metrics(plane()),points=maps(m)
  const aligned=m.stepX&&[...points.values()].some(p=>!p.widget)
  const step=e.shiftKey?(aligned?3:10):1
  const next=FreeArrange.move(m,points,x*step*(aligned?m.stepX:1),y*step*(aligned?m.pitch:1))
  if(next)commit(plane(),next,'')
 },true)
 return {open,close,visible,tidy,commit,previewMove,startMove}
}
