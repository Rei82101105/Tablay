// Only the displayed player can request sound. Warm frames, stale async
// continuations and background tabs must never unmute a decoder.
const ProjectPlayback=(()=>{
 const prefs=ProjectPrefs
 let media,key,settings,poster,paused=true,owner,level=0,ramp,retry,waiting=false,switching=false
 const canPlay=()=>!!(media&&!paused&&!switching&&!document.hidden&&settings?.volume&&
  (!navigator.userActivation||navigator.userActivation.hasBeenActive))
 function volume(value){
  level=value
  if(!media)return
  if(media.volume)media.volume(value)
  else{
   const v=media.el
   v.volume=value
   v.muted=!value
   if(value&&!paused&&v.paused)v.play().catch(()=>{
    if(media?.el!==v)return
    v.muted=true
    if(canPlay())v.play().catch(()=>{})
   })
  }
 }
 function fade(to,duration){
  cancelAnimationFrame(ramp)
  const from=level,start=performance.now()
  if(!duration||to===from)return volume(to)
  function tick(now){
   const t=Math.min(1,Math.max(0,(now-start)/duration))
   volume(from+(to-from)*(.5-.5*Math.cos(t*Math.PI)))
   if(t<1)ramp=requestAnimationFrame(tick)
  }
  ramp=requestAnimationFrame(tick)
 }
 function release(){
  clearTimeout(retry)
  fade(0,0)
  owner?.()
  owner=null
 }
 function sound(){
  clearTimeout(retry)
  if(!canPlay())return release()
  if(owner)return fade(settings.volume/100,200)
  if(waiting)return
  if(!navigator.locks){
   if(document.hasFocus()){
    owner=()=>{}
    fade(settings.volume/100,260)
   }
   return
  }
  waiting=true
  navigator.locks.request('tablay-background-audio',{ifAvailable:true},lock=>{
   waiting=false
   if(!canPlay())return
   if(!lock){retry=setTimeout(sound,1400);return}
   return new Promise(resolve=>{owner=resolve;fade(settings.volume/100,260)})
  }).catch(()=>{waiting=false;release()})
 }
 window.addEventListener('storage',e=>{
  if(key&&e.key===prefs.prefix+'prefs.'+key)refresh()
 })
 function activate(){
  if(!owner&&media&&settings?.volume&&!paused)sound()
 }
 function deactivate(){resetInput();release()}
 window.addEventListener('pointerup',activate,true)
 window.addEventListener('keydown',activate,true)
 window.addEventListener('focus',activate)
 window.addEventListener('blur',()=>{if(!navigator.locks)release();resetInput()})
 document.addEventListener('visibilitychange',()=>document.hidden?deactivate():activate())
 window.addEventListener('pagehide',deactivate)
 async function dim(){
  if(!owner||!level)return
  switching=true
  fade(0,130)
  await new Promise(resolve=>setTimeout(resolve,140))
 }
 function resume(){switching=false;sound()}
 function layout(el,p){
  if(!el)return
  el.style.objectFit=p?.fit||''
  el.style.objectPosition=p?p.x+'% '+p.y+'%':''
  el.style.scale=p&&(p.flipX||p.flipY)?(p.flipX?-1:1)+' '+(p.flipY?-1:1):''
  if(el.tagName==='VIDEO'&&el.playbackRate!==(p?.speed||1))el.playbackRate=p?.speed||1
 }
 function configure(target,p){
  if(!target)return
  layout(target.el,p)
  target.configure?.(p)
 }
 // A slider may outlive its original player. Touch only the active
 // projection or gain, leaving the signal stream and saved prefs alone.
 function preview(id,name,value){
  if(!id||key!==id||!settings||!Number.isFinite(value))return
  if(name==='volume'){
   settings.volume=value
   if(owner&&canPlay())fade(value/100,0)
   else sound()
  }else if(name==='x'||name==='y'||name==='speed'){
   settings[name]=value
   layout(poster,settings)
   configure(media,settings)
  }
 }
 function refresh(){
  settings=prefs.get(key)
  if(paused||!settings.pointer)resetInput()
  layout(poster,settings)
  configure(media,settings)
  ProjectSignal.bind(key,media,settings.react,paused)
  sound()
 }
 function bind(id,target,image,stopped){
  if(media!==target||key!==id){
   deactivate()
   if(media?.el?.tagName==='VIDEO')layout(media.el,null)
   media=target;key=id;switching=false
  }
  if(poster!==image)layout(poster,null)
  poster=image;paused=stopped
  if(!id&&!target){ProjectSignal.bind(null,null,false,true);layout(poster,null);poster=null;settings=null;return}
  refresh()
 }
 let point,frame,down,wallDrag
 const canPoint=()=>media?.pointer&&!paused&&settings?.pointer&&!document.hidden
 function position(e){
  const x=e.clientX/Math.max(1,innerWidth),y=e.clientY/Math.max(1,innerHeight)
  return [settings.flipX?1-x:x,settings.flipY?1-y:y]
 }
 function cancelFrame(){
  if(frame!=null)cancelAnimationFrame(frame)
  frame=null
 }
 function leave(){
  if(!point)return
  cancelFrame()
  point=null
  media?.pointer?.(null)
 }
 // Never retain the PointerEvent (and its DOM target). Project just the
 // latest coordinates once per frame, using the current flip and viewport.
 function remember(e,id=e.pointerId){
  point??={}
  point.id=id
  point.clientX=e.clientX;point.clientY=e.clientY
 }
 function hover(){
  frame=null
  if(point&&canPoint()&&!wallDrag)media.pointer(position(point))
 }
 function move(e){
  if(!canPoint()||wallDrag||e.pointerType==='touch')return
  if(e.buttons||e.target?.closest?.('dialog,[role=menu],[contenteditable],input,textarea'))return leave()
  remember(e)
  if(frame==null)frame=requestAnimationFrame(hover)
 }
 window.addEventListener('pointermove',move,{passive:true})
 // A marquee can capture the pointer on an ancestor before we know whether
 // this is a click. Check the physical hit, and reject the entire drag path.
 const modified=e=>e.ctrlKey||e.metaKey||e.shiftKey||e.altKey
 const blocked=target=>!target?.closest||document.querySelector('dialog[open]')||
  target.closest('a,button,input,textarea,select,form,label,summary,[contenteditable],[role=button],[role=menu],[role=dialog],[data-placement],[draggable=true],.phoneEditing')
 window.addEventListener('pointerdown',e=>{
  // Primary is per device type. A simultaneous touch must not release
  // the mouse's layer and leave the sandbox dragging it on normal hover.
  if(!e.isPrimary||wallDrag&&wallDrag.id!==e.pointerId)return
  if(wallDrag)cancelDrag()
  down=null
  if(!canPoint()||e.button!==0||blocked(e.target))return
  if(e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&e.pointerType==='mouse'&&media.sceneItem?.draggable){
   wallDrag={id:e.pointerId,player:media}
   e.preventDefault()
   leave()
   media.pointer(position(e),false,'down')
   return
  }
  if(!modified(e))down={x:e.clientX,y:e.clientY,id:e.pointerId,hit:e.target,player:media}
 },true)
 function cancelDrag(){
  const player=wallDrag.player
  wallDrag=null
  player.pointer([0,0],false,'cancel')
 }
 function resetInput(id){
  if(id==null||down?.id===id)down=null
  if(wallDrag&&(id==null||wallDrag.id===id))cancelDrag()
  if(id==null||point?.id===id)leave()
 }
 function trackTap(e){
  if(wallDrag&&wallDrag.id===e.pointerId){
   if(media!==wallDrag.player||!canPoint()||e.type==='pointermove'&&!(e.buttons&1))return cancelDrag()
   media.pointer(position(e),false,e.type==='pointerup'?'up':'move')
   if(e.type==='pointerup')wallDrag=null
   return
  }
  if(down&&e.pointerId===down.id&&(modified(e)||Math.hypot(e.clientX-down.x,e.clientY-down.y)>=4))down=null
 }
 window.addEventListener('pointermove',trackTap,{capture:true,passive:true})
 window.addEventListener('pointerup',trackTap,true)
 window.addEventListener('pointercancel',e=>resetInput(e.pointerId),true)
 document.addEventListener('pointerleave',e=>resetInput(e.pointerId))
 window.addEventListener('click',e=>{
  const start=down
  if(!start||e.pointerId>0&&start.id!==e.pointerId)return
  down=null
  if(!e.isTrusted||!e.detail||e.defaultPrevented||modified(e)||start.player!==media||
     !canPoint()||!e.target.contains(start.hit)||blocked(start.hit)||
     Math.hypot(e.clientX-start.x,e.clientY-start.y)>=4||
     document.elementFromPoint(e.clientX,e.clientY)!==start.hit)return
  cancelFrame()
  remember(e,start.id)
  media.pointer(position(e),true)
 },{passive:true})
 window.addEventListener('keydown',e=>{
  if(e.code!=='KeyP'||!e.altKey||!e.shiftKey||e.metaKey||e.ctrlKey||e.repeat||e.defaultPrevented||
     e.isComposing||e.target?.closest?.('input:not([type=checkbox],[type=range]),textarea,select,[contenteditable]'))return
  const item=PaperMedia.record
  if(!enabled('wallengine')||!item?.project||!(item.video||item.project.live)||reducedMotion.matches)return
  e.preventDefault()
  const control=$('#wallPause')
  if(control)control.click()
  else{state.wallPaused=!state.wallPaused;draw()}
 })
 return {bind,preview,refresh,configure,layout,dim,resume}
})()
