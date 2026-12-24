function syncMenuPlugins(){
 const clock=$('#clock'),desktop=installed('full')
 clock.title=desktop?'切换极简与桌面 · Alt + M':''
 clock.style.cursor=desktop?'':'default'
 if(desktop){
  clock.tabIndex=0
  clock.setAttribute('role','button')
 }else{
  clock.removeAttribute('tabindex')
  clock.removeAttribute('role')
 }
 $('#switchMode').hidden=!desktop
 $('#deskTools').hidden=!desktop||!state.full||LiveBar.active()
 syncImportButton()
 $('#adjustLayout').innerHTML=icon('layout')+(installed('clock')?'调整时钟与搜索框':'调整搜索框')
}
// Keep native copy/paste for text fields. The rest of the launcher owns right-click.
function setupMenu(){
 const menu=$('#deskMenu')
 const controls=()=>Array.from(menu.querySelectorAll('button')).filter(b=>b.offsetWidth)
 const busy=()=>studio.open||dlg.open||opened||drag||window.TablayOmni?.active?.()
 const blank=target=>!busy()&&!target.closest('form,button,a,input,select,textarea,dialog,#deskMenu,#nowPlaying,#tray,#msg')
 let hold,returnTo,swallowUntil=0
 const clock=$('#clock')
 clock.onclick=()=>{if(installed('full')&&!busy()&&performance.now()>=swallowUntil)switchView()}
 clock.onkeydown=e=>{
  if(e.key==='Enter'||e.key===' '){e.preventDefault();if(!e.repeat)clock.click()}
 }
 $('#adjustLayout').onclick=()=>settings('minimal')
 $('#switchMode').onclick=()=>switchView()
 icons.newScreen='M13 4H4v16h16v-9M18 2v8m-4-4h8'
 $('#newPage').insertAdjacentHTML('afterbegin',icon('newScreen'))
 $('#newPage').onclick=createDesktop
 $('#deletePage').onclick=()=>deleteDesktop()
 $('#setHome').onclick=setCurrentHome
 $('#tidyDesktop').insertAdjacentHTML('afterbegin',icon('layout'))
 $('#tidyDesktop').onclick=tidyDesktop
 $('#gridMode').onclick=()=>{state.snapGrid=!state.snapGrid;draw()}
 $('#doneEditing').onclick=()=>choosing?toggleSelect():organize(false)
 function close(restore=false){
  if(menu.hidden)return
  menu.hidden=true
  if(restore&&returnTo?.isConnected)returnTo.focus({preventScroll:true})
 }
 function show(x,y,keyboard=false){
  if(busy())return
  hidePanel()
  if(menu.hidden)returnTo=document.activeElement
  $('#switchMode').innerHTML=icon(state.full?'minimal':'grid')+(state.full?'切回极简':state.layout==='tablet'?'显示桌面':'显示导航')+'<kbd>Alt + M</kbd>'
  syncMenuPlugins()
  const remove=pageRemoval(current())
  $('#deletePage').hidden=!remove
  $('#deletePage').innerHTML=icon('trash')+remove
  const active=isHomeScreen()
  $('#setHome').innerHTML=icon('home')+'设为主屏'+(active?icon('check'):'')
  $('#setHome').setAttribute('aria-checked',String(active))
  $('#tidyDesktop').hidden=state.layout!=='tablet'||!state.snapGrid||!current().items.length
  $('#gridMode').hidden=state.layout!=='tablet'
  $('#gridMode').innerHTML=icon('grid')+'对齐网格'+(state.snapGrid?icon('check'):'')
  $('#gridMode').setAttribute('aria-checked',String(state.snapGrid))
  $('#multi').innerHTML=icon('group')+(choosing?'取消多选':'多选搜索')
  menu.hidden=false
  menu.style.left=Math.max(8,Math.min(x,innerWidth-menu.offsetWidth-8))+'px'
  menu.style.top=Math.max(8,Math.min(y,innerHeight-menu.offsetHeight-8))+'px'
  if(keyboard)controls()[0].focus()
 }
 menu.addEventListener('click',e=>{if(e.target.closest('button'))close(true)},true)
 document.addEventListener('contextmenu',e=>{
  if(menu.contains(e.target)){e.preventDefault();return}
  if(e.defaultPrevented||e.composedPath().some(el=>el.matches?.('input:not([type=checkbox]):not([type=radio]),textarea,[contenteditable=true]')))return
  e.preventDefault()
  if(opened&&!studio.open&&!dlg.open)return Directory.context(e,opened)
  if(busy())return
  clearTimeout(hold)
  show(e.clientX,e.clientY)
 })
 document.addEventListener('keydown',e=>{
  if(busy()||e.isComposing)return
  if((e.key==='ContextMenu'||e.shiftKey&&e.key==='F10')&&blank(e.target)){
   e.preventDefault();show(innerWidth/2,innerHeight/2,true);return
  }
  if(menu.hidden)return
  const items=controls(),n=items.indexOf(document.activeElement)
  const next={ArrowDown:n+1,ArrowUp:n<0?items.length-1:n-1,Home:0,End:items.length-1}
  if(Object.hasOwn(next,e.key)){
   e.preventDefault();items[(next[e.key]+items.length)%items.length].focus()
  }else if(e.key==='Escape'){e.preventDefault();close(true)}
  else if(e.altKey||e.key==='/')close()
 },true)
 document.addEventListener('focusin',e=>{if(!menu.contains(e.target))close()})
 let start
 document.addEventListener('pointerdown',e=>{
  clearTimeout(hold)
  if(!menu.contains(e.target))close()
  if(e.isPrimary&&e.pointerType!=='mouse')swallowUntil=0
  if(!e.isPrimary||e.pointerType==='mouse'||!blank(e.target)||e.target.closest('#directory'))return
  start={x:e.clientX,y:e.clientY}
  hold=setTimeout(()=>{
   swallowUntil=performance.now()+750
   show(start.x+6,start.y+6)
  },500)
 })
 document.addEventListener('pointermove',e=>{
  if(start&&Math.hypot(e.clientX-start.x,e.clientY-start.y)>9)clearTimeout(hold)
 })
 for(const name of ['pointerup','pointercancel'])document.addEventListener(name,()=>{clearTimeout(hold);start=null})
 document.addEventListener('click',e=>{
  if(performance.now()<swallowUntil){e.preventDefault();e.stopPropagation()}
  swallowUntil=0
 },true)
 for(const name of ['blur','resize'])window.addEventListener(name,()=>{clearTimeout(hold);close()})
}
