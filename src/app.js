let choosing=false, selection=new Set(), painted='', saved=null
const folders=()=>state.pages.flatMap(function walk(p){return [p,...foldersOn(p).flatMap(walk)]})
const parentOf=x=>folders().find(p=>p.items.includes(x))
const enhanced=()=>state.omni&&q.value.trim()
function save(){
 if(!ready)return false
 try{
  const next=JSON.stringify({...state,page:homeIndex()})
  if(next===saved)return true
  const old=localStorage.getItem(storeKey)
  if(old!==saved&&old!==null){statusText('其他页面已修改配置，请刷新后重试',true);return}
  if(old)localStorage.setItem(storeKey+'.previous',old)
  localStorage.setItem(storeKey,next);saved=next;statusText('已保存');return true
 }catch{statusText('保存失败，请导出备份',true)}
}
function draw(){
 document.body.classList.toggle('motion',state.motion)
 document.body.classList.toggle('full',state.full)
 document.body.classList.toggle('large',state.large)
 document.body.style.setProperty('--veil',state.shade/100)
 tick()
 syncModules()
 document.body.classList.toggle('pure',!state.full&&!state.clock&&!state.date)
 $('#clock').hidden=!state.clock&&!state.date
 $('time').hidden=!state.clock;$('#date').hidden=!state.date
 $('#pureName').hidden=state.full||state.clock||state.date
 $('#pureName').textContent=byId[state.engine]?.name||'搜索'
 $('#mini').hidden=!state.full
 $('#full').hidden=state.full
 $('#full').innerHTML=icon('grid')
 $('#engine').innerHTML=img(byId[state.engine])+icon('down')
 const service=byId[state.engine]?.name||'浏览器默认搜索'
 $('#engine').title='切换搜索目标 · '+service
 $('#engine').setAttribute('aria-label',$('#engine').title)
 q.placeholder=state.engine==='browser'?'输入搜索内容':service
 $('#bookmarks').hidden=!state.bookmarks
 $('#multi').hidden=!state.omni
 $('#extras').inert=!state.full
 $('#photo').hidden=!state.bg
 if(state.bg)$('#photo').src=state.bg
 if(painted!==state.mode){landscape(state.mode);painted=state.mode}
 Minimal.apply()
 hidePanel();renderDesk();refreshActions();save()
}
function hidePanel(){sug.hidden=true;sug.replaceChildren()}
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
 for(const b of document.querySelectorAll('.launch,.siteLink'))if(b.member)configure(b,b.member)
 const hint=$('#hint')
 hint.hidden=!state.full||(!enhanced()&&!choosing)
 hint.innerHTML=choosing?'<button type="button" id="review">预览所选网站 · '+selection.size+'</button>':'点击网站搜索，打开文件夹可同时搜多个网站'
 if(choosing)$('#review').onclick=()=>{if(!selection.size)return msg('请先选择网站或文件夹');if(!enhanced()){q.focus();return msg('请先输入关键词')}preview('临时搜索',[...selection])}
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
 if(organizing){e.preventDefault();editItem(container,item);return}
 if(item.items){
  e.preventDefault()
  if(enhanced())preview(item.name,item.items)
  else openFolder(item)
 }else if(!item.url){
  e.preventDefault()
  if(enhanced()&&byId[item.id])location.assign(Core.query(byId[item.id].url,q.value))
  else msg('仅搜索入口。输入关键词，或编辑并补充主页。')
 }
}
function link(x,p){
 const b=document.createElement(x.url?'a':'button')
 b.className='siteLink';configure(b,x)
 b.innerHTML=(x.items?icon('folder'):siteIcon(x))+'<span>'+esc(x.name)+'</span>'
 b.onclick=e=>activate(e,b,x,p)
 b.oncontextmenu=e=>{e.preventDefault();editItem(p,x)}
 return b
}
function renderDirectory(){
 const region=$('#directory');region.replaceChildren()
 const tabs=document.createElement('nav')
 state.pages.forEach((p,i)=>{
  const b=document.createElement('button')
  b.textContent=pageLabel(p);b.classList.toggle('active',i===state.page)
  b.onclick=()=>goPage(i);tabs.append(b)
 })
 region.append(tabs)
 for(const p of [current(),...foldersOn(current())]){
  if(p.hidden===state.layout)continue
  const row=document.createElement('div');row.className='groupLine'
  if(p===current())row.innerHTML='<strong>常用</strong>'
  else row.append(link(p,current()))
  const links=document.createElement('div')
  for(const x of p.items){
   if(x.hidden!==state.layout&&(!x.items||p!==current()))links.append(link(x,p))
  }
  if(!links.children.length)links.textContent='暂无网站'
  row.append(links);region.append(row)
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
function suggest(){
 refreshActions()
 if(!enhanced()||choosing||state.full)return hidePanel()
 renderSuggestions()
}
async function search(id=state.engine){
 const word=q.value.trim();if(!word)return q.focus()
 hidePanel()
 try{
  if(id==='browser')await Platform.search(word)
  else location.assign(Core.query(byId[id].url,word))
 }catch(e){msg(e.message)}
}
function picker(){
 pop('选择搜索目标',['browser',...BASIC.map(e=>e.id)].map(id=>'<button class="action" data-engine="'+id+'">'+img(byId[id])+esc(byId[id]?.name||'浏览器默认搜索')+(state.engine===id?icon('check'):'')+'</button>').join(''))
 box.querySelectorAll('[data-engine]').forEach(b=>b.onclick=()=>{state.engine=b.dataset.engine;finish();q.focus()})
}
let viewRequest=0,requestedFull
function switchView(){return view(!(requestedFull??state.full))}
async function view(full){
 const request=++viewRequest
 requestedFull=full
 try{
  if(full&&!groups.length)await ensureCatalog()
 }finally{
  if(request===viewRequest)requestedFull=undefined
 }
 if(request!==viewRequest)return
 if(drag)cancelDrag()
 closeFolder();if(choosing)toggleSelect();organize(false)
 state.full=full
 if(full&&!state.initialized){Core.seed(state,byId,groups);state.initialized=true}
 Minimal.transition($('main'),draw)
}
function addMenu(){
 pop('添加到当前桌面',[
  ['plus','网站'],['folder','文件夹'],['group','从 200 个组预设添加'],['book','导入书签 HTML']
 ].map(([k,t])=>'<button class="action">'+icon(k)+t+'</button>').join(''))
 const actions=[()=>editItem(current()),()=>editItem(current(),null,true),groupPicker,()=>openLibrary(true)]
 box.querySelectorAll('button').forEach((b,i)=>b.onclick=actions[i])
}
function groupPicker(){
 pop('预设文件夹','<input id="filter" class="field" placeholder="搜索名称、领域或网站"><div class="shelf"></div>')
 function list(){
  const keyword=$('#filter').value.trim().toLowerCase()
  const shelf=$('.shelf');shelf.replaceChildren()
  for(const g of groups){
   const names=g.ids.map(id=>byId[id].name).join(' · ')
   if(!(names+g.name+g.category).toLowerCase().includes(keyword))continue
   const b=document.createElement('button')
   b.className='action'
   b.innerHTML=icon('folder')+'<span>'+esc(g.name)+'<small>'+esc(names)+'</small></span>'
   b.disabled=foldersOn(current()).some(x=>x.name===g.name)
   b.onclick=()=>{const undo=snapshot();insert(current(),Core.folder(g,byId,0));finish('已添加文件夹，缺少主页的入口仅供搜索',undo)}
   shelf.append(b)
  }
 }
 $('#filter').oninput=list;list();$('#filter').focus()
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
 $('#title').focus()
 if(!isFolder){
  $('#url').oninput=()=>{try{$('#target').value=site('',$('#url').value.trim()).id||''}catch{$('#target').value=''}}
  $('#target').onchange=()=>{
   const id=$('#target').value
   if(!id)return
   if(!$('#url').value)$('#url').value=Core.home(id)
   if(!$('#title').value)$('#title').value=byId[id].name
  }
 }
 $('#ok').onclick=()=>{
  const name=$('#title').value.trim(),dest=targets[Number($('#dest').value)]
  if(!canPlaceIn(dest,item)){$('#error').textContent='文件夹层级过深，请选择上一级位置';return}
  const undo=snapshot(),x=item||{uid:Core.uid()}
  if(isFolder){if(!name)return $('#title').focus();x.name=name;x.items??=[]}
  else{
   const addr=$('#url').value.trim(),id=$('#target').value
   try{
    const l=addr?site(name,addr):{name:name||byId[id].name,url:''}
    Object.assign(x,{name:l.name,url:l.url,id:id||undefined,include:$('#include').checked})
   }catch{$('#error').textContent='请输入有效网址或选择搜索入口';return}
  }
  if(!item||parent!==dest){if(item)removeFrom(parent,x);insert(dest,x)}
  let p=dest
  while(!state.pages.includes(p))p=parentOf(p)
  state.page=state.pages.indexOf(p)
  if(opened!==dest&&opened!==item)closeFolder()
  finish('已保存',undo)
 }
 if(item){
  $('#delete').onclick=()=>{
   if(!confirm('从所有布局删除「'+item.name+'」'+(item.items?'及其内容':'')+'？浏览器书签不受影响。'))return
   const undo=snapshot();removeFrom(parent,item);finish('已删除',undo)
  }
  $('#hide').onclick=()=>{const undo=snapshot();item.hidden=state.layout;finish('已在当前布局隐藏，可在设置中恢复',undo)}
 }
}
function updateTargets(){
 for(const id of Object.keys(byId))if(!builtin[id])delete byId[id]
 for(const e of state.custom)byId[e.id]=e
}
async function restore(raw){
 if(raw){
  const data=JSON.parse(raw)
  if(data.full||data.custom?.length||data.pages?.some(p=>p.items?.length))await ensureCatalog()
  state=Core.validate(data,builtin)
  state.page=homeIndex()
  parts.set(current(),state.home?.part??0)
  if(/^data:image\/jpeg;base64,[\w+/=]+$/.test(data.bg))state.bg=data.bg
  updateTargets()
 }
 saved=raw
}
async function boot(){
 for(const [id,key] of Object.entries({mini:'minimal',add:'plus',settings:'settings',quickOpen:'group',go:'lens',folderBack:'left',folderAdd:'plus',folderClose:'close',close:'close'})){
  $('#'+id).insertAdjacentHTML('afterbegin',icon(key))
 }
 $('#settings').onclick=()=>settings()
 $('#quickOpen').onclick=()=>launchQuick()
 $('#mini').onclick=()=>view(false);$('#full').onclick=()=>view(true)
 $('#multi').onclick=toggleSelect
 $('#engine').onclick=picker
 $('#close').onclick=()=>dlg.close()
 $('form').onsubmit=e=>{e.preventDefault();search()}
 q.oninput=suggest;q.onfocus=suggest
 q.onclick=()=>{if(sug.hidden)suggest()}
 document.addEventListener('pointerdown',e=>{if(!e.target.closest('form'))hidePanel()})
 document.addEventListener('focusin',e=>{if(!e.target.closest('form'))hidePanel()})
 document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||e.keyCode===229||studio.open||window.TablayOmni?.active?.()){return}
  if(dlg.open){
   if(e.key==='Enter'&&e.target.matches('.field')&&$('#ok'))$('#ok').click()
   return
  }
  if(e.key==='Escape'&&!sug.hidden){e.preventDefault();q.focus();hidePanel();return}
  if(e.key==='Escape'&&choosing){e.preventDefault();toggleSelect();return}
  if(deskKeys(e))return
  if(e.altKey&&e.code==='KeyM'){e.preventDefault();if(!e.repeat)switchView();return}
  if(e.key==='/'&&e.target!==q&&!e.ctrlKey){e.preventDefault();q.focus()}
  if(!sug.hidden&&e.target.closest('#suggest button')&&['ArrowLeft','ArrowRight'].includes(e.key)&&!sug.closest('.compactBar')){
   const column=e.target.parentElement
   const other=e.key==='ArrowLeft'?column.previousElementSibling:column.nextElementSibling
   if(other){
    const index=Array.from(column.querySelectorAll('button')).indexOf(e.target)
    const list=other.querySelectorAll('button')
    e.preventDefault()
    list[Math.min(index,list.length-1)]?.focus()
   }
   return
  }
  if(!sug.hidden&&['ArrowDown','ArrowUp'].includes(e.key)){
   const rows=[q,...sug.querySelectorAll('button')]
   e.preventDefault();rows[(rows.indexOf(e.target)+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length].focus()
  }
 })
 let issue=''
 try{
  const raw=localStorage.getItem(storeKey)
  try{await restore(raw)}catch{
   const previous=localStorage.getItem(storeKey+'.previous')
   if(!previous)throw Error()
   await restore(previous);localStorage.setItem(storeKey,previous)
   issue='已恢复上一次可用的配置'
  }
  ready=true
 }catch{issue='本地配置读取失败，未覆盖原数据。请先导出或检查存储空间。'}
 if(Platform.firefox){
  await Platform.syncIcons()
  Platform.api.permissions.onRemoved.addListener(revoked=>{
   if(!revoked.data_collection?.includes('bookmarksInfo'))return
   Platform.icons.allowed=false
   draw()
   if(studio.open&&section==='bookmarks')renderStudio()
  })
  Platform.api.permissions.onAdded.addListener(grant=>{
   if(!grant.data_collection?.includes('bookmarksInfo'))return
   Platform.icons.allowed=true
   draw()
  })
 }
 setupDesk()
 setupMenu()
 setupBookmarks()
 draw()
 setInterval(()=>{
  if((state.clock||state.date)&&tick()){
   Minimal.apply()
   if(state.full&&state.snapGrid&&state.layout==='tablet')scheduleDeskLayout()
  }
 },1000)
 if(issue)msg(issue)
 window.addEventListener('storage',async e=>{
  if(e.key!==storeKey||!e.newValue||drag||dlg.open)return
  try{closeFolder();if(choosing)toggleSelect();await restore(e.newValue);draw();if(studio.open)renderStudio()}catch{msg('其他标签页的配置不可用')}
 })
}
boot()
