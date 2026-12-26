const $=s=>document.querySelector(s),q=$('#q'),dlg=$('dialog'),box=$('#modal'),sug=$('#suggest')
const esc=t=>String(t).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
Object.assign(icons,{
 gallery:symbol20('M6.4 2.4h10.4q1.6 0 1.6 1.6v9.6q0 1.6-1.6 1.6H6.4q-1.6 0-1.6-1.6V4q0-1.6 1.6-1.6ZM4.8 12.8l3.8-3.9 3 3 2.6-2.6 4.2 4.2M13.2 6.1h.25M1.6 6.4v10.4q0 1.6 1.6 1.6h11.2'),
 mini:symbol20('M4 10h12'),
 arrow:symbol20('M2.4 10h15.2M12 4.4l5.6 5.6-5.6 5.6'),
 group:symbol20('m1.6 6 8.4-4 8.4 4-8.4 4ZM1.6 10l8.4 4 8.4-4M1.6 14l8.4 4 8.4-4'),
 folder:symbol20('M1.6 4h6.8l2.4 2.4h7.6V16H1.6Z'),
 more:symbol20('M3.6 10h.1M10 10h.1M16.4 10h.1',3),
 star:symbol20('m10 1.6 2.6 5.6 5.8.6-4.2 4.2 1 6-5.2-2.8L4.8 18l1-6-4.2-4.2 5.8-.6Z'),
 book:symbol20('M10 4C7.7 2.6 4 2.4 1.6 3.2v13.6C4 16 7.7 16.2 10 17.6c2.3-1.4 6-1.6 8.4-.8V3.2C16 2.4 12.3 2.6 10 4v13.6'),
 grid:symbol20('M2.4 2.4h5.6V8H2.4zM12 2.4h5.6V8H12zM2.4 12H8v5.6H2.4zM12 12h5.6v5.6H12z')
})
icons.full=icons.grid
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
 if(groups.length||!RuntimeProfile.needs('catalog'))return Promise.resolve()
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
  if(workspace){
   deskBatch()?.clear()
   if(drag)cancelDrag()
   if(feature('directory'))Directory.cancelResize()
  }
 }
 if(organizing!==on)LayoutHistory.editSession(on)
 organizing=on
 Minimal.focusEdit()
 LayoutHistory.sync()
 if(feature('full')){PhoneEdit.sync();syncAddSheets();PhoneEdit.sync()}
 if(on){
  hidePanel()
  if(workspace)DeskContext.dismiss()
 }
 document.body.classList.toggle('managing',on)
 for(const el of [q,$('#go'),$('#engine'),$('#cornerSettings')])if(el)el.inert=on
 for(const el of [$('#folderTitle'),$('#folderRename')])if(el)el.inert=on&&currentStyleId()!=='tablet'
 for(const child of $('#nowPlaying')?.children||[])child.inert=on
 for(const child of document.querySelectorAll('main .miniSearch:not(form)>:not(.sizeEdge),main .miniPlayer>button'))child.inert=on
 syncMenuPlugins()
 const toggle=$('#editMode')
 toggle.setAttribute('aria-pressed',String(on))
 toggle.innerHTML=icon(on?'check':'edit')+(on?'退出编辑模式':'编辑模式')
}
function focusSearch(){
 if(q.form.hidden)return
 if(feature('full')&&DesktopWidgets.active()){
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
 back.innerHTML=next.innerHTML=icon('history')
 back.onclick=()=>step()
 next.onclick=()=>step(true)
 let revision=0,latest=0,session
 const pageKeys=['pages','home','barOnly','placements']
 const widgetKeys=['minimal','desktopPosition','desktopStyle','sharedClockStyle','brand','tabletBrand','directoryBrand','hiddenWidgets','placements','widgetTargets']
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
   if(restorePages){deskBar()?.leave();closeFolder()}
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
  if(workspace)deskBatch()?.clear()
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
