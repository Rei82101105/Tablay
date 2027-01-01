const $=s=>document.querySelector(s),q=$('#q'),dlg=$('dialog'),box=$('#modal'),sug=$('#suggest')
const esc=t=>String(t).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')

const configStore=createConfigStore(()=>localStorage,raw=>PaperMedia.retire(raw))
const {key:storeKey,read:readConfig}=configStore
const configRepository=createConfigRepository(configStore,{
 storage:()=>localStorage,database:createConfigDatabase(),model:ConfigBlocks,uid:Core.uid,enabled:!Platform.via,
 maintenance:Platform.via?undefined:createConfigMaintenance()
})
const byId=Object.create(null),builtin=byId
for(const item of BASIC)byId[item.id]=item
let state=Core.initial(),ready=false,saved=null,notice,organizing=false
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)')
const widgetVisible=id=>!state.hiddenWidgets.includes('minimal.'+id)
function msg(text,undo){
 const el=$('#msg')
 el.textContent=text
 el.hidden=false
 clearTimeout(notice)
 if(undo){
  const b=document.createElement('button')
  const version=saved
  b.textContent='撤销'
  b.onclick=()=>{
   if(saved!==version||readConfig()!==version)return msg('配置已更改，无法撤销旧操作')
   undo()
  }
  el.append(b)
 }
 notice=setTimeout(()=>el.hidden=true,5200)
}

function organize(on){
 if(!on)Minimal.cancelGesture()
 organizing=on
 Minimal.focusEdit()
 if(on)hidePanel()
 document.body.classList.toggle('managing',on)
 for(const el of [q,$('#go'),$('#engine'),$('#cornerSettings')])if(el)el.inert=on
 LayoutHistory.sync()
 syncMenu()
}

// Only geometry and visibility are undoable. Other writes invalidate this history.
const LayoutHistory=(()=>{
 const past=[],future=[]
 const back=$('#layoutUndo'),next=$('#layoutRedo')
 let latest
 back.innerHTML=next.innerHTML=icon('history')
 back.onclick=()=>step()
 next.onclick=()=>step(true)
 function sync(){
  back.hidden=next.hidden=!organizing||latest!==saved||!(past.length||future.length)
  back.disabled=!past.length
  next.disabled=!future.length
 }
 function capture(){
  const {brand,minimal,hiddenWidgets}=state
  return {previous:saved,layout:structuredClone({brand,minimal,hiddenWidgets})}
 }
 function record(snapshot){
  if(snapshot.previous===saved)return
  if(snapshot.previous!==latest)past.length=0
  future.length=0
  past.push(snapshot.layout)
  if(past.length>16)past.shift()
  latest=saved
  sync()
 }
 function step(redo=false){
  const from=redo?future:past
  if(!from.length||Minimal.dragging||latest!==saved||readConfig()!==saved)return false
  const inverse=capture().layout
  Object.assign(state,from.at(-1))
  if(!draw())return false
  from.pop()
  ;(redo?past:future).push(inverse)
  latest=saved
  sync()
  $('#msg').hidden=true
  return true
 }
 function keys(e){
  if(!(e.ctrlKey||e.metaKey)||e.altKey||e.target.closest('input,textarea,select,[contenteditable]'))return false
  if(e.code!=='KeyZ'&&e.code!=='KeyY')return false
  if(!step(e.shiftKey||e.code==='KeyY'))return false
  e.preventDefault()
  return true
 }
 return {capture,record,sync,keys,step}
})()
