// Local desktop items share a context menu. Browser entries are only
// routed through the live toolbar when it owns the current view.
const DeskContext=(()=>{
 const menu=document.createElement('div')
 menu.id='dirMenu'
 menu.hidden=true
 menu.setAttribute('role','menu')
 document.body.append(menu)
 let origin
 function button(label,symbol,fn,text=''){
  const b=document.createElement('button')
  b.type='button';b.title=label;b.setAttribute('aria-label',label)
  b.innerHTML=(symbol?icon(symbol):'')+esc(text)
  b.onclick=fn
  return b
 }
 function close(focus=false){
  menu.hidden=true
  if(focus&&origin?.isConnected)origin.focus({preventScroll:true})
  origin=null
 }
 function show(e,actions){
  e.preventDefault();e.stopPropagation()
  hidePanel()
  origin=e.target.closest('button,a')
  menu.replaceChildren()
  for(const action of actions.filter(Boolean)){
   const [label,symbol,fn,danger]=action
   const b=button(label,symbol,()=>{close(true);fn()},label)
   b.setAttribute('role','menuitem')
   if(danger)b.className='danger'
   menu.append(b)
  }
  const r=origin?.getBoundingClientRect()
  const pointer=e.type==='contextmenu'&&(e.clientX||e.clientY)
  menu.hidden=false
  const x=pointer?e.clientX:r?.left??12,y=pointer?e.clientY:r?.bottom??12
  menu.style.left=Math.max(8,Math.min(x,innerWidth-menu.offsetWidth-8))+'px'
  menu.style.top=Math.max(8,Math.min(y+3,innerHeight-menu.offsetHeight-8))+'px'
  menu.firstChild?.focus({preventScroll:true})
 }
 function dismiss(){if(!menu.hidden)close()}
 document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target))dismiss()},true)
 document.addEventListener('focusin',e=>{if(!menu.contains(e.target))dismiss()})
 window.addEventListener('blur',dismiss)
 window.addEventListener('resize',dismiss)
 window.addEventListener('scroll',e=>{if(e.target!==menu)dismiss()},true)
 menu.oncontextmenu=e=>e.preventDefault()
 // Releasing a long press can return focus to the document behind the menu.
 document.addEventListener('keydown',e=>{
  if(!menu.hidden&&e.key==='Escape'&&!e.isComposing){
   e.preventDefault();e.stopPropagation();close(true)
  }
 },true)
 menu.onkeydown=e=>{
  const buttons=[...menu.children],n=buttons.indexOf(e.target)
  const index={ArrowDown:n+1,ArrowUp:n-1,Home:0,End:buttons.length-1}[e.key]
  if(index!=null){e.preventDefault();buttons[(index+buttons.length)%buttons.length].focus()}
 }
 function edit(p,x,folder=!!x?.items){
  const bar=activeDeskBar()
  if(bar)bar.edit(p,x,folder)
  else editItem(p,x,folder)
 }
 function copyTo(item){
  const browser=activeDeskBar()
  const all=browser?browser.all():folders().filter(p=>!state.pages.includes(p))
  const dirs=browser?all.filter(x=>!browser.isRoot(x)&&browser.writable(x)):all
  const parent=browser?browser.parent:parentOf
  const path=x=>{
   const names=[]
   for(let p=x;p;p=parent(p)){
    if(browser&&browser.isRoot(p))break
    if(!browser&&state.pages.includes(p)){names.unshift(pageName(p));break}
    names.unshift(p.name)
   }
   return names.join(' / ')
  }
  pop('添加到其他文件夹','<input class="field" id="folderFilter" placeholder="查找文件夹"><div class="shelf" id="copyFolders"></div><small role="alert" data-browser-write></small><div class="line"><button id="ok" class="btn primary" disabled></button></div>')
  const list=$('#copyFolders'),ok=$('#ok'),field=$('#folderFilter'),chosen=new Set()
  function update(){
   ok.disabled=!chosen.size
   ok.textContent=(browser?'添加到浏览器':'添加')+(chosen.size?' · '+chosen.size:'')
  }
  for(const p of dirs){
   const label=document.createElement('label'),n=p.items.filter(x=>x.url===item.url).length
   label.innerHTML='<input type="checkbox">'+icon('folder')+'<span>'+esc(path(p))+'</span>'+(n?'<small>已有 '+n+' 份</small>':'')
   label.firstChild.disabled=repeatBlocked(p.items,item.url)
   label.firstChild.onchange=e=>{if(e.target.checked)chosen.add(p);else chosen.delete(p);update()}
   list.append(label)
  }
  const none=document.createElement('small')
  none.textContent=dirs.length?'未找到文件夹':'暂无文件夹'
  list.append(none)
  field.oninput=()=>{
   for(const el of list.querySelectorAll('label'))el.hidden=!el.textContent.toLowerCase().includes(field.value.trim().toLowerCase())
   none.hidden=!!list.querySelector('label:not([hidden])')
  }
  field.oninput();field.focus();update()
  ok.onclick=()=>{
   if(browser)return browser.copy(item,[...chosen],all[0])
   if(readDesktop()!==saved)return reportSaveError('桌面已更改，请重新选择文件夹')
   const undo=snapshot()
   for(const target of chosen){
    if(!canPlaceIn(target,item))return reportSaveError('文件夹层级过深')
   }
   for(const target of chosen){
    const {uid,slot,pos,anchor,hidden,bookmarkId,bookmarkSource,...copy}=item
    insert(target,{...copy,uid:Core.uid()})
   }
   finish('已添加到 '+chosen.size+' 个文件夹',undo)
  }
 }
 function newPage(){
  if(state.pages.length<250)deskBar()?.leave()
  createDesktop()
 }
 function actions(p){
  const bar=deskBar(),browser=bar?.active()
  const connect=!browser&&state.layout==='directory'&&bar?.supported()
  return [
   ['添加网址','plus',()=>edit(p)],
   ['新建文件夹','folder',()=>edit(p,null,true)],
   ['新建页','newScreen',newPage],
   !browser&&!isHomeScreen()&&['设为主屏','home',setCurrentHome],
   !browser&&pageRemoval(current())&&[pageRemoval(current()),'trash',()=>deleteDesktop(),true],
   connect&&[state.linkedBar?'打开收藏夹栏':'同步收藏夹栏','book',bar.enter],
   !browser&&typeof groupPicker==='function'&&['从预设添加','group',groupPicker],
   browser&&['刷新收藏夹栏','restore',bar.refresh],
   browser&&['断开同步','close',disconnect],
   !opened&&Widgets.hasMissingIcons()&&['恢复隐藏图标','restore',Widgets.restoreIcons],
   ['设置','settings',()=>settings(Core.desktopFor(state.layout)?.id)]
  ]
 }
 function disconnect(){
  state.linkedBar=false
  delete state.barOnly
  draw()
 }
 function itemActions(p,x){
  const browser=activeDeskBar(),folder=!!x.items
  const change=fn=>{
   const undo=snapshot()
   fn()
   if(draw())msg('已'+(x.hidden?'隐藏':'移除')+'「'+x.name+'」',undo)
  }
  return [
   x.url&&['在新标签页打开','right',()=>window.open(x.url,'_blank','noopener,noreferrer')],
   x.url&&['添加到其他文件夹','folder',()=>copyTo(x)],
   x.url&&['复制网址','book',async()=>{try{await navigator.clipboard.writeText(x.url)}catch{msg('无法复制网址')}}],
   !browser&&folder&&state.pages.includes(p)&&activePlane()?.folderAction(x),
   folder&&['添加网址','plus',()=>edit(x)],
   folder&&['新建子文件夹','folder',()=>edit(x,null,true)],
   (!browser||browser.writable(x))&&[folder?'编辑文件夹':'编辑网址','edit',()=>edit(p,x)],
   !browser&&['在此布局隐藏','minimal',()=>change(()=>{
    if(typeof freezeVisibleCells==='function')freezeVisibleCells(p)
    Core.setTileHidden(x,state.layout,true)
   })],
   browser?browser.writable(x)&&(!folder||!x.raw.children.length)&&['从浏览器删除','trash',()=>browser.remove(x),true]:
    ['移除','trash',()=>{
     if(folder&&x.items.length){
      pop('移除「'+x.name+'」？','<p>包含 '+x.items.length+' 项</p><button class="btn warn" id="removeFolder">移除文件夹及内容</button>')
      $('#removeFolder').onclick=()=>{const undo=snapshot();removeFrom(p,x);finish('已移除文件夹',undo)}
     }else change(()=>removeFrom(p,x))
    },true]
  ]
 }
 function context(e,p,x){show(e,x?itemActions(p,x):actions(p))}
 function screenMenu(e,sheet){activePlane()?.screenMenu(e,sheet)}
 return {button,show,context,screenMenu,dismiss,newPage,disconnect}
})()
