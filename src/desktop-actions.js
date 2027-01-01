const folders=()=>state.pages.flatMap(function walk(p){return [p,...foldersOn(p).flatMap(walk)]})
const parentOf=x=>folders().find(p=>p.items.includes(x))
function removeDesktopItem(parent,item){
 removeFrom(parent,item)
 pruneEmptyFolders(parent)
}
const enhanced=()=>feature('omni')&&state.omni&&state.desktopSearch&&!q.form.hidden&&!(feature('full')&&PrivacySpace.command(q.value))&&q.value.trim()
function configure(button,item){
 button.member=item
 const url=enhanced()&&!item.items&&Core.query(byId[item.id]?.url,q.value)
 if(button.tagName==='A'){button.href=url||item.url;button.rel='noreferrer'}
 const hint=item.items?'展开文件夹':url?'站内搜索':item.url?'仅可打开':'仅搜索'
 button.title=enhanced()?item.name+' · '+hint:item.name
 button.dataset.hint=hint
 button.classList.toggle('chosen',selection.has(item))
}
function refreshActions(){
 for(const b of document.querySelectorAll('.launch,.siteLink,.folderQuick>*'))if(b.member&&!b.nativeEntry)configure(b,b.member)
 if(feature('omni'))refreshSelection()
}
function activate(e,b,item,container){
 hidePanel()
 if(choosing){
  e.preventDefault()
  if(selection.has(item))selection.delete(item);else selection.add(item)
  refreshActions();return
 }
 if(organizing){e.preventDefault();return}
 if(privateHost&&item.url){
  e.preventDefault()
  return privateHost.visit(item.url)
 }
 if(item.items){
  e.preventDefault()
  if(enhanced())preview(item.name,item.items)
  else openFolder(item,b)
 }else if(Core.via&&item.url&&b.tagName==='BUTTON'){
  if(e.defaultPrevented||!Core.web(item.url))return
  e.preventDefault()
  if(e.ctrlKey||e.metaKey||e.shiftKey)window.open(item.url,'_blank','noopener,noreferrer')
  else location.assign(item.url)
 }else if(!item.url){
  e.preventDefault()
  if(enhanced()&&byId[item.id])location.assign(Core.query(byId[item.id].url,q.value))
  else msg('此入口没有主页，请编辑补充网址，或将点击图标的操作设为站内搜索。')
 }
}
// Reverse an in-flight switch from the requested destination, even when
// the outgoing desktop is still visible for a few frames.
let requestedLayout
function requestedStyleId(){
 return requestedFull===undefined?currentStyleId():requestedLayout
}
function switchView(){return view(!(requestedFull??state.full))}
async function view(full,layout,{asHome=false}={}){
 if(privateHost)return false
 layout=layout||state.layout
 if(full&&!Core.canView(state,layout))return
 const request=++viewRequest,owner=state
 requestedFull=full
 const next=requestedLayout=full?layout:'minimal'
 try{
  if(!asHome&&currentStyleId()===next&&RuntimeProfile.needs('community')&&desktopSession?.reopen?.())return true
  const warm=feature('full')&&layout==='tablet'&&parkedPhone?.model===state&&parkedPhone.hiddenVersion===saved&&
   parkedPhone.width===innerWidth&&parkedPhone.height===innerHeight
  if(full&&!state.full&&!warm&&(layout==='tiles'||state.enhanceIcons)&&state.bookmarks){
   await Promise.all([ensureCatalog(),siteIcon.prime?.(state,current())])
  }else if(full&&!groups.length)await ensureCatalog()
  if(request===viewRequest&&currentStyleId()!==next&&!studio.open&&motionEnabled()){
   const closing=RuntimeProfile.needs('community')&&desktopSession?.leave?.()
   if(closing)await closing
  }
 }finally{
  if(request===viewRequest)requestedFull=undefined
 }
 // A different tab may have supplied a newer home while the first catalog
 // was loading. Never replay the pending preference on that new state.
 if(request!==viewRequest||owner!==state||full&&!Core.canView(state,layout))return
 if(drag)cancelDrag()
 closeFolder();if(choosing)toggleSelect();organize(false)
 const previous=currentStyleId()
 const reveal=previous==='tiles'&&next!=='tiles'
 // A settings choice commits a home. Ordinary Start, keyboard and menu
 // transitions must not change whether the tiles are a temporary overlay.
 if(asHome&&feature('tiles')){
  if(next==='tiles')state.tileDesktopPinned=true
  else delete state.tileDesktopPinned
  if(previous===next)return commitView(syncTileStart)
 }
 // Keep the return target with the current desktop so a reload or another
 // synchronized tab can close Start in exactly the same way.
 if(previous!==next){
  if(feature('tiles')){
   if(next==='tiles')tileBaseLayout=state.layout
   if(previous==='tiles'&&!full&&tileMenuOnly()){
    const base=underlyingLayout()
    if(base)Core.switchLayout(state,base)
   }
  }
  if(next==='tiles'&&previous!=='minimal')state.returnLayout=previous
  else delete state.returnLayout
 }
 if(!full&&feature('full'))parkPhone()
 if(full&&layout)Core.switchLayout(state,layout)
 state.full=full
 if(full&&!state.initialized){Core.seed(state,byId,groups);state.initialized=true}
 let committed=false
 document.body.classList.add('switching')
 Minimal.transition($('main'),()=>{
  committed=draw()
  if(committed&&deskBar()?.available()&&state.barOnly&&!LiveBar.active())LiveBar.resume()
 },reveal)
 // Full-to-full switches keep #extras mounted. Move just the incoming view,
 // leaving the shared widgets, wallpaper, and Start target in their own planes.
 if(committed&&motionEnabled()&&!studio.open&&previous!=='minimal'&&previous!==next){
  if(next==='directory')UIMotion.shift($('#directory'),1,true)
  if(next==='tablet')UIMotion.shift($('#pages'),-1,true)
 }
 if(committed&&full&&layout!==previous&&!studio.open&&RuntimeProfile.needs('community'))desktopSession?.enter?.()
 return committed
}
function addMenu(){
 const actions=[
  ['plus','网站',()=>editItem(current())],
  ['folder','文件夹',()=>editItem(current(),null,true)],
  ...(windowsDesktop()&&state.pages.length<250?[['newScreen','新建桌面',()=>{dlg.close();createDesktop()}]]:[]),
  ['grid','从平台库中添加',()=>catalogPicker(false,addMenu)],
  ['group','从组预设添加',()=>catalogPicker(true,addMenu)]
 ]
 if(!privateHost&&installed('bookmarks')&&hasDesktop())actions.push(['book','本机书签库',()=>BookmarkFiles.show()])
 pop('添加到当前桌面',actions.map(([k,t])=>'<button class="action">'+icon(k)+t+'</button>').join(''))
 box.querySelectorAll('button').forEach((b,i)=>b.onclick=actions[i][2])
}
function groupPicker(){catalogPicker(true)}
function catalogPicker(foldersOnly,back){
 // The built-in catalog is already loaded for a full desktop. Never use
 // the search template (with its %s token) as the shortcut itself.
 const destination=entry=>Core.home(entry.id)||new URL(entry.url).origin+'/'
 const rows=(foldersOnly?groups:Object.values(builtin)).map(entry=>{
  const sites=foldersOnly?entry.ids.map(id=>builtin[id]):[entry]
  const url=foldersOnly?'':destination(entry)
  const detail=foldersOnly?sites.map(s=>s.name).join(' · '):new URL(url).host
  const category=entry.category||'综合'
  const keywords=[entry.name,category,detail,...sites.flatMap(s=>[s.id,s.name,s.aliases,new URL(s.url).hostname])]
  return {entry,sites,url,detail,category,search:keywords.join(' ').toLowerCase()}
 })
 const options=[...new Set(rows.map(r=>r.category))].map(s=>'<option>'+esc(s)+'</option>').join('')
 pop(foldersOnly?'预设文件夹':'平台库',
  '<div class="catalogTools">'+(back?'<button class="icon" id="catalogBack" aria-label="返回添加">'+icon('left')+'</button>':'')+
  '<label>'+icon('lens')+'<input type="search" id="filter" autocomplete="off" aria-label="搜索" placeholder="'+(foldersOnly?'搜索文件夹或网站':'搜索平台或域名')+'"></label>'+
  '<select aria-label="筛选领域"><option value="">全部领域</option>'+options+'</select></div>'+
  '<div class="catalogList"></div>')
 if(back)$('#catalogBack').onclick=back
 const filter=$('#filter'),category=box.querySelector('select'),list=box.querySelector('.catalogList')
 const existing=new Set(foldersOn(current()).map(x=>x.name))
 function add(row){
  const {entry,url}=row
  const item=foldersOnly?Core.folder(entry,builtin,0):{uid:Core.uid(),id:entry.id,name:entry.name,url}
  if(foldersOnly)for(const child of item.items)child.url=destination(builtin[child.id])
  const undo=snapshot()
  insert(current(),item)
  if(finish('已添加「'+item.name+'」',undo)&&state.layout==='directory')Directory.reveal(item.uid)
 }
 function render(){
  const terms=filter.value.toLowerCase().trim().split(/\s+/)
  const fragment=document.createDocumentFragment()
  for(const row of rows){
   if(category.value&&row.category!==category.value||!terms.every(t=>row.search.includes(t)))continue
   if(row.button){fragment.append(row.button);continue}
   const {entry,sites,url,detail}=row
   const b=document.createElement('button')
   b.className='catalogEntry'
   b.disabled=foldersOnly?existing.has(entry.name):repeatBlocked(current().items,url)
   b.title=entry.name+' · '+(url||detail)
   b.setAttribute('aria-label',(b.disabled?'已添加':'添加')+' '+entry.name)
   const logos=sites.map(s=>'<i>'+img(s)+'</i>').join('')
   b.innerHTML='<span class="catalogLogo'+(foldersOnly?' mosaic':'')+'">'+logos+'</span>'+
    '<span class="catalogText"><strong>'+esc(entry.name)+'</strong><small>'+esc(detail)+'</small></span>'+
    icon(b.disabled?'check':'plus')
   b.onclick=()=>add(row)
   row.button=b
   fragment.append(b)
  }
  if(!fragment.childElementCount){
   const empty=document.createElement('p')
   empty.textContent='没有匹配的'+(foldersOnly?'文件夹':'平台')
   fragment.append(empty)
  }
  list.replaceChildren(fragment)
  list.scrollTop=0
 }
 filter.oninput=render
 category.onchange=render
 render()
 filter.focus()
}
function editItem(parent,item,isFolder=!!item?.items){
 const blocked=new Set()
 function exclude(x){if(x?.items){blocked.add(x);x.items.forEach(exclude)}}
 exclude(item)
 const targets=folders().filter(p=>!blocked.has(p))
 const kind=isFolder?'文件夹':'网站'
 const layout=currentStyleId(),source=Core.siteSource(state)
 const trayPage=item&&opened===parent?current().uid:null
 const hide=item&&Core.canHideSite(layout)
 pop((item?'编辑':'添加')+kind,'<label>名称<input class="field" id="title" maxlength="80" value="'+esc(item?.name||'')+'"></label>'+
 (isFolder?'':'<label>网址<input class="field" id="url" placeholder="https://example.com" value="'+esc(item?.url||'')+'"></label>'+
 '<label>描述<input class="field" id="description" maxlength="256" placeholder="选填，留空时书签磁贴显示域名" value="'+esc(item?.description||'')+'"></label>'+
 '<label>站内搜索<select id="target" class="field"><option value="">仅导航</option>'+Object.values(byId).map(t=>'<option value="'+esc(t.id)+'" '+(item?.id===t.id?'selected':'')+'>'+esc(t.name)+'</option>').join('')+'</select></label>'+
 '<label class="option"><input id="include" type="checkbox" '+(item?.include===false?'':'checked')+'>参与文件夹搜索</label>')+
 '<label>位置<select id="dest" class="field">'+targets.map((t,i)=>'<option value="'+i+'" '+(t===parent?'selected':'')+'>'+esc(state.pages.includes(t)?pageLabel(t):'　↳ '+t.name)+'</option>').join('')+'</select></label><small id="error"></small><div class="line">'+
 (item?'<button class="btn warn" id="delete">删除</button>':'')+
 (hide?'<button class="btn" id="hide">此布局隐藏</button>':'')+'<button class="btn primary" id="ok">保存</button></div>')
 if(state.layout==='directory'&&!isFolder){
  const details=document.createElement('details')
  details.innerHTML='<summary>站内搜索</summary>'
  const label=$('#target').parentElement
  label.before(details)
  details.append(label,$('#include').parentElement)
  if(!item){
   $('#title').placeholder='可选，留空使用域名'
   $('#title').parentElement.before($('#url').parentElement)
  }
 }
 $(item||isFolder?'#title':'#url').focus()
 if(!isFolder){
  $('#url').oninput=()=>{try{$('#target').value=site('',$('#url').value.trim()).id||''}catch{$('#target').value=''}}
  $('#target').onchange=()=>{
   const id=$('#target').value
   if(!id)return
   if(!$('#url').value)$('#url').value=Core.home(id)
   if(!$('#title').value)$('#title').value=byId[id].name
  }
 }
 // A failed write or a remote edit can replace the entire object tree.
 // Resolve by stable ID each time, never mutate a detached folder.
 const signature=x=>JSON.stringify(x,(_,v)=>{
  if(!v||typeof v!=='object'||Array.isArray(v))return v
  return Object.fromEntries(Object.keys(v).sort().filter(k=>k!=='include'||v[k]===false).map(k=>[k,v[k]]))
 })
 const original=signature(item)
 const ownsDialog=pop.owner()
 const stale=()=>!dlg.open||!ownsDialog()
 const resolve=async action=>{
  if(stale())return
  let latest
  try{latest=readDesktop()}catch{return reportSaveError('读取配置失败，请检查存储权限后重试。')}
  if(latest!==saved){
   if(!latest)return reportSaveError('其他页面已清除配置，请重新加载。')
   const pageId=current()?.uid
   // This read can outlive the modal, even when the next editor reuses
   // the same field IDs. Check ownership before accepting the new state.
   try{await restore(latest,stale)}
   catch{if(!stale())reportSaveError('其他页面的配置无法读取，请先检查备份。');return}
   if(stale())return
   if(saved!==latest)return reportSaveError('其他页面已更改桌面，请重新选择。')
   // Restore opens the home page. A concurrent preference change should
   // not move this edit, its filter or its undo snapshot to another page.
   if(pageId&&state.full&&currentStyleId()===layout&&Core.siteSource(state)===source){
    const index=state.pages.findIndex(page=>page.uid===pageId)
    if(index>=0)state.page=index
   }
   closeFolder()
   if(typeof paintEditedPages==='function')paintEditedPages(false)
   else paint()
   if(stale())return
   if(!state.full)return reportSaveError('其他页面已更改桌面，请重新选择。')
  }
  if(currentStyleId()!==layout||Core.siteSource(state)!==source)
   return reportSaveError('其他页面已更改网站来源，请重新选择。')
  const parents=folders()
  const container=parents.find(p=>p.uid===parent.uid)
  const existing=item&&container?.items.find(x=>x.uid===item.uid)
  const dest=parents.find(p=>p.uid===targets[Number($('#dest').value)]?.uid)
  if(!container||!dest||item&&!existing)return reportSaveError('其他页面已移动或删除该项目，请重新选择位置。')
  if(existing&&signature(existing)!==original){
   const note=$('#error')
   note.textContent='其他页面已更新「'+existing.name+'」。'
   const reload=document.createElement('button')
   reload.className='btn'
   reload.textContent='查看最新内容'
   reload.onclick=()=>editItem(container,existing)
   note.append(reload)
   return
  }
  action(container,existing,dest)
 }
 function finishEdit(text,undo){
  if(!trayPage||opened!==parent)return finish(text,undo)
  const buttons=()=>[...inside.querySelectorAll('.launch')]
  const matches=b=>b.member?.uid===item.uid
  const index=buttons().findIndex(matches)
  if(!finish(text,undo)||opened!==parent||index<0)return
  // Repaint replaces the opener. For deletion or hiding, stay at the
  // same position or go back one item. An empty tray still has a way out.
  const path=openedPath,links=buttons()
  const button=links.find(matches)||links[Math.min(index,links.length-1)]||
   $(path.length>1?'#folderBack':'#folderClose')
  UIMotion.afterClose(dlg,()=>{
   // Even reopening the very same folder starts a new path.
   if(!ownsDialog()||dlg.open||studio.open||openedPath!==path||!button.isConnected||
      current()?.uid!==trayPage||currentStyleId()!==layout||Core.siteSource(state)!==source)return
   const active=document.activeElement
   if(active===document.body||dlg.contains(active))button.focus({preventScroll:true})
  })
 }
 $('#ok').onclick=()=>resolve((parent,item,dest)=>{
  const name=$('#title').value.trim()
  if(!canPlaceIn(dest,item)){$('#error').textContent='文件夹层级过深，请选择上一级位置';return}
  const undo=snapshot(),x=item||{uid:Core.uid()}
  if(isFolder){if(!name)return $('#title').focus();x.name=name;x.items??=[]}
  else{
   const addr=$('#url').value.trim(),id=$('#target').value
   try{
    const l=addr?site(name,addr):{name:name||byId[id].name,url:''}
    if(repeatBlocked(dest.items,l.url,item)){$('#error').textContent='此位置已有该网址';return}
    Object.assign(x,{name:l.name,url:l.url,id:id||undefined,include:$('#include').checked})
    const description=$('#description').value.trim()
    if(description)x.description=description
    else delete x.description
   }catch{$('#error').textContent='请输入有效网址或选择搜索入口';return}
  }
  if(!item||parent!==dest){if(item)removeFrom(parent,x);insert(dest,x)}
  let p=dest
  while(!state.pages.includes(p))p=parentOf(p)
  state.page=state.pages.indexOf(p)
  if(opened!==dest&&opened!==item)closeFolder()
  finishEdit('已保存',undo)
  if(state.layout==='directory')Directory.reveal(x.uid)
 })
 if(item){
  actionButton($('#delete'),item.items?'删除文件夹及内容':'删除快捷方式','删除「'+item.name+'」后，使用同一来源的桌面也会移除对应网站，浏览器书签不受影响。',()=>resolve((parent,item)=>{
   const undo=snapshot();removeDesktopItem(parent,item);finishEdit('已删除',undo)
  }))
  if(hide)$('#hide').onclick=()=>resolve((parent,item)=>{
   const undo=snapshot()
   freezeVisibleCells(parent)
   Core.setTileHidden(item,layout,true)
   finishEdit('已在当前布局隐藏，可在设置中恢复',undo)
  })
 }
}

async function locateDesktopFolder(folder,layout){
 if(!Core.canView(state,layout)||!deskPathTo(folder).length)return
 hidePanel();q.value='';q.blur()
 deskBar()?.leave()
 if(currentStyleId()!==layout){
  if(!await view(true,layout))return
 }else refreshActions()
 folder=folders().find(p=>p.uid===folder.uid)
 const path=deskPathTo(folder)
 if(path.length<2||path.slice(1).some(x=>Core.tileHidden(x,layout)))return
 const index=state.pages.indexOf(path[0]),directory=layout==='directory'
 const sheet=directory?index:[...pages.children].findIndex(s=>{
  const m=s.firstElementChild?.metrics
  return s.page===index&&(!m?.size||m.items.includes(path[1]))
 })
 if(sheet<0)return
 goPage(sheet,false)
 if(directory)Directory.reveal(path[1].uid)
 const button=folderButton(directory?$('#directory'):pages,path[1])
 if(!directory&&!state.snapGrid)button?.scrollIntoView({block:'nearest',inline:'nearest'})
 openFolder(folder,button)
}
