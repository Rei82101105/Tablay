// Keep CSS and Web Animations on one clock. Only the small controls overshoot.
const UIMotion=(()=>{
 const time={press:85,tint:140,exit:160,move:210,open:280}
 const flow='cubic-bezier(.2,.78,.2,1)'
 const spring='linear(0,.068 5%,.22 10%,.56 20%,.824 30%,.969 40%,1.025 52%,1.026 60%,1.009 76%,1)'
 const settle=CSS.supports('animation-timing-function',spring)?spring:flow
 const root=document.documentElement.style
 dlg.classList.add('uiSheet')
 for(const [key,value] of Object.entries(time))root.setProperty('--ui-'+key,value+'ms')
 root.setProperty('--ui-flow',flow)
 root.setProperty('--ui-settle',settle)
 const running=new Set()
 const enabled=()=>state.motion&&!reducedMotion.matches
 function sync(){
  document.body.classList.toggle('motion',state.motion)
  if(!enabled())for(const a of running)if(a.playState!=='idle')a.finish()
 }
 const reducedHint='已跟随系统减少动态效果。'
 function preference(){
  return flagRow('motion','界面动效',reducedMotion.matches?reducedHint:'')
 }
 reducedMotion.addEventListener('change',()=>{
  sync()
  // Do not rerender an open settings page or discard partially typed values.
  const input=document.querySelector('#studioContent [data-toggle=motion]')
  if(!input)return
  const label=input.previousElementSibling
  const note=label.querySelector('small')
  if(!reducedMotion.matches){
   note?.remove()
   input.removeAttribute('aria-describedby')
  }else if(!note){
   const hint=document.createElement('small')
   hint.id='motionHint'
   hint.textContent=reducedHint
   label.append(hint)
   input.setAttribute('aria-describedby',hint.id)
  }
 })
 // Only track finite UI effects. A preference change must never finish a media
 // animation, interrupt pointer tracking or strand an inert closing surface.
 function play(el,frames,options={}){
  const a=el.animate(frames,{duration:time.move,easing:flow,...options})
  running.add(a)
  const release=()=>running.delete(a)
  a.finished.then(release,release)
  return a
 }
 function anchor(el,x,y){
  const cx=Math.max(0,Math.min(x-el.offsetLeft,el.offsetWidth))
  const cy=Math.max(0,Math.min(y-el.offsetTop,el.offsetHeight))
  el.style.transformOrigin=cx+'px '+cy+'px'
 }
 // A menu may restore focus in its capture handler, before a command
 // opens its sheet. Keep the activating control only for that dispatch.
 let activation
 document.addEventListener('click',e=>{
  const control=enabled()&&e.target.closest?.('button,a,[role=button]')
  if(!control)return
  // Native and keyboard menu activation can dismiss the whole menu before
  // show() runs, even on browsers without discrete display transitions.
  const point=control.closest('.uiMenu')?centre(control):null
  activation={event:e,control,point}
  setTimeout(()=>{if(activation?.event===e)activation=null},0)
 },true)
 function centre(control){
  if(control&&control!==document.body&&control!==document.documentElement){
   const r=control.getBoundingClientRect()
   if(r.width&&r.height)return {x:r.x+r.width/2,y:r.y+r.height/2}
  }
 }
 function source(trigger){
  const action=activation?.event.eventPhase?activation:null
  if(trigger||!action)return centre(trigger??document.activeElement)
  const {event,control,point}=action
  return point||centre(control)||(event.detail?{x:event.clientX,y:event.clientY}:null)
 }
 function direction(el,point){
  const dx=point?point.x-innerWidth/2:0,dy=point?point.y-innerHeight/2:0
  const amount=Math.min(.055,22/Math.max(1,Math.hypot(dx,dy)))
  const edge=d=>'clamp(0px, calc(50% + '+d+'px), 100%)'
  el.style.transformOrigin=edge(dx)+' '+edge(dy)
  el.style.setProperty('--ui-from-x',dx*amount+'px')
  el.style.setProperty('--ui-from-y',dy*amount+'px')
 }
 function show(el,trigger){
  // Native focus can flush @starting-style inside showModal(). Set the
  // origin first and keep it through a reversal to avoid a one-frame jump.
  const from=enabled()&&source(trigger)
  const reversing=enabled()&&el.getAnimations().some(a=>a.transitionProperty==='display')
  if(!reversing)direction(el,from)
  el.showModal()
  if(reversing){
   const entry=el.getAnimations().find(a=>a.transitionProperty==='scale')
   const settle=()=>{if(el.open)direction(el,from)}
   if(entry)entry.finished.then(settle,()=>{})
   else settle()
  }
 }
 const retainMenu=!CSS.supports('overlay:auto')&&CSS.supports('transition-behavior:allow-discrete')
 function dismiss(el){
  if(el.hidden)return
  // Some engines understand discrete transitions but still discard a
  // hidden menu on frame one. Retain only its paint, never its input.
  const retain=retainMenu&&enabled()&&el.classList.contains('uiMenu')
  if(retain)el.style.setProperty('--ui-menu-display',getComputedStyle(el).display)
  el.inert=true
  el.hidden=true
  if(retain)afterClose(el,()=>el.style.removeProperty('--ui-menu-display'))
 }
 function reveal(el){
  el.hidden=false
  el.inert=false
  el.style.removeProperty('--ui-menu-display')
 }
 function afterClose(el,clear){
  const open=()=>el.open??!el.hidden
  if(open())return
  const property=el.style.getPropertyValue('--ui-menu-display')?'opacity':'display'
  const exit=el.getAnimations().find(a=>a.transitionProperty===property)
  if(!exit)return clear()
  const done=()=>{if(!open()&&!el.getAnimations().some(a=>a.transitionProperty===property&&a!==exit))clear()}
  exit.finished.then(done,done)
 }

 // Capture in the track's coordinates so scroll, a scaling parent and even a
 // rerender of the buttons won't move the origin. Never move a hit target.
 function boxIn(track,item){
  const host=track.getBoundingClientRect(),r=item.getBoundingClientRect()
  if(!host.width||!host.height||!r.width||!r.height)return
  const sx=track.offsetWidth/host.width,sy=track.offsetHeight/host.height
  return {x:(r.x-host.x)*sx+track.scrollLeft-track.clientLeft,
   y:(r.y-host.y)*sy+track.scrollTop-track.clientTop,w:r.width*sx,h:r.height*sy}
 }
 function capture(track,selector='button[aria-pressed=true]'){
  if(!enabled()||!track?.offsetWidth||matchMedia('(forced-colors: active)').matches)return
  const previous=track.querySelector('.selectionGlide')||track.querySelector(selector)
  if(!previous?.offsetWidth)return
  const from=boxIn(track,previous)
  if(!from)return
  return (nextTrack=track)=>{
   if(!nextTrack)return
   const next=nextTrack.querySelector(selector)
   const old=nextTrack.querySelector('.selectionGlide')
   if(old&&next?.classList.contains('gliding'))return
   // A reversal before the first frame travels zero pixels, but still
   // invalidates the old destination and must release its hidden fill.
   old?.getAnimations().forEach(a=>a.cancel())
   old?.remove()
   nextTrack.querySelector('.gliding')?.classList.remove('gliding')
   if(!enabled()||!next?.offsetWidth)return
   const to=boxIn(nextTrack,next)
   if(!to)return
   const dx=from.x-to.x,dy=from.y-to.y
   if(Math.abs(dx)+Math.abs(dy)<1)return
   const style=getComputedStyle(next),mark=document.createElement('span')
   mark.className='selectionGlide'
   mark.setAttribute('aria-hidden','true')
   Object.assign(mark.style,{left:to.x+'px',top:to.y+'px',width:to.w+'px',height:to.h+'px',
    backgroundColor:style.backgroundColor,borderRadius:style.borderRadius,boxShadow:style.boxShadow})
   nextTrack.append(mark)
   next.classList.add('gliding')
   const a=play(mark,[
    {transform:'translate('+dx+'px,'+dy+'px) scale('+from.w/to.w+','+from.h/to.h+')'},
    {transform:'none'}
   ])
   const clean=()=>{
    if(mark.parentNode!==nextTrack)return
    next.classList.remove('gliding')
    mark.remove()
   }
   a.finished.then(clean,clean)
   return Math.sign(-dy||-dx)
  }
 }
 const panels=new WeakMap()
 function shift(panel,direction,horizontal=false){
  if(!panel||!enabled())return
  panels.get(panel)?.cancel()
  const translate=horizontal?(direction*9+'px 0'):('0 '+direction*10+'px')
  panels.set(panel,play(panel,[{opacity:.48,translate},{opacity:1,translate:'0 0'}]))
 }
 function beginPage(){
  if(!enabled())return
  const glide=capture($('#studioNav'),'button[aria-current=page]')
  return panel=>shift(panel,glide?.()||1)
 }
 return {time,flow,settle,enabled,sync,preference,play,anchor,show,dismiss,reveal,afterClose,capture,shift,beginPage}
})()
