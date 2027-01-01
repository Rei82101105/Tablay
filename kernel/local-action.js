// Keep the trigger and the affected item in place, even inside a scrolled list.
function actionButton(trigger,label,detail,apply){
 const action=document.createElement('button')
 action.type='button'
 action.className='localAction'
 action.popover='auto'
 const note=document.createElement('small')
 note.textContent=detail
 action.append(Engines.symbol('trash'),label,note)
 action.setAttribute('aria-label',label)
 action.setAttribute('aria-description',detail)
 trigger.type='button'
 trigger.popoverTargetElement=action
 trigger.after(action)
 action.onbeforetoggle=e=>{
  if(e.newState==='closed')return
  action.style.visibility='hidden'
  requestAnimationFrame(()=>{
   if(!action.matches(':popover-open'))return
   const r=trigger.getBoundingClientRect(),w=action.offsetWidth,h=action.offsetHeight
   action.style.left=Math.max(8,Math.min(innerWidth-w-8,r.right-w))+'px'
   const y=r.bottom+h+14>innerHeight?r.top-h-6:r.bottom+6
   action.style.top=Math.max(8,Math.min(innerHeight-h-8,y))+'px'
   UIMotion.anchor(action,r.left+r.width/2,r.top+r.height/2)
   action.style.visibility='visible'
   action.focus({preventScroll:true})
  })
 }
 action.onkeydown=e=>{
  if(e.key==='Escape'){
   e.preventDefault()
   e.stopPropagation()
   action.hidePopover()
   trigger.focus({preventScroll:true})
  }
 }
 action.onclick=()=>{action.hidePopover();apply()}
 return action
}
function closeLocalAction(event){
 const action=document.querySelector('.localAction:popover-open')
 // Scrolling a trigger into view can queue an event until after it opens.
 // Its first frame will still measure the trigger's current position.
 if(!action||event.type==='scroll'&&action.style.visibility==='hidden')return
 action.hidePopover()
}
window.addEventListener('resize',closeLocalAction)
document.addEventListener('scroll',closeLocalAction,true)
