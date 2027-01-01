const Minimal=(()=>{
 const clamp=(v,min,max)=>Math.max(min,Math.min(v,max))
 const fonts={
  system:'"Segoe UI",system-ui,"Microsoft YaHei",sans-serif',
  light:'"Segoe UI Light","Segoe UI",system-ui,sans-serif',
  sans:'Arial,"Microsoft YaHei",sans-serif',
  serif:'Georgia,"Times New Roman","Songti SC",SimSun,serif',
  mono:'Consolas,"SFMono-Regular","Liberation Mono",monospace',
  kai:'KaiTi,STKaiti,"Kaiti SC",cursive'
 }
 function typography(root,p,part){
  const key=p[part+'Font'], family=p[part+'Family'].trim()
  const face=key==='custom'&&family?'"'+family+'",'+fonts.system:fonts[key]||fonts.system
  root.style.setProperty('--'+part+'-face',face)
  root.style.setProperty('--'+part+'-weight',key==='light'?300:400)
  root.style.setProperty('--'+part+'-size',p[part+'Size']+'px')
 }
 const position=desktop=>desktop?state.desktopPosition:state.minimal
 const styleFor=desktop=>desktop?state.desktopStyle:state.minimal
 function sizeSource(widget,placement){
  if(widget===Brand.widget)return placement||Brand.config()
  if(widget.classList.contains('miniClock')&&state.sharedClockStyle)return state.sharedClockStyle
  return placement||styleFor(state.full)
 }
 function geometry(clock,desktop,style=styleFor(desktop),p=position(desktop)){
  const w=innerWidth,h=innerHeight,edge=Math.min(16,w*.035)
  const display=Widgets.visible('clock'),showSearch=Widgets.visible('search')
  const barWidth=Math.min(w-edge*2,style.searchWidth)
  const barHeight=Math.min(style.searchHeight,Math.max(38,h*.25))
  const top=Math.min(72,h*.13),bottom=!display?Math.min(83,h*.17):12
  const gap=Math.min(18,h*.035)
  const shared=showSearch
  const room=Math.max(1,h-top-bottom-(shared?barHeight+gap:0))
  const scale=Math.min(1,(w-edge*2)/Math.max(1,(clock?.offsetWidth||0)),room/Math.max(1,(clock?.offsetHeight||0)))
  const cw=(clock?.offsetWidth||0)*scale,ch=(clock?.offsetHeight||0)*scale
  const cx=clamp(w*p.clockX/100,edge+cw/2,w-edge-cw/2)
  let cy=clamp(h*p.clockY/100,top+ch/2,h-bottom-ch/2)
  const sx=clamp(w*p.searchX/100,edge+barWidth/2,w-edge-barWidth/2)
  let sy=clamp(h*p.searchY/100,top+barHeight/2,h-bottom-barHeight/2)
  // Prevent a large clock from covering the input. Keep the requested
  // percentages in storage so a temporary resize never rewrites the layout.
  const separation=(ch+barHeight)/2+gap
  if(display&&shared&&Math.abs(cx-sx)<(cw+barWidth)/2+gap&&Math.abs(cy-sy)<separation){
   if(p.clockY<=p.searchY){
    sy=Math.min(cy+separation,h-bottom-barHeight/2)
    cy=sy-separation
   }else{
    sy=Math.max(cy-separation,top+barHeight/2)
    cy=sy+separation
   }
  }
  return {cx,cy,cw,ch,sx,sy,barWidth,barHeight,scale}
 }
 // Measure target coordinates, never the in-flight animation.
 function desktopWidgets(layout){
  if(feature('full')&&DesktopWidgets.active())return DesktopWidgets.regions()
  if(!layout){
   layout=geometry($('#clock'),true)
   if(state.full)Brand.place(null,layout)
  }
  const {cx,cy,cw,ch,sx,sy,barWidth,barHeight,brand}=layout
  const rect=(x,y,w,h)=>({left:x-w/2,right:x+w/2,top:y-h/2,bottom:y+h/2})
  const bar=rect(sx,sy,barWidth,barHeight)
  const widgets=Widgets.visible('search')?[{...bar,id:'search'}]:[]
  if(brand)widgets.push({...rect(brand.left,brand.top,brand.width,brand.height),id:'brand'})
  if(Widgets.visible('clock'))widgets.push({...rect(cx,cy,cw,ch),id:'clock'})
  return widgets
 }
 function arrange(root,clock,search,desktop,style=styleFor(desktop),coords){
  // Widget properties must not invalidate the entire icon grid on each move.
  if(clock){typography(clock,style,'time');typography(clock,style,'date')}
  const layout=geometry(clock,desktop,style,coords)
  Brand.place(root,layout,root===$('main')&&drag?.widget===Brand.widget?drag.draft:null)
  const {cx,cy,ch,sx,sy,barWidth,barHeight,scale}=layout,h=innerHeight
  clock?.style.setProperty('--clock-x',cx+'px')
  clock?.style.setProperty('--clock-y',cy+'px')
  clock?.style.setProperty('--clock-scale',scale)
  for(const [k,v] of Object.entries({'bar-x':sx,'bar-y':sy,
   'bar-width':barWidth,'bar-height':barHeight,'field-size':clamp(barHeight*.31,14,26)})){
   search.style.setProperty('--'+k,v+'px')
  }
  search.classList.toggle('above',sy>h*.5)
  search.classList.toggle('compactBar',barWidth<450)
  if(!desktop)return layout
  const area=freeArea(layout)
  root.style.setProperty('--desk-top',area.top+'px')
  root.style.setProperty('--desk-bottom',area.bottom+'px')
 }
 function freeArea({sy,cy,ch,barHeight,brand}){
  const h=innerHeight,bands=[]
  if(brand)bands.push([brand.top-brand.height/2,brand.top+brand.height/2+16])
  if(Widgets.visible('search'))bands.push([sy-barHeight/2,sy+barHeight/2+14])
  if(Widgets.visible('clock'))bands.push([cy-ch/2,cy+ch/2+16])
  let start=0,best=[0,0]
  for(const [a,b] of bands.sort((l,r)=>l[0]-r[0])){
   if(a-start-14>best[1]-best[0])best=[start,a-14]
   start=Math.max(start,b)
  }
  if(h-start>=Math.min(245,h*.38)||h-start>=best[1]-best[0])best=[start,h]
  return {top:Math.max(0,best[0]),bottom:Math.max(0,h-best[1])}
 }
 function apply(){
  if(feature('full')&&DesktopWidgets.active()){
   $('main').style.removeProperty('--desk-top')
   $('main').style.removeProperty('--desk-bottom')
   DesktopWidgets.arrange(drag,typography)
   return
  }
  const draft=drag?.widget===Brand.widget?null:drag?.draft
  const currentStyle=state.sharedClockStyle?{...styleFor(state.full),...state.sharedClockStyle}:styleFor(state.full)
  const style=draft&&!drag.moving?{...currentStyle,...draft}:currentStyle
  const coords=draft&&drag.moving?{...position(state.full),...draft}:position(state.full)
  arrange($('main'),$('#clock'),$('main form'),state.full,style,coords)
 }
 const ranges={...Core.minimalRanges,...Brand.ranges}
 const axisKey=(part,axis)=>part==='brand'?axis.toLowerCase():part+axis
 const motions=new WeakMap()
 function transition(root,render,reveal=false){
  const animate=motionEnabled()&&(!studio.open||root!==$('main'))
  const nodes=[...root.querySelectorAll('.miniClock,.miniSearch,.miniBrand')].filter(el=>!el.hidden&&!el.inert)
  // Measure the visible frame before cancelling, including a half-finished reversal.
  const before=animate&&!reveal?nodes.map(el=>({rect:el.getBoundingClientRect(),font:getComputedStyle(el).fontSize})):[]
  for(const el of nodes)motions.get(el)?.cancel()
  render()
  if(!animate)return
  // Self-managed tiles have no shared widget positions to interpolate.
  if(reveal){
   for(const el of root.querySelectorAll(':scope>:is(.miniClock,.miniSearch,.miniBrand):not([hidden],[inert])')){
    motions.set(el,UIMotion.play(el,[{opacity:0},{opacity:1}],{duration:UIMotion.time.exit}))
   }
   return
  }
  // A logo visible only on the incoming minimal page has no previous
  // position to interpolate. Reveal it after the actual desktop fade,
  // including a shortened reversal, while the shared search stays live.
  if(root===$('main')&&!state.full&&!Brand.widget.hidden&&!nodes.includes(Brand.widget)){
   const fade=$('#extras')?.getAnimations().find(a=>a.transitionProperty==='opacity')
   const delay=fade?Math.max(0,fade.effect.getComputedTiming().endTime-(fade.currentTime||0)):0
   motions.set(Brand.widget,UIMotion.play(Brand.widget,[{opacity:0},{opacity:1}],
    {duration:UIMotion.time.tint,delay,fill:'backwards'}))
  }
  const zoom=root.getBoundingClientRect().width/innerWidth||1
  const after=nodes.map(el=>el.getBoundingClientRect())
  nodes.forEach((el,i)=>{
   const a=before[i].rect,b=after[i]
   if(el.inert||!a.width||!b.width||!a.height||!b.height)return
   const {x,y}=centerDelta(a,b)
   const distance=Math.hypot(x,y,a.width-b.width,a.height-b.height)/zoom
   if(distance<.5)return
   const start={translate:x/zoom+'px '+y/zoom+'px'},end={translate:'0px 0px'}
   if(el.classList.contains('miniSearch')){
    // Keep round caps and the engine logo undistorted as the field grows.
    Object.assign(start,{width:a.width/zoom+'px',height:a.height/zoom+'px',fontSize:before[i].font})
    Object.assign(end,{width:b.width/zoom+'px',height:b.height/zoom+'px',fontSize:getComputedStyle(el).fontSize})
   }else if(el.classList.contains('miniClock')){
    const scale=Number(el.style.getPropertyValue('--clock-scale'))||1
    start.transform='translate(-50%,-50%) scale('+scale*a.width/b.width+','+scale*a.height/b.height+')'
    end.transform='translate(-50%,-50%) scale('+scale+','+scale+')'
   }
   const {tint,move}=UIMotion.time
   motions.set(el,UIMotion.play(el,[start,end],{duration:clamp(tint+distance*.18,tint,move)}))
  })
 }
 // Widget edits stay local to this tab until the pointer is released.
 let drag=null
 function widgetWheel(e){
  if(!drag?.startSheet)return false
  e.preventDefault()
  const delta=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY
  if(drag.moving&&drag.draft&&Math.abs(delta)>4&&performance.now()>(drag.wheelLock||0)){
   drag.wheelLock=performance.now()+450
   DesktopWidgets.turn(drag,Math.sign(delta))
  }
  return true
 }
 function finish(commit=false){
  if(!drag)return
  const gesture=drag
  const {handle,id,widget,draft,initial,moving}=gesture
  cancelAnimationFrame(drag.frame)
  drag=null
  widget.classList.remove('sizing','movingWidget')
  $('main').classList.remove('snapCenter')
  if(handle.hasPointerCapture(id))handle.releasePointerCapture(id)
  const placement=feature('full')&&DesktopWidgets.item(widget)
  if(placement){
   if(!DesktopWidgets.settle(gesture,commit))apply()
   return
  }
  const logo=widget===Brand.widget
  if(commit&&organizing&&initial===sizeSource(widget)&&draft){
   const undo=LayoutHistory.capture()
   Object.assign(!logo&&moving?position(state.full):initial,draft)
   if(draw())LayoutHistory.record(undo)
  }else apply()
 }
 const sizeKeys=clock=>clock?['timeSize','dateSize']:['searchWidth','searchHeight']
 function syncSize(clock,widget){
  if(!organizing||drag||!hasDesktop()||clock&&state.sharedClockStyle)return
  const undo=LayoutHistory.capture()
  const target=(feature('full')&&DesktopWidgets.item(widget))||state.desktopStyle
  for(const key of sizeKeys(clock))target[key]=state.minimal[key]
  if(draw())LayoutHistory.record(undo)
 }
 let bindWidget,editFocus
 // Visual focus only. All original resize hit areas remain active on the first press.
 function focusEdit(el){
  if(editFocus===el)return
  editFocus?.classList.remove('editFocus')
  editFocus=el
  editFocus?.classList.add('editFocus')
 }
 function setupWidgets(){
  const clock=$('#clock'),search=q.form
  // A canceled drag may dispatch a click after editing ends.
  let editPress=false
  window.addEventListener('pointerdown',e=>{
   editPress=organizing
   if(organizing&&e.isPrimary&&!e.target.closest('dialog,#deskMenu,#modeMenu,#phoneTools,#dock')){
    focusEdit(e.target.closest('.miniSearch,.miniClock,.miniBrand,.miniCalendar,.miniWeather,.app'))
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
   const scale=feature('full')?PhoneEdit.scale():1
   const dx=x*(e.clientX-startX)/scale,dy=y*(e.clientY-startY)/scale
   if(!drag.draft&&Math.hypot(dx,dy)<3)return
   const draft={}
   function set(key,value,limit=Infinity){
    const [min,max]=ranges[key]
    draft[key]=clamp(Math.round(value),min,Math.min(max,Math.floor(limit)))
   }
   if(moving){
    const part=widget.dataset.type||(widget===clock?'clock':widget===Brand.widget?'brand':'search')
    const cx=rect.left+rect.width/2+dx,cy=rect.top+rect.height/2+dy
    const snap=!e.altKey&&Math.abs(cx-innerWidth/2)<=Math.min(14,innerWidth*.025)
    $('main').classList.toggle('snapCenter',snap)
    if(widget.dataset.placement){
     DesktopWidgets.hover(drag,e)
     draft.x=clamp(snap?50:100*cx/innerWidth,0,100)
     draft.y=clamp(100*cy/innerHeight,0,100)
    }else{
     set(axisKey(part,'X'),snap?50:100*cx/innerWidth)
     set(axisKey(part,'Y'),100*cy/innerHeight)
    }
   }else if(widget.classList.contains('miniBrand')){
    const w=x?rect.width:0,h=y?rect.height:0
    set('size',initial.size*(1+2*(dx*w+dy*h)/(w*w+h*h)))
   }else if(widget.classList.contains('miniClock')){
    // Project a corner drag onto the diagonal to preserve the type proportions.
    const w=x?rect.width:0,h=y?rect.height:0
    const factor=drag.scale*Math.max(0,1+2*(dx*w+dy*h)/(w*w+h*h))
    const visible=feature('full')&&widget.dataset.placement?clockSettings(initial):state
    if(visible.clock)set('timeSize',initial.timeSize*factor)
    if(visible.date)set('dateSize',initial.dateSize*factor)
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
  bindWidget=(widget,type)=>{
   if(type==='clock'||type==='brand'||type==='weather')widget.addEventListener('click',e=>{
    if(editPress&&e.detail)e.stopImmediatePropagation()
   },true)
   if(type!=='calendar'&&type!=='weather')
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
     const instance=feature('full')&&DesktopWidgets.item(widget)
     if(type==='brand')(instance||Brand.config()).size=Brand.ranges.size[2]
     else for(const key of sizeKeys(type==='clock'))sizeSource(widget,instance)[key]=Core.minimalRanges[key][2]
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
    for(const el of [clock,search])motions.get(el)?.cancel()
    const placement=feature('full')&&DesktopWidgets.item(widget)
    handle.setPointerCapture(e.pointerId)
    drag={handle,widget,moving,id:e.pointerId,startX:e.clientX,startY:e.clientY,
     x:moving||side.includes('e')?1:side.includes('w')?-1:0,
     y:moving||side.includes('s')?1:side.includes('n')?-1:0,
     rect:feature('full')?PhoneEdit.rect(widget):widget.getBoundingClientRect(),
     initial:placement?{...state.desktopStyle,size:72,...placement,...(type==='clock'&&state.sharedClockStyle)}:sizeSource(widget),
     scale:Number(widget.style.getPropertyValue('--clock-scale'))||1}
    if(placement){
     drag.startSheet=pages.children[sheetIndex]
     if(moving)drag.bounds=drag.startSheet.getBoundingClientRect()
    }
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
  if(clock)bindWidget(clock,'clock')
  bindWidget(search,'search')
  bindWidget(Brand.widget,'brand')
  window.addEventListener('keydown',e=>{
   if(drag&&e.key==='Escape'){e.preventDefault();finish()}
  },true)
  for(const name of ['blur','resize'])window.addEventListener(name,()=>finish())
  window.addEventListener('storage',e=>{if(e.key===storeKey)finish()})
 }
 window.addEventListener('resize',apply)
 return {apply,desktopWidgets,typography,transition,focusEdit,setupWidgets,bindWidget:(...args)=>bindWidget(...args),syncSize,widgetWheel,cancelGesture:()=>finish()}
})()
