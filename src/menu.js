function syncMenuPlugins(){
 const desktop=hasDesktop()&&!privateHost
 for(const widget of document.querySelectorAll('main .miniClock,main .miniBrand'))WidgetSwitch.sync(widget)
 $('#switchMode').hidden=!desktop
 $('#deskModes').hidden=!desktop
 $('#editMode').hidden=!!(state.full&&Core.desktopFor(state.layout)?.community&&moduleFor(state.layout)?.selfManaged)
 $('#deskTools').hidden=!hasDesktop()||!state.full||Core.desktopFor(state.layout).community||!!(RuntimeProfile.needs('bar')&&LiveBar.active())
 if(feature('bookmarks'))syncImportButton()
 // Keep user preferences separate from plugin availability and edit actions.
 $('#deskMenu').classList.toggle('compactMenu',state.menuItems.every(id=>Core.defaultMenu.includes(id)))
 for(const id of Object.keys(Core.menuItems)){
  const item=$('#'+id)
  if(!item)continue
  const row=id==='importToolbar'&&$('#bookmarkIconMode')?item.parentElement:item
  row.toggleAttribute('data-menu-off',!state.menuItems.includes(id))
 }
}
// Keep native copy/paste for text fields. The rest of the launcher owns right-click.
function setupMenu(){
 const menu=$('#deskMenu')
 const trigger=$('#deskModes'),modes=$('#modeMenu')
 const inside=target=>menu.contains(target)||modes.contains(target)
 const controls=(panel=menu)=>Array.from(panel.querySelectorAll('button')).filter(b=>b.offsetWidth&&!b.disabled)
 const busy=()=>studio.open||dlg.open||opened||drag||window.TablayOmni?.active?.()
 const blank=target=>!busy()&&!target.closest('form,button,a,input,select,textarea,dialog,#deskMenu,#modeMenu,#nowPlaying,#tray,#msg')
 let hold,returnTo,swallowUntil=0
 const clock=$('#clock')
 for(const widget of [clock,Brand.widget].filter(Boolean)){
  widget.onclick=e=>{if(!busy()&&performance.now()>=swallowUntil)WidgetSwitch.activate(e.currentTarget)}
  widget.onkeydown=e=>{
   if(e.key==='Enter'||e.key===' '){e.preventDefault();if(!e.repeat)e.currentTarget.click()}
  }
 }
 if(RuntimeProfile.needs('desktops'))$('#switchMode').onclick=()=>switchView()
 $('#editMode').onclick=()=>organize(!organizing)
 const restore=$('#restoreIcons')
 restore.insertAdjacentHTML('afterbegin',icon('restore'))
 restore.onclick=Widgets.restoreIcons
 if(RuntimeProfile.needs('folders')){
  icons.newScreen='M13 4H4v16h16v-9M18 2v8m-4-4h8'
  $('#newPage').insertAdjacentHTML('afterbegin',icon('newScreen'))
  $('#newPage').onclick=createDesktop
  $('#deletePage').onclick=()=>deleteDesktop()
  $('#setHome').onclick=setCurrentHome
 }
 if(feature('full')){
  $('#tidyDesktop').insertAdjacentHTML('afterbegin',icon('layout'))
  $('#tidyDesktop').onclick=tidyDesktop
  $('#gridMode').onclick=()=>{state.snapGrid=!state.snapGrid;draw()}
 }
 $('#doneEditing').onclick=()=>choosing?toggleSelect():organize(false)
 // A sibling surface keeps the flyout clear of the main menu's scroll clip.
 const currentMode=currentStyleId
 trigger.innerHTML=icon('group')+'桌面模式'+icon('right')
 function fillModes(){
  modes.replaceChildren()
  for(const {layout,name,symbol} of styles()){
   const item=document.createElement('button')
   item.dataset.viewMode=layout
   item.setAttribute('role','menuitemradio')
   item.innerHTML=icon(symbol)+esc(name)+icon('check')
   item.tabIndex=-1
   item.onclick=()=>{
    close(true)
    if(layout!==currentMode())view(layout!=='minimal',layout)
   }
   modes.append(item)
  }
 }
 let hoverTimer
 function hideModes(){
  clearTimeout(hoverTimer)
  modes.hidden=true
  trigger.setAttribute('aria-expanded','false')
 }
 function showModes(keyboard=false){
  clearTimeout(hoverTimer)
  if(menu.hidden||!trigger.offsetWidth)return
  fillModes()
  for(const item of modes.children)item.setAttribute('aria-checked',String(item.dataset.viewMode===currentMode()))
  trigger.setAttribute('aria-expanded','true')
  modes.hidden=false
  const parent=menu.getBoundingClientRect(),row=trigger.getBoundingClientRect()
  const w=modes.offsetWidth,h=modes.offsetHeight
  const right=parent.right+3,left=parent.left-w-3
  let x=right
  // Align the first option with the trigger, including when the menu has scrolled.
  let y=row.top-modes.firstElementChild.offsetTop
  if(right+w>innerWidth-8){
   if(left>=8)x=left
   else{
    x=Math.min(innerWidth-w-8,parent.right-w)
    // Keep the other actions tappable when a narrow display has no room at either side.
    if(parent.bottom+3+h<=innerHeight-8)y=parent.bottom+3
    else if(parent.top>=h+11)y=parent.top-h-3
    else y=innerHeight-row.bottom>=row.top?row.bottom+3:row.top-h-3
   }
  }
  modes.style.left=Math.max(8,x)+'px'
  modes.style.top=Math.max(8,Math.min(y,innerHeight-h-8))+'px'
  if(keyboard)modes.querySelector('[aria-checked=true]').focus()
 }
 trigger.onclick=e=>e.pointerType==='touch'&&!modes.hidden?hideModes():showModes(e.detail===0)
 trigger.onpointerenter=e=>{
  clearTimeout(hoverTimer)
  if(e.pointerType==='mouse'&&modes.hidden)hoverTimer=setTimeout(showModes,180)
 }
 trigger.onpointerleave=()=>clearTimeout(hoverTimer)
 menu.onpointerover=e=>{
  if(e.pointerType==='mouse'&&!modes.hidden&&!trigger.contains(e.target)&&e.target.closest('button')){
   clearTimeout(hoverTimer)
   hoverTimer=setTimeout(hideModes,180)
  }
 }
 modes.onpointerenter=()=>clearTimeout(hoverTimer)
 menu.onscroll=hideModes
 function close(restore=false){
  hideModes()
  if(menu.hidden)return
  menu.hidden=true
  picker.setAttribute('aria-expanded','false')
  if(restore&&returnTo?.isConnected)returnTo.focus({preventScroll:true})
 }
 const syncSize=$('#syncSize'),actions=$('#layoutActions'),picker=$('#editWidgets')
 picker.innerHTML=icon('plus')
 picker.onclick=e=>{
  const r=picker.getBoundingClientRect()
  if(!menu.hidden)return close()
  show(r.right-184,r.bottom+7,e.detail===0)
  picker.setAttribute('aria-expanded','true')
 }
 function positionMenu(x,y,keyboard){
  menu.hidden=false
  menu.scrollTop=0
  menu.style.left=Math.max(8,Math.min(x,innerWidth-menu.offsetWidth-8))+'px'
  menu.style.top=Math.max(8,Math.min(y,innerHeight-menu.offsetHeight-8))+'px'
  if(keyboard)controls()[0]?.focus()
 }
 function editActions(target,x,y){
  const widget=Widgets.context(target)
  delete menu.dataset.submenu
  delete menu.dataset.widgetKind
  menu.setAttribute('aria-label',widget?.entry.name||'桌面操作')
  actions.replaceChildren()
  actions.hidden=!organizing&&!widget
  if(actions.hidden)return
  if(widget)menu.dataset.widgetKind=widget.entry.id
  const owner=state,layout=currentStyleId(),editing=organizing
  function add(label,symbol,run,options={}){
   const b=document.createElement('button')
   for(const key of ['remove','restore','widget','mark'])if(options[key])b.dataset[key]=options[key]
   if(options.checked!=null)b.setAttribute('aria-pressed',String(options.checked))
   if(options.next)b.dataset.next='true'
   b.innerHTML=icon(symbol)+'<span>'+esc(label)+'</span>'+
    (options.value?'<small>'+esc(options.value)+'</small>':'')+
    (options.next&&!options.back?icon('right'):options.checked?icon('check'):'')
   if(options.mark){
    const logo=new Image()
    logo.className='markPreview';logo.alt=label
    logo.src=Brand.source(options.mark)
    b.setAttribute('aria-label',label)
    b.querySelector('span').replaceChildren(logo)
    b.querySelector('svg').remove()
   }
   b.onclick=e=>{
    if(editing!==organizing||state!==owner||currentStyleId()!==layout||
       widget&&(!widget.el.isConnected||widget.entry!==Widgets.context(widget.el)?.entry||
        widget.row&&DesktopWidgets.item(widget.el)!==widget.row))return close()
    if(options.next){
     actions.replaceChildren()
     if(widget){
      menu.dataset.submenu=''
      const back=add('返回','left',()=>{},{next:true,back:true})
      back.dataset.back=''
      back.onclick=event=>show(x,y,event.detail===0,target)
     }
     run()
     positionMenu(x,y,e.detail===0)
    }else run()
   }
   actions.append(b)
   return b
  }
  if(feature('full')&&target?.closest('.app'))DeskBatch.clear()
  Widgets.actions(target,add,x,y,widget)
 }

 function show(x,y,keyboard=false,target=null){
  if(busy())return
  hideModes()
  hidePanel()
  editActions(target,x,y)
  restore.hidden=organizing||!Widgets.hasMissingIcons()
  const widget=organizing&&hasDesktop()&&target?.closest('.miniClock,.miniSearch')
  syncSize.hidden=!widget
  if(widget){
   const isClock=widget.classList.contains('miniClock')
   if(isClock&&state.sharedClockStyle)syncSize.hidden=true
   syncSize.innerHTML=icon('layout')+(state.full?'使用极简模式的尺寸':'将尺寸同步到桌面')
   syncSize.onclick=()=>Minimal.syncSize(isClock,widget)
  }
  if(menu.hidden)returnTo=document.activeElement
  if(hasDesktop())$('#switchMode').innerHTML=icon(state.full?'minimal':'grid')+(state.full?'切回极简':'显示'+Core.desktopFor(state.layout).name)+'<kbd>Alt + M</kbd>'
  syncMenuPlugins()
 if(RuntimeProfile.needs('folders')){
   const remove=pageRemoval(current())
   $('#deletePage').hidden=!remove
   $('#deletePage').innerHTML=icon('trash')+remove
   const active=isHomeScreen()
   $('#setHome').innerHTML=icon('home')+'设为主屏'+(active?icon('check'):'')
   $('#setHome').setAttribute('aria-checked',String(active))
 }
 if(feature('full')){
   $('#tidyDesktop').hidden=state.layout!=='tablet'||!state.snapGrid||!current().items.length
   $('#gridMode').hidden=state.layout!=='tablet'
   $('#gridMode').innerHTML=icon('grid')+(state.snapGrid?'切换到自由摆放':'切换到对齐网格')
 }
 if(feature('omni'))$('#multi').innerHTML=icon('group')+(choosing?'取消多选':'多选搜索')
  positionMenu(x,y,keyboard)
 }
 menu.addEventListener('click',e=>{
  if(e.target.closest('button:not([data-next])')&&!trigger.contains(e.target))close(true)
 },true)
 // Layout editing owns clicks on tiles, including native bookmark links.
 // Keep paging and drag events available, but never follow a link or edit its URL.
 for(const type of ['click','auxclick'])document.addEventListener(type,e=>{
  if(!organizing||!e.target.closest('main :is(.launch,.siteLink,#dirLive,.dirPath button)'))return
  e.preventDefault()
  e.stopPropagation()
  const tile=e.target.closest('#pages .app,#inside .app')
  if(type!=='click'||!tile||currentStyleId()!=='tablet'||drag||
     (e.detail&&performance.now()<skipClick&&tile===lastDragged))return
  // Folder faces still navigate in edit mode. Keep multi-selection on
  // their corner buttons and on Ctrl/Cmd-click, including on touch screens.
  if(tile.item.items&&!e.ctrlKey&&!e.metaKey){
   DeskBatch.clear()
   openFolder(tile.item,tile.querySelector('.launch'))
  }else if(!opened)DeskBatch.toggle(tile)
 },true)
 document.addEventListener('contextmenu',e=>{
  if(feature('full')&&pageSwipe.holding()&&e.pointerType!=='mouse'){
   e.preventDefault();e.stopPropagation();return
  }
  if(!organizing||busy()||inside(e.target))return
  e.preventDefault()
  e.stopPropagation()
  show(e.clientX,e.clientY,false,e.target)
 },true)
 document.addEventListener('contextmenu',e=>{
  if(inside(e.target)){e.preventDefault();return}
  if(e.defaultPrevented||e.composedPath().some(el=>el.matches?.('input:not([type=checkbox]):not([type=radio]),textarea,[contenteditable=true]')))return
  e.preventDefault()
  if(opened&&!studio.open&&!dlg.open){
   clearTimeout(hold)
   return DeskContext.context(e,opened)
  }
  if(busy())return
  clearTimeout(hold)
  const widget=Widgets.context(e.target)
  if(widget&&e.pointerType==='touch')swallowUntil=performance.now()+750
  show(e.clientX,e.clientY,false,widget?.el)
 })
 document.addEventListener('keydown',e=>{
  if(busy()||e.isComposing)return
  if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10'){
   const widget=Widgets.context(e.target)
   if(!organizing&&!widget&&!blank(e.target))return
   const rect=widget?.el.getBoundingClientRect()
   e.preventDefault();e.stopPropagation()
   show(rect?rect.x+rect.width/2:innerWidth/2,rect?rect.y+rect.height/2:innerHeight/2,true,e.target);return
  }
  if(menu.hidden)return
  if((e.key==='ArrowLeft'||e.key==='Escape')&&menu.hasAttribute('data-submenu')){
   e.preventDefault();actions.querySelector('[data-back]').click();return
  }
  if(e.key==='ArrowRight'&&actions.contains(e.target)&&e.target.matches('[data-next]:not([data-back])')){
   e.preventDefault();e.target.click();return
  }
  if(!modes.hidden&&(e.key==='Escape'||e.key==='ArrowLeft')){
   e.preventDefault();hideModes();trigger.focus({preventScroll:true});return
  }
  if(e.key==='ArrowRight'&&(document.activeElement===trigger||!modes.hidden)){
   e.preventDefault();showModes(true);return
  }
  const items=controls(modes.hidden?menu:modes),n=items.indexOf(document.activeElement)
  const next={ArrowDown:n+1,ArrowUp:n<0?items.length-1:n-1,Home:0,End:items.length-1}
  if(Object.hasOwn(next,e.key)){
   e.preventDefault();items[(next[e.key]+items.length)%items.length].focus()
  }else if(e.key==='Escape'){e.preventDefault();close(true)}
  else if(e.altKey||e.key==='/')close()
 },true)
 document.addEventListener('focusin',e=>{
  if(!inside(e.target)&&e.target!==picker)close()
  else if(menu.contains(e.target)&&e.target!==trigger)hideModes()
 })
 let start
 document.addEventListener('pointerdown',e=>{
  clearTimeout(hold)
  if(!inside(e.target)&&!picker.contains(e.target))close()
  if(e.isPrimary&&e.pointerType!=='mouse')swallowUntil=0
  if(!e.isPrimary||e.pointerType==='mouse'||feature('full')&&pageSwipe.holding())return
  const folder=opened&&!drag&&!organizing&&e.target.closest('#tray')&&!e.target.closest('button,a,input,.app')?opened:null
  const history=e.target.closest('#layoutUndo')&&LayoutHistory.canRestore()
  const directory=e.target.closest('#directory')
  const widget=!busy()&&!organizing&&Widgets.context(e.target)
  if(!history&&!folder&&!widget&&(!blank(e.target)||directory&&(!Core.via||e.target.closest('.dirResize'))))return
  start={x:e.clientX,y:e.clientY}
  hold=setTimeout(()=>{
   if(history&&!LayoutHistory.canRestore()||widget&&(!widget.el.isConnected||organizing))return
   if(folder&&(folder!==opened||drag||dlg.open))return
   swallowUntil=performance.now()+750
   // WebView may not fire contextmenu on a non-interactive part of the directory.
   if(directory&&(!$('#dirMenu').hidden||busy()||directory.hidden))return
   if(folder||directory)(directory||e.target).dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:start.x,clientY:start.y}))
   else show(start.x+6,start.y+6,false,widget?.el)
  },500)
 })
 document.addEventListener('pointermove',e=>{
  if(start&&Math.hypot(e.clientX-start.x,e.clientY-start.y)>9){
   clearTimeout(hold)
   start=null
  }
 })
 for(const name of ['pointerup','pointercancel'])document.addEventListener(name,()=>{clearTimeout(hold);start=null})
 // Touch release can synthesize a mouse press on Undo. Keep focus from
 // dismissing the menu just opened by that same long press.
 document.addEventListener('mousedown',e=>{
  if(performance.now()<swallowUntil&&(e.target.closest('#layoutUndo')||Widgets.context(e.target)))e.preventDefault()
 },true)
 document.addEventListener('click',e=>{
  if(performance.now()<swallowUntil){e.preventDefault();e.stopPropagation()}
  swallowUntil=0
 },true)
 for(const name of ['blur','resize'])window.addEventListener(name,()=>{clearTimeout(hold);close()})
 return close
}
