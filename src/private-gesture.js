// Observe before the desktop cancels a pending first-finger swipe. An already
// lifted icon keeps ownership of its second finger for cross-page dragging.
function bindPrivateGesture(open){
 let a,b
 function clear(){a=b=null}
 function available(){
  return ready&&currentStyleId()==='tablet'&&!organizing&&!choosing&&!opened&&
   !drag?.lifted&&!drag?.moved&&!drag?.scroll&&!pageSwipe.holding()&&
   !document.querySelector('dialog[open],#deskMenu:not([hidden]),#dirMenu:not([hidden])')&&
   sug.hidden&&engineRow.hidden&&!window.TablayOmni?.active?.()
 }
 function down(e){
  if(e.pointerType!=='touch')return
  if(e.isPrimary)clear()
  if(b||!available()||!e.target.closest('#pages'))return clear()
  const point={id:e.pointerId,x:e.clientX,y:e.clientY,start:e.timeStamp}
  if(e.isPrimary)a=point
  else if(a&&e.timeStamp-a.start<350){
   a.x0=a.x;a.y0=a.y
   point.x0=point.x;point.y0=point.y
   b=point
  }else clear()
 }
 function move(e){
  if(!a)return
  if(!b){
   if(e.pointerId===a.id&&Math.hypot(e.clientX-a.x,e.clientY-a.y)>16)clear()
   return
  }
  const point=e.pointerId===a.id?a:e.pointerId===b.id?b:null
  if(point){point.x=e.clientX;point.y=e.clientY}
 }
 function release(e){
  if(!a||e.pointerId!==a.id&&e.pointerId!==b?.id)return
  if(!b||!available())return clear()
  move(e)
  const start=Math.hypot(a.x0-b.x0,a.y0-b.y0)
  const delta=Math.hypot(a.x-b.x,a.y-b.y)-start
  const drift=Math.hypot(a.x+b.x-a.x0-b.x0,a.y+b.y-a.y0-b.y0)
  clear()
  // Reject parallel scrolling, a stationary second finger and small jitters.
  if(Math.abs(delta)<Math.max(48,start*.2)||drift>Math.abs(delta)*.85)return
  if(delta>0)open()
  else organize(true)
 }
 const options={capture:true,passive:true}
 window.addEventListener('pointerdown',down,options)
 window.addEventListener('pointermove',move,options)
 window.addEventListener('pointerup',release,options)
 window.addEventListener('pointercancel',clear,options)
 window.addEventListener('blur',clear)
 document.addEventListener('visibilitychange',clear)
}
