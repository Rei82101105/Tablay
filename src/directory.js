// Directory entries share the desktop model. Live browser entries stay separate.
const Directory=(()=>{
 const region=$('#directory')
 const menu=document.createElement('div')
 menu.id='dirMenu'
 menu.hidden=true
 menu.setAttribute('role','menu')
 document.body.append(menu)
 let origin,dragged,mark
 // Only the edge under the pointer starts a resize. The opposite edge
 // mirrors it, so the panel remains centered below the search box.
 let sizing=null
 const maxWidth=()=>Math.min(32768,innerWidth-24)
 const minWidth=()=>Math.min(320,maxWidth())
 const limitWidth=w=>Math.min(maxWidth(),Math.max(minWidth(),Math.round(w)))
 const actualWidth=()=>Math.round(region.getBoundingClientRect().width)
 const handles=[-1,1].map(side=>{
  const edge=document.createElement('div')
  edge.className='dirResize '+(side<0?'left':'right')
  edge.tabIndex=0
  edge.title='拖动调整宽度，双击恢复默认'
  edge.setAttribute('role','separator')
  edge.setAttribute('aria-orientation','vertical')
  edge.setAttribute('aria-label',(side<0?'左':'右')+'边缘，调整导航宽度')
  edge.onpointerdown=e=>{
   if(!organizing||e.button!==0||!e.isPrimary||dragged||sizing||maxWidth()<=320)return
   e.preventDefault()
   edge.setPointerCapture(e.pointerId)
   sizing={edge,id:e.pointerId,x:e.clientX,start:actualWidth()}
   region.classList.add('resizing')
  }
  edge.onpointermove=e=>{
   if(sizing?.id!==e.pointerId)return
   const width=limitWidth(sizing.start+2*side*(e.clientX-sizing.x))
   if(width!==sizing.width){
    sizing.width=width
    applyWidth(width)
   }
  }
  edge.onpointerup=e=>{
   if(sizing?.id!==e.pointerId)return
   const {width,start}=sizing
   endResize()
   if(width!==undefined&&width!==start)storeWidth(width)
  }
  edge.onpointercancel=edge.onlostpointercapture=e=>{
   if(sizing?.id===e.pointerId)cancelResize()
  }
  edge.ondblclick=()=>storeWidth()
  edge.onkeydown=e=>{
   if(!organizing||sizing||e.altKey||e.ctrlKey||e.metaKey)return
   if(!['ArrowLeft','ArrowRight','Enter'].includes(e.key))return
   e.preventDefault()
   if(e.key==='Enter')storeWidth()
   else if(maxWidth()>320){
    const delta=(e.key==='ArrowRight'?1:-1)*side*(e.shiftKey?64:16)
    const width=limitWidth(actualWidth()+delta)
    if(width!==actualWidth())storeWidth(width)
   }
  }
  return edge
 })
 function applyWidth(width=state.directoryWidth){
  region.style.width=width===undefined?'':width+'px'
  const value=width===undefined?actualWidth():limitWidth(width)
  for(const edge of handles){
   edge.setAttribute('aria-valuemin',minWidth())
   edge.setAttribute('aria-valuemax',maxWidth())
   edge.setAttribute('aria-valuenow',value)
  }
 }
 function storeWidth(width){
  if(!organizing)return
  const previous=state.directoryWidth
  if(width===undefined)delete state.directoryWidth
  else state.directoryWidth=width
  // A resize never needs to rebuild the list or write browser bookmarks.
  if(!save()){
   if(previous===undefined)delete state.directoryWidth
   else state.directoryWidth=previous
  }
  applyWidth()
 }
 function endResize(){
  const {edge,id}=sizing
  sizing=null
  region.classList.remove('resizing')
  if(edge.hasPointerCapture(id))edge.releasePointerCapture(id)
 }
 function cancelResize(){
  if(!sizing)return
  endResize()
  applyWidth()
 }
 window.addEventListener('blur',cancelResize)
 window.addEventListener('resize',cancelResize)
 document.addEventListener('keydown',e=>{
  if(sizing&&e.key==='Escape'){
   e.preventDefault();e.stopPropagation()
   cancelResize()
  }
 },true)
 Object.assign(icons,{dirCollapse:'m6 3 6 6 6-6M6 21l6-6 6 6',dirExpand:'m6 9 6-6 6 6M6 15l6 6 6-6'})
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
   if(browser)return LiveBar.copy(item,[...chosen],all[0])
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
  if(state.pages.length<250)LiveBar.leave()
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
   !browser&&pageRemoval(current())&&[pageRemoval(current()),'trash',()=>deleteDesktop(),true],
   !browser&&barAction(),
   !browser&&['从预设添加','group',groupPicker],
   browser&&['刷新收藏夹栏','restore',LiveBar.refresh],
   browser&&['断开同步','close',disconnect],
   !opened&&Widgets.hasMissingIcons()&&['恢复隐藏图标','restore',Widgets.restoreIcons],
   ['设置','settings',()=>settings('directory')]
  ]
 }
 function disconnect(){
  state.linkedBar=false
  delete state.barOnly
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
   !browser&&['在此布局隐藏','minimal',()=>change(()=>{freezeVisibleCells(p);Core.setTileHidden(x,state.layout,true)})],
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
  // A visual neighbour may be separated by folders in the browser's raw order.
  if(p===dest&&dest===root()){
   const peers=dest.items.filter(n=>!!n.items===!!x.items&&!Core.tileHidden(n,'directory'))
   const next=before&&dest.items.slice(dest.items.indexOf(before)).find(n=>!!n.items===!!x.items&&!Core.tileHidden(n,'directory'))
   if(next===x||peers[peers.indexOf(x)+1]===next)return
  }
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
  // A reorder within a single row can move the existing link directly.
  const links=p===dest&&src.el.closest('.dirLinks')
  const reorder=()=>{
   const nodes=new Map([...links.children].map(el=>[el.member,el]))
   const next=p.items.slice(p.items.indexOf(x)+1).find(item=>nodes.has(item))
   const moving=[]
   if(motionEnabled()){
    const bounds=links.closest('.dirList').getBoundingClientRect()
    for(const el of nodes.values()){
     const rect=el.getBoundingClientRect()
     if(rect.bottom>bounds.top&&rect.top<bounds.bottom)moving.push({el,rect})
    }
   }
   links.insertBefore(src.el,nodes.get(next)||null)
   const shifts=moving.map(({el,rect})=>({el,...centerDelta(rect,el.getBoundingClientRect())}))
   for(const {el,x,y} of shifts)if(x||y)el.animate([{translate:x+'px '+y+'px'},{translate:'0px 0px'}],
    {duration:160,easing:motionEase})
  }
  if(commitView(links?reorder:paint)){
   LayoutHistory.record(undo)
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
   if(x.items&&(header?!dragged.x.items:ratio>.23&&ratio<.77)){
    dest=x;el=b
   }else{
    dest=b.container
    el=header?row:b
    edge=header?(ratio<.5?'top':'bottom'):(ratio<.5?'before':'after')
    before=ratio<.5?x:dest.items[dest.items.indexOf(x)+1]
   }
  }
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
 function link(x,p,appendIcon,heading=false){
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
  appendIcon(b,x)
  const label=document.createElement('span')
  label.textContent=x.name
  b.append(label)
  b.oncontextmenu=e=>context(e,p,x)
  b.onkeydown=e=>{
   if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10')context(e,p,x)
  }
  draggable(b,p,x)
  return b
 }
 // The four layouts use the same links and drag targets. Only the panel
 // presentation is saved. Folding and filtering are local to this tab.
 const folded=new Set()
 function applyStyle(){
  region.dataset.style=state.directoryStyle
  const trigger=region.querySelector('.dirStyle')
  if(trigger){
   const name=Object.keys(Core.directoryStyles).find(k=>Core.directoryStyles[k]===state.directoryStyle)
   trigger.title='导航布局 · '+name
   trigger.setAttribute('aria-label',trigger.title)
  }
 }
 function toolsFor(header,body,query){
  const tools=document.createElement('div')
  tools.className='dirControls'
  const find=document.createElement('label')
  find.innerHTML=icon('lens')+'<input type="search" aria-label="筛选本页网站" placeholder="筛选本页网站" autocomplete="off">'
  const field=find.lastElementChild
  field.value=query
  field.oncontextmenu=e=>e.stopPropagation()
  field.onkeydown=e=>{
   if(e.key==='Escape'&&!e.isComposing){
    if(!field.value)return
    e.preventDefault();field.value='';filter()
   }
   e.stopPropagation()
  }
  const layout=button('导航布局','layout',e=>show(e,Object.entries(Core.directoryStyles).map(([label,id])=>
   [label,id===state.directoryStyle?'check':null,()=>{
    if(state.directoryStyle===id)return
    state.directoryStyle=id
    commitView(applyStyle)
   }]
  )))
  layout.className='dirStyle'
  layout.setAttribute('aria-haspopup','menu')
  const toggle=button('折叠全部','dirCollapse',()=>{
   const hide=rows.some(row=>!row.hidden&&!row.toggle.disabled&&!row.links.hidden)
   for(const row of rows)if(!row.hidden&&!row.toggle.disabled)setFold(row,hide)
   update()
  })
  toggle.className='dirFoldAll'
  tools.append(find,toggle,layout)
  header.append(tools)
  applyStyle()
  const rows=Array.from(body.children)
  const empty=document.createElement('p')
  empty.className='dirEmpty'
  empty.setAttribute('role','status')
  empty.textContent='本页没有匹配的网站'
  body.append(empty)
  function update(){
   const available=rows.filter(row=>!row.hidden&&!row.toggle.disabled)
   const expand=available.length>0&&available.every(row=>row.links.hidden)
   toggle.disabled=!available.length
   toggle.title=expand?'展开全部':'折叠全部'
   toggle.setAttribute('aria-label',toggle.title)
   toggle.innerHTML=icon(expand?'dirExpand':'dirCollapse')
  }
  function setFold(row,hide){
   if(!field.value.trim()){
    if(hide)folded.add(row.foldKey)
    else folded.delete(row.foldKey)
   }
   row.links.hidden=hide
   row.toggle.setAttribute('aria-expanded',String(!hide))
   row.toggle.title=(hide?'展开':'折叠')+row.label
   row.toggle.setAttribute('aria-label',row.toggle.title)
  }
  for(const row of rows){
   row.toggle.onclick=()=>{setFold(row,!row.links.hidden);update()}
  }
  function filter(){
   const q=field.value.trim().toLowerCase()
   let first=true,unpaired=null
   for(const row of rows){
    const all=!q||row.label.toLowerCase().includes(q)
    let count=row.links.childElementCount
    if(q||row.filtered){
     for(const link of row.links.children){
      const x=link.member
      const hide=!all&&!x.name.toLowerCase().includes(q)&&!x.url?.toLowerCase().includes(q)
      if(link.hidden!==hide)link.hidden=hide
      if(hide)count--
     }
    }
    row.filtered=!all
    row.hidden=!all&&!count
    if(row.hidden)continue
    // Pair adjacent short folders only. A lone folder uses the whole row.
    const wide=first||count>6
    row.classList.toggle('wideGroup',wide)
    if(wide&&unpaired)unpaired.classList.add('wideGroup')
    unpaired=wide||unpaired?null:row
    first=false
    row.count.textContent=count
    row.toggle.disabled=!count
    setFold(row,!q&&folded.has(row.foldKey))
   }
   unpaired?.classList.add('wideGroup')
   empty.hidden=!first
   update()
   body.scrollTop=0
  }
  field.oninput=filter
  filter()
 }
 function rowFor(p,items,body,top,appendIcon){
  const row=document.createElement('section')
  row.className='groupLine';row.folder=p
  const head=document.createElement('div');head.className='dirLabel'
  if(p===top){
   const label=document.createElement('strong')
   label.innerHTML=icon('star')+'网址'
   head.append(label)
  }else{
   const b=link(p,top,appendIcon,true)
   head.append(b)
  }
  const links=document.createElement('div')
  links.className='dirLinks'
  for(const x of items){
   links.append(link(x,p,appendIcon))
  }
  row.label=p===top?'网址':p.name
  row.foldKey=body.dataset.key+':'+p.uid
  row.links=links
  row.count=document.createElement('small')
  row.toggle=button('折叠','down')
  row.toggle.className='dirFold'
  head.append(row.count,row.toggle)
  row.append(head,links)
  row.oncontextmenu=e=>p===top?context(e,p):context(e,top,p)
  body.append(row)
 }
 function pageMenu(e,p,i){
  const select=fn=>()=>{switchPage(i);fn()}
  show(e,[['添加网址','plus',select(()=>edit(p))],['新建文件夹','folder',select(()=>edit(p,null,true))],
   ['新建页','newScreen',newPage],i!==homeIndex()&&['设为主屏','home',select(setCurrentHome)],
   pageRemoval(p)&&[pageRemoval(p),'trash',()=>deleteDesktop(p),true]])
 }
 function render(){
  cancelResize();stopDrag();dismiss()
  if(!LiveBar.available())LiveBar.leave()
  const browser=live(),top=root(),key=(browser?'bar':'page')+top.uid
  const old=region.querySelector('.dirList')
  const query=old?.dataset.key===key?region.querySelector('.dirControls input')?.value||'':''
  if(old)offsets.set(old.dataset.key,old.scrollTop)
  const appendIcon=siteIcon.renderer(region)
  region.replaceChildren(...handles)
  applyWidth()
  const header=document.createElement('header')
  header.className='dirBar'
  const tabs=document.createElement('nav')
  tabs.setAttribute('aria-label','导航页')
  const sources=document.createElement('div')
  sources.className='dirBookmarks'
  if(LiveBar.available()){
   const tab=button('浏览器收藏夹栏 · 双向同步','book',LiveBar.enter,'收藏夹栏')
   tab.id='dirLive';tab.classList.toggle('active',browser)
   tab.oncontextmenu=e=>show(e,browser?actions(top):[['打开收藏夹栏','book',LiveBar.enter],['断开同步','close',disconnect]])
   sources.append(tab)
  }
  state.pages.forEach((p,i)=>{
   if(browser&&state.barOnly)return
   const tab=button(pageLabel(p),p.toolbar?'folder':'',()=>switchPage(i),pageName(p))
   tab.dataset.page=i
   tab.classList.toggle('active',!browser&&state.page===i)
   tab.oncontextmenu=e=>pageMenu(e,p,i)
   if(p.toolbar)sources.append(tab)
   else tabs.append(tab)
  })
  if(sources.childElementCount)header.append(sources)
  header.append(tabs)
  region.append(header)
  if(browser&&!LiveBar.isRoot(top)){
   const path=document.createElement('div')
   path.className='dirPath'
   path.append(button('返回上一级','left',()=>LiveBar.browse(LiveBar.parent(top)),top.name))
   region.append(path)
  }
  const body=document.createElement('div')
  body.className='dirList';body.dataset.key=key
  region.append(body)
  // Group for display only. Never reorder the source tree on read.
  const sites=[],dirs=[]
  for(const x of top.items){
   if(browser?LiveBar.hidden(x):Core.tileHidden(x,'directory'))continue
   if(x.items)dirs.push(x)
   else sites.push(x)
  }
  if(sites.length||!dirs.length)rowFor(top,sites,body,top,appendIcon)
  for(const p of dirs)rowFor(p,p.items.filter(child=>browser?!LiveBar.hidden(child):!Core.tileHidden(child,'directory')),body,top,appendIcon)
  toolsFor(header,body,query)
  body.scrollTop=offsets.get(key)||0
  header.querySelector('.active')?.setAttribute('aria-current','page')
  const active=tabs.querySelector('.active')
  if(active)tabs.scrollLeft=active.offsetLeft-(tabs.clientWidth-active.clientWidth)/2
  tabs.onwheel=e=>{
   if(tabs.scrollWidth<=tabs.clientWidth||!e.deltaY||e.ctrlKey)return
   e.preventDefault();tabs.scrollLeft+=e.deltaY
  }
  region.oncontextmenu=e=>context(e,top)
  region.onkeydown=e=>{
   if(e.defaultPrevented)return
   if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10'){
    e.preventDefault()
    e.target.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))
    return
   }
   if(e.key==='Escape'&&browser&&!LiveBar.isRoot(top)){e.preventDefault();LiveBar.browse(LiveBar.parent(top))}
  }
 }
 function reveal(uid){
  const match=[...region.querySelectorAll('.siteLink')].find(b=>b.member?.uid===uid)
  match?.scrollIntoView({block:'nearest',inline:'nearest'})
 }
 function stepPage(delta){
  const tabs=[...region.querySelectorAll('.dirBar :is(nav,.dirBookmarks) button')]
  const index=tabs.findIndex(b=>b.classList.contains('active'))
  if(index>=0)tabs[index+delta]?.click()
 }
 function screenMenu(e,sheet){
  const p=state.pages[sheet.page]
  const i=[...pages.children].indexOf(sheet)
  if(!p||i<0||drag||opened)return
  const onPage=fn=>()=>{
   if(!sheet.isConnected||state.pages[sheet.page]!==p)return
   goPage(i,false)
   fn()
  }
  show(e,[
   ['新建桌面','newScreen',createDesktop],
   i!==homeSheet()&&['设为主屏','home',onPage(setCurrentHome)],
   p.items.length&&['自动整理','layout',onPage(tidyDesktop)],
   pageRemoval(p)&&[pageRemoval(p),'trash',onPage(()=>deleteDesktop(p)),true]
  ])
 }
 return {render,applyStyle,context,screenMenu,dismiss,reveal,stepPage,cancelResize}
})()
function renderDirectory(){Directory.render()}
