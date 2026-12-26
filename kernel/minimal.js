const Minimal=(()=>{
 const clamp=(v,min,max)=>Math.max(min,Math.min(v,max))
 const ranges={...Core.minimalRanges,...Brand.ranges}
 let drag=null,editFocus
 function apply(){
  const bar=q.form
  const p=drag?.widget===bar?{...state.minimal,...drag.draft}:state.minimal
  const w=innerWidth,h=innerHeight,edge=Math.min(16,w*.035)
  const barWidth=Math.min(w-edge*2,p.searchWidth)
  const barHeight=Math.min(p.searchHeight,Math.max(38,h*.25))
  const top=Math.min(72,h*.13),bottom=Math.min(83,h*.17)
  // Keep the stored percentages unchanged while the window is small.
  const sx=clamp(w*p.searchX/100,edge+barWidth/2,w-edge-barWidth/2)
  const layout={sx,sy:clamp(h*p.searchY/100,top+barHeight/2,h-bottom-barHeight/2),barWidth,barHeight}
  Brand.place(layout,drag?.widget===Brand.widget?drag.draft:null)
  for(const [key,value] of Object.entries({'bar-x':sx,'bar-y':layout.sy,
    'bar-width':barWidth,'bar-height':barHeight,'field-size':clamp(barHeight*.31,14,26)})){
   bar.style.setProperty('--'+key,value+'px')
  }
  bar.classList.toggle('compactBar',barWidth<450)
 }
 // Widget edits stay local to this tab until the pointer is released.
 function finish(commit=false){
  if(!drag)return
  const {handle,id,widget,draft,initial}=drag
  cancelAnimationFrame(drag.frame)
  drag=null
  widget.classList.remove('sizing','movingWidget')
  $('main').classList.remove('snapCenter')
  if(handle.hasPointerCapture(id))handle.releasePointerCapture(id)
  const logo=widget===Brand.widget
  if(commit&&organizing&&initial===(logo?Brand.config():state.minimal)&&draft){
   const undo=LayoutHistory.capture()
   Object.assign(initial,draft)
   if(draw())LayoutHistory.record(undo)
  }else apply()
 }
 // Visual focus only. All original resize hit areas remain active on the first press.
 function focusEdit(el){
  if(editFocus===el)return
  editFocus?.classList.remove('editFocus')
  editFocus=el
  editFocus?.classList.add('editFocus')
 }
 function setupWidgets(){
  window.addEventListener('pointerdown',e=>{
   if(organizing&&e.isPrimary&&!e.target.closest('dialog,#deskMenu,#dock')){
    focusEdit(e.target.closest('.miniSearch,.miniBrand'))
   }
   if(drag?.id===e.pointerId)finish()
  },true)
  // A release outside the window may not send pointerup.
  window.addEventListener('pointermove',e=>{
   if(drag?.id===e.pointerId&&!(e.buttons&1))finish(true)
  },true)
  function preview(e){
   if(drag?.id!==e.pointerId)return
   const {widget,x,y,rect,startX,startY,initial,moving}=drag
   const dx=x*(e.clientX-startX),dy=y*(e.clientY-startY)
   if(!drag.draft&&Math.hypot(dx,dy)<3)return
   const draft={}
   function set(key,value,limit=Infinity){
    const [min,max]=ranges[key]
    draft[key]=clamp(Math.round(value),min,Math.min(max,Math.floor(limit)))
   }
   if(moving){
    const logo=widget===Brand.widget
    const cx=rect.left+rect.width/2+dx,cy=rect.top+rect.height/2+dy
    const snap=!e.altKey&&Math.abs(cx-innerWidth/2)<=Math.min(14,innerWidth*.025)
    $('main').classList.toggle('snapCenter',snap)
    set(logo?'x':'searchX',snap?50:100*cx/innerWidth)
    set(logo?'y':'searchY',100*cy/innerHeight)
   }else if(widget.classList.contains('miniBrand')){
    const w=x?rect.width:0,h=y?rect.height:0
    set('size',initial.size*(1+2*(dx*w+dy*h)/(w*w+h*h)))
   }else{
    if(x)set('searchWidth',rect.width+2*dx,innerWidth-2*Math.min(16,innerWidth*.035))
    if(y)set('searchHeight',rect.height+2*dy,innerHeight*.25)
   }
   drag.draft=draft
   if(e.pointerType!=='touch')apply()
   else drag.frame??=requestAnimationFrame(()=>{
    drag.frame=null
    apply()
   })
  }
  function bindWidget(widget,type){
   for(const side of ['w','e','n','s','nw','ne','sw','se']){
    const edge=document.createElement('span')
    edge.className='sizeEdge '+side
    edge.dataset.side=side
    edge.setAttribute('aria-hidden','true')
    edge.title='拖动调整大小，双击恢复默认'
    edge.ondblclick=e=>{
     e.stopPropagation()
     if(!organizing)return
     const undo=LayoutHistory.capture()
     if(type==='brand')Brand.config().size=Brand.ranges.size[2]
     else for(const key of ['searchWidth','searchHeight'])state.minimal[key]=Core.minimalRanges[key][2]
     if(draw())LayoutHistory.record(undo)
    }
    widget.append(edge)
   }
   widget.onpointerdown=e=>{
    if(!organizing||drag||!ready||!e.isPrimary||e.button!==0)return
    e.preventDefault()
    e.stopPropagation()
    const handle=e.target.closest('.sizeEdge')||widget
    const side=handle.dataset.side||'',moving=!side
    handle.setPointerCapture(e.pointerId)
    drag={handle,widget,moving,id:e.pointerId,startX:e.clientX,startY:e.clientY,
     x:moving||side.includes('e')?1:side.includes('w')?-1:0,
     y:moving||side.includes('s')?1:side.includes('n')?-1:0,
     rect:widget.getBoundingClientRect(),initial:widget===Brand.widget?Brand.config():state.minimal}
    widget.classList.add(moving?'movingWidget':'sizing')
   }
   widget.onpointermove=preview
   widget.onpointerup=e=>{
    if(drag?.id!==e.pointerId)return
    const tapped=e.pointerType==='touch'&&drag.moving&&!drag.draft
    finish(true)
    if(tapped)widget.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:e.clientX,clientY:e.clientY}))
   }
   widget.onlostpointercapture=widget.onpointercancel=e=>{if(drag?.id===e.pointerId)finish()}
  }
  bindWidget(q.form,'search')
  bindWidget(Brand.widget,'brand')
  window.addEventListener('keydown',e=>{
   if(drag&&e.key==='Escape'){e.preventDefault();finish()}
  },true)
  for(const name of ['blur','resize'])window.addEventListener(name,()=>finish())
  window.addEventListener('storage',e=>{if(e.key===storeKey)finish()})
 }
 window.addEventListener('resize',apply)
 return {apply,focusEdit,setupWidgets,cancelGesture:()=>finish(),get dragging(){return !!drag}}
})()
