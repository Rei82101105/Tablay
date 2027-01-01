const extensionMode=Platform.extension
let importingBar=false
// Explicitly copying the bar is independent of browsing live bookmarks.
const canCopyBookmarks=()=>installed('bookmarks')&&hasDesktop()
// The tree in an open editor is a snapshot. A second tab may already have
// added or removed the same URL without changing the parent folder's title.
async function originalRepeat(url,parents){
 if(!url||state.bookmarkRepeats)return false
 const lists=await Promise.all(parents.map(id=>Platform.api.bookmarks.getChildren(id)))
 return lists.some(list=>list.some(n=>n.url===url))
}
function syncImportButton(){
 BookmarkSources.observe()
 const button=$('#importToolbar'),mode=$('#bookmarkIconMode')
 if(RuntimeProfile.needs('bar'))$('#connectToolbar').hidden=!extensionMode||!canCopyBookmarks()||!enabled('directory')
 if(RuntimeProfile.needs('bar'))$('#connectToolbar').innerHTML=icon('book')+'在网页导航编辑原件'
 button.hidden=!extensionMode||!canCopyBookmarks()
 if(!mode)return
 mode.parentElement.hidden=mode.hidden=button.hidden
 const label=bookmarkIconModeLabel()
 mode.innerHTML='<small>'+label+'</small>'
 mode.title='书签图标设置 · '+label+'。启用补全且书签插件运行时，缺少清晰图标才会访问收藏网站的 HTTPS 域名。'
 mode.setAttribute('aria-label',mode.title)
}
function setupBookmarks(){
 if(RuntimeProfile.needs('bar'))$('#connectToolbar').onclick=LiveBar.enter
 if(RuntimeProfile.needs('bar'))$('#connectToolbar').title='在网页导航管理浏览器原件，修改会双向同步'
 const button=$('#importToolbar')
 button.insertAdjacentHTML('afterbegin',icon('downfile'))
 button.title='选择要导入收藏夹栏的桌面和更新方式。不会改动浏览器收藏。'
 button.onclick=()=>BookmarkSources.choose()
 const row=document.createElement('div'),mode=document.createElement('button')
 row.id='bookmarkImportActions'
 row.style.display='flex'
 mode.id='bookmarkIconMode'
 mode.onclick=()=>settings('bookmarks')
 button.before(row)
 row.append(button,mode)
 syncImportButton()
}
// Keep the active profile key outside the configuration. Restored items carry
// their old source tags, but restoring a file never changes this browser's ID.
function localBookmarkSource(){
 const key=storeKey+'.bookmarkSource'
 const stored=localStorage.getItem(key),id=Core.bookmarkProfile(stored)
 if(id!==stored)localStorage.setItem(key,id)
 return id
}
function bookmarkCounts({links,folders,existing,conflicts,skipped}){
 return '新增 '+(links+folders)+'（网站 '+links+'、文件夹 '+folders+'）· 已有 '+existing+' · 冲突 '+conflicts+' · 无效 '+skipped
}
// Request access directly from the click so the browser can show its permission sheet.
async function importBookmarks(review=false){
 if(importingBar||!extensionMode||!canCopyBookmarks())return
 const source=state
 const active=()=>state===source&&canCopyBookmarks()
 importingBar=true
 const report=text=>studio.open?statusText(text,true):msg(text)
 try{
  const granted=await Platform.api.permissions.request({permissions:['bookmarks']})
  if(!active())return
  if(!granted){report('未授权读取书签，桌面没有变化');return}
  const [tree]=await Platform.api.bookmarks.getTree()
  if(!active())return
  await ensureCatalog()
  if(!active())return
  let result,profile
  try{profile=localBookmarkSource()}catch{report('无法保存书签来源，请检查存储空间');return}
  try{result=Core.importToolbar(state,tree,builtin,profile)}catch(e){report(e.message);return}
  if(!result.conflicts&&!review)return commit()
  const version=saved
  const describe=x=>esc(x.items?'文件夹「'+x.name+'」':x.name+' · '+x.url)
  const examples=result.preview.map(({previous,incoming})=>
   '<p>桌面已有　'+describe(previous)+'<br>本次导入　'+describe(incoming)+'</p>').join('')
  pop(result.conflicts?'发现重复的书签编号':'确认追加收藏夹栏',
   (result.conflicts?'<p>这些编号可能来自不同浏览器。保留两份会将冲突项作为新增项复制到桌面，不改动原书签。</p>':
    '<p>收藏夹栏已重新读取。只追加缺少的项目，不改动原书签。</p>')+
   '<strong>'+bookmarkCounts(result)+'</strong><div style="overflow-wrap:anywhere;max-height:35vh;overflow:auto">'+examples+'</div>'+
   (result.conflicts>result.preview.length?'<small>仅显示前 '+result.preview.length+' 项冲突</small>':'')+
   '<small role="status" id="importStatus"></small><div class="line"><button class="btn" id="cancelImport">取消</button>'+
   '<button class="btn primary" id="keepBookmarks">'+(result.conflicts?'保留两份并导入':'确认追加')+'</button></div>')
  $('#cancelImport').onclick=()=>dlg.close()
  const keep=$('#keepBookmarks')
  const reviewing=()=>active()&&dlg.open&&keep.isConnected
  // A conflict can stay open while a second tab changes the desktop or the
  // browser edits the bar. Never import items absent from the latest review.
  keep.onclick=async()=>{
   keep.disabled=true
   let text='收藏夹栏已变化，请重新检查。'
   try{
    const [latest]=await Platform.api.bookmarks.getTree()
    if(!reviewing())return
    if(saved!==version||readDesktop()!==version){
     dlg.close();report('桌面已更改，请重新选择导入位置。');return
    }
    if(localStorage.getItem(storeKey+'.bookmarkSource')===profile&&BookmarkSources.sameToolbar(latest,tree)){
     keep.disabled=false
     return commit()
    }
   }catch{text='无法读取收藏夹栏，请检查书签权限。'}
   if(!reviewing())return
   $('#importStatus').textContent=text
   keep.disabled=false
   keep.id='retryImport'
   keep.textContent='重新检查'
   keep.onclick=()=>{dlg.close();importBookmarks(true)}
  }
  function commit(){
   if(!active())return
   state=result.state
   if(!save()){state=source;return}
   if(dlg.open)dlg.close()
   closeFolder();organize(false)
   if(choosing)toggleSelect()
   if(!draw())return
   if(studio.open)closeAfterApply()
   const summary=bookmarkCounts(result)
   if(studio.open)return statusText(summary)
   msg(summary,result.links||result.folders?()=>{
    if(state!==result.state||!canCopyBookmarks())return
    closeFolder()
    state=source
   }:null)
  }
 }catch{
  if(active())report('无法导入收藏夹栏，请检查书签权限。')
 }finally{importingBar=false}
}
// The currently displayed links own their icon metadata. Leaving the folder
// or entering the editor releases those nodes with no pending refresh callback.
function refreshLibraryIcons(){
 for(const link of document.querySelectorAll('#bookmarkPanel .shelf a.name')){
  if(!link.bookmarkIcon)continue
  link.firstElementChild.remove()
  link.insertAdjacentHTML('afterbegin',siteIcon(link.bookmarkIcon))
 }
}
async function openLibrary(importOnly=false,panel=null,initialFolderId){
 const source=state
 if(importOnly===true||!extensionMode)return BookmarkFiles.show(panel)
 let library=null,shown=false,indexed,all
 const parents=new Map(),trail=[]
 // Ignore stale permission prompts, file reads and bookmark requests after
 // navigation or disabling the book manager. Copies need a destination.
 const active=()=>state===source&&installed('bookmarks')&&state.bookmarks&&
  (panel?panel.isConnected:!shown||dlg.open)
 if(!active()){
  return
 }
 const box=panel||document.querySelector('#modal')
 const $=selector=>box.querySelector(selector)
 function show(title,html){
  shown=true
  if(!panel)return pop(title,html)
  box.innerHTML=html
  box.setAttribute('aria-label',title)
 }
 return start()
 async function start(){
  try{
   if(await Platform.api.permissions.contains({permissions:['bookmarks']}))return loadLibrary(initialFolderId)
  }catch{ /* A permission prompt can be retried from an explicit click. */ }
  if(!active())return
  if(initialFolderId)return msg('无法打开文件夹，请检查书签权限')
  show('书签管理','<button id="grant" class="btn primary">授权访问书签</button><small>编辑和删除会修改浏览器原件。</small>')
  $('#grant').onclick=async()=>{
   if(!active())return
   try{if(await Platform.api.permissions.request({permissions:['bookmarks']})){await loadLibrary();return}}catch{}
   if(active())box.querySelector('small').textContent='尚未授权。可以稍后再试。'
  }
 }
 function flatten(node){return [node,...(node.children||[]).flatMap(flatten)]}
 async function loadLibrary(id,query=''){
  try{
   if(!active())return
   library=(await Platform.api.bookmarks.getTree())[0]
   if(!active())return
   const folder=id?flatten(library).find(n=>n.id===id&&n.children):Core.toolbar(library)
   if(id&&id===initialFolderId&&!folder&&!shown)return msg('书签文件夹已不存在')
   browse(folder||library,query)
  }catch{
   if(!active())return
   show('书签管理','<button class="btn" id="retryLibrary">重新读取</button><small>无法读取浏览器书签，请检查权限。</small>')
   $('#retryLibrary').onclick=start
  }
 }
 async function pin(n){
  if(!active()||!hasDesktop())return
  const x=Core.bookmarkItem(n)
  if(!x||x.items?.length===0){$('#note').textContent='没有可固定的网页书签';return}
  if(!state.full)await view(true)
  if(!active()||!hasDesktop()||!state.full)return
  if(repeatBlocked(current().items,x.url)){$('#note').textContent='此位置已有该网址';return}
  if(!canPlaceIn(current(),x)){$('#note').textContent='文件夹层级过深';return}
  // Check the complete destination, including pages and pre-existing items,
  // before changing slots, history, or either of the two saved generations.
  const pages=state.pages.map(p=>p===current()?{...p,items:[...p.items,x]}:p)
  try{Core.validate({...state,pages},TARGET_INDEX)}
  catch{$('#note').textContent='无法添加整项，请尝试添加较小的文件夹。原桌面已保留。';return}
  const undo=snapshot()
  insert(current(),x)
  const text='已添加到当前桌面'
  if(!panel){finish(text,undo);return}
  if(!save()){undo();return}
  draw()
  studioNav()
  const note=$('#note')
  note.textContent=text
  const revert=document.createElement('button')
  revert.className='soft';revert.textContent='撤销'
  const version=saved
  revert.onclick=()=>{
   if(saved!==version||localStorage.getItem(storeKey)!==version){note.textContent='配置已更改，无法撤销旧操作';return}
   undo()
   if(draw())note.textContent='已撤销'
  }
  note.append(' ',revert)
 }
 function folderPath(item){
  const path=[]
  for(let p=parents.get(item);p&&p!==library;p=parents.get(p))path.unshift(p.title||'未命名文件夹')
  return path.join(' › ')
 }
 function browse(node,query='',restore=null,direction=0){
  if(!active())return
  // Reuse the index while navigating. A refresh replaces all node references.
  if(indexed!==library){
   indexed=library
   all=flatten(library)
   trail.length=0
   parents.clear()
   for(const folder of all)for(const child of folder.children||[])parents.set(child,folder)
  }
  const root=node===library
  const create=!root&&!node.unmodifiable?
   '<button class="btn" id="makeFolder">'+icon('folder')+'新建文件夹</button>'+
   '<button class="btn primary" id="makeMark">'+icon('plus')+'新建书签</button>':''
  show('书签管理',
   '<div class="bookmarkTools"><input class="field" type="search" id="lookup" autocomplete="off" aria-label="查找全部书签" placeholder="查找名称或网址">'+create+'</div>'+
   '<div class="crumb"><button id="back">'+icon('left')+'返回</button><span></span>'+
   '<button id="refreshLibrary" class="icon" title="刷新书签" aria-label="刷新书签">'+icon('restore')+'</button></div>'+
   '<div class="shelf"></div><small role="status" id="note"></small>')
  const lookup=$('#lookup')
  lookup.value=query
  $('#refreshLibrary').onclick=()=>loadLibrary(node.id,lookup.value)
  const heading=$('.crumb span')
  const location=root?'全部书签':node.title||'未命名文件夹'
  if($('#makeFolder')){
   $('#makeFolder').onclick=()=>editOriginal(node,null,true)
   $('#makeMark').onclick=()=>editOriginal(node,null,false)
  }
  function filter(position){
   const key=lookup.value.trim().toLowerCase()
   const results=key?all.slice(1).filter(n=>(n.title+' '+(n.url||'')).toLowerCase().includes(key)):node.children
   heading.textContent=key?'全部书签 · '+results.length+' 项':location
   for(const button of box.querySelectorAll('.bookmarkTools button'))button.hidden=!!key
   $('#back').hidden=root&&!key
   $('#back').onclick=key?()=>{lookup.value='';filter();lookup.focus()}:()=>{
    const last=trail.pop()
    if(last)browse(last.node,last.query,last,-1)
    else browse(parents.get(node)||library,'',null,-1)
   }
   const shelf=$('.shelf');shelf.replaceChildren();shelf.scrollTop=0
   let count=0
   function more(size=60){
    shelf.querySelector('.more')?.remove()
    for(const n of results.slice(count,count+size)){
     const row=document.createElement('div');row.className='bookmark'
     const safe=Core.web(n.url)
     const name=document.createElement(safe?'a':'button')
     if(safe){name.href=n.url;name.rel='noreferrer';if(panel)name.target='_blank'}
     name.className='name';name.title=n.url||n.title
     if(safe)name.bookmarkIcon={name:n.title,url:n.url,bookmarkId:n.id}
     name.innerHTML=(n.children?icon('folder'):safe?siteIcon(name.bookmarkIcon):icon('globe'))+
      '<span>'+esc(n.title||n.url||'未命名')+'</span>'
     // Identically titled results can be different browser originals.
     const path=key&&folderPath(n)
     if(path){
      const location=document.createElement('small')
      location.className='bookmarkLocation'
      location.appendChild(document.createElement('bdi')).textContent=path
      name.lastElementChild.append(location)
      name.title+='\n'+path
     }
     if(safe)name.appendChild(document.createElement('small')).textContent=new URL(n.url).hostname
     if(!safe&&!n.children)name.disabled=true
     if(n.children)name.onclick=()=>{
      trail.push({node,query:lookup.value,count,top:shelf.scrollTop,folder:n})
      browse(n,'',null,1)
     }
     row.append(name)
     function action(k,title,fn){
      const b=document.createElement('button');b.className='icon';b.innerHTML=icon(k);b.title=title;b.setAttribute('aria-label',title);b.onclick=fn;row.append(b)
     }
     if(hasDesktop()&&(safe||n.children))action('plus','添加到桌面',()=>pin(n))
     if(!library.children.includes(n)&&!n.unmodifiable&&(safe||n.children))action('edit','编辑原书签',()=>editOriginal(node,n,!!n.children))
     shelf.append(row)
     if(position?.folder===n)name.focus({preventScroll:true})
    }
    count+=size
    if(count<results.length){
     const b=document.createElement('button');b.className='btn more';b.textContent='查看更多';b.onclick=()=>more();shelf.append(b)
    }
   }
   more(position?.count)
   if(position)shelf.scrollTop=position.top
   if(!results.length){
    const empty=document.createElement('p')
    empty.textContent=key?'未找到书签':'暂无书签'
    shelf.append(empty)
   }
  }
  lookup.oninput=()=>filter()
  filter(restore)
  if(direction){
   if(!restore)($('#back').hidden?lookup:$('#back')).focus({preventScroll:true})
   UIMotion.shift($('.shelf'),direction,true)
  }else if(!panel&&!restore)lookup.focus()
 }
 function editOriginal(node,n,folder){
  if(!active())return
  const dirs=[],blocked=new Set(n?flatten(n):[])
  function walk(f,prefix){
   if(!f.children||f.unmodifiable||blocked.has(f))return
   dirs.push({id:f.id,path:prefix+f.title})
   for(const child of f.children)walk(child,prefix+f.title+' / ')
  }
  library.children.forEach(f=>walk(f,''))
  const kind=folder?'文件夹':'书签',query=$('#lookup').value
  show((n?'编辑':'新建')+'浏览器'+kind,
   (folder?'':'<label>网址<input class="field" id="url" placeholder="example.com" value="'+esc(n?.url||'')+'"></label>')+
   '<label>名称<input id="title" class="field" maxlength="256" value="'+esc(n?.title||'')+'"></label>'+
   '<label>位置<select class="field" id="parent">'+dirs.map(f=>'<option value="'+esc(f.id)+'" '+(f.id===(n?.parentId||node.id)?'selected':'')+'>'+esc(f.path)+'</option>').join('')+'</select></label>'+
   '<small role="status" id="note">将直接修改浏览器书签。</small><div class="line">'+
   (n&&!n.children?.length?'<button id="delete" class="btn warn">删除原件</button>':'')+
   '<button class="btn" id="cancel">取消</button><button class="btn primary" id="ok">保存到浏览器</button></div>')
  $(n||folder?'#title':'#url').focus()
  $('#cancel').onclick=()=>browse(node,query)
  let busy=false
  const submit=$('#ok')
  async function change(fn,url,parentId){
   if(!active()||busy)return
   busy=true
   box.querySelectorAll('button').forEach(b=>b.disabled=true)
   try{
    // The browser or a second tab may have edited this item since we opened it.
    if(n){
     const [latest]=await Platform.api.bookmarks.get(n.id)
     if(!latest||latest.unmodifiable||latest.title!==n.title||latest.url!==n.url||
      latest.parentId!==n.parentId)throw Error('stale')
    }
    const duplicate=await originalRepeat(url,[parentId])
    if(!active()||!submit.isConnected)return
    if(duplicate){
     busy=false
     box.querySelectorAll('button').forEach(b=>b.disabled=false)
     $('#note').textContent='此位置已有该网址'
     $('#url').focus()
     return
    }
    await fn()
    await loadLibrary(node.id,query)
   }catch{
    await loadLibrary(node.id,query)
    if(active()&&$('#note'))$('#note').textContent='书签已变化或无法修改，已重新读取。'
   }
  }
  if($('#delete'))$('#delete').onclick=()=>{if(confirm('确认从浏览器删除「'+(n.title||n.url)+'」？'))change(()=>Platform.api.bookmarks.remove(n.id))}
  for(const field of box.querySelectorAll('input'))field.onkeydown=e=>{
   if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){
    e.preventDefault();e.stopPropagation();$('#ok').click()
   }
  }
  $('#ok').onclick=()=>{
   const parentId=$('#parent').value
   if(!parentId)return
   const fields={title:$('#title').value.trim()}
   if(!folder)try{
    const link=site(fields.title,$('#url').value.trim())
    fields.url=link.url
    fields.title=link.name
   }catch{$('#note').textContent='请输入有效网页地址';$('#url').focus();return}
   if(!fields.title)return $('#title').focus()
   change(async()=>{
    if(!n)return Platform.api.bookmarks.create({...fields,parentId})
    if(parentId!==n.parentId)await Platform.api.bookmarks.move(n.id,{parentId})
    if(active()&&(fields.title!==n.title||fields.url!==n.url))await Platform.api.bookmarks.update(n.id,fields)
   },n?.parentId===parentId&&n.url===fields.url?null:fields.url,parentId)
  }
 }
}
