// A live view is session-only. Never serialize the browser tree into a Tablay backup.
const LiveBar=(()=>{
 let root=null,folderId,epoch=0,watchers,timer,busy=false,dirty=false
 const api=Platform.api
 // Bookmark IDs belong to this browser profile only. Never export them as layout preferences.
 const hideKey=storeKey+'.hiddenBar'
 function readHidden(){
  try{
   const ids=JSON.parse(localStorage.getItem(hideKey))
   if(Array.isArray(ids))return new Set(ids)
  }catch{}
  return new Set()
 }
 let excluded
 const hidden=item=>(excluded??=readHidden()).has(item.uid)
 function setHidden(item,value){
  if(!root||!item.raw)return
  const next=readHidden()
  if(value)next.add(item.uid)
  else next.delete(item.uid)
  try{localStorage.setItem(hideKey,JSON.stringify([...next]))}
  catch{return msg('保存失败，请检查存储空间')}
  excluded=next
  renderDirectory()
 }
 window.addEventListener('storage',event=>{
  if(event.key!==hideKey)return
  excluded=null
  if(root)renderDirectory()
 })
 const supported=()=>extensionMode&&installed('bookmarks')&&enabled('directory')
 const available=()=>supported()&&state.full&&state.layout==='directory'&&state.bookmarks&&state.linkedBar
 const active=()=>!!root
 const all=(node=root)=>[node,...node.items.filter(x=>x.items).flatMap(all)]
 const currentFolder=()=>all().find(p=>p.uid===folderId)||root
 function leave(){
  ++epoch
  dirty=false
  clearTimeout(timer)
  watchers?.dispose()
  watchers=null
  root=null;folderId=null
 }
 function node(raw){
  const url=Core.web(raw.url)?raw.url:''
  if(!raw.children&&!url)return null
  const item={uid:raw.id,bookmarkId:raw.id,name:raw.title||(url?new URL(url).hostname:'未命名文件夹'),raw}
  if(url)item.url=url
  else item.items=raw.children.map(node).filter(Boolean)
  return item
 }
 function invalid(){
  leave()
  if(dlg.open&&box.querySelector('[data-browser-write]'))dlg.close()
  if(state.layout==='directory'&&state.full)renderDirectory()
  msg('无法读取收藏夹栏，请检查书签权限')
 }
 async function refresh(){
  clearTimeout(timer)
  dirty=false
  if(!available()||!root)return
  const id=++epoch
  try{
   const [bar]=await api.bookmarks.getSubTree(root.uid)
   if(id!==epoch||!available())return
   root=node(bar)
   renderDirectory()
  }catch{if(id===epoch)invalid()}
 }
 function schedule(){
  if(busy){dirty=true;return}
  clearTimeout(timer)
  timer=setTimeout(refresh,70)
 }
 function watch(){
  const events=api.bookmarks
  watchers=createPluginScope()
  const {listen}=watchers
  for(const ev of [events.onCreated,events.onRemoved,events.onMoved,events.onChanged,events.onChildrenReordered])listen(ev,schedule)
  listen(api.permissions.onRemoved,p=>{if(p.permissions?.includes('bookmarks'))invalid()})
 }
 // The import has already been approved and saved. Display the locally read
 // toolbar without running the interactive connect action or changing undo.
 function showRestored(bar){
  if(!available()||busy)return
  leave()
  try{
   root=node(bar)
   watch()
   renderDirectory()
  }catch{leave()}
 }
 async function enter(resume=false){
  if(!supported()||busy)return
  if(root&&available()){folderId=null;await refresh();if(studio.open)closeAfterApply();return}
  let id=++epoch
  try{
   if(resume===true){
    if(!available()||!await api.permissions.contains({permissions:['bookmarks']}))return
    if(!available()||!state.barOnly||id!==epoch)return
   }else if(!await api.permissions.request({permissions:['bookmarks']}))return studio.open?statusText('未授权读取书签',true):msg('未授权读取书签')
   await ensureCatalog()
   if(id!==epoch||!supported()||resume===true&&(!available()||!state.barOnly))return
   if(!available()){
    state.bookmarks=true
    state.linkedBar=true
    state.full=true
    Core.switchLayout(state,'directory')
    if(!state.initialized){
     if(state.pages.length===1&&!state.pages[0].items.length)state.barOnly=true
     state.initialized=true
    }
    if(!draw())return
   }
   if(studio.open)closeAfterApply()
   closeFolder()
   if(choosing)toggleSelect()
   organize(false)
   leave()
   id=++epoch
   watch()
   const [tree]=await api.bookmarks.getTree()
   if(id!==epoch)return
   if(!available())return leave()
   const bar=Core.toolbar(tree)
   if(!bar)throw Error()
   root=node(bar)
   renderDirectory()
  }catch{
   // A late failure from the previous toolbar cannot close its replacement.
   if(id!==epoch)return
   if(supported())invalid()
   else leave()
  }
 }
 function browse(p){folderId=p.uid;renderDirectory()}
 function parent(p){return all().find(x=>x.uid===p.raw.parentId)||root}
 function writable(x){return !x.raw.unmodifiable}
 // Compare against the actual nodes before writing. Never infer a deletion from
 // a missing desktop shortcut or from a partial/filtered browser subtree.
 async function change(base,items,fn,check){
  if(!root||busy||!available())return
  busy=true
  const error=dlg.open?box.querySelector('[data-browser-write]'):null
  try{
   // A folder's ID, index and title do not change when another tab adds a
   // bookmark. Check the destination contents too, before any batch writes.
   const [nodes,duplicate]=await Promise.all([
    api.bookmarks.get([...new Set(items.map(x=>x.uid))]),
    check&&originalRepeat(check.url,check.dirs.map(dir=>dir.uid))
   ])
   if(root!==base||!available()||items.some(x=>!writable(x)||!nodes.some(n=>
     n.id===x.uid&&n.title===x.raw.title&&n.url===x.raw.url&&n.parentId===x.raw.parentId&&n.index===x.raw.index
   )))throw Error()
   if(error&&(!dlg.open||!error.isConnected))return
   if(duplicate){
    const note='此位置已有该网址'
    if(error)error.textContent=note
    else msg(note)
    return
   }
   const result=await fn()
   if(error?.isConnected&&dlg.open)dlg.close()
   await refresh()
   if(result?.id&&root)Directory.reveal(result.id)
  }catch{
   const note='书签已变化或无法修改，请刷新后重试。'
   if(error?.isConnected&&dlg.open)error.textContent=note
   else msg(note)
   await refresh()
  }finally{
   busy=false
   if(dirty&&root)schedule()
  }
 }
 function edit(folder,item,isFolder=!!item?.items){
  const base=root,kind=isFolder?'文件夹':'书签'
  const dirs=all().filter(x=>writable(x)&&(!item?.items||!all(item).includes(x)))
  const path=x=>x===root?'收藏夹栏':parent(x)===root?x.name:path(parent(x))+' / '+x.name
  pop((item?'编辑':'新建')+'浏览器'+kind,
   (isFolder?'':'<label>网址<input id="url" class="field" placeholder="example.com" value="'+esc(item?.url||'')+'"></label>')+
   '<label>名称<input id="title" class="field" maxlength="256" value="'+esc(item?.name||'')+'"></label>'+
   '<label>位置<select class="field" id="dest">'+dirs.map((x,i)=>'<option value="'+i+'" '+(x===folder?'selected':'')+'>'+esc(path(x))+'</option>').join('')+'</select></label>'+
   '<small role="alert" data-browser-write></small><div class="line"><button class="btn primary" id="ok">保存到浏览器</button></div>')
  $(item||isFolder?'#title':'#url').focus()
  $('#ok').onclick=()=>{
   const dest=dirs[Number($('#dest').value)]
   if(!dest)return
   const fields={title:$('#title').value.trim()}
   if(!isFolder){
    try{
     const link=site(fields.title,$('#url').value.trim())
     fields.title=link.name;fields.url=link.url
    }catch{return box.querySelector('[data-browser-write]').textContent='请输入有效网址'}
   }
   if(!fields.title)return $('#title').focus()
   change(base,item?[item,dest]:[dest],async()=>{
    if(!item)return api.bookmarks.create({...fields,parentId:dest.uid})
    if(dest!==folder)await api.bookmarks.move(item.uid,{parentId:dest.uid})
    if(available()&&root&&(fields.title!==item.raw.title||fields.url!==item.raw.url))
     await api.bookmarks.update(item.uid,fields)
    return item.raw
   },dest===folder&&item?.url===fields.url?null:{dirs:[dest],url:fields.url})
  }
 }
 function remove(item){
  const base=root
  if(item.items&&item.raw.children.length)return msg('请先移出文件夹中的书签')
  pop('从浏览器删除？','<p>'+esc(item.name)+'</p><small role="alert" data-browser-write></small><button class="btn warn" id="removeOriginal">删除原件</button>')
  $('#removeOriginal').onclick=()=>change(base,[item],()=>api.bookmarks.remove(item.uid))
 }
 function copy(item,dirs,base){
  return change(base,[item,...dirs],async()=>{
   let completed=0
   try{
    for(const dir of dirs){
     if(!available()||root!==base)throw Error()
     await api.bookmarks.create({parentId:dir.uid,title:item.name,url:item.url})
     completed++
    }
   }catch(error){
    if(!completed)throw error
    msg('已添加到 '+completed+' 个文件夹，其余未完成')
   }
  },{dirs,url:item.url})
 }
 function move(item,dest,before){
  const target={parentId:dest.uid}
  if(before)target.index=before.raw.index
  return change(root,[item,dest,...(before?[before]:[])],()=>api.bookmarks.move(item.uid,target),
   dest.uid===item.raw.parentId?null:{dirs:[dest],url:item.url})
 }
 return {hidden,setHidden,rootFolder:()=>root,copy,all,supported,active,available,enter,resume:()=>enter(true),showRestored,leave,edit,move,remove,currentFolder,parent,browse,writable,refresh,isRoot:x=>root===x}
})()
