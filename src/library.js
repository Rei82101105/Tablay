const extensionMode=Platform.extension
let importingBar=false
// Explicitly copying the bar is independent of browsing live bookmarks.
const canCopyBookmarks=()=>installed('bookmarks')&&installed('full')
function syncImportButton(){
 const button=$('#importToolbar'),mode=$('#bookmarkIconMode')
 $('#connectToolbar').hidden=!extensionMode||!canCopyBookmarks()
 $('#connectToolbar').innerHTML=icon('book')+(state.linkedBar?'打开收藏夹栏':'导入收藏夹栏 · 双向同步')
 button.hidden=!extensionMode||!canCopyBookmarks()
 if(!mode)return
 mode.hidden=button.hidden
 const label=bookmarkIconModeLabel()
 mode.innerHTML='<small>'+label+'</small>'
 mode.title='书签图标设置 · '+label+'。启用补全且书签插件运行时，缺少清晰图标才会访问收藏网站的 HTTPS 域名。'
 mode.setAttribute('aria-label',mode.title)
}
function setupBookmarks(){
 $('#connectToolbar').onclick=LiveBar.enter
 $('#connectToolbar').title='在网页导航管理浏览器原件，修改会双向同步'
 const button=$('#importToolbar')
 button.insertAdjacentHTML('afterbegin',icon('downfile'))
 button.title='复制到独立桌面，保留原有文件夹。不会改动浏览器收藏。'
 button.onclick=importBookmarks
 const row=document.createElement('div'),mode=document.createElement('button')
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
 let id=localStorage.getItem(key)
 if(!id){
  id=Core.uid()
  localStorage.setItem(key,id)
 }
 return id
}
function bookmarkCounts({links,folders,existing,conflicts,skipped}){
 return '新增 '+(links+folders)+'（网站 '+links+'、文件夹 '+folders+'）· 已有 '+existing+' · 冲突 '+conflicts+' · 无效 '+skipped
}
// Request access directly from the click so the browser can show its permission sheet.
async function importBookmarks(){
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
  if(!result.conflicts)return commit()
  const describe=x=>esc(x.items?'文件夹「'+x.name+'」':x.name+' · '+x.url)
  const examples=result.preview.map(({previous,incoming})=>
   '<p>桌面已有　'+describe(previous)+'<br>本次导入　'+describe(incoming)+'</p>').join('')
  pop('发现重复的书签编号','<p>这些编号可能来自不同浏览器。保留两份会将冲突项作为新增项复制到桌面，不改动原书签。</p>'+
   '<strong>'+bookmarkCounts(result)+'</strong><div style="overflow-wrap:anywhere;max-height:35vh;overflow:auto">'+examples+'</div>'+
   (result.conflicts>result.preview.length?'<small>仅显示前 '+result.preview.length+' 项冲突</small>':'')+
   '<div class="line"><button class="btn" id="cancelImport">取消</button><button class="btn primary" id="keepBookmarks">保留两份并导入</button></div>')
  $('#cancelImport').onclick=()=>dlg.close()
  $('#keepBookmarks').onclick=commit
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
    state.pages=source.pages
    state.page=source.page
    state.full=source.full
    state.layout=source.layout
    state.initialized=source.initialized
   }:null)
  }
 }catch{
  if(active())report('无法导入收藏夹栏，请检查书签权限。')
 }finally{importingBar=false}
}
async function openLibrary(importOnly=false,panel=null){
 const source=state
 const live=extensionMode&&importOnly!==true
 let library=null,shown=false
 // Ignore stale permission prompts, file reads and bookmark requests after
 // navigation, disabling the live library or unloading either dependency.
 const active=()=>state===source&&installed('bookmarks')&&(live?state.bookmarks:installed('full'))&&
  (panel?panel.isConnected:!shown||dlg.open)
 if(!active())return
 if(!groups.length)await ensureCatalog()
 if(!active())return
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
  if(!live){
   show('浏览器书签','<p>选择浏览器导出的书签 HTML 文件，预览后可把常用网址固定到桌面。</p><button class="btn primary" id="import">选择书签文件</button><input id="file" hidden type="file" accept=".html,.htm"><small>固定副本不影响浏览器书签。</small><button id="examples" class="btn">查看示例</button>')
   $('#examples').hidden=!current().items.length
   $('#examples').onclick=()=>{
    library={children:current().items.map(x=>({title:x.name,url:x.url,children:x.items?.map(y=>({title:y.name,url:y.url}))}))}
    browse(library)
   }
   $('#import').onclick=()=>$('#file').click()
   $('#file').onchange=async e=>{
    const file=e.target.files[0];if(!file)return;if(file.size>5000000){box.querySelector('small').textContent='文件超过 5 MB';return}
    const html=await file.text()
    if(!active())return
    const tpl=document.createElement('template');tpl.innerHTML=html
    function parse(dl){
     const items=[]
     for(const dt of dl?.querySelectorAll(':scope > dt')||[]){
      const a=dt.querySelector(':scope > a[href]'),h=dt.querySelector(':scope > h3')
      if(a&&/^https?:\/\//i.test(a.getAttribute('href')))items.push({title:a.textContent,url:a.getAttribute('href')})
      else if(h)items.push({title:h.textContent,children:parse(dt.querySelector(':scope > dl'))})
     }
     return items
    }
    library={children:parse(tpl.content.querySelector('dl'))}
    if(!library.children.length){box.querySelector('small').textContent='未找到可导入的网页书签';return}
    browse(library)
   }
   return
  }
  if(await Platform.api.permissions.contains({permissions:['bookmarks']})){await loadLibrary();return}
  if(!active())return
  show('浏览器书签','<button id="grant" class="btn primary">浏览和整理原书签</button><small>'+
   (installed('full')?'只想复制到桌面？选择「导入副本」。':'授权后可以在这里浏览和编辑浏览器书签。')+'</small>')
  $('#grant').onclick=async()=>{
   if(!active())return
   try{if(await Platform.api.permissions.request({permissions:['bookmarks']})){await loadLibrary();return}}catch{}
   if(active())box.querySelector('small').textContent='尚未授权。可以稍后再试。'
  }
 }
 function flatten(node){return [node,...(node.children||[]).flatMap(flatten)]}
 async function loadLibrary(id){
  try{
   if(!active()||!live)return
   library=(await Platform.api.bookmarks.getTree())[0]
   if(!active())return
   browse(id?flatten(library).find(n=>n.id===id)||library:Core.toolbar(library)||library)
  }catch{if(active())show('浏览器书签','无法读取书签，请检查授权后重试。')}
 }
 async function pin(n){
  if(!active()||!installed('full'))return
  const x=Core.bookmarkItem(n)
  if(!x||x.items?.length===0){$('#note').textContent='没有可固定的网页书签';return}
  if(!state.full)await view(true)
  if(!active()||!installed('full')||!state.full)return
  if(repeatBlocked(current().items,x.url)){$('#note').textContent='此位置已有该网址';return}
  const undo=snapshot()
  if(!canPlaceIn(current(),x)){$('#note').textContent='文件夹层级过深';return}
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
 function browse(node){
  if(!active())return
  const all=flatten(library),root=node===library
  show('浏览器书签','<input class="field" id="lookup" placeholder="查找名称或网址"><div class="crumb"><button id="back">‹ 返回</button><span></span></div><div class="shelf"></div><small id="note">'+(installed('full')?'＋ 固定副本到桌面。保留文件夹及其子目录。':'')+'</small>'+(live&&!root&&!node.unmodifiable?'<div class="line"><button class="btn" id="makeFolder">新建文件夹</button><button class="btn primary" id="makeMark">新建书签</button></div>':''))
  $('#back').hidden=root
  $('#back').onclick=()=>browse(all.find(n=>n.children?.includes(node))||library)
  $('.crumb span').textContent=root?(live?'全部书签':'本地预览'):node.title
  if($('#makeFolder')){
   $('#makeFolder').onclick=()=>editOriginal(node,null,true)
   $('#makeMark').onclick=()=>editOriginal(node,null,false)
  }
  function filter(){
   const key=$('#lookup').value.trim().toLowerCase()
   const results=key?all.slice(1).filter(n=>(n.title+' '+(n.url||'')).toLowerCase().includes(key)):node.children
   const shelf=$('.shelf');shelf.replaceChildren();shelf.scrollTop=0
   let count=0
   function more(){
    shelf.querySelector('.more')?.remove()
    for(const n of results.slice(count,count+60)){
     const row=document.createElement('div');row.className='bookmark'
     const safe=/^https?:\/\//i.test(n.url)
     const name=document.createElement(safe?'a':'button')
     if(safe){name.href=n.url;name.rel='noreferrer';if(panel)name.target='_blank'}
     name.className='name';name.title=n.url||n.title
     name.innerHTML=(n.children?icon('folder'):siteIcon({name:n.title,url:n.url,bookmarkId:live?n.id:undefined}))+'<span>'+esc(n.title||n.url||'未命名')+'</span>'
     if(n.children)name.onclick=()=>browse(n)
     row.append(name)
     function action(k,title,fn){
      const b=document.createElement('button');b.className='icon';b.innerHTML=icon(k);b.title=title;b.onclick=fn;row.append(b)
     }
     if(installed('full')&&(safe||n.children))action('plus','添加到桌面',()=>pin(n))
     if(live&&!library.children.includes(n)&&!n.unmodifiable&&(safe||n.children))action('edit','编辑原书签',()=>editOriginal(node,n,!!n.children))
     shelf.append(row)
    }
    count+=60
    if(count<results.length){
     const b=document.createElement('button');b.className='btn more';b.textContent='查看更多';b.onclick=more;shelf.append(b)
    }
   }
   more();if(!results.length)shelf.textContent='暂无书签'
  }
  $('#lookup').oninput=filter;filter();if(!panel)$('#lookup').focus()
 }
 function editOriginal(node,n,folder){
  if(!active()||!live)return
  const dirs=[],blocked=new Set(n?flatten(n):[])
  function walk(f,prefix){
   if(!f.children||f.unmodifiable||blocked.has(f))return
   dirs.push({id:f.id,children:f.children,path:prefix+f.title})
   for(const child of f.children)walk(child,prefix+f.title+' / ')
  }
  library.children.forEach(f=>walk(f,''))
  const kind=folder?'文件夹':'书签'
  show((n?'编辑':'新建')+'浏览器'+kind,'<label>名称<input id="title" class="field" value="'+esc(n?.title||'')+'"></label>'+(folder?'':'<label>网址<input class="field" id="url" value="'+esc(n?.url||'')+'"></label>')+'<label>位置<select class="field" id="parent">'+dirs.map(f=>'<option value="'+esc(f.id)+'" '+(f.id===(n?.parentId||node.id)?'selected':'')+'>'+esc(f.path)+'</option>').join('')+'</select></label><small id="note">此处会修改浏览器中的原件。桌面副本不变。</small><div class="line">'+(n&&!n.children?.length?'<button id="delete" class="btn warn">删除原件</button>':'')+'<button class="btn" id="cancel">取消</button><button class="btn primary" id="ok">保存到浏览器</button></div>')
  $('#cancel').onclick=()=>browse(node)
  async function change(fn){
   if(!active())return
   box.querySelectorAll('button').forEach(b=>b.disabled=true)
   try{await fn();await loadLibrary(node.id)}
   catch{await loadLibrary(node.id);if(active()&&$('#note'))$('#note').textContent='未能完成操作，已刷新书签。请检查权限和当前目录。'}
  }
  if($('#delete'))$('#delete').onclick=()=>{if(confirm('确认从浏览器删除「'+n.title+'」？'))change(()=>Platform.api.bookmarks.remove(n.id))}
  $('#ok').onclick=()=>{
   const title=$('#title').value.trim(),parentId=$('#parent').value
   if(!title||!parentId)return
   const fields={title}
   if(!folder)try{fields.url=site(title,$('#url').value.trim()).url}catch{$('#note').textContent='请输入有效网页地址';return}
   if(repeatBlocked(dirs.find(f=>f.id===parentId)?.children||[],fields.url,n)){
    $('#note').textContent='此位置已有该网址';return
   }
   change(async()=>{
    if(!n)return Platform.api.bookmarks.create({...fields,parentId})
    if(parentId!==n.parentId)await Platform.api.bookmarks.move(n.id,{parentId})
    if(active())await Platform.api.bookmarks.update(n.id,fields)
   })
  }
 }
}
