function toggle(key,title,checked=state[key]){
 return '<input aria-label="'+title+'" type="checkbox" role="switch" data-key="'+key+'" data-toggle="'+key+'" '+(checked?'checked':'')+'>'
}
let preferenceNote=0
function row(title,desc,action){
 // Keep the name stable. Screen readers announce the explanation separately.
 const note=desc?'preference-note-'+(++preferenceNote):''
 if(note&&!action.includes('aria-describedby=')){
  action=action.replace(/^<(input|select|button|div) /,'<$1 aria-describedby="'+note+'" ')
 }
 if(action.startsWith('<input ')&&action.includes('role="switch"')){
  return '<label class="prefRow"><span><b>'+title+'</b>'+(desc?'<small id="'+note+'">'+desc+'</small>':'')+'</span>'+action+'</label>'
 }
 return '<div class="prefRow"><div><b>'+title+'</b>'+(desc?'<p id="'+note+'">'+desc+'</p>':'')+'</div>'+action+'</div>'
}
function flagRow(key,title,desc=''){
 return row(title,desc,toggle(key,title,state[key]))
}
// Choice values are developer-defined, with existing booleans encoded as 0/1.
function choiceRow(key,title,choices,desc=''){
 const options=Object.entries(choices).map(([text,value])=>
  '<option value="'+(typeof value==='boolean'?Number(value):esc(value))+'"'+(state[key]===value?' selected':'')+'>'+esc(text)+'</option>'
 ).join('')
 return row(title,desc,'<select class="prefSelect" name="'+key+'" aria-label="'+esc(title)+'">'+options+'</select>')
}

// A click on the text or empty space of a single-choice setting opens the
// same native picker as clicking the value. Never intercept nested controls.
function bindPreferenceRows(panel){
 panel.addEventListener('click',e=>{
  if(e.defaultPrevented||e.target.closest('select,input,button,a,summary,label'))return
  const row=e.target.closest('.prefRow')
  if(!row||row.querySelectorAll('select').length!==1)return
  const select=row.querySelector('select:enabled')
  if(!select||row.querySelector('input:not([hidden]),button'))return
  select.focus({preventScroll:true})
  try{select.showPicker?.()}catch{} // Some embedded browsers only allow a tap on the select.
 })
 bindSwitches(panel)
}

// Keep the native range input and its keyboard behavior. Repaint after a
// programmatic reset as well as during pointer/keyboard changes.
function paintRange(input){
 const min=Number(input.min)||0,max=input.max===''?100:Number(input.max)
 const ratio=max>min?(input.valueAsNumber-min)/(max-min):0
 input.classList.add('settingRange')
 input.style.setProperty('--range-fill',ratio*100+'%')
}

// A tap or Space is always handled by the checkbox. A horizontal drag
// previews the thumb locally and commits at most one native change on release.
function bindSwitches(panel){
 let held=null,skip=null
 function clear(){
  if(!held)return
  held.input.style.removeProperty('--switch-shift')
  held.input.removeAttribute('data-dragging')
  held=null
 }
 panel.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0)return
  skip=null
  clear()
  const input=e.target
  if(!input.matches('input[role=switch][type=checkbox]:enabled'))return
  const travel=input.offsetWidth-input.offsetHeight
  if(travel<=0)return
  held={input,travel,id:e.pointerId,x:e.clientX,y:e.clientY,start:input.checked}
  input.setPointerCapture(e.pointerId)
 })
 panel.addEventListener('pointermove',e=>{
  if(!held||held.id!==e.pointerId||held.cancelled)return
  const {input,travel,x,y,start}=held
  const dx=e.clientX-x,dy=e.clientY-y
  if(!held.drag){
   if(Math.max(Math.abs(dx),Math.abs(dy))<5)return
   if(Math.abs(dy)>Math.abs(dx)){held.cancelled=true;return}
   held.drag=true
   input.setAttribute('data-dragging','')
  }
  const pos=Math.max(0,Math.min(travel,(start?travel:0)+dx))
  input.style.setProperty('--switch-shift',pos+'px')
  held.next=pos>=travel/2
 })
 panel.addEventListener('pointerup',e=>{
  if(held?.id!==e.pointerId)return
  const {input,start,drag,next,cancelled}=held
  clear()
  if(!drag&&!cancelled)return
  // The browser can still deliver a compatibility click after pointerup.
  // Suppress it only for this press, never a keyboard or label activation.
  skip=input
  if(!cancelled&&start!==next&&input.isConnected&&input.checked===start)input.click()
 })
 panel.addEventListener('click',e=>{
  if(e.target!==skip||!e.detail)return
  skip=null
  e.preventDefault()
  e.stopImmediatePropagation()
 },true)
 for(const type of ['pointercancel','lostpointercapture']){
  panel.addEventListener(type,e=>{if(e.pointerId===held?.id)clear()})
 }
 panel.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||!held)return
  e.preventDefault()
  e.stopPropagation()
  held.cancelled=true
  held.input.removeAttribute('data-dragging')
  held.input.style.removeProperty('--switch-shift')
 },true)
 panel.addEventListener('close',clear)
 window.addEventListener('blur',clear)
}
