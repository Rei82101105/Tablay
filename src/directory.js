// Directory entries share the desktop model. Live browser entries stay separate.
const Directory=(()=>{
 const region=$('#directory')
 icons.newFolder='M3 5h7l2 3h9v12H3Z M12 11v6m-3-3h6'
 const menu=document.createElement('div')
 menu.id='dirMenu'
 menu.hidden=true
 menu.setAttribute('role','menu')
 document.body.append(menu)
 let origin,dragged,mark
 const offsets=new Map()
 const live=LiveBar.active
 const root=()=>live()?LiveBar.currentFolder():current()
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
 menu.onkeydown=e=>{
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);return}
  const buttons=[...menu.children],n=buttons.indexOf(e.target)
  const index={ArrowDown:n+1,ArrowUp:n-1,Home:0,End:buttons.length-1}[e.key]
  if(index!=null){e.preventDefault();buttons[(index+buttons.length)%buttons.length].focus()}
 }
 function edit(p,x,folder=!!x?.items){
  if(live())LiveBar.edit(p,x,folder)
  else editItem(p,x,folder)
 }
 function copyTo(item){
  const browser=live()
  const all=browser?LiveBar.all():folders().filter(p=>!state.pages.includes(p))
  const dirs=browser?all.filter(x=>!LiveBar.isRoot(x)&&LiveBar.writable(x)):all
  const parent=browser?LiveBar.parent:parentOf
  const path=x=>{
   const names=[]
   for(let p=x;p;p=parent(p)){
    if(browser&&LiveBar.isRoot(p))break
    if(!browser&&state.pages.includes(p)){names.unshift('第 '+(state.pages.indexOf(p)+1)+' 页');break}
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
   if(browser)return LiveBar.copy(item,[...chosen],all[0])
   if(localStorage.getItem(storeKey)!==saved)return reportSaveError('桌面已更改，请重新选择文件夹')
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
  LiveBar.leave()
  createDesktop()
 }
 function switchPage(i){
  LiveBar.leave()
  goPage(i)
 }
 function barAction(){
  if(!LiveBar.supported())return
  return [state.linkedBar?'打开收藏夹栏':'同步收藏夹栏','book',LiveBar.enter]
 }
 function actions(p){
  const browser=live()
  return [
   ['添加网址','plus',()=>edit(p)],
   ['新建文件夹','folder',()=>edit(p,null,true)],
   ['新建页','newScreen',newPage],
   !browser&&!isHomeScreen()&&['设为主屏','home',setCurrentHome],
   !browser&&!current().items.length&&state.pages.length>1&&['删除空页','trash',deleteDesktop,true],
   !browser&&barAction(),
   !browser&&['从预设添加','group',groupPicker],
   browser&&['刷新收藏夹栏','restore',LiveBar.refresh],
   browser&&['断开同步','close',disconnect],
   ['设置','settings',()=>settings('full')]
  ]
 }
 function disconnect(){
  state.linkedBar=false
  draw()
 }
 function itemActions(p,x){
  const browser=live(),folder=!!x.items
  const change=fn=>{
   const undo=snapshot()
   fn()
   if(draw())msg('已'+(x.hidden?'隐藏':'移除')+'「'+x.name+'」',undo)
  }
  return [
   x.url&&['在新标签页打开','right',()=>window.open(x.url,'_blank','noopener,noreferrer')],
   x.url&&['添加到其他文件夹','folder',()=>copyTo(x)],
   x.url&&['复制网址','book',async()=>{try{await navigator.clipboard.writeText(x.url)}catch{msg('无法复制网址')}}],
   folder&&['添加网址','plus',()=>edit(x)],
   folder&&['新建子文件夹','folder',()=>edit(x,null,true)],
   (!browser||LiveBar.writable(x))&&[folder?'编辑文件夹':'编辑网址','edit',()=>edit(p,x)],
   !browser&&['在此布局隐藏','minimal',()=>change(()=>{freezeVisibleCells(p);x.hidden=state.layout})],
   browser?LiveBar.writable(x)&&(!folder||!x.raw.children.length)&&['从浏览器删除','trash',()=>LiveBar.remove(x),true]:
    ['移除','trash',()=>{
     if(folder&&x.items.length){
      pop('移除「'+x.name+'」？','<p>包含 '+x.items.length+' 项</p><button class="btn warn" id="removeFolder">移除文件夹及内容</button>')
      $('#removeFolder').onclick=()=>{const undo=snapshot();removeFrom(p,x);finish('已移除文件夹',undo)}
     }else change(()=>removeFrom(p,x))
    },true]
  ]
 }
 function context(e,p,x){show(e,x?itemActions(p,x):actions(p))}
 function clearMark(){
  if(mark)mark.removeAttribute('data-drop')
  mark=null
 }
 function stopDrag(){
  clearMark()
  dragged?.el.classList.remove('moving')
  dragged=null
 }
 function place(src,dest,before){
  const {x,p}=src
  if(before===x||dest===x)return
  if(p===dest&&p.items[p.items.indexOf(x)+1]===before)return
  if(repeatBlocked(dest.items,x.url,x))return msg('此位置已有该网址')
  if(live())return LiveBar.move(x,dest,before)
  if(!canPlaceIn(dest,x))return msg('无法移入此文件夹')
  const undo=snapshot()
  removeFrom(p,x)
  if(dest!==p){
   delete x.pos;delete x.anchor
   x.slot=nextSlot(dest)
  }
  dest.items.splice(before?dest.items.indexOf(before):dest.items.length,0,x)
  if(state.pages.includes(dest))state.page=state.pages.indexOf(dest)
  if(draw()){
   moveUndo={undo,model:state,pages:JSON.stringify(state.pages)}
   reveal(x.uid)
  }
 }
 function draggable(el,p,x){
  if(live()&&!LiveBar.writable(x))return
  el.draggable=true
  el.ondragstart=e=>{
   if(choosing){e.preventDefault();return}
   dismiss()
   dragged={el,p,x}
   e.dataTransfer.effectAllowed='move'
   e.dataTransfer.setData('text/plain',x.url||x.name)
   el.classList.add('moving')
  }
  el.ondragend=stopDrag
 }
 function dropTarget(e){
  if(!dragged)return
  const tab=e.target.closest('button[data-page]')
  if(tab&&!live()){
   const dest=state.pages[Number(tab.dataset.page)]
   if(dest&&dest!==dragged.p)return {dest,el:tab,edge:'inside'}
   return
  }
  const row=e.target.closest('.groupLine')
  if(!row)return
  const b=e.target.closest('.siteLink')
  let dest=row.folder,el=row,edge='inside',before
  if(b){
   const x=b.member,r=b.getBoundingClientRect()
   if(x===dragged.x)return
   const header=b.classList.contains('dirHeading')
   const ratio=header?(e.clientY-r.top)/r.height:(e.clientX-r.left)/r.width
   if(x.items&&ratio>.23&&ratio<.77&&!(header&&dragged.x.items)){
    dest=x;el=b
   }else{
    dest=b.container
    el=header?row:b
    edge=header?(ratio<.5?'top':'bottom'):(ratio<.5?'before':'after')
    before=ratio<.5?x:dest.items[dest.items.indexOf(x)+1]
   }
  }else if(row.tail)before=row.tail
  if(dest===dragged.x||live()&&!LiveBar.writable(dest))return
  for(let node=dest;node;node=live()?(LiveBar.isRoot(node)?null:LiveBar.parent(node)):parentOf(node)){
   if(node===dragged.x)return
  }
  return {dest,before,el,edge}
 }
 region.ondragover=e=>{
  const target=dropTarget(e)
  clearMark()
  if(!target)return
  e.preventDefault()
  e.dataTransfer.dropEffect='move'
  mark=target.el;mark.dataset.drop=target.edge
 }
 region.ondragleave=e=>{if(!region.contains(e.relatedTarget))clearMark()}
 region.ondrop=e=>{
  e.preventDefault()
  const target=dropTarget(e),src=dragged
  stopDrag()
  if(target)place(src,target.dest,target.before)
 }
 function link(x,p,heading=false){
  const b=document.createElement(x.url?'a':'button')
  b.className='siteLink'+(heading?' dirHeading':'')
  b.container=p
  if(live()){
   b.member=x;b.title=x.name;b.nativeEntry=true
   if(x.url){b.href=x.url;b.rel='noreferrer'}
   else b.onclick=()=>LiveBar.browse(x)
  }else{
   configure(b,x)
   b.onclick=e=>activate(e,b,x,p)
  }
  b.innerHTML=(x.items?icon('folder'):siteIcon(x))+'<span>'+esc(x.name)+'</span>'
  b.oncontextmenu=e=>context(e,p,x)
  b.onkeydown=e=>{
   if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10')context(e,p,x)
  }
  draggable(b,p,x)
  return b
 }
 function rowFor(p,items,body,top,tail){
  const row=document.createElement('section')
  row.className='groupLine';row.folder=p;row.tail=tail
  const head=document.createElement('div');head.className='dirLabel'
  if(p===top){
   const label=document.createElement('strong')
   label.innerHTML=icon('star')+(body.children.length?'网址':'常用')
   head.append(label)
  }else{
   const b=link(p,top,true)
   head.append(b)
   head.append(button('管理「'+p.name+'」','more',e=>context(e,top,p)))
  }
  const links=document.createElement('div')
  links.className='dirLinks'
  for(const x of items){
   const wrap=document.createElement('div')
   wrap.className='dirCell'
   const b=link(x,p)
   wrap.append(b,button('更多操作 · '+x.name,'more',e=>context(e,p,x)))
   links.append(wrap)
  }
  const add=button('添加网址到'+(p===top?'当前页':p.name),'plus',()=>edit(p))
  add.className='dirInlineAdd'
  links.append(add)
  row.append(head,links)
  row.oncontextmenu=e=>context(e,p)
  body.append(row)
 }
 function pageMenu(e,p,i){
  const select=fn=>()=>{switchPage(i);fn()}
  show(e,[['添加网址','plus',select(()=>edit(p))],['新建文件夹','folder',select(()=>edit(p,null,true))],
   ['新建页','newScreen',newPage],i!==homeIndex()&&['设为主屏','home',select(setCurrentHome)],
   state.pages.length>1&&!p.items.length&&['删除空页','trash',select(deleteDesktop),true]])
 }
 function render(){
  stopDrag();dismiss()
  if(!LiveBar.available())LiveBar.leave()
  const browser=live(),top=root(),key=(browser?'bar':'page')+top.uid
  const old=region.querySelector('.dirList')
  if(old)offsets.set(old.dataset.key,old.scrollTop)
  region.replaceChildren()
  const header=document.createElement('header')
  header.className='dirBar'
  const tabs=document.createElement('nav')
  tabs.setAttribute('aria-label','导航页')
  state.pages.forEach((p,i)=>{
   const name='第 '+(i+1)+' 页'+(p.toolbar?' · 副本':'')
   const tab=button(pageLabel(p),'',()=>switchPage(i),name)
   tab.dataset.page=i
   tab.classList.toggle('active',!browser&&state.page===i)
   if(i===homeIndex())tab.title+=' · 默认页'
   tab.oncontextmenu=e=>pageMenu(e,p,i)
   tabs.append(tab)
  })
  const plus=button('新建页','newScreen',newPage)
  plus.id='dirNewPage'
  if(LiveBar.supported()&&state.linkedBar&&state.bookmarks){
   const tab=button('浏览器收藏夹栏 · 双向同步','book',LiveBar.enter,'收藏夹栏')
   tab.id='dirLive';tab.classList.toggle('active',browser)
   tabs.append(tab)
  }
  const tools=document.createElement('div')
  tools.className='dirTools'
  const folder=button('新建文件夹','newFolder',()=>edit(top,null,true))
  folder.id='dirAddFolder'
  const add=button('添加网址','plus',()=>edit(top))
  add.id='dirAddSite'
  tools.append(folder,add,button('页面操作','more',e=>context(e,top)))
  header.append(tabs,plus,tools)
  region.append(header)
  if(browser){
   const path=document.createElement('div')
   path.className='dirPath'
   if(!LiveBar.isRoot(top))path.append(button('返回上一级','left',()=>LiveBar.browse(LiveBar.parent(top)),top.name))
   const status=document.createElement('span')
   status.textContent='浏览器原件 · 双向同步'
   path.append(status)
   region.append(path)
  }
  const body=document.createElement('div')
  body.className='dirList';body.dataset.key=key
  region.append(body)
  // Preserve interleaved runs of top-level URLs and folders exactly as stored.
  let run=[]
  for(const x of top.items){
   if(x.hidden==='directory')continue
   if(!x.items){run.push(x);continue}
   if(run.length){rowFor(top,run,body,top,x);run=[]}
   rowFor(x,x.items.filter(child=>child.hidden!=='directory'),body,top)
  }
  if(run.length||!body.childElementCount)rowFor(top,run,body,top)
  body.scrollTop=offsets.get(key)||0
  const active=tabs.querySelector('.active')
  if(active)tabs.scrollLeft=active.offsetLeft-(tabs.clientWidth-active.clientWidth)/2
  tabs.onwheel=e=>{
   if(tabs.scrollWidth<=tabs.clientWidth||!e.deltaY||e.ctrlKey)return
   e.preventDefault();tabs.scrollLeft+=e.deltaY
  }
  region.oncontextmenu=e=>context(e,top)
  region.onkeydown=e=>{
   if(e.key==='Escape'&&browser&&!LiveBar.isRoot(top)){e.preventDefault();LiveBar.browse(LiveBar.parent(top))}
  }
 }
 function reveal(uid){
  const match=[...region.querySelectorAll('.siteLink')].find(b=>b.member?.uid===uid)
  match?.scrollIntoView({block:'nearest',inline:'nearest'})
 }
 return {render,context,dismiss,reveal}
})()
function renderDirectory(){Directory.render()}
