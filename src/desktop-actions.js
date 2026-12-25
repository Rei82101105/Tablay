const folders=()=>state.pages.flatMap(function walk(p){return [p,...foldersOn(p).flatMap(walk)]})
const parentOf=x=>folders().find(p=>p.items.includes(x))
const enhanced=()=>state.omni&&state.desktopSearch&&!q.form.hidden&&!PrivacySpace.command(q.value)&&q.value.trim()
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
 for(const b of document.querySelectorAll('.launch,.siteLink'))if(b.member&&!b.nativeEntry)configure(b,b.member)
 refreshSelection()
}
function refreshSelection(){
 $('#review').hidden=!choosing
 if(choosing)$('#review').textContent='预览所选网站 · '+selection.size
 $('body').classList.toggle('searching',!!enhanced())
}
function toggleSelect(){
 choosing=!choosing;selection.clear()
 if(organizing)organize(false)
 $('#multi').innerHTML=icon('check')+(choosing?'取消多选':'多选搜索')
 document.body.classList.toggle('selecting',choosing)
 refreshActions()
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
function preview(name,items,targets=byId){
 const word=q.value.trim(),excluded=new Set()
 let deep=false
 function show(){
  const {results,skipped}=Core.plan(items,word,targets,deep)
  pop(name,'<div class="query">'+icon('lens')+'<span>'+esc(word)+'</span></div>'+
   (items.some(t=>t.items)?'<label class="option"><input id="deep" type="checkbox" '+(deep?'checked':'')+'>包含子文件夹</label>':'')+
   '<div id="choices">'+results.map(({item,host},i)=>'<label class="choice"><input type="checkbox" data-i="'+i+'" '+(excluded.has(item)?'':'checked')+'>'+img(targets[item.id])+'<span>'+esc(item.name)+'</span><small>'+esc(host)+'</small></label>').join('')+
   skipped.map(({item,why})=>'<div class="skip">'+esc(item.name)+' · '+why+'</div>').join('')+'</div><small>本次勾选不会改动文件夹。结果在后台标签页中打开。</small><button class="btn primary wide" id="run"></button><small id="report" role="status"></small>')
  const run=$('#run'),report=$('#report')
  if($('#deep'))$('#deep').onchange=e=>{deep=e.target.checked;show()}
  const selected=()=>results.filter(r=>!excluded.has(r.item))
  function label(){run.textContent='搜索这 '+selected().length+' 个网站';run.disabled=!selected().length}
  label()
  box.querySelectorAll('[data-i]').forEach(c=>c.onchange=()=>{const x=results[c.dataset.i].item;if(c.checked)excluded.delete(x);else excluded.add(x);label()})
  let failures=null
  run.onclick=async()=>{
   const list=failures||selected()
   if(omniData?.limit!=='off'&&list.length>(Number(omniData?.limit)||5)&&!confirm('将打开 '+list.length+' 个标签页，继续吗？'))return
   run.disabled=true;box.querySelectorAll('input').forEach(i=>i.disabled=true)
   failures=await Core.execute(list,Platform.open)
   report.textContent='本次已打开 '+(list.length-failures.length)+' 个标签页'+(failures.length?'。未打开 '+failures.map(f=>f.item.name).join('、'):'')
   run.textContent=failures.length?'仅重试失败的 '+failures.length+' 项':'完成'
   run.disabled=false
   if(!failures.length)run.onclick=()=>dlg.close()
  }
 }
 show()
}
function switchView(){return view(!(requestedFull??state.full))}
async function view(full,layout){
 if(privateHost)return false
 layout=layout||state.layout
 if(full&&!Core.canView(state,layout))return
 const request=++viewRequest
 requestedFull=full
 try{
  const warm=layout==='tablet'&&parkedPhone?.model===state&&parkedPhone.hiddenVersion===saved&&
   parkedPhone.width===innerWidth&&parkedPhone.height===innerHeight
  if(full&&!state.full&&!warm&&state.enhanceIcons&&state.bookmarks){
   await Promise.all([ensureCatalog(),siteIcon.prime(state,current())])
  }else if(full&&!groups.length)await ensureCatalog()
 }finally{
  if(request===viewRequest)requestedFull=undefined
 }
 if(request!==viewRequest||full&&!Core.canView(state,layout))return
 if(drag)cancelDrag()
 closeFolder();if(choosing)toggleSelect();organize(false)
 if(!full)parkPhone()
 if(full&&layout)Core.switchLayout(state,layout)
 state.full=full
 if(full&&!state.initialized){Core.seed(state,byId,groups);state.initialized=true}
 let committed=false
 document.body.classList.add('switching')
 Minimal.transition($('main'),()=>{
  committed=draw()
  if(committed&&LiveBar.available()&&state.barOnly&&!LiveBar.active())LiveBar.resume()
 })
 return committed
}
function addMenu(){
 const actions=[
  ['plus','网站',()=>editItem(current())],
  ['folder','文件夹',()=>editItem(current(),null,true)],
  ['grid','从平台库中添加',()=>catalogPicker(false,addMenu)],
  ['group','从组预设添加',()=>catalogPicker(true,addMenu)]
 ]
 if(installed('bookmarks')&&hasDesktop())actions.push(['book','导入书签 HTML',()=>openLibrary(true)])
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
 pop((item?'编辑':'添加')+kind,'<label>名称<input class="field" id="title" maxlength="80" value="'+esc(item?.name||'')+'"></label>'+
 (isFolder?'':'<label>网址<input class="field" id="url" placeholder="https://example.com" value="'+esc(item?.url||'')+'"></label>'+
 '<label>站内搜索<select id="target" class="field"><option value="">仅导航</option>'+Object.values(byId).map(t=>'<option value="'+esc(t.id)+'" '+(item?.id===t.id?'selected':'')+'>'+esc(t.name)+'</option>').join('')+'</select></label>'+
 '<label class="option"><input id="include" type="checkbox" '+(item?.include===false?'':'checked')+'>参与文件夹搜索</label>')+
 '<label>位置<select id="dest" class="field">'+targets.map((t,i)=>'<option value="'+i+'" '+(t===parent?'selected':'')+'>'+esc(state.pages.includes(t)?pageLabel(t):'　↳ '+t.name)+'</option>').join('')+'</select></label><small id="error"></small><div class="line">'+(item?'<button class="btn warn" id="delete">删除</button><button class="btn" id="hide">此布局隐藏</button>':'')+'<button class="btn primary" id="ok">保存</button></div>')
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
 const resolve=async action=>{
  let latest
  try{latest=readDesktop()}catch{return reportSaveError('读取配置失败，请检查存储权限后重试。')}
  if(latest!==saved){
   if(!latest)return reportSaveError('其他页面已清除配置，请重新加载。')
   try{await restore(latest)}catch{return reportSaveError('其他页面的配置无法读取，请先检查备份。')}
   if(!dlg.open||saved!==latest||!state.full)return reportSaveError('其他页面已更改桌面，请重新选择。')
   closeFolder()
   paint()
  }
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
   }catch{$('#error').textContent='请输入有效网址或选择搜索入口';return}
  }
  if(!item||parent!==dest){if(item)removeFrom(parent,x);insert(dest,x)}
  let p=dest
  while(!state.pages.includes(p))p=parentOf(p)
  state.page=state.pages.indexOf(p)
  if(opened!==dest&&opened!==item)closeFolder()
  finish('已保存',undo)
  if(state.layout==='directory')Directory.reveal(x.uid)
 })
 if(item){
  actionButton($('#delete'),item.items?'删除文件夹及内容':'删除快捷方式','删除「'+item.name+'」在所有布局中的副本，浏览器书签不受影响。',()=>resolve((parent,item)=>{
   const undo=snapshot();removeFrom(parent,item);finish('已删除',undo)
  }))
  $('#hide').onclick=()=>resolve((parent,item)=>{
   const undo=snapshot()
   freezeVisibleCells(parent)
   Core.setTileHidden(item,state.layout,true)
   finish('已在当前布局隐藏，可在设置中恢复',undo)
  })
 }
}

async function locateDesktopFolder(folder,layout){
 if(!Core.canView(state,layout)||!deskPathTo(folder).length)return
 hidePanel();q.value='';q.blur()
 LiveBar.leave()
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
