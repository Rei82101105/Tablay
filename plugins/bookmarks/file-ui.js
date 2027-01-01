// One browser for a settings panel, an attached desktop collection and the
// import command. Only an explicit copy can cross into editable site data.
const BookmarkFiles=(()=>{
 const desks=()=>Core.desktops.filter(m=>installed(m.id))
 const number=n=>n.toLocaleString('zh-CN')
 const stats=b=>number(b.links)+' 个网站 · '+number(b.folders)+' 个文件夹'
 const storageNote=()=>typeof WebDavHost!=='undefined'&&WebDavHost.available?
  '默认保存在此浏览器。启用 WebDAV 同步后，独立书签库也会同步到网盘。':
  '保存在此浏览器，不会写入浏览器收藏夹。'
 const acceptTypes='.html,.htm,.json,.csv,.tsv,.md,.markdown,.txt'
 const stale='桌面已变化，请重新打开书签库后再试。'
 // Prepared copies already have durable immutable website records.
 // Reserve room for two small heads and the first generated layout.
 function checkRoom(next,results,prepared){
  let needed=prepared?.revision.raw.length??encodeConfig(Core.storageRecord(next)).length
  // The tile adapter records both pin IDs and folder memberships on first view.
  const tiles=results.find(item=>item.layout==='tiles')
  if(tiles)needed+=tiles.added*80
  try{
   configStore.probe(needed,Core.uid())
  }catch{
   throw Error('本机空间不足以保存副本和备份。原桌面已保留，可在「搜索与桌面入口」使用整份书签库。')
  }
 }
 function refreshSources(){
  if(!studio.open)return
  const host=document.querySelector('#studioContent.view-bookmarks #moduleBody')
  if(host&&typeof BookmarkSources!=='undefined'){
   host.querySelector('.sourcePanel')?.remove()
   BookmarkSources.settingsPanel(host)
  }
  studioNav()
 }
 function commit(next,prepared){
  if(!installed('bookmarks')||privateHost||readDesktop()!==saved)throw Error(stale)
  if(opened)closeFolder()
  if(choosing)toggleSelect()
  if(organizing)organize(false)
  const previous=state
  state=next
  if(!commitView(paint,undefined,prepared)){
   state=previous
   throw Error('无法保存副本。原桌面已保留，请检查存储空间或选择更小的文件夹。')
  }
  refreshSources()
 }
 // A browser's form tracker can retain a select, search field or checkbox
 // after it leaves the document. Its parent and handler both lead back to
 // the entire search index. Only touch controls in the retired view.
 function retireFields(root){
  for(const field of root.querySelectorAll('input,select')){
   field.onchange=field.oninput=field.onkeydown=field.oncompositionend=null
   field.remove()
   if(field.type==='search')field.value=''
  }
 }
 function watchView(shell,input){
  // The same screen can live inside a settings panel or a dialog. Observe
  // replacement at those boundaries, not edits in every bookmark row.
  const observer=new MutationObserver(records=>{
   for(const event of records)if(event.target===shell){
    for(const node of event.removedNodes)if(node.nodeType===1&&!node.isConnected)retireFields(node)
   }
   if(shell.isConnected)return
   observer.disconnect()
   input.onchange=null
   input.remove()
   retireFields(shell)
  })
  for(let node=shell;node;node=node.parentElement)observer.observe(node,{childList:true})
 }
 function show(panel=null,{pick=false,id,layout,focusIndex}={}){
  if(privateHost||!installed('bookmarks'))return
  if(!panel)pop('本机书签库','')
  const host=panel||box
  const shell=document.createElement('section')
  shell.className='bookScreen'
  shell.setAttribute('aria-label','本机书签库')
  host.replaceChildren(shell)
  const input=document.createElement('input')
  input.type='file';input.multiple=true;input.accept=acceptTypes;input.hidden=true
  host.append(input)
  watchView(shell,input)
  const get=sel=>shell.querySelector(sel)
  const active=()=>shell.isConnected&&installed('bookmarks')&&(panel?studio.open:dlg.open)
  let book,folder=null,query='',generation=0,scroll=0
  const trail=[]
  let shown=60
  const preferred=desks().filter(m=>Core.active(state,m.id))
  let quick=preferred.find(m=>m.layout===state.layout)?.layout||preferred[0]?.layout
  const picked=new Set()
  const note='<div id="note" class="bookNote" role="status" aria-live="polite"></div>'
  function status(message,warn=false){
   const el=get('#note')
   if(!el||!active())return
   el.textContent=message
   el.classList.toggle('bookError',warn)
   return el
  }
  function fail(error){
   status(error?.message||'无法打开文件，请检查文件格式和本机存储空间。',true)
  }
  function busy(message){
   shell.innerHTML='<div class="bookEmpty" role="status"></div>'+note
   get('.bookEmpty').textContent=message
  }
  function title(text,back,detail=''){
   return '<div class="bookTitle">'+(back?'<button class="icon" id="bookBack" aria-label="返回'+esc(back)+'" title="返回'+esc(back)+'">'+icon('left')+'</button>':'')+
    '<div><strong title="'+esc(text)+'">'+esc(text)+'</strong>'+(detail?'<small>'+esc(detail)+'</small>':'')+'</div></div>'
  }
  function libraryName(m){return Core.desktopFor(m)?.name||m}
  function rowsForCopies(){
   return desks().flatMap(m=>Core.fileSources(state,m.layout))
  }
  async function home(message='',warn=false){
   const token=++generation
   // A row links both to its parents and to every child of its folder.
   book=folder=null
   trail.length=0
   picked.clear()
   query=''
   busy('正在打开书签库…')
   let books
   try{books=await BookStore.list()}catch(error){if(token===generation)fail(error);return}
   if(!active()||token!==generation)return
   const copies=rowsForCopies()
   if(layout)books=books.filter(b=>b.layouts.includes(layout))
   shell.innerHTML='<div class="bookHeading">'+title(layout?libraryName(layout)+'上的书签库':'本机书签库','',layout?'点击名称浏览全部书签':'')+
    (!layout&&copies.length?'<button class="soft" id="bookCopies">桌面副本 '+copies.length+'</button>':'')+
    (!layout&&!panel?'<button class="soft" id="import">导入文件</button>':'')+'</div>'+
    (!layout?'<small class="bookStorage">'+storageNote()+'</small>':'')+
    '<div class="shelf bookList"></div>'+note
   const shelf=get('.shelf')
   if(!books.length){
    shelf.innerHTML=layout?'<div class="bookEmpty">这个桌面还没有书签库入口。</div>':
     '<div class="bookEmpty">'+icon('book')+'<strong>导入分享的书签</strong>'+
     '<span>每份文件单独保存。导入后可选择加入主页搜索或添加到桌面。</span><small>HTML、JSON、CSV、Markdown、TXT</small>'+
     '<button class="btn primary" id="bookPick">选择文件</button></div>'
    if(!layout)get('#bookPick').onclick=()=>input.click()
   }
   for(const item of books){
    const row=document.createElement('button')
    row.dataset.openBook=item.id
    row.innerHTML=icon('book')+'<span><strong>'+esc(item.name)+'</strong><small>'+stats(item)+
     (!layout&&item.layouts.length?' · '+esc(item.layouts.map(libraryName).join('、')):'')+
     (item.globalSearch?' · 主页搜索':'')+'</small></span>'+icon('right')
    row.onclick=()=>load(item.id)
    shelf.append(row)
   }
   if(get('#import'))get('#import').onclick=()=>input.click()
   if(get('#bookCopies'))get('#bookCopies').onclick=manageCopies
   status(message,warn)
  }
  async function accept(files){
   if(!files.length||!active())return
   const token=++generation
   const valid=[],errors=[]
   for(const file of files){
    if(!active()||token!==generation)return
    busy('正在读取 '+file.name+'…')
    try{valid.push(await BookStore.ingest(file))}
    catch(e){errors.push(file.name+' · '+(e.message||'无法读取此文件'))}
   }
   if(!active()||token!==generation)return
   if(files.length===1&&valid.length){
    const item=valid[0]
    return load(item.id,(item.existing?'已打开相同内容的书签库。':'')+(item.skipped?'已跳过 '+number(item.skipped)+' 个无效或不支持的地址。':''))
   }
   const added=valid.filter(b=>!b.existing).length
   const summary=valid.length?'新增 '+added+' 份书签库'+(valid.length>added?'，已有 '+(valid.length-added)+' 份':'')+'。'+
    (added?'新库仅保存，点击名称可加入主页搜索。':''):''
   return home(summary+errors.join('；'),!!errors.length)
  }
  async function load(key,message='',focus){
   const token=++generation
   busy('正在打开书签库…')
   try{
    const current=await BookStore.open(key)
    if(!active()||token!==generation)return
    book=current
    picked.clear()
    folder=Number.isInteger(focus)?book.index.rows[focus]:book.index.landing
    query='';scroll=0;shown=60;trail.length=0
    browse(message)
   }catch(e){if(token===generation)return home(e.message,true)}
  }
  function manageCopies(){
   const copies=rowsForCopies()
   shell.innerHTML=title('桌面副本','书签库','每份副本只属于一个桌面。移除副本会一并移除在其中所做的编辑。')+
    '<div class="shelf bookList"></div>'+note
   get('#bookBack').onclick=()=>home()
   for(const file of copies){
    const row=document.createElement('div')
    const current=Core.siteSource(state,file.layout)===file.key
    row.className='bookCopyRow'
    row.innerHTML='<span><strong>'+esc(file.name)+'</strong><small>'+esc(libraryName(file.layout))+(current?' · 使用中':'')+'</small></span>'+
     '<button class="soft" data-use-copy>'+(!current?'使用':'切回本地')+'</button>'+
     '<button class="icon" data-remove-copy title="移除桌面副本" aria-label="移除桌面副本">'+icon('trash')+'</button>'
    row.querySelector('[data-use-copy]').onclick=()=>{
     try{
      const next=structuredClone(state)
      Core.setSiteSource(next,file.layout,current?'local':file.key)
      if(file.layout==='directory')next.linkedBar=false
      commit(next);manageCopies()
     }catch(e){fail(e)}
    }
    row.querySelector('[data-remove-copy]').onclick=()=>{
     if(!confirm('移除'+libraryName(file.layout)+'中的「'+file.name+'」副本及其编辑？本机书签库、浏览器收藏和其他桌面不受影响。'))return
     try{
      commit(Core.removeFileSource(state,file.key,TARGET_INDEX))
      if(copies.length===1)home('已移除桌面副本。')
      else manageCopies()
     }catch(e){fail(e)}
    }
    get('.shelf').append(row)
   }
  }
  let renameRequest=0,lastRenamed=0
  function manage(){
   // An edit can finish after the user has returned to the shelf and
   // opened another book in this same dialog.
   const token=generation
   const current=()=>active()&&token===generation
   shell.innerHTML=title('管理书签库','书签库',stats(book))+
    '<div class="shelf bookOptions"><label>名称<input id="bookTitle" class="field" maxlength="256" value="'+esc(book.name)+'"></label>'+
    '<p>重复网址 '+number(book.repeats)+' 条，已跳过 '+number(book.skipped)+' 个无效或不支持的地址。</p>'+
    '<p>'+storageNote()+'</p>'+
    '<p>配置备份包含桌面副本，不含独立书签库。换浏览器前，可单独导出 HTML 保留网址和目录。</p>'+
    '<button class="soft" id="bookExport">'+icon('downfile')+'导出 HTML</button>'+
    '<button class="soft" id="bookRemove">'+icon('trash')+'移除书签库</button></div>'+
    '<div class="bookFooter"><button class="btn primary" id="bookRename">保存名称</button></div>'+note
   get('#bookBack').onclick=()=>browse('','#bookManage')
   get('#bookBack').focus({preventScroll:true})
   const field=get('#bookTitle')
   get('#bookRename').onclick=async()=>{
    const request=++renameRequest,name=field.value
    const unchanged=()=>request===renameRequest&&field.isConnected&&field.value===name
    try{
     const next=await BookStore.update(book.id,{name})
     // Keep the last successful name for Back, even if a later save failed.
     // Only the untouched form that submitted it may leave the editor.
     if(!current()||request<=lastRenamed)return
     lastRenamed=request
     book.name=next.name
     if(unchanged())browse('已保存名称。')
     else{
      const heading=get('.bookHeading strong')
      if(heading)heading.textContent=heading.title=next.name
     }
    }catch(e){if(current()&&unchanged())fail(e)}
   }
   get('#bookExport').onclick=()=>{
    // Escaping and UTF-8 encoding can make the HTML larger than the source.
    const file=new Blob([Core.exportBook(book.nodes)],{type:'text/html;charset=utf-8'})
    const url=URL.createObjectURL(file)
    const a=document.createElement('a')
    a.href=url;a.download=book.name.replace(/[\\/:*?"<>|]/g,'_')+'.html';a.click()
    setTimeout(()=>URL.revokeObjectURL(url),30000)
    if(BookStore.exceedsImportLimit(file)){
     status('HTML 超过 '+BookStore.maxFileMB+' MB 导入上限。请保留原文件，分拆后再导入。',true)?.scrollIntoView({block:'nearest'})
    }
   }
   get('#bookRemove').onclick=async()=>{
    if(!confirm('从本机移除「'+book.name+'」及其所有入口？已经复制到桌面的网站、浏览器收藏和源文件都会保留。'))return
    try{await BookStore.remove(book.id);if(current())home('已移除本机书签库。')}catch(e){if(current())fail(e)}
   }
  }
  function scopeLabel(){
   if(!usable())return '书签管理已停用，主页搜索和桌面入口已暂停。'
   const names=book.layouts.map(libraryName).join('、')
   if(book.globalSearch)return '已加入所有主页搜索'+(names?' · 桌面入口在'+names:'')
   if(names)return '已在'+names+'添加入口，限这些桌面搜索。'
   return rowsForCopies().some(file=>file.id===book.id)?'已保存桌面副本，独立书签库未加入主页搜索。':'仅保存为独立书签库，主页暂不搜索。'
  }
  function opensDesktop(source,target){
   return target&&!source.full&&target!=='tiles'&&Core.canView(source,target)
  }
  function quickHint(){
   const hint=get('#bookQuickHint')
   if(hint)hint.textContent=opensDesktop(state,quick)?'并切换桌面和来源':'并切换来源'
  }
  async function saveScope(button,fields){
   const current=book
   button.disabled=true
   try{
    const updated=await BookStore.update(current.id,fields,{layouts:current.layouts,globalSearch:current.globalSearch})
    if(!active()||current!==book||!button.isConnected)return
    const added=updated.layouts.filter(key=>!book.layouts.includes(key))
    const removed=book.layouts.filter(key=>!updated.layouts.includes(key))
    const changes=[]
    if(added.length)changes.push('已添加入口 · '+added.map(libraryName).join('、'))
    if(removed.length)changes.push('已移除入口 · '+removed.map(libraryName).join('、'))
    if(!!book.globalSearch!==!!updated.globalSearch)changes.push(updated.globalSearch?'已加入所有主页搜索':
     updated.layouts.length?'仅在有入口的桌面搜索这份书签库':'已从主页搜索移除这份书签库')
    book.layouts=updated.layouts
    book.globalSearch=updated.globalSearch
    browse(changes.length?changes.join('。')+'。':'搜索与入口未更改。','#bookMount')
   }catch(e){if(current===book&&button.isConnected){fail(e);button.disabled=false}}
  }
  function browse(message='',restore){
   const index=book.index,targets=desks(),library=Core.localQuery.fold(book.name)
   shell.innerHTML='<div class="bookHeading">'+title(book.name,'书签库',stats(book))+
    '<button class="soft" id="bookMount">'+(targets.length?'搜索与桌面入口':'主页搜索')+'</button>'+
    '<button class="icon" id="bookManage" title="管理书签库" aria-label="管理书签库">'+icon('more')+'</button></div>'+
    '<div class="bookScope"><span>'+esc(scopeLabel())+'</span>'+
    (!book.globalSearch&&usable()?'<button class="soft" id="bookSearch">加入所有主页搜索（推荐）</button>':'')+'</div>'+
    '<div class="bookmarkTools"><input id="lookup" class="field" type="search" autocomplete="off" aria-label="在此书签库中搜索" placeholder="搜索名称、网址、描述或目录"></div>'+
    '<div class="crumb"><button id="back" aria-label="返回上一级">'+icon('left')+'返回</button><span></span>'+
    (targets.length?'<button id="bookSelect">全选</button><button id="bookClear">取消选择</button>':'')+'</div>'+
    '<div class="shelf"></div>'+
    (targets.length?'<small id="bookLimit" hidden>所选范围含文件夹达 10,000 项或深达 12 层。请缩小范围，或添加整库入口。</small>'+
     '<div class="bookFooter"><label title="每行加号会复制并切换网站来源">＋ 复制到<select id="bookQuick" aria-label="快捷添加到">'+
     (!quick?'<option value="">选择桌面</option>':'')+
     targets.map(d=>'<option value="'+d.layout+'"'+(quick===d.layout?' selected':'')+'>'+esc(d.name)+(Core.active(state,d.id)?'':'（未启用）')+'</option>').join('')+'</select><span id="bookQuickHint"></span></label>'+
     '<button class="btn primary" id="bookSend"></button></div>':'')+note
   get('#bookBack').onclick=()=>home()
   get('#bookManage').onclick=()=>{scroll=get('.shelf').scrollTop;manage()}
   const shelf=get('.shelf'),lookup=get('#lookup')
   let rows=[],large=false
   function selected(){
    if(picked.size)return index.select(picked)
    if(query)return index.select(new Set(rows.map(r=>r.i)))
    if(folder)return folder.node.children
    return book.nodes
   }
   get('#bookMount').onclick=()=>{scroll=shelf.scrollTop;send(true)}
   const search=get('#bookSearch')
   if(search)search.onclick=()=>{
    scroll=shelf.scrollTop
    saveScope(search,{globalSearch:true})
   }
   if(targets.length){
    quickHint()
    get('#bookQuick').onchange=e=>{
     quick=e.target.value
     quickHint()
     for(const action of shelf.querySelectorAll('.bookmark .icon'))describe(action)
    }
    get('#bookSend').onclick=()=>{
     scroll=shelf.scrollTop
     if(large)return send(true,null,null,true)
     const ids=picked.size?picked:query?new Set(rows.map(r=>r.i)):null
     send(false,selected(),ids)
    }
    get('#bookSelect').onclick=()=>{
     const all=rows.every(r=>picked.has(r.i))
     for(const r of rows)if(all)picked.delete(r.i);else picked.add(r.i)
     sync()
    }
    get('#bookClear').onclick=()=>{picked.clear();sync()}
   }
   function describe(action){
    action.setAttribute('aria-label',quick?'复制到'+libraryName(quick)+'的独立副本':'选择要复制到的桌面')
    action.setAttribute('aria-describedby','bookQuickHint')
   }
   function sync(){
    if(!targets.length)return
    for(const input of shelf.querySelectorAll('input'))input.checked=picked.has(+input.value)
    get('#bookSelect').hidden=!rows.length
    get('#bookSelect').textContent=rows.length&&rows.every(r=>picked.has(r.i))?'取消全选':'全选'
    get('#bookClear').hidden=!picked.size||rows.reduce((n,r)=>n+Number(picked.has(r.i)),0)===picked.size
    get('#bookClear').textContent='清除全部选择'
    const submit=get('#bookSend')
    large=index.copyTooLarge(rows,picked.size?picked:null)
    get('#bookLimit').hidden=!large
    submit.disabled=!picked.size&&!rows.length
    submit.textContent=large?'添加整库入口…':picked.size?'复制所选 ('+number(picked.size)+')':query?'复制结果…':folder?'复制此目录…':'复制到桌面…'
   }
   function go(row){
    trail.push({folder,query,scroll:shelf.scrollTop,shown,origin:row})
    folder=row;lookup.value='';shown=60;scroll=0
    filter(1)
   }
   function backtrack(){
    const clearing=!!query,prev=clearing?null:trail.pop()
    if(prev){
     folder=prev.folder;lookup.value=prev.query;scroll=prev.scroll;shown=prev.shown
    }else{
     if(!query)folder=folder?.parent
     lookup.value='';scroll=0;shown=60
    }
    filter(clearing?0:-1,prev?.origin)
    if(clearing)lookup.focus({preventScroll:true})
   }
   function filter(direction=0,origin){
    query=lookup.value.trim()
    const search=query&&Core.localQuery(query)
    rows=search?index.find(search,library):folder?folder.children:index.roots
    const where=folder?[folder.path,folder.node.title].filter(Boolean).join(' / '):'全部书签'
    const crumb=get('.crumb span')
    crumb.textContent=query?'找到 '+number(rows.length)+' 项':where
    crumb.title=crumb.textContent
    const back=get('#back')
    back.hidden=!query&&!folder
    back.onclick=backtrack
    retireFields(shelf)
    shelf.replaceChildren()
    shelf.scrollTop=0
    let count=0,returnTo
    function more(){
     shelf.querySelector('.more')?.remove()
     const batch=document.createDocumentFragment()
     for(const row of rows.slice(count,shown)){
      const n=row.node,dir=!!n.children
      const item=document.createElement('div')
      item.className='bookmark'
      const label=dir?number(row.links)+' 个网站':new URL(n.url).hostname
      const detail=search&&n.description&&search.described(index.score(row,search,library))
      const hint=detail?n.description:query&&row.path?row.path:label
      const tag=dir?'button':'a'
      const attrs=dir?'':' href="'+esc(n.url)+'" rel="noopener noreferrer" target="_blank"'
      item.innerHTML=(targets.length?'<input type="checkbox" value="'+row.i+'" aria-label="选择 '+esc(n.title)+'">':'')+
       '<'+tag+' class="name"'+attrs+'>'+icon(dir?'folder':'globe')+'<span>'+esc(n.title)+'</span><small>'+esc(hint)+'</small></'+tag+'>'+
       (targets.length?'<button class="icon" title="添加到桌面" aria-label="添加到桌面">'+icon('plus')+'</button>':'')
      if(query&&row.path)item.classList.add('bookMatch')
      const name=item.querySelector('.name')
      if(row===origin)returnTo=name
      name.title=[row.path,n.title,n.description,n.url].filter(Boolean).join('\n')
      if(dir)name.onclick=()=>go(row)
      if(targets.length){
       const check=item.querySelector('input')
       check.checked=picked.has(row.i)
       check.onchange=()=>{if(check.checked)picked.add(row.i);else picked.delete(row.i);sync()}
       const action=item.querySelector('.icon')
       describe(action)
       action.onclick=()=>{
        scroll=shelf.scrollTop
        if(index.copyTooLarge([row]))return status('超过复制限制，原桌面已保留。请打开文件夹缩小范围，或添加整库入口。',true)
        if(!quick)return send(false,[n])
        copy([n],[quick],false,true)
       }
      }
      batch.append(item)
     }
     shelf.append(batch);count=shown
     if(count<rows.length){
      const button=document.createElement('button')
      button.className='soft more';button.textContent='加载更多 · 还剩 '+number(rows.length-count)+' 项'
      button.onclick=()=>{
       const next=count
       shown+=60;more()
       shelf.children[next]?.querySelector('.name').focus({preventScroll:true})
      }
      shelf.append(button)
     }
    }
    more()
    if(!rows.length)shelf.textContent=query?'没有匹配的书签':'这个文件夹是空的'
    sync()
    shelf.scrollTop=scroll
    if(direction){
     // A search can contain duplicate titles. Return to the exact index row
     // after its batch and scroll offset have both been restored.
     const target=returnTo||(back.hidden?lookup:back)
     target.focus({preventScroll:true})
     UIMotion.shift(shelf,direction,true)
    }
   }
   // Entering from search or using ArrowRight continues into the list.
   // A regular activation keeps the established focus on the Back button.
   function enterResult(name){
    name.click()
    if(name.tagName==='BUTTON')shelf.querySelector('.bookmark .name')?.focus({preventScroll:true})
   }
   function navigate(e){
    if(e.defaultPrevented||e.isComposing||e.keyCode===229||e.altKey||e.metaKey||e.ctrlKey||e.shiftKey)return
    const input=e.target===lookup,link=e.target.closest('.bookmark .name')
    if(!input&&!link)return
    const first=shelf.firstElementChild?.querySelector('.name')
    if(input&&e.key==='Enter'&&first&&query){
     e.preventDefault()
     if(!e.repeat)enterResult(first)
     return
    }
    if(link&&e.key==='ArrowLeft'&&(query||folder)){
     e.preventDefault()
     if(!e.repeat)backtrack()
     return
    }
    if(link&&e.key==='ArrowRight'&&link.tagName==='BUTTON'){
     e.preventDefault()
     if(!e.repeat)enterResult(link)
     return
    }
    const down=e.key==='ArrowDown'
    if(!first||(!down&&e.key!=='ArrowUp'))return
    e.preventDefault()
    const row=link?.parentElement
    const next=row&&(down?row.nextElementSibling:row.previousElementSibling)
    if(next?.classList.contains('more')){
     next.click()
     document.activeElement?.scrollIntoView({block:'nearest'})
     return
    }
    const last=shelf.lastElementChild
    const target=input?down?first:(last.matches('.more')?last.previousElementSibling:last).querySelector('.name'):
     next?.querySelector('.name')||lookup
    target.focus({preventScroll:true})
    if(target!==lookup)target.scrollIntoView({block:'nearest'})
   }
   lookup.value=query
   lookup.onkeydown=shelf.onkeydown=navigate
   lookup.oninput=lookup.oncompositionend=e=>{
    if(!e.isComposing&&query!==lookup.value.trim()){scroll=0;shown=60;filter();status('')}
   }
   filter()
   status(message)
   if(restore){
    get(restore)?.focus({preventScroll:true})
    UIMotion.shift(shelf,-1,true)
   }
  }
  function send(mount,nodes,ids,large=false){
   const sourceButton=mount&&!large?'#bookMount':'#bookSend'
   const targets=desks()
   const selected=mount?book.index:Core.indexBook(nodes)
   const initial=mount?book.layouts:[quick]
   shell.innerHTML=title(mount?'搜索与桌面入口':'复制到桌面',book.name,stats(mount?book.index:selected))+
    '<div class="shelf bookOptions">'+
    (large?'<p>所选内容超过桌面副本的容量或层数限制。可为整份书签库添加入口，或返回选择较小的文件夹。</p>':'')+
    '<p>'+(mount?
     (targets.length?'勾选桌面会添加整库入口，并在该桌面搜索时查找这份书签库。网站来源和布局不变。':'可在主页搜索时查找这份独立书签库。')+
     (!usable()?'书签管理已停用，启用后生效。':''):
     '勾选的桌面将切换到各自的独立副本。原库、浏览器收藏和原有网站都会保留。可在「网站来源」切回。')+'</p>'+
    (mount?'<label><input type="checkbox" id="bookGlobal"'+(book.globalSearch?' checked':'')+'>在所有主页搜索中查找，包括极简模式</label>':'')+
    (targets.length?'<fieldset><legend>'+(mount?'添加桌面入口（可不选）':'复制并切换网站来源')+'</legend>'+
    targets.map(m=>'<label><input type="checkbox" data-book-layout="'+m.layout+'"'+(initial.includes(m.layout)?' checked':'')+'>'+esc(m.name)+
     (!Core.active(state,m.id)?'<small>未启用</small>':'')+'</label>').join('')+'</fieldset>':'')+
    (!mount&&ids?'<label><input type="checkbox" id="bookPaths">保留所选项的上级目录</label>':'')+
    (!mount?'<label><input type="checkbox" id="bookDuplicates">保留同一文件夹内的重复网址</label>':'')+
    (!mount&&siteIcon.canFetch?.()?'<label><input type="checkbox" id="bookIcons" checked>复制后在后台补全图标</label>'+
     '<small>仅访问网站的 HTTPS 图标地址，不发送书签路径。可在「书签管理」查看进度或停止。</small>':'')+
    '</div><div class="bookFooter"><button class="soft" id="bookCancel">取消</button>'+
    '<button class="btn primary" id="bookApply">'+(mount?'保存入口':'复制并切换')+'</button></div>'+note
   get('#bookBack').onclick=get('#bookCancel').onclick=()=>browse('',sourceButton)
   get('#bookBack').focus({preventScroll:true})
   const apply=get('#bookApply'),paths=get('#bookPaths')
   if(paths)paths.onchange=()=>{
    apply.disabled=paths.checked&&book.index.copyTooLarge(null,ids,true)
    status(apply.disabled?'保留上级目录后超过复制限制。请取消勾选或缩小范围。':'',apply.disabled)
   }
   apply.onclick=async()=>{
    const layouts=Array.from(shell.querySelectorAll('[data-book-layout]:checked'),el=>el.dataset.bookLayout)
    if(!mount&&!layouts.length)return status('请至少选择一个桌面。',true)
    if(!mount)return copy(paths?.checked?book.index.project(ids):nodes,layouts,get('#bookDuplicates').checked,false,get('#bookIcons')?.checked)
    // Entry choices for uninstalled desktops are not part of this form.
    for(const key of book.layouts)if(!targets.some(target=>target.layout===key))layouts.push(key)
    return saveScope(apply,{layouts,globalSearch:get('#bookGlobal').checked})
   }
  }
  let copying=false
  async function copy(nodes,layouts,duplicates,single=false,complete=false){
   if(copying)return
   copying=true
   const source=state,version=saved,old=book
   const screen=shell.firstElementChild
   try{
    await ensureCatalog()
    if(!active()||old!==book||!screen.isConnected)return
    if(version!==saved||source!==state||readDesktop()!==version)throw Error(stale)
    const result=Core.copyBook(state,book,nodes,layouts,TARGET_INDEX,{duplicates})
    if(single&&opensDesktop(result.state,layouts[0])){
     Core.switchLayout(result.state,layouts[0])
     result.state.full=true
    }
    const copied=await withPreparedConfig(version,result.state,prepared=>{
     if(!active()||old!==book||!screen.isConnected)return false
     if(version!==saved||source!==state)throw Error(stale)
     checkRoom(result.state,result.results,prepared)
     commit(result.state,prepared)
     return true
    })
    if(!copied)return
    if(complete&&typeof BookmarkArtwork!=='undefined')BookmarkArtwork.start(result.results[0].key,{items:nodes})
    const applied=saved,next=state
    if(!single){
     if(layouts.length===1)quick=layouts[0]
     picked.clear();browse()
    }else{
     quickHint()
     get('.bookScope span').textContent=scopeLabel()
    }
    const label=single&&source.full&&layouts[0]===source.layout?'已添加到当前桌面':'已复制到'+layouts.map(libraryName).join('、')
    const sameSize=result.results.every(r=>r.added===result.results[0].added)
    const total=sameSize&&layouts.length>1?'每个桌面 '+number(result.results[0].added):number(result.added)
    const summary=result.added?label+' · '+total+' 个网站':'副本中已有这些网站'
    const switched=result.results.some(r=>Core.siteSource(source,r.layout)!==r.key)
    const el=status(summary+(result.duplicates?' · 跳过 '+number(result.duplicates)+' 条重复网址':'')+
     (!source.full&&state.full?'。已离开极简模式':'')+
     (switched?'。已切换到独立副本，可在「网站来源」切回。':''))
    if(!el)return
    const target=layouts.length===1&&layouts[0]
    if(target&&Core.canView(state,target)&&(!state.full||state.layout!==target)){
     const go=document.createElement('button')
     go.className='soft';go.textContent='前往'+libraryName(target)
     go.onclick=()=>{
      if(saved!==applied||state!==next||readDesktop()!==applied)return fail(Error(stale))
      if(studio.open)closeStudio()
      if(studio.open)return
      if(dlg.open)dlg.close()
      view(true,target)
     }
     el.append(go)
    }
    if(version===applied)return
    const undo=document.createElement('button')
    undo.className='soft';undo.textContent='撤销'
    undo.onclick=async()=>{
     if(undo.disabled)return
     undo.disabled=true
     try{
      await withPreparedConfig(applied,source,prepared=>{
       if(state!==next||saved!==applied||!undo.isConnected)throw Error('桌面已更改，无法撤销之前的复制。')
       commit(source,prepared)
        quickHint()
       get('.bookScope span').textContent=scopeLabel()
       status('已撤销')
      })
     }catch(e){fail(e)}
     finally{undo.disabled=false}
    }
    el.append(undo)
    el.scrollIntoView({block:'nearest'})
   }catch(e){fail(e)}
   finally{copying=false}
  }
  input.onchange=()=>{const files=Array.from(input.files);input.value='';accept(files)}
  if(id)load(id,'',focusIndex)
  else home()
  if(pick)input.click()
  return {accept}
 }
 const usable=()=>!privateHost&&installed('bookmarks')&&(state.bookmarks||!Platform.extension)
 let revision=0
 function mayHaveBooks(){
  try{return !!localStorage.getItem(BookStore.signal)}catch{return true}
 }
 async function attached(layout){
  if(!usable()||!mayHaveBooks())return []
  const books=await BookStore.list()
  return books.filter(b=>b.layouts.includes(layout))
 }
 async function sync(){
  const token=++revision
  const launcher=document.querySelector('#fileBookLauncher')
  if(launcher)launcher.hidden=true
  if(!state.full||!ready||!usable())return
  const layout=state.layout
  let books
  try{books=await attached(layout)}catch{return}
  if(token!==revision||!books.length||state.layout!==layout||!state.full)return
  const button=launcher||document.createElement('button')
  if(!launcher){
   button.id='fileBookLauncher'
   button.innerHTML=icon('book')
   document.body.append(button)
  }
  const id=books.length===1?books[0].id:null
  button.title=id?books[0].name:'书签库 · '+books.length
  button.setAttribute('aria-label','打开书签库 · '+button.title)
  button.hidden=false
  button.onclick=()=>show(null,{layout,id})
 }
 async function search({layout,query,current,eligible,add,blockedUrls,paint}){
  if(!usable()||!mayHaveBooks())return
  const token=revision
  const valid=()=>token===revision&&current()&&!document.hidden&&state.layout===layout&&usable()
  function warn(){
   if(valid()&&$('#msg').hidden)msg('部分本机书签库无法读取，搜索结果可能不完整。')
  }
  let catalog
  try{catalog=await BookStore.searchable(state.full?layout:null)}
  catch{warn();return}
  if(!valid())return
  const {books}=catalog
  let incomplete=catalog.incomplete,any=false
  if(books.length)await new Promise(resolve=>setTimeout(resolve,90))
  for(const info of books){
   if(!valid()||!eligible(0))break
   let book
   try{book=await BookStore.open(info.id)}
   catch(error){
    if(error.code!=='BOOK_REMOVED')incomplete=true
    continue
   }
   if(!valid())return
   // A local panel needs at most three rows. Stream over the existing
   // index and allow typing to cancel the scan, even on a complete miss.
   const library=Core.localQuery.fold(book.name)
   let count=0,start=performance.now()
   for(const row of book.index.rows){
    if(!eligible(0))break
    if(++count%512===0&&performance.now()-start>4){
     await new Promise(resolve=>setTimeout(resolve,0))
     if(!valid())return
     start=performance.now()
    }
    const score=book.index.score(row,query,library)
    if(!eligible(score))continue
    const {title,url,children,description}=row.node
    if(url&&blockedUrls.size&&blockedUrls.has(new URL(url).href))continue
    const path=book.name+(row.path?' / '+row.path:'')
    const folder=children?{id:book.id,index:row.i}:null
    add(title,url,'fileBook',folder,path,score,description)
    any=true
   }
  }
  if(any&&valid())paint()
  if(incomplete)warn()
 }
 BookStore.listen(sync)
 return {desks,show,sync,search}
})()
