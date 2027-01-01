// The optional bookmark adapter is the only reader of the browser tree.
// Both the automatic and the manual desktop copies use exactly the same diff.
const BookmarkSources=(()=>{
 const api=Platform.api
 const modes={local:'本地网站',auto:'跟随浏览器更新',manual:'手动副本'}
 const descriptions={
  local:'使用自己整理的网站。切换来源会保留现有布局。',
  auto:'浏览器收藏夹栏新增、改名或删除时，桌面副本自动更新。',
  manual:'仅在检查收藏夹栏并确认后更新桌面副本。'
 }
 const available=()=>extensionMode&&!privateHost&&installed('bookmarks')
 const desks=()=>Core.desktops.filter(m=>installed(m.id))
 const editingOriginal=layout=>layout==='directory'&&RuntimeProfile.needs('bar')&&LiveBar.active()
 const selected=mode=>desks().filter(m=>Core.siteSource(state,m.layout)===mode).map(m=>m.layout)
 const permission={permissions:['bookmarks']}
 const restoredBars=new WeakMap(),reportedFailures=new WeakSet()
 const copyTargets=(next,mode)=>Core.desktops.filter(m=>
  Core.installed(next,m.id)&&Core.siteSource(next,m.layout)===mode).map(m=>m.layout)
 const linked=next=>next.linkedBar&&Core.installed(next,'directory')
 // Sync transfers the user's manual snapshot intact. Only an explicit
 // toolbar check or ordinary file import may refresh it from the browser.
 const restoreModes=synchronizing=>synchronizing?['auto']:['auto','manual']
 function restorePlan(next,{synchronizing=false}={}){
  const permission=extensionMode&&!privateHost&&Core.active(next,'bookmarks')
  const toolbar=permission&&(linked(next)||restoreModes(synchronizing).some(mode=>copyTargets(next,mode).length))
  return {permission,toolbar}
 }
 // The host requests permission on the confirmation click. Only read the tree
 // once, and never persist a browser profile identity before a successful save.
 async function restoreConfig(source,granted,{synchronizing=false}={}){
  const plan=restorePlan(source,{synchronizing})
  let next=Core.prepareBookmarkRestore(source)
  const offline=reason=>{
   reportedFailures.add(next)
   if(next.bookmarks&&linked(next)){
    next.linkedBar=false
    delete next.barOnly
   }
   return {state:next,notice:reason+'，已保留备份中的网站。'}
  }
  if(!plan.permission){
   if(next.bookmarks)return offline('当前环境无法读取浏览器书签')
   const paused=linked(next)||Object.keys(next.siteSources||{}).length
   return {state:next,notice:paused?'书签管理已停用，已保留副本。':''}
  }
  if(granted!==true)return offline('未获书签权限')
  if(!plan.toolbar)return {state:next,notice:''}
  let tree,bar
  try{
   ;[tree]=await api.bookmarks.getTree()
   bar=Core.toolbar(tree)
   if(!bar?.id||!Array.isArray(bar.children))throw Error()
  }catch{return offline('无法读取收藏夹栏')}
  const notices=[]
  let commit,profile,stored,autoFailed=false
  const key=storeKey+'.bookmarkSource'
  for(const mode of restoreModes(synchronizing)){
   const targets=copyTargets(next,mode)
   if(!targets.length)continue
   try{
    if(!profile){
     stored=localStorage.getItem(key)
     profile=Core.bookmarkProfile(stored)
    }
    const result=Core.syncToolbar(next,tree,TARGET_INDEX,profile,mode,targets)
    next=result.state
    notices.push(modes[mode]+' · '+summary(result))
    if(profile!==stored)commit=()=>{
     try{
      const current=localStorage.getItem(key)
      if(current===stored)localStorage.setItem(key,profile)
      else if(current!==profile)return '本机书签来源已变化，请重新导入。'
      return ''
     }catch{return '无法保存书签来源，已保留副本。'}
    }
   }catch(error){
    if(mode==='auto')autoFailed=true
    notices.push(modes[mode]+'未更新。'+(error.message||'已保留备份'))
   }
  }
  if(autoFailed)reportedFailures.add(next)
  if(linked(next)){
   if(next.full&&next.layout==='directory')restoredBars.set(next,bar)
   notices.push('已连接本机收藏夹栏')
  }
  return {state:next,notice:notices.join('。')+'。',commit}
 }
 function afterRestore(next){
  const bar=restoredBars.get(next)
  restoredBars.delete(next)
  if(state!==next)return
  paused=''
  if(bar&&RuntimeProfile.needs('bar'))LiveBar.showRestored(bar)
 }
 const stale='其他标签页已更改配置，请重新检查。'
 let pending,timer,watching,paused='',revision=0
 const snapshot=tree=>JSON.stringify(Core.toolbar(tree),['id','title','url','type','children'])
 const sameToolbar=(a,b)=>snapshot(a)===snapshot(b)
 function current(source,version){
  return available()&&state===source&&saved===version&&readDesktop()===version
 }
 const hasChanges=result=>Object.values(result.counts).some(Boolean)
 function summary(result){
  const {counts,skipped,waiting,kept,restored,total}=result
  const extra=skipped?' · 跳过 '+skipped:''
  if(waiting)return '当前收藏夹栏为空，已保留副本'+extra
  const changes=hasChanges(result)
  const stats='新增 '+counts.added+' · 修改 '+counts.updated+' · 删除 '+counts.removed
  let text=changes?stats:'已是最新 · 收藏夹栏共 '+total+' 项'
  if(restored&&kept)text=(changes?stats:'已匹配当前收藏夹栏')+' · 保留原有 '+kept+' 项'
  return text+extra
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
 async function useSaved(layouts,mode,active=()=>true){
  const source=state,version=saved
  try{await ensureCatalog()}catch(error){if(active())reportSaveError(error.message);return}
  if(!active())return
  if(state!==source||version!==saved||readDesktop()!==version||privateHost||!installed('bookmarks'))return reportSaveError(stale)
  const next=structuredClone(source)
  for(const layout of layouts)Core.setSiteSource(next,layout,mode)
  if(layouts.includes('directory'))next.linkedBar=false
  if(next.full&&!next.initialized){Core.seed(next,byId,groups);next.initialized=true}
  apply(next,'已切换到'+(modes[mode]||next.fileSources[mode].name))
 }
 function settingsPanel(el,layout){
  if(privateHost||!installed('bookmarks'))return
  const entries=desks().filter(m=>(!layout||m.layout===layout)&&(available()||Core.fileSources(state,m.layout).length))
  if(!entries.length)return
  const panel=document.createElement('div')
  panel.className='surface sourcePanel'
  const check=mode=>'<button class="soft" data-check-source="'+mode+'" aria-label="'+modes[mode]+' · 检查更新">检查更新</button>'
  const pause=paused||(!state.bookmarks?'书签管理已关闭，自动更新已暂停。':'')
  panel.innerHTML=entries.map(m=>{
   const key=m.layout,mode=Core.siteSource(state,key)
   const original=editingOriginal(key)
   const files=Core.fileSources(state,key)
   const list=Object.entries(modes).filter(([id])=>available()||id==='local')
   for(const file of files)list.push([file.key,'文件 · '+file.name])
   const choices=(original?'<option value="original" disabled selected>浏览器原件</option>':'')+
    list.map(([value,title])=>'<option value="'+value+'"'+(!original&&mode===value?' selected':'')+'>'+esc(title)+'</option>').join('')
   const action=layout&&!original&&['auto','manual'].includes(mode)?check(mode):''
   const description=original?'当前页面会直接修改浏览器收藏。切换来源即可退出原件编辑。':
    state.fileSources?.[mode]?'从文件复制到此桌面，编辑只在这里生效。':
    mode==='auto'&&pause?pause:descriptions[mode]+(mode==='local'?'':'桌面整理不会改动浏览器。')
   return row(layout?'网站来源':esc(m.name),layout?esc(description):'',
    '<div class="sourceActions">'+action+'<select data-site-source="'+key+'" aria-label="'+esc(m.name)+'网站来源">'+choices+'</select></div>')
  }).join('')
  if(!layout){
   panel.insertAdjacentHTML('afterbegin','<div class="sourceTitle">网站来源'+
    (available()?'<button class="soft copyOnly">导入收藏夹栏</button>':'')+'</div>')
   const copy=panel.querySelector('.copyOnly')
   if(copy)copy.onclick=()=>choose()
   // One review per shared library, rather than one identical action on
   // each desktop. The individual layout pages keep their own direct action.
   for(const mode of ['auto','manual']){
    const sharing=entries.filter(m=>Core.siteSource(state,m.layout)===mode)
    if(!sharing.length)continue
    const detail=mode==='auto'&&pause?pause:mode==='auto'?'跟随收藏夹栏更新':'确认后才更新'
    panel.insertAdjacentHTML('beforeend',row(modes[mode],esc(detail),check(mode)))
   }
   const original=entries.some(m=>editingOriginal(m.layout))
   const notice=original?'网页导航正在编辑原件，改动会写入浏览器。':
    entries.some(m=>Core.fileSources(state,m.layout).length)?'文件副本可单独编辑。切换来源会保留原有布局。':'使用同一来源的桌面共用网站。切换来源会保留原有布局。'
   panel.insertAdjacentHTML('beforeend','<p class="sourceInfo">'+notice+'</p>')
  }
  for(const select of panel.querySelectorAll('select')){
   select.title=select.selectedOptions[0]?.textContent||''
   select.onchange=()=>{
    const mode=select.value,key=select.dataset.siteSource
    select.value=select.querySelector('[selected]').value
    if(mode==='local'||state.fileSources?.[mode]||mode==='manual'&&Core.siteLibrary(state,mode))return useSaved([key],mode)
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
 function renderChanges(list,items){
  if(!items.length)return
  list.setAttribute('aria-label','副本变化，共 '+items.length+' 项')
  let count=0
  const more=document.createElement('button')
  more.className='soft'
  function page(limit){
   const stop=Math.min(count+limit,items.length)
   for(;count<stop;count++){
    const item=items[count]
    const line=document.createElement('div')
    const action=document.createElement('span'),name=document.createElement('span')
    line.dataset.change=item.kind
    action.textContent=({added:'新增',updated:'修改',removed:'删除'})[item.kind]
    name.textContent=item.before&&item.before!==item.name?item.before+' → '+item.name:item.name
    if(item.previousUrl&&item.previousUrl!==item.url){
     const from=new URL(item.previousUrl),to=new URL(item.url)
     const detail=document.createElement('small')
     detail.textContent=from.host===to.host?'网址已更改 · '+to.host:from.host+' → '+to.host
     detail.title=item.previousUrl+' → '+item.url
     name.append(detail)
    }else if(item.url)name.title=item.url
    line.append(action,name)
    list.insertBefore(line,more.parentElement?more:null)
   }
   if(count<items.length){
    more.textContent='查看更多（还剩 '+(items.length-count)+' 项）'
    list.append(more)
   }else more.remove()
  }
  more.onclick=()=>{
   const first=count
   page(60)
   const next=list.children[first]
   next.tabIndex=-1
   next.focus()
  }
  page(8)
  list.scrollTop=0
 }
 function choose(mode='auto',targets,refresh=false,inspectNow=false){
  if(!available())return
  const entries=desks()
  if(!entries.length)return
  // Minimal mode retains the last used layout. It is not an active target.
  const checked=targets??(state.full&&Core.canView(state,state.layout)?[state.layout]:[])
  const source=state,version=saved
  const options=entries.map(m=>'<label><input type="checkbox" data-bookmark-target="'+m.layout+'"'+
   (checked.includes(m.layout)?' checked':'')+'>'+esc(m.name)+(enabled(m.id)?'':'（已停用）')+'</label>').join('')
  pop(refresh?'检查收藏夹栏更新':'导入收藏夹栏',
   '<div class="sourcePicker">'+(refresh?'<b>'+modes[mode]+' · '+entries.filter(m=>checked.includes(m.layout)).map(m=>esc(m.name)).join('、')+'</b>':
   '<div class="sourceModes" role="radiogroup" aria-label="更新方式">'+['auto','manual'].map(key=>
    '<label><input type="radio" name="sourceMode" value="'+key+'"'+(key===mode?' checked':'')+'>'+modes[key]+'</label>').join('')+'</div>'+
   '<small id="sourceHint"></small><fieldset><legend>选择桌面</legend><label><input type="checkbox" id="bookmarkAll">全部桌面</label>'+options+'</fieldset>'+
   '<div id="sourceScope" role="status"></div>')+
   '<div id="sourceSummary" role="status" tabindex="-1"></div><div id="sourceChanges" role="region" tabindex="0"></div>'+
   '<small id="sourceHelp">仅复制收藏夹栏，不修改浏览器原件。可在「网站来源」切回。</small>'+
   (!refresh&&siteIcon.canFetch?.()?'<label><input type="checkbox" id="sourceIcons" checked>导入后按域名从网站补全图标</label>':'')+
   '<div class="sourceFooter">'+(!refresh&&state.full&&Core.siteSource(state)==='local'&&Core.canView(state,state.layout)&&!editingOriginal(state.layout)?
    '<button class="soft" id="appendLocal">仅追加到当前网站</button>':'')+
   '<button class="btn" id="useSavedSource" hidden>仅用现有副本</button>'+
   '<button class="btn primary" id="previewSource">'+(refresh?'检查更新':'预览变化')+'</button>'+
   '<button class="btn primary" id="applySource" hidden>应用更新</button></div></div>')
  const all=$('#bookmarkAll'),targetsUI=[...box.querySelectorAll('[data-bookmark-target]')]
  const preview=$('#previewSource'),confirm=$('#applySource'),note=$('#sourceSummary'),changes=$('#sourceChanges')
  const reuse=$('#useSavedSource'),help=$('#sourceHelp'),defaultHelp=help.textContent
  let serial=0
  function guard(){
   const id=serial
   return ()=>dlg.open&&preview.isConnected&&serial===id
  }
  function reset(){
   ++serial
   targets=targetsUI.filter(input=>input.checked).map(input=>input.dataset.bookmarkTarget)
   all.checked=targets.length===entries.length
   all.indeterminate=targets.length>0&&!all.checked
   mode=box.querySelector('input[name=sourceMode]:checked').value
   $('#sourceHint').textContent=descriptions[mode]
   // Checkboxes choose which desktops switch. Updating a library also
   // changes the copy behind any unchecked desktop already using it.
   const switching=entries.filter(m=>targets.includes(m.layout)&&(Core.siteSource(source,m.layout)!==mode||editingOriginal(m.layout)))
   const shared=entries.filter(m=>!targets.includes(m.layout)&&Core.siteSource(source,m.layout)===mode)
   const scope=[]
   if(targets.length){
    scope.push(switching.length?switching.map(m=>m.name).join('、')+'将改用「'+modes[mode]+'」。':'所选桌面已使用「'+modes[mode]+'」。')
    if(shared.length)scope.push('共用副本，更新也会影响'+shared.map(m=>m.name+(editingOriginal(m.layout)?'的副本':'')).join('、')+'。')
    if(switching.some(m=>editingOriginal(m.layout)))scope.push('网页导航将退出原件编辑。')
   }else scope.push('请先选择要使用副本的桌面。')
   $('#sourceScope').textContent=scope.join('\n')
   reuse.hidden=mode!=='manual'||!switching.length||!Core.siteLibrary(source,mode)
   reuse.disabled=false
   confirm.textContent=!switching.length?'应用更新':reuse.hidden?'确认导入':'更新并切换'
   preview.hidden=false
   preview.textContent='预览变化'
   preview.disabled=!targets.length
   confirm.hidden=true
   note.textContent=''
   help.textContent=defaultHelp
   changes.replaceChildren()
  }
  if(!refresh){
   all.onchange=()=>{for(const input of targetsUI)input.checked=all.checked;reset()}
   for(const input of box.querySelectorAll('input:not(#bookmarkAll)'))input.onchange=reset
   if($('#appendLocal'))$('#appendLocal').onclick=()=>{dlg.close();importBookmarks()}
   reuse.onclick=async()=>{
    if(reuse.hidden)return
    if(!current(source,version))return reportSaveError(stale)
    const active=guard()
    reuse.disabled=preview.disabled=confirm.disabled=true
    try{await useSaved(targets,'manual',active)}
    finally{if(active())reuse.disabled=preview.disabled=confirm.disabled=false}
   }
   reset()
  }
  async function inspect(){
   if(!current(source,version)){
    // The host defers cross-tab updates until the dialog closes. Let it
    // reconcile, then build a new preview without applying the old one.
    const requested=targets.slice(),ownsDialog=pop.owner()
    dlg.addEventListener('close',async()=>{
     if(dlg.open||!ownsDialog()||!available())return
     try{await Promise.all([ensureCatalog(),resumeSync()])}
     catch(error){if(!dlg.open&&ownsDialog()&&available())reportSaveError(error.message);return}
     if(dlg.open||!ownsDialog()||!available())return
     if(!current(state,saved))return reportSaveError(stale)
     const valid=refresh?selected(mode):requested.filter(key=>desks().some(m=>m.layout===key))
     if(valid.length)choose(mode,valid,refresh,true)
     else reportSaveError('网站来源已更改，请重新选择桌面。')
    },{once:true})
    dlg.close()
    return
   }
   ++serial
   const active=guard()
   reuse.disabled=preview.disabled=true
   changes.replaceChildren()
   help.textContent=defaultHelp
   note.textContent='正在检查收藏夹栏…'
   try{
    if(!await api.permissions.request(permission))throw Error('未获得书签权限，未更改桌面。')
    if(!active())return
    const [tree]=await api.bookmarks.getTree()
    if(!active())return
    if(!current(source,version))throw Error(stale)
    // Until the first import is confirmed, keep the new profile ID in memory.
    const profileKey=storeKey+'.bookmarkSource'
    const storedProfile=localStorage.getItem(profileKey),profile=Core.bookmarkProfile(storedProfile)
    const result=Core.syncToolbar(source,tree,TARGET_INDEX,profile,mode,targets)
    if(!refresh&&targets.includes('directory'))result.state.linkedBar=false
    if(mode==='auto')Core.setEnabled(result.state,'bookmarks',true)
    const switching=!refresh&&targets.some(k=>Core.siteSource(source,k)!==mode||k==='directory'&&source.linkedBar)
    const unchanged=!hasChanges(result)
    const noop=!switching&&unchanged&&!result.metadataChanged&&source.bookmarks===result.state.bookmarks
    // Reordering the browser bar updates its stamp, not the desktop layout.
    // Persist that metadata without suggesting there are visible changes.
    const matched=unchanged&&!result.kept&&(!result.restored||refresh&&mode==='auto')
    note.textContent=summary(result)
    if(result.waiting)help.textContent=mode==='auto'?'浏览器同步完成后会自动检查。':'浏览器同步完成后，再点「检查更新」。'
    else if(result.restored)help.textContent=matched?'已按网址和文件夹核对，原有排列保持不变。':
     '按网址和文件夹匹配。未匹配的旧项目留在桌面，浏览器中的收藏不变。'
    else if(unchanged&&!switching)help.textContent=noop?
     (mode==='auto'?'当前浏览器的收藏夹栏有变化时，桌面会自动更新。':'下次点「检查更新」时，再核对浏览器中的变化。'):
     '已核对收藏夹栏，桌面上的排列保持不变。'
    if(!switching){
     confirm.textContent=result.waiting?'保留副本':noop||matched?'完成':result.restored?'连接并同步':'应用更新'
     if(mode==='auto'&&!source.bookmarks)confirm.textContent='跟随浏览器更新'
    }
    renderChanges(changes,result.preview)
    preview.hidden=true
    confirm.hidden=false
    confirm.disabled=false
    confirm.onclick=async()=>{
     reuse.disabled=confirm.disabled=true
     try{
      // A manual copy has no background listener. Re-read just before
      // applying, ignoring timestamps and changes outside the toolbar.
      if(!await api.permissions.contains(permission))throw Error('请重新授权读取收藏夹栏。')
      const [latest]=await api.bookmarks.getTree()
      if(!active())return
      if(!current(source,version)||localStorage.getItem(profileKey)!==storedProfile)throw Error(stale)
      if(!sameToolbar(latest,tree))throw Error('收藏夹栏已变化，请重新检查。')
      const wasPaused=mode==='auto'&&paused
      if(mode==='auto')paused=''
      if(noop){
       dlg.close()
       if(wasPaused&&studio.open)renderStudio()
       return
      }
      if(profile!==storedProfile)localStorage.setItem(profileKey,profile)
      const notice=(switching?'已切换到':'')+modes[mode]+' · '+summary(result)
      const complete=$('#sourceIcons')?.checked
      if(!apply(result.state,notice))confirm.disabled=false
      else if(complete)BookmarkArtwork.start(mode)
     }catch(error){
      if(!active())return
      note.textContent=error.message||'无法核对收藏夹栏，未更改桌面。'
      help.textContent=defaultHelp
      changes.replaceChildren()
      confirm.hidden=true
      preview.hidden=false
      preview.textContent='重新检查'
      preview.focus({preventScroll:true})
     }finally{if(active())reuse.disabled=false}
    }
    // A held Enter from either check button must not confirm this preview.
    // Show both the changes and the action when space allows, summary first.
    note.focus({preventScroll:true})
    confirm.parentElement.scrollIntoView({block:'nearest'})
    note.scrollIntoView({block:'nearest'})
   }catch(error){
    if(active())note.textContent=error.message||'无法读取收藏夹栏，已保留旧副本。'
   }finally{if(active())reuse.disabled=preview.disabled=false}
  }
  preview.onclick=inspect
  if(refresh||inspectNow)inspect()
 }
 const wanted=()=>available()&&state.bookmarks&&selected('auto').some(layout=>Core.canView(state,layout))
 const wake=()=>schedule()
 function editorOpen(){
  if(studio.open)return true
  // A sidebar or context-menu workshop owns an unsaved draft. Redrawing
  // the desktop detaches its owner. Resume once on apply or discard.
  const workshop=document.querySelector('dialog.tileWorkshop[open]')
  if(workshop)workshop.addEventListener('close',wake,{once:true,signal:watching.signal})
  return !!workshop
 }
 const editing=()=>!ready||document.hidden||drag||dlg.open||organizing||choosing||opened||
  document.querySelector('.tileHome :is(.t-moving,.t-head input,.t-pin-name,.t-folder-name,.t-menu:not([hidden]))')||requestedFull!==undefined
 async function update(){
  const session=watching
  if(!session||!wanted()||pending===session||document.hidden||editorOpen())return
  if(editing())return schedule(550)
  pending=session
  const source=state,version=saved,stamp=revision
  try{
   const granted=await api.permissions.contains(permission)
   // The user may disable synchronization or change sources while the
   // permission check is in flight. Do not start a read on their old behalf.
   if(session.signal.aborted||!wanted()||editorOpen())return
   if(source!==state||version!==saved||stamp!==revision||editing())return schedule(250)
   if(!granted)throw Error('请重新授权读取收藏夹栏。')
   const [tree]=await api.bookmarks.getTree()
   if(session.signal.aborted||editorOpen())return
   if(!current(source,version)||!wanted()||editing()||revision!==stamp)return schedule(250)
   const result=Core.syncToolbar(source,tree,TARGET_INDEX,localBookmarkSource(),'auto',selected('auto'))
   reportedFailures.delete(source)
   paused=''
   if(result.metadataChanged||hasChanges(result))apply(result.state)
  }catch(error){
   if(!session.signal.aborted&&source===state&&wanted()){
    const reason=error.message||'无法读取收藏夹栏。'
    // The restore result already reports this failure and owns the undo button.
    if(!reportedFailures.delete(source)&&paused!==reason)msg('自动同步已暂停，'+reason)
    paused=reason
   }
  }finally{if(pending===session)pending=null}
 }
 function schedule(delay=140){
  clearTimeout(timer)
  if(watching&&wanted())timer=setTimeout(update,delay)
 }
 function observe(rebind=false){
  const active=!!wanted()
  if(!rebind&&!!watching===active)return
  clearTimeout(timer)
  watching?.dispose()
  watching=null
  pending=null
  if(!active)return
  watching=createPluginScope()
  const {signal,listen}=watching
  const changed=()=>{revision++;schedule()}
  const permissionChanged=change=>{
   if(!change.permissions?.includes('bookmarks'))return
   revision++
   observe(true)
  }
  const bookmarks=api.bookmarks
  for(const event of [bookmarks?.onCreated,bookmarks?.onRemoved,bookmarks?.onChanged,bookmarks?.onMoved,bookmarks?.onImportEnded])
   listen(event,changed)
  for(const event of [api.permissions.onAdded,api.permissions.onRemoved])listen(event,permissionChanged)
  window.addEventListener('focus',wake,{signal})
  studio.addEventListener('close',wake,{signal})
  document.addEventListener('visibilitychange',wake,{signal})
  schedule()
 }
 return {settingsPanel,choose,observe,restorePlan,restoreConfig,afterRestore,sameToolbar}
})()
