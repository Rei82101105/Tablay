function syncMenuPlugins(){
 const desktop=hasHomeDesktop()&&!privateHost
 for(const widget of document.querySelectorAll('main .miniClock,main .miniBrand'))WidgetSwitch.sync(widget)
 $('#switchMode').hidden=!desktop
 $('#deskModes').hidden=!desktop
 if(!organizing)$('#editMode').innerHTML=icon('edit')+(windowsDesktop()?'编辑小组件':'编辑模式')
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
 const controls=(panel=menu)=>Array.from(panel.querySelectorAll('button')).filter(b=>b.offsetWidth&&!b.disabled&&!b.closest('[inert]'))
 const busy=()=>studio.open||dlg.open||opened||drag||window.TablayOmni?.active?.()
 const blank=target=>!busy()&&!target.closest('form,button,a,input,select,textarea,dialog,#deskMenu,#modeMenu,#tray,#msg')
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
  $('#tidyDesktop').onclick=e=>state.snapGrid?tidyDesktop():DeskBatch.arrange.tidy(e)
  $('#gridMode').onclick=()=>{state.snapGrid=!state.snapGrid;draw()}
 }
 $('#doneEditing').onclick=()=>choosing?toggleSelect():organize(false)
 // The mode list is a sibling. Generated actions use a manual popover
 // so a scrolled parent cannot clip the list or move its trigger.
 const actions=$('#layoutActions'),details=document.createElement('div')
 details.id='actionFlyout'
 details.hidden=true
 details.className='uiMenu'
 details.popover='manual'
 details.setAttribute('role','group')
 trigger.innerHTML=icon('group')+'桌面模式'+icon('right')
 function fillModes(panel){
  for(const {layout,name,symbol} of homeStyles()){
   const item=document.createElement('button')
   item.dataset.viewMode=layout
   item.setAttribute('role','menuitemradio')
   item.setAttribute('aria-checked',String(layout===homeStyleId()))
   item.innerHTML=icon(symbol)+esc(name)+icon('check')
   item.tabIndex=-1
   item.onclick=()=>{
    close(true)
    if(layout!==currentStyleId())view(layout!=='minimal',layout)
   }
   panel.append(item)
  }
 }
 let hoverTimer,flyout
 function hideFlyout(){
  clearTimeout(hoverTimer)
  if(!flyout)return
  const {button,panel}=flyout
  flyout=null
  button.setAttribute('aria-expanded','false')
  UIMotion.dismiss(panel)
  if(panel===details)UIMotion.afterClose(panel,()=>{
   if(panel.matches(':popover-open'))panel.hidePopover()
   panel.replaceChildren()
  })
 }
 function focusChoice(panel){
  const items=controls(panel)
  const selected=items.find(item=>item.matches('[aria-checked=true],[aria-pressed=true]'))
  ;(selected||items.find(item=>!item.hasAttribute('data-back')))?.focus()
 }
 function drillDown(button,fill,keyboard){
  const left=menu.offsetLeft,top=menu.offsetTop,scroll=menu.scrollTop
  const children=[...actions.children],hidden=actions.hidden
  const back=document.createElement('button')
  back.dataset.next=back.dataset.back=''
  back.innerHTML=icon('left')+'返回'
  back.onclick=()=>{
   delete menu.dataset.submenu
   actions.replaceChildren(...children)
   actions.hidden=hidden
   positionMenu(left,top,false)
   menu.scrollTop=scroll
   button.focus({preventScroll:true})
  }
  menu.dataset.submenu=''
  actions.hidden=false
  actions.replaceChildren(back)
  fill(actions)
  positionMenu(left,top,false)
  if(keyboard)focusChoice(actions)
 }
 function branch(button,panel,fill,valid=()=>true){
  button.setAttribute('aria-expanded','false')
  button.setAttribute('aria-controls',panel.id)
  function open({keyboard,hover,touch}){
   clearTimeout(hoverTimer)
   if(menu.hidden||!button.offsetWidth)return
   if(!valid())return close()
   if(flyout?.button===button){
    if(keyboard)focusChoice(panel)
    return
   }
   hideFlyout()
   const parent=new DOMRect(menu.offsetLeft,menu.offsetTop,menu.offsetWidth,menu.offsetHeight)
   const width=Math.ceil(parseFloat(getComputedStyle(panel).width))
   const right=parent.right+3,left=parent.left-width-3
   const x=right+width<=innerWidth-8?right:left
   if(touch||x<8||!Number.isFinite(x)||panel===details&&!panel.showPopover){
    if(!hover)drillDown(button,fill,keyboard)
    return
   }
   panel.replaceChildren()
   fill(panel)
   if(panel===details)panel.setAttribute('aria-label',button.querySelector('span').textContent)
   flyout={button,panel,scroll:menu.scrollTop}
   button.setAttribute('aria-expanded','true')
   UIMotion.reveal(panel)
   if(panel===details&&!panel.matches(':popover-open'))panel.showPopover()
   panel.scrollTop=0
   // Read unscaled positions even during the first frame of the parent.
   const row=new DOMRect(parent.x+menu.clientLeft+button.offsetLeft-menu.scrollLeft,
    parent.y+menu.clientTop+button.offsetTop-menu.scrollTop,button.offsetWidth,button.offsetHeight)
   const y=row.top-panel.firstElementChild.offsetTop
   panel.style.left=x+'px'
   panel.style.top=Math.max(8,Math.min(y,innerHeight-panel.offsetHeight-8))+'px'
   UIMotion.anchor(panel,x>parent.left?row.right:row.left,row.top+row.height/2)
   if(keyboard)focusChoice(panel)
  }
  button.onclick=e=>open({keyboard:e.detail===0,touch:e.pointerType==='touch'})
  button.onpointerenter=e=>{
   clearTimeout(hoverTimer)
   if(e.pointerType==='mouse'&&flyout?.button!==button)hoverTimer=setTimeout(()=>open({hover:true}),180)
  }
  button.onpointerleave=()=>clearTimeout(hoverTimer)
 }
 branch(trigger,modes,fillModes)
 menu.onpointerover=e=>{
  const button=e.target.closest('button')
  if(e.pointerType==='mouse'&&flyout&&button&&!flyout.panel.contains(button)&&button!==trigger&&!button.hasAttribute('data-next')){
   clearTimeout(hoverTimer)
   hoverTimer=setTimeout(hideFlyout,180)
  }
 }
 modes.onpointerenter=details.onpointerenter=()=>clearTimeout(hoverTimer)
 menu.onscroll=()=>{if(menu.scrollTop!==flyout?.scroll)hideFlyout()}
 function close(restore=false){
  hideFlyout()
  if(menu.hidden)return
  UIMotion.dismiss(menu)
  picker.setAttribute('aria-expanded','false')
  if(restore&&returnTo?.isConnected)returnTo.focus({preventScroll:true})
 }
 const syncSize=$('#syncSize'),picker=$('#editWidgets')
 picker.innerHTML=icon('plus')
 picker.onclick=e=>{
  const r=picker.getBoundingClientRect()
  if(!menu.hidden)return close()
  show(r.right-184,r.bottom+7,e.detail===0)
  UIMotion.anchor(menu,r.x+r.width/2,r.y+r.height/2)
  picker.setAttribute('aria-expanded','true')
 }
 function positionMenu(x,y,keyboard){
  UIMotion.reveal(menu)
  menu.scrollTop=0
  const maxLeft=innerWidth-menu.offsetWidth-8
  let left=Math.max(8,Math.min(x,maxLeft))
  // In a small window the cursor can split the free width between both
  // sides. Keep the cursor over the main menu and leave the right side
  // free before hover so the trigger stays put.
  if(left>8&&left<maxLeft&&!menu.hasAttribute('data-submenu')&&(trigger.offsetWidth||details.isConnected)){
   const space=Math.ceil(parseFloat(getComputedStyle(trigger.offsetWidth?modes:details).width))+3
   const before=left-8,after=maxLeft-left
   if(before+after>=space&&Math.max(before,after)<space)left=maxLeft-space
  }
  menu.style.left=left+'px'
  menu.style.top=Math.max(8,Math.min(y,innerHeight-menu.offsetHeight-8))+'px'
  UIMotion.anchor(menu,x,y)
  if(keyboard)controls()[0]?.focus()
 }
 function editActions(target,x,y){
  const widget=Widgets.context(target)
  delete menu.dataset.submenu
  delete menu.dataset.widgetKind
  menu.setAttribute('aria-label',widget?.entry.name||'桌面操作')
  actions.replaceChildren()
  const desktop=feature('full')&&windowsDesktop()&&!widget&&!organizing
  actions.hidden=!organizing&&!widget&&!desktop
  if(actions.hidden)return
  if(widget)menu.dataset.widgetKind=widget.entry.id
  const owner=state,layout=currentStyleId(),editing=organizing
  const valid=()=>editing===organizing&&state===owner&&currentStyleId()===layout&&
   (!widget||widget.el.isConnected&&widget.entry===Widgets.context(widget.el)?.entry&&
    (!widget.row||DesktopWidgets.item(widget.el)===widget.row))
  let destination=actions
  function add(label,symbol,run,options={}){
   const b=document.createElement('button')
   for(const key of ['remove','restore','widget','mark'])if(options[key])b.dataset[key]=options[key]
   if(options.checked!=null)b.setAttribute('aria-pressed',String(options.checked))
   if(options.next)b.dataset.next='true'
   b.innerHTML=icon(symbol)+'<span>'+esc(label)+'</span>'+
    (options.value?'<small>'+esc(options.value)+'</small>':'')+
    (options.next?icon('right'):options.checked?icon('check'):'')
   if(options.mark){
    const logo=new Image()
    logo.className='markPreview';logo.alt=label
    logo.src=Brand.source(options.mark)
    b.setAttribute('aria-label',label)
    b.querySelector('span').replaceChildren(logo)
    b.querySelector('svg').remove()
   }
   if(options.next)branch(b,details,panel=>{
    destination=panel
    try{run()}finally{destination=actions}
   },valid)
   else b.onclick=()=>valid()?run():close()
   destination.append(b)
   return b
  }
  if(desktop)return WindowsDesk.menu(add,x,y)
  if(feature('full')&&target?.closest('.app'))DeskBatch.clear()
  Widgets.actions(target,add,x,y,widget)
 }

 function show(x,y,keyboard=false,target=null){
  if(busy())return
  hideFlyout()
  hidePanel()
  editActions(target,x,y)
  if(actions.querySelector('[data-next]'))actions.append(details)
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
   const tidy=$('#tidyDesktop')
   tidy.hidden=state.layout!=='tablet'||!current().items.length||
    !state.snapGrid&&current().items.filter(x=>!Core.tileHidden(x,'tablet')).length<2
   tidy.innerHTML=icon('layout')+(state.snapGrid?'自动整理当前桌面':'整理本屏…')
   $('#gridMode').hidden=state.layout!=='tablet'
   $('#gridMode').innerHTML=icon('desktopLayout')+(state.snapGrid?'切换到 Windows 桌面':'切换到手机桌面')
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
     isDragClick(e,tile))return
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
  if(flyout&&(e.key==='Escape'||e.key==='ArrowLeft')){
   const {button}=flyout
   e.preventDefault();hideFlyout();button.focus({preventScroll:true});return
  }
  if(e.key==='ArrowRight'&&(document.activeElement===trigger||flyout)){
   e.preventDefault()
   if(flyout)focusChoice(flyout.panel)
   else trigger.click()
   return
  }
  const items=controls(flyout?.panel||menu),n=items.indexOf(document.activeElement)
  const next={ArrowDown:n+1,ArrowUp:n<0?items.length-1:n-1,Home:0,End:items.length-1}
  if(Object.hasOwn(next,e.key)){
   e.preventDefault();items[(next[e.key]+items.length)%items.length].focus()
  }else if(e.key==='Escape'){e.preventDefault();close(true)}
  else if(e.altKey||e.key==='/')close()
 },true)
 document.addEventListener('focusin',e=>{
  if(!inside(e.target)&&e.target!==picker)close()
  else if(flyout&&e.target!==flyout.button&&!flyout.panel.contains(e.target))hideFlyout()
 })
 let start
 // Free-selection owns the bubbling pointerdown on empty desktop space.
 // Dismiss both menus before that gesture captures the pointer.
 document.addEventListener('pointerdown',e=>{
  if(!menu.hidden&&!inside(e.target)&&!picker.contains(e.target))close()
 },true)
 document.addEventListener('pointerdown',e=>{
  clearTimeout(hold)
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
