const $=s=>document.querySelector(s),q=$('#q'),dlg=$('dialog'),box=$('#modal'),sug=$('#suggest')
const icons={gallery:'M6 3h15v14H6zM6 14l5-5 4 4 2-2 4 4M16 7h.01M2 7v14h15',mini:'M5 12h14',full:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',paint:'M4 3h16q2 0 2 2v14q0 2-2 2H4q-2 0-2-2V5q0-2 2-2ZM2 17l6-6 5 5 4-4 5 5M15 8h.01',arrow:'M4 12h16m-7-7 7 7-7 7',down:'m6 9 6 6 6-6',group:'m2 8 10-5 10 5-10 5ZM2 12l10 5 10-5M2 16l10 5 10-5',folder:'M3 5h7l2 3h9v12H3Z',plus:'M5 12h14M12 5v14',edit:'m4 15 12-12 5 5-12 12-6 1zM14 5l5 5',more:'M4 12h.5M11.8 12h.5M19.5 12h.5',close:'M6 6l12 12M6 18 18 6',star:'m12 2 3 7 7 .5-5 5 1.5 7-6.5-3.4L5.5 21.5l1.5-7-5-5L9 9Z',check:'m4 13 5 5L20 6'}
function icon(k){return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(k==='more'?3:1.8)+'" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="'+icons[k]+'"/></svg>'}
const esc=t=>String(t).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')

Object.assign(icons,{
 trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
 settings:'M4 6h3m4 0h9M4 12h9m4 0h3M4 18h3m4 0h9 M11 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M17 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M11 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
 book:'M2 5q5-2 10 0 5-2 10 0v15q-5-2-10 0-5-2-10 0ZM12 5v15',
 lens:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0Zm-2 6 6 6',
 globe:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20',
 grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'
})
const storeKey='tablay.config.v1'
const privateHost=window.frameElement?.tablaySession
const readDesktop=()=>privateHost?privateHost.read():localStorage.getItem(storeKey)
const byId=Object.create(null),builtin=Object.create(null)
let state=Core.initial(),groups=[],loading,notice,ready=false
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)')
const motionEnabled=()=>state.motion&&!reducedMotion.matches
const motionEase='cubic-bezier(.22,.76,.24,1)'
function centerDelta(from,to){
 return {x:from.left-to.left+(from.width-to.width)/2,y:from.top-to.top+(from.height-to.height)/2}
}
const installed=id=>Core.installed(state,id)
const hasDesktop=()=>Core.layouts(state).length>0
const styles=()=>[{layout:'minimal',name:'极简模式',symbol:'minimal'},...Core.layouts(state)]
const currentStyleId=()=>state.full?state.layout:'minimal'
function register(entries){
 for(const e of entries)builtin[e.id]=byId[e.id]=e
}
register(BASIC)
function loadCatalog(entries,templates){register(entries);groups=templates}
function ensureCatalog(){
 if(groups.length)return Promise.resolve()
 if(!loading)loading=new Promise((resolve,reject)=>{
  const s=document.createElement('script')
  s.src='catalog.js';s.onload=()=>resolve();s.onerror=()=>{loading=null;reject(Error('平台库加载失败，请重载标签页'))}
  document.head.append(s)
 })
 return loading
}
// Changing a title or reordering an existing entry never creates a repeat.
function repeatBlocked(items,url,item,allow=state.allowRepeats){
 return !allow&&!!url&&!(items.includes(item)&&item.url===url)&&items.some(x=>x.url===url)
}
function site(name,addr){
 const u=new URL(addr.includes('://')?addr:'https://'+addr)
 if(!Core.web(u.href))throw Error()
 return {uid:Core.uid(),name:name.trim()||u.hostname,url:u.href,id:Core.identify(u.href)}
}
function msg(t,undo){
 const el=$('#msg')
 el.textContent=t;el.hidden=false;clearTimeout(notice)
 if(undo){
  const b=document.createElement('button')
  const version=saved,tracked=LayoutHistory.record(undo)
  b.textContent='撤销'
  b.onclick=()=>{
   if(saved!==version||readDesktop()!==version)return msg('配置已更改，无法撤销旧操作')
   if(tracked)return LayoutHistory.step()
   undo()
   if(draw())el.hidden=true
  }
  el.append(b)
 }
 notice=setTimeout(()=>el.hidden=true,5200)
}
function pop(title,content){
 hidePanel();$('h2').textContent=title;box.innerHTML=content
 if(!dlg.open)dlg.showModal()
 box.scrollTop=0
}
function img(e){return e?.icon?'<img draggable="false" class="mini'+(e.id==='github'?' darkMark':'')+'" alt="" loading="lazy" decoding="async" src="'+esc(e.icon)+'">':icon('globe')}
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
function closeLocalAction(){
 document.querySelector('.localAction:popover-open')?.hidePopover()
}
window.addEventListener('resize',closeLocalAction)
document.addEventListener('scroll',closeLocalAction,true)

let opened=null,organizing=false,drag=null
const current=()=>state.pages[state.page]
function finish(text,undo){
 if(!draw())return false
 dlg.close()
 if(text)msg(text,undo)
 return true
}
const homeIndex=()=>state.home?Math.max(0,state.pages.findIndex(p=>p.uid===state.home.uid)):0
function organize(on){
 if(on&&choosing)toggleSelect()
 if(!on&&organizing){
  Minimal.cancelGesture()
  if(!Core.lite){
   DeskBatch.clear()
   if(drag)cancelDrag()
   Directory.cancelResize()
  }
 }
 if(organizing!==on)LayoutHistory.editSession(on)
 organizing=on
 Minimal.focusEdit()
 LayoutHistory.sync()
 if(!Core.lite){PhoneEdit.sync();syncAddSheets();PhoneEdit.sync()}
 if(on){
  hidePanel()
  if(!Core.lite)Directory.dismiss()
 }
 document.body.classList.toggle('managing',on)
 for(const el of [q,$('#go'),$('#engine'),$('#cornerSettings'),$('#folderTitle'),$('#folderRename')])if(el)el.inert=on
 for(const child of $('#nowPlaying').children)child.inert=on
 for(const child of document.querySelectorAll('main .miniSearch:not(form)>:not(.sizeEdge),main .miniPlayer>button'))child.inert=on
 syncMenuPlugins()
 const toggle=$('#editMode')
 toggle.setAttribute('aria-pressed',String(on))
 toggle.innerHTML=icon(on?'check':'edit')+(on?'退出编辑模式':'编辑模式')
}
function focusSearch(){
 if(q.form.hidden)return
 if(!Core.lite&&DesktopWidgets.active()){
  const sheet=DesktopWidgets.focusLocal()
  const rect=q.form.getBoundingClientRect()
  if(sheet&&(pages.children[sheetIndex]!==sheet||rect.bottom<=0||rect.top>=innerHeight))goPage([...pages.children].indexOf(sheet),false)
 }
 q.focus({preventScroll:true})
}

// Keep only the affected layout data. No wallpaper, icon cache or browser
// bookmarks are retained. A write outside this history invalidates the chain.
const LayoutHistory=(()=>{
 const past=[],future=[]
 const back=$('#layoutUndo'),next=$('#layoutRedo')
 icons.history='M9 5 3 11l6 6M3 11h11a6 6 0 0 1 6 6v2'
 back.innerHTML=next.innerHTML=icon('history')
 back.onclick=()=>step()
 next.onclick=()=>step(true)
 let revision=0,latest=0,session
 const pageKeys=['pages','home','barOnly','placements']
 const widgetKeys=['minimal','desktopPosition','desktopStyle','brand','tabletBrand','directoryBrand','hiddenWidgets','placements']
 const sessionKeys=[...new Set([...pageKeys,...widgetKeys,'iconStyle'])]
 const historyKeys={pages:pageKeys,widgets:widgetKeys,session:sessionKeys,iconStyle:['iconStyle']}
 // Keep a reference to the last saved version. Opening the editor must
 // not clone or serialize thousands of icons, even for an empty edit.
 function editSession(on){
  session=on&&currentStyleId()==='tablet'&&saved?
   {owner:state,raw:saved,page:state.page,part:currentPart(),last:revision}:null
 }
 function canRestore(){
  return organizing&&session?.owner===state&&session.last===revision&&saved!==session.raw&&currentStyleId()==='tablet'
 }
 function restoreSession(){
  if(!canRestore()||drag||choosing)return
  if(readDesktop()!==saved)return reportSaveError('其他页面已修改桌面，请重试。')
  const undo=capture('session',state.page,null,currentPart())
  const original=Core.validate(JSON.parse(session.raw),TARGET_INDEX)
  Minimal.cancelGesture()
  DeskBatch.clear()
  closeFolder()
  for(const key of sessionKeys){
   if(key in original)state[key]=original[key]
   else delete state[key]
  }
  state.page=session.page
  parts.set(current(),session.part)
  if(draw())msg('已恢复编辑前的布局',undo)
 }
 function sync(){
  back.hidden=next.hidden=!organizing||latest!==revision||!(past.length||future.length)
  back.disabled=!past.length
  next.disabled=!future.length
 }
 function changed(){
  revision++
  sync()
 }
 function capture(kind='widgets',page=state.page,folder=opened,part=0){
  const data={}
  const keys=historyKeys[kind]
  for(const k of keys)data[k]=state[k]
  if(kind==='pages'||kind==='session'){
   rememberFolder()
   data.page=page
   data.part=part
   data.folder=folder?.uid
   data.scroll=folder?folderOffsets.get(folder)||0:0
  }
  return checkpoint(JSON.stringify(data),keys,kind,revision)
 }
 function checkpoint(raw,keys,kind,start){
  const restorePages=kind==='pages'||kind==='session'
  function restore(){
   const data=JSON.parse(raw)
   if(restorePages){LiveBar.leave();closeFolder()}
   for(const k of keys){
    if(k in data)state[k]=data[k]
    else delete state[k]
   }
   if(restorePages){
    state.page=data.page
    parts.set(current(),data.part)
    if(data.folder){
     opened=folders().find(x=>x.uid===data.folder)||null
     if(opened)folderOffsets.set(opened,data.scroll)
    }
   }
  }
  return Object.assign(restore,{kind,start,cost:raw.length})
 }
 function push(stack,action){
  stack.push(action)
  let cost=stack.reduce((n,x)=>n+x.cost,0)
  while(stack.length>1&&(stack.length>16||cost>2000000))cost-=stack.shift().cost
  if(session&&session.last===action.start)session.last=revision
  latest=revision
  sync()
 }
 function record(action){
  if(!action?.kind||action.start===revision)return false
  if(action.start!==latest)past.length=0
  future.length=0
  push(past,action)
  return true
 }
 function step(redo=false){
  const from=redo?future:past
  if(!from.length||drag||choosing||latest!==revision||readDesktop()!==saved)return false
  const action=from.at(-1)
  Minimal.cancelGesture()
  if(!Core.lite)DeskBatch.clear()
  const inverse=action.kind==='pages'?snapshot():action.kind==='session'?capture('session',state.page,null,currentPart()):capture(action.kind)
  action()
  if(action.kind==='iconStyle'?commitView(applyIconStyle):draw()){
   from.pop()
   push(redo?past:future,inverse)
   $('#msg').hidden=true
  }
  return true
 }
 function keys(e){
  if(!(e.ctrlKey||e.metaKey)||e.altKey||e.target.closest('input,textarea,select,[contenteditable]'))return false
  if(e.code!=='KeyZ'&&e.code!=='KeyY')return false
  if(!step(e.shiftKey||e.code==='KeyY'))return false
  e.preventDefault()
  return true
 }
 function commit(label,apply,render=paint){
  if(!organizing||drag||currentStyleId()!=='tablet')return false
  if(readDesktop()!==saved)return reportSaveError('其他页面已修改桌面，请重试。')
  const undo=snapshot()
  apply()
  DeskBatch.clear()
  if(!commitView(render))return false
  if(label)msg(label,undo)
  else record(undo)
  return true
 }
 return {capture,record,commit,changed,sync,keys,step,editSession,canRestore,restoreSession}
})()
