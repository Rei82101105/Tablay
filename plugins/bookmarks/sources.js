// The optional bookmark adapter is the only reader of the browser tree.
// Both the automatic and the manual desktop copies use exactly the same diff.
const BookmarkSources=(()=>{
 const api=Platform.api
 const modes={local:'本地网站',auto:'自动同步',manual:'手动副本'}
 const descriptions={
  local:'使用自己整理的网站。切换来源会保留现有布局。',
  auto:'跟随收藏夹栏新增、改名和删除。桌面整理不会改动浏览器。',
  manual:'保留上次导入的内容。检查更新后，由你确认要应用的变化。'
 }
 const available=()=>extensionMode&&!privateHost&&installed('bookmarks')
 const desks=()=>Core.desktops.filter(m=>installed(m.id))
 const selected=mode=>desks().filter(m=>Core.siteSource(state,m.layout)===mode).map(m=>m.layout)
 const permission={permissions:['bookmarks']}
 const stale='桌面已变化，请重新检查。'
 let pending=false,timer,watching=false,paused='',revision=0,release=[]
 const snapshot=tree=>JSON.stringify(Core.toolbar(tree),['id','title','url','type','children'])
 function current(source,version){
  return available()&&state===source&&saved===version&&readDesktop()===version
 }
 function summary({counts,skipped}){
  return '新增 '+counts.added+' · 修改 '+counts.updated+' · 删除 '+counts.removed+(skipped?' · 跳过 '+skipped:'')
 }
 function apply(next,notice){
  const previous=state
  if(opened)closeFolder()
  if(choosing)toggleSelect()
  if(organizing)organize(false)
  state=next
  if(!draw()){state=previous;return false}
  if(notice){
   if(dlg.open)dlg.close()
   if(studio.open){
    const y=content.scrollTop
    renderStudio()
    content.scrollTop=y
    statusText(notice)
   }else msg(notice)
  }
  return true
 }
 async function useSaved(layout,mode){
  const source=state,version=saved
  await ensureCatalog()
  if(!current(source,version))return statusText(stale,true)
  const next=structuredClone(source)
  Core.setSiteSource(next,layout,mode)
  if(layout==='directory')next.linkedBar=false
  if(next.full&&!next.initialized){Core.seed(next,byId,groups);next.initialized=true}
  apply(next,'已切换到'+modes[mode])
 }
 function settingsPanel(el,layout){
  if(!available()||!desks().length)return
  const entries=desks().filter(m=>!layout||m.layout===layout)
  if(!entries.length)return
  const panel=document.createElement('div')
  panel.className='surface sourcePanel'
  panel.innerHTML=entries.map(m=>{
   const key=m.layout,mode=Core.siteSource(state,key)
   const original=key==='directory'&&RuntimeProfile.needs('bar')&&LiveBar.active()
   const choices=(original?'<option value="original" disabled selected>浏览器原件</option>':'')+
    Object.entries(modes).map(([value,title])=>'<option value="'+value+'"'+(!original&&mode===value?' selected':'')+'>'+title+'</option>').join('')
   const action=original||mode==='local'?'':'<button class="soft" data-check-source="'+mode+'">检查更新</button>'
   const description=original?'当前页面会直接修改浏览器收藏。切换来源即可退出原件编辑。':
    mode==='auto'&&(paused||!state.bookmarks)?paused||'书签管理已关闭，自动更新已暂停。':descriptions[mode]
   return row(layout?'网站来源':esc(m.name),layout?esc(description):'',
    '<div class="sourceActions">'+action+'<select data-site-source="'+key+'" aria-label="'+esc(m.name)+'网站来源">'+choices+'</select></div>')
  }).join('')
  if(!layout)panel.insertAdjacentHTML('afterbegin','<div class="sourceTitle">网站来源<button class="soft copyOnly">导入收藏夹栏</button></div>')
  for(const select of panel.querySelectorAll('select')){
   select.onchange=()=>{
    const mode=select.value,key=select.dataset.siteSource
    select.value=select.querySelector('[selected]').value
    if(mode==='local'||mode==='manual'&&Core.siteLibrary(state,mode))return useSaved(key,mode)
    choose(mode,[key])
   }
  }
  for(const button of panel.querySelectorAll('[data-check-source]')){
   button.onclick=()=>{
    const mode=button.dataset.checkSource
    choose(mode,selected(mode),true)
   }
  }
  const options=!layout&&el.querySelector('.bookmarkOptions')
  if(options)options.prepend(panel)
  else el.prepend(panel)
 }
 function choose(mode='auto',targets,refresh=false){
  if(!available())return
  const entries=desks()
  if(!entries.length)return
  const checked=targets||entries.map(m=>m.layout)
  const source=state,version=saved
  const options=entries.map(m=>'<label><input type="checkbox" data-bookmark-target="'+m.layout+'"'+
   (checked.includes(m.layout)?' checked':'')+'>'+esc(m.name)+(enabled(m.id)?'':'（已停用）')+'</label>').join('')
  pop(refresh?'检查收藏夹栏更新':'导入收藏夹栏',
   '<div class="sourcePicker">'+(refresh?'<b>'+modes[mode]+' · '+entries.filter(m=>checked.includes(m.layout)).map(m=>esc(m.name)).join('、')+'</b>':
   '<div class="sourceModes" role="radiogroup" aria-label="更新方式">'+['auto','manual'].map(key=>
    '<label><input type="radio" name="sourceMode" value="'+key+'"'+(key===mode?' checked':'')+'>'+modes[key]+'</label>').join('')+'</div>'+
   '<small id="sourceHint"></small><fieldset><legend>应用到</legend><label><input type="checkbox" id="bookmarkAll">全部桌面</label>'+options+'</fieldset>')+
   '<div id="sourceSummary" role="status"></div><div id="sourceChanges"></div>'+
   '<small>仅复制收藏夹栏。原有网站和布局会保留，可在各桌面的「网站来源」切回。</small>'+
   '<div class="sourceFooter">'+(!refresh&&Core.siteSource(state)==='local'&&Core.canView(state,state.layout)?
    '<button class="soft" id="appendLocal">仅追加到当前网站</button>':'')+
   '<button class="btn primary" id="previewSource">检查更新</button>'+
   '<button class="btn primary" id="applySource" hidden>确认应用</button></div></div>')
  const all=$('#bookmarkAll'),targetsUI=[...box.querySelectorAll('[data-bookmark-target]')]
  const preview=$('#previewSource'),confirm=$('#applySource'),note=$('#sourceSummary'),changes=$('#sourceChanges')
  let serial=0
  function reset(){
   ++serial
   targets=targetsUI.filter(input=>input.checked).map(input=>input.dataset.bookmarkTarget)
   all.checked=targets.length===entries.length
   all.indeterminate=targets.length>0&&!all.checked
   mode=box.querySelector('input[name=sourceMode]:checked').value
   $('#sourceHint').textContent=descriptions[mode]
   preview.hidden=false
   preview.disabled=!targets.length
   confirm.hidden=true
   note.textContent=''
   changes.replaceChildren()
  }
  if(!refresh){
   all.onchange=()=>{for(const input of targetsUI)input.checked=all.checked;reset()}
   for(const input of box.querySelectorAll('input:not(#bookmarkAll)'))input.onchange=reset
   if($('#appendLocal'))$('#appendLocal').onclick=()=>{dlg.close();importBookmarks()}
   reset()
  }
  async function inspect(){
   const id=++serial
   const active=()=>dlg.open&&preview.isConnected&&serial===id
   preview.disabled=true
   changes.replaceChildren()
   note.textContent='正在检查收藏夹栏…'
   try{
    if(!await api.permissions.request(permission))throw Error('未获得书签权限，未更改桌面。')
    if(!active())return
    const [tree]=await api.bookmarks.getTree()
    if(!active())return
    if(!current(source,version))throw Error(stale)
    const result=Core.syncToolbar(source,tree,TARGET_INDEX,localBookmarkSource(),mode,targets)
    if(!refresh&&targets.includes('directory'))result.state.linkedBar=false
    if(mode==='auto')Core.setEnabled(result.state,'bookmarks',true)
    note.textContent=summary(result)
    for(const item of result.preview){
     const line=document.createElement('div')
     line.textContent=({added:'新增',updated:'修改',removed:'删除'})[item.kind]+'　'+item.name
     changes.append(line)
    }
    preview.hidden=true
    confirm.hidden=false
    confirm.disabled=false
    confirm.textContent=refresh?'应用更新':'确认导入'
    confirm.onclick=async()=>{
     confirm.disabled=true
     try{
      // A manual copy has no background listener. Re-read just before
      // applying, ignoring timestamps and changes outside the toolbar.
      if(!await api.permissions.contains(permission))throw Error('请重新授权读取收藏夹栏。')
      const [latest]=await api.bookmarks.getTree()
      if(!active())return
      if(!current(source,version))throw Error('桌面已变化，请关闭后重新检查。')
      if(snapshot(latest)!==snapshot(tree))throw Error('收藏夹栏已变化，请重新检查。')
      paused=''
      if(!apply(result.state,summary(result)))confirm.disabled=false
     }catch(error){
      if(!active())return
      note.textContent=error.message||'无法核对收藏夹栏，未更改桌面。'
      changes.replaceChildren()
      confirm.hidden=true
      preview.hidden=false
      preview.focus({preventScroll:true})
     }
    }
    confirm.focus({preventScroll:true})
   }catch(error){
    if(active())note.textContent=error.message||'无法读取收藏夹栏，已保留旧副本。'
   }finally{if(active())preview.disabled=false}
  }
  preview.onclick=inspect
  if(refresh)inspect()
 }
 const wanted=()=>available()&&state.bookmarks&&selected('auto').some(layout=>Core.canView(state,layout))
 const editing=()=>!ready||document.hidden||drag||dlg.open||organizing||choosing||opened||
  document.querySelector('.tileHome :is(.t-moving,.t-head input,.t-pin-name,.t-folder-name,.t-menu:not([hidden]))')||requestedFull!==undefined
 async function update(){
  if(!wanted()||pending||document.hidden||studio.open)return
  if(editing())return schedule(550)
  pending=true
  const source=state,version=saved,stamp=revision
  try{
   if(!await api.permissions.contains(permission))throw Error('请重新授权读取收藏夹栏。')
   const [tree]=await api.bookmarks.getTree()
   if(!current(source,version)||!wanted()||studio.open||editing()||revision!==stamp)return schedule(250)
   const result=Core.syncToolbar(source,tree,TARGET_INDEX,localBookmarkSource(),'auto',selected('auto'))
   paused=''
   if(Object.values(result.counts).some(Boolean))apply(result.state)
  }catch(error){
   if(source===state&&wanted()){
    const reason=error.message||'无法读取收藏夹栏。'
    if(paused!==reason)msg('自动同步已暂停，'+reason)
    paused=reason
   }
  }finally{pending=false}
 }
 function schedule(delay=140){
  clearTimeout(timer)
  if(wanted())timer=setTimeout(update,delay)
 }
 function observe(){
  if(watching===!!wanted())return
  watching=!watching
  clearTimeout(timer)
  for(const off of release)off()
  release=[]
  if(!watching)return
  const changed=()=>{revision++;schedule()}
  const permissionChanged=change=>{
   if(!change.permissions?.includes('bookmarks'))return
   revision++
   watching=false
   observe()
  }
  const wake=()=>schedule()
  const listen=(event,fn)=>{
   if(!event)return
   event.addListener(fn)
   release.push(()=>event.removeListener(fn))
  }
  const bookmarks=api.bookmarks
  for(const event of [bookmarks?.onCreated,bookmarks?.onRemoved,bookmarks?.onChanged,bookmarks?.onMoved,bookmarks?.onImportEnded])
   listen(event,changed)
  for(const event of [api.permissions.onAdded,api.permissions.onRemoved])listen(event,permissionChanged)
  window.addEventListener('focus',wake)
  studio.addEventListener('close',wake)
  release.push(()=>studio.removeEventListener('close',wake))
  document.addEventListener('visibilitychange',wake)
  release.push(()=>window.removeEventListener('focus',wake),()=>document.removeEventListener('visibilitychange',wake))
  schedule()
 }
 return {settingsPanel,choose,observe}
})()
