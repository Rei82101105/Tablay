let choosing=false, selection=new Set(), painted='', saved=null
let rewriteSites=false
const engineButton=$('#engine'),engineRow=$('#engineRow')
function reportSaveError(text){
 $('#msg').hidden=true
 if(dlg.open){
  let label=box.querySelector('#error,[data-write-error]')
  if(!label){
   label=document.createElement('small')
   label.dataset.writeError=''
   box.append(label)
  }
  label.setAttribute('role','alert')
  label.textContent=text
 }else statusText(text,true)
 return false
}
// Bulk transfers may prepare large records before the synchronous apply.
function withPreparedConfig(expected,candidate,apply){
 if(privateHost||Core.via)return apply()
 return configRepository.withStaged(expected,Core.storageRecord(candidate),apply)
}
// Only a desktop renderer and its undo stack can issue a layout-only edit.
// All other commits project transient Start state onto the persisted home.
function save(previousLayouts,prepared){
 if(PluginLifecycle.pending)return false
 if(!ready)return reportSaveError('本地配置未加载，无法保存。')
 // Layout-only saves reuse the old website bytes. Project the repaired
 // tree once, retaining the original revision until the write succeeds.
 if(rewriteSites)previousLayouts=undefined
 try{
  const project=()=>{
   const edited=editLayouts(saved,previousLayouts,state.desktopData)
   if(edited!==null)return edited
   const home=feature('tiles')?tileHomeState():state
   return orderedConfig(Core.storageRecord({...home,page:homeIndex(home)}))
  }
  if(privateHost){
   const record=project()
   const next=typeof record==='string'?record:JSON.stringify(record)
   if(next===saved)return true
   if(!privateHost.write(next))return reportSaveError('隐私空间已锁定')
   rewriteSites=false
   saved=next
   LayoutHistory.changed()
   return true
  }
  const next=configRepository.commit(saved,project,previousLayouts&&{before:previousLayouts,after:state.desktopData},undefined,prepared)
  if(!next)return reportSaveError('其他页面已修改配置，请关闭当前操作后重试。')
  rewriteSites=false
  if(next===saved)return true
  saved=next
  LayoutHistory.changed()
  if(typeof WebDavHost!=='undefined')WebDavHost.changed()
  statusText('已保存')
  return true
 }catch{return reportSaveError('保存失败，请检查存储空间后重试。')}
}
// Commit before publishing changes to plugins, the desktop and undo history.
function draw(){return commitView(paint)}
function prepareView(){
 Core.enforcePlugins(state)
 Core.rememberLayout(state)
 if(feature('full'))DesktopWidgets.prepare()
 if(state.barOnly&&(!state.linkedBar||!state.bookmarks||state.pages.length!==1||current().toolbar||current().items.length))delete state.barOnly
}
function commitView(render,previousLayouts,prepared){
 prepareView()
 if(!save(previousLayouts,prepared)){
  const page=current()?.uid
  if(saved){
   const previous=configRepository.value(saved)
   state=Core.validate(previous,TARGET_INDEX)
   if(previous.bg)state.bg=previous.bg
   const index=state.pages.findIndex(p=>p.uid===page)
   if(index>=0)state.page=index
  }else state=Core.initial()
  if(opened)closeFolder()
  updateTargets()
  paint()
  return false
 }
 return renderView(render)
}
function renderView(render){
 if(ready&&!privateHost&&!RuntimeProfile.matches(state)){
  PluginLifecycle.restart(state)
  return true
 }
 render()
 return ready
}
function applyIconStyle(){
 const phone=state.layout==='tablet'
 document.body.classList.toggle('windowsDesktop',windowsDesktop())
 document.body.classList.toggle('smallDesktopIcons',windowsDesktop()&&state.desktopIconSize==='small')
 document.body.classList.toggle('hideDesktopIcons',windowsDesktop()&&state.desktopIconsVisible===false)
 document.body.classList.toggle('large',windowsDesktop()?state.desktopIconSize==='large':state.layout==='tablet'&&state.large)
 document.body.dataset.iconStyle=windowsDesktop()?'native':phone?state.iconStyle:'soft'
 if(feature('full'))PhoneEdit.syncIconStyle()
 document.body.classList.toggle('hideLabels',phone&&!state.showLabels)
}
function paint(){
 syncMaterial()
 I18n.apply(state.language)
 TablayAccent.sync(state.uiAccent)
 // The departing desktop is still painted while #extras fades. Keep its
 // actual glyph sizes and artwork until clearPhone releases the old cells.
 const leavingDesktop=!state.full&&document.body.classList.contains('windowsDesktop')&&
  document.body.classList.contains('switching')&&motionEnabled()&&pages?.childElementCount
 if(!leavingDesktop)applyIconStyle()
 if(choosing&&(!state.omni||!state.full))toggleSelect()
 syncMenuPlugins()
 UIMotion.sync()
 document.body.classList.toggle('full',state.full)
 applyWallpaperTone()
 if(workspace)siteIcon.syncEnhancement?.()
 syncModules()
 Widgets.sync()
 if(Widgets.visible('clock'))tick()
 document.body.classList.toggle('pure',!state.full&&!Widgets.visible('clock'))
 if(feature('clock')){$('#clock time').hidden=!state.clock;$('#date').hidden=!state.date}
 $('#cornerSettings')?.classList.toggle('pinned',state.pinSettings)
 if(feature('full'))DesktopWidgets.sync()
 Engines.renderButton()
 if(feature('bookmarks'))$('#bookmarks').hidden=!state.bookmarks
 if(feature('bookmarks'))BookmarkFiles.sync()
 if(feature('omni'))$('#multi').hidden=!workspace||!state.omni
 $('#extras').inert=!state.full
 if(painted!==state.mode){landscape(state.mode);painted=state.mode}
 PaperMedia.paint()
 Minimal.apply()
 hidePanel()
 if(feature('full'))PhoneEdit.sync()
 if(workspace){renderDesk();if(feature('omni'))refreshSelection()}
 if(feature('tiles'))syncTileStart()
 LayoutHistory.sync()
 document.body.classList.add('painted')
}
function hidePanel(){closeEngines();Suggestions.close()}
function suggest(){
 if(feature('full')&&PrivacySpace.command(q.value)){
  hidePanel()
  if(state.omni&&state.desktopSearch)refreshActions()
  return
 }
 closeEngines()
 if(state.full&&state.omni&&state.desktopSearch)refreshActions()
 if(organizing||choosing||dlg.open||studio.open||opened||!q.value.trim())return hidePanel()
 Suggestions.show()
}
async function search(id=Engines.current(),input=q.value){
 const word=input.trim();if(!word)return q.focus()
 if(feature('full')&&PrivacySpace.submit(word))return
 hidePanel()
 try{
  if(privateHost)return privateHost.search(id,word,id==='browser'?null:Core.query(Engines.find(id).url,word))
  if(id==='browser')await Platform.search(word)
  else location.assign(Core.query(Engines.find(id).url,word))
 }catch(e){msg(e.message)}
}
const {picker,closeEngines}=Engines
function renderEngine(){
 Engines.renderButton()
 if(feature('full'))DesktopWidgets.engines()
}
let viewRequest=0,requestedFull
function updateTargets(){
 for(const id of Object.keys(byId))if(!builtin[id])delete byId[id]
 for(const e of state.custom)byId[e.id]=e
}
async function restore(raw,deferIfEditing,loaded){
 const fromTab=!!deferIfEditing
 const repairs={}
 // Only a missing key is a new installation. A truncated string must
 // reach validation before any defaults can overwrite the last good copy.
 if(raw!==null){
  // Private sessions only hold their own flat, encrypted-at-rest snapshot.
  if(!privateHost)loaded??=await configRepository.open(raw,startupPaper?.raw===raw?startupPaper.data:undefined)
  const data=privateHost?JSON.parse(raw):loaded.data
  startupPaper=null
  if((workspace&&data.full||Array.isArray(data.engineOptions)&&data.engineOptions.some(e=>e?.logoId&&!builtin[e.logoId]))){
   try{
    const catalog=ensureCatalog()
    if(!ready&&workspace&&data.full)await Promise.all([catalog,siteIcon.prime?.(data)])
    else await catalog
   }catch{
    // An unavailable runtime dependency says nothing about data integrity.
    throw Object.assign(Error('暂时无法加载网站资源。原数据已保留，请重新打开标签页。'),{code:'CONFIG_IO'})
   }
  }
  if((ready||fromTab)&&readDesktop()!==raw)return
  // An editor can open while the catalogue is loading. Its close event
  // always schedules another read, so the draft can safely stay mounted.
  if(fromTab&&(pluginDraftOpen()||deferIfEditing()))return
  const menu=fromTab&&feature('tiles')&&tileMenuOnly()&&currentStyleId()==='tiles'&&
    requestedStyleId()==='tiles'&&Core.siteSource(state,'tiles')
  // Validation only needs the built-in IDs, including sites on hidden desktops.
  state=Core.validate(data,TARGET_INDEX,undefined,repairs)
  if(!privateHost&&!ready&&!fromTab&&loaded&&!loaded.revision){
   loaded=await configRepository.upgrade(loaded)
   raw=loaded.raw
  }
  if(feature('tiles'))state=tileHomeState()
  if(menu)resumeTileMenu(menu)
  state.page=homeIndex()
  if(workspace)parts.set(current(),state.home?.part??0)
  if(/^data:image\/(?:jpeg|png|webp|avif|gif|bmp);base64,[\w+/=]+$/.test(data.bg))state.bg=data.bg
  updateTargets()
 }else if(saved!==null){
  // A slow startup may retry after both local records were cleared. Drop
  // the previous candidate before the first paint can publish it again.
  loaded=await configRepository.open(null)
  state=Core.initial()
  startupPaper=null
  updateTargets()
 }
 if(loaded)configRepository.accept(loaded)
 rewriteSites=!!repairs.siteVisibility
 saved=raw
 LayoutHistory.changed()
 if(workspace)deskBatch()?.clear()
 return true
}
function pluginDraftOpen(){return Object.values(moduleHandlers).some(m=>m.draft?.active())}
let deferredSync,resumingSync
function resumeSync(){
 // A close listener may need the revision being restored by this same
 // close event. Share the in-flight read instead of starting another one.
 if(!deferredSync||dlg.open||drag)return resumingSync
 const sync=deferredSync
 deferredSync=null
 const run=resumingSync=sync()
 run?.finally(()=>{if(resumingSync===run)resumingSync=null})
 return run
}
async function boot(){
 for(const [id,key] of Object.entries({add:'plus',settings:'settings',go:'lens',folderBack:'left',folderClose:'close',close:'close'})){
  $('#'+id)?.insertAdjacentHTML('afterbegin',icon(key))
 }
 $('#settings').onclick=()=>settings()
 const corner=$('#cornerSettings')
 if(corner){
  corner.innerHTML=icon('cornerSettings')
  corner.onclick=()=>settings()
 }
 if(workspace&&feature('omni'))$('#multi').onclick=toggleSelect
 Engines.setupPicker(feature('full')?DesktopWidgets:undefined)
 if(workspace&&feature('omni'))$('#review').onclick=()=>{
  if(!selection.size)return msg('请先选择网站或文件夹')
  if(!q.value.trim()){focusSearch();return msg('请先输入关键词')}
  preview('临时搜索',[...selection])
 }
 $('#close').onclick=()=>dlg.close()
 $('form').onsubmit=e=>{e.preventDefault();if(!organizing&&!Suggestions.composing)search()}
 // Chromium can mark even the final input event as composing. Always read
 // the committed value on compositionend, including when no input follows.
 q.addEventListener('compositionstart',()=>{
  closeEngines();Suggestions.composing=true;Suggestions.close({keepTab:true})
 })
 q.addEventListener('compositionend',()=>{
  Suggestions.composing=false
  if(document.activeElement===q)suggest()
 })
 q.oninput=e=>{if(!e.isComposing&&!Suggestions.composing)suggest()}
 q.onfocus=()=>{if(sug.hidden&&engineRow.hidden)suggest()}
 q.onclick=()=>{if(sug.hidden)suggest()}
 document.addEventListener('pointerdown',e=>{if(!e.target.closest('form'))hidePanel()})
 document.addEventListener('focusin',e=>{if(!e.target.closest('form'))hidePanel()})
 document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||e.keyCode===229||studio.open||window.TablayOmni?.active?.()){return}
  if(e.target===document.body&&$('dialog[open]'))return
  if(dlg.open){
   if(e.key==='Enter'&&e.target.matches('.field')&&$('#ok'))$('#ok').click()
   return
  }
  if(e.key==='Escape'&&!engineRow.hidden){e.preventDefault();closeEngines();engineButton.focus();return}
  if(e.key==='Escape'&&!sug.hidden){e.preventDefault();q.focus();hidePanel();return}
  if(e.key==='Escape'&&choosing){e.preventDefault();toggleSelect();return}
  if(organizing&&feature('full')&&e.key==='Escape'&&pageSwipe.active()){e.preventDefault();pageSwipe.cancel();return}
  if(LayoutHistory.keys(e))return
  if(organizing&&workspace&&e.key==='Escape'&&drag){e.preventDefault();cancelDrag();return}
  if(organizing&&workspace&&e.key==='Escape'&&deskBatch()?.active()){e.preventDefault();DeskBatch.clear();return}
  if(organizing&&e.key==='Escape'&&opened&&currentStyleId()==='tablet'){e.preventDefault();folderBack();return}
  if(organizing&&e.key==='Escape'){e.preventDefault();organize(false);return}
  if(workspace&&(!organizing||drag)&&deskKeys(e))return
  if(organizing)return
  if(hasHomeDesktop()&&e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&e.code==='KeyM'){e.preventDefault();if(!e.repeat)switchView();return}
  if(e.key==='/'&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.target.matches('input,textarea,select')&&!e.target.isContentEditable){
   e.preventDefault();focusSearch()
  }
  if(!sug.hidden)Suggestions.keydown(e)
  else if(e.key==='ArrowDown'&&e.target===q&&q.value.trim()){suggest();if(!sug.hidden)Suggestions.keydown(e)}
 })
 let issue=''
 try{
  const raw=readDesktop()
  if(privateHost&&!raw)throw Error('隐私空间已锁定')
  if(raw===null)Completion.firstRun()
  if(privateHost)await restore(raw)
  else if(await configRepository.startup(raw,restore))issue='已恢复上一次可用的配置'
  // Only a genuinely empty profile gets the bundled starter layouts. Keep
  // the seed tiny until a desktop is opened, even if other preferences save.
  if(saved===null&&!privateHost&&!Core.via){
   for(const m of modules)if(m.initialLayout&&installed(m.id)){
    state.desktopData??={}
    state.desktopData[m.id]??=m.initialLayout
   }
  }
  if(saved===null&&Core.via&&state.full){
   Core.seed(state,byId,groups)
   state.initialized=true
  }
  // The Via single-file build already has its styles inline.
  if(typeof profileStylesReady!=='undefined')await profileStylesReady
  if(document.documentElement.hasAttribute('data-startup-failed'))return
  ready=true
 }catch(error){issue=error.code==='NEWER_CONFIG'||error.code==='CONFIG_IO'?error.message:'本地配置读取失败，原数据已保留。请检查存储空间后重试。'}
 if(privateHost&&!ready)return privateHost.fail()
 if(feature('bookmarks')&&!privateHost&&Platform.firefox)await Platform.observeIcons()
 Minimal.setupWidgets()
 if(feature('bookmarks'))setupBookmarks()
 if(workspace)setupDesk()
 else organize(false)
 if(!privateHost&&RuntimeProfile.needs('desktops'))DesktopShortcut.start()
 const closeDeskMenu=setupMenu()
 if(Core.via)setupViaBack(closeDeskMenu)
 // Opening an accepted partitioned revision must not repack thousands
 // of sites or rotate recovery just to normalize JSON key order.
 // A failed load may paint a fallback. Later edits still go through save()
 // so the user gets an error and the uncommitted control is reset.
 if(!ready||rewriteSites||!privateHost&&configRepository.preserveOnBoot(saved)){
  prepareView()
  renderView(paint)
 }else draw()
 if(issue)msg(issue)
 else if(state.barOnly&&RuntimeProfile.needs('bar'))LiveBar.resume()
 dlg.addEventListener('close',resumeSync)
 if(feature('full'))PrivacySpace.setup()
 if(!privateHost){
  window.addEventListener('storage',syncTab)
  if(Object.values(moduleHandlers).some(m=>m.draft))document.addEventListener('close',e=>{
   if(!Object.values(moduleHandlers).some(m=>m.draft?.closed(e.target)))return
   // A local merge does not send its writer a storage event. Always read
   // the latest version after a workshop applies or discards its draft.
   syncCurrent()
  },true)
  if(ready){
   PluginLifecycle.resume()
   if(typeof WebDavHost!=='undefined')WebDavHost.start()
   // A write in another tab during asynchronous database startup precedes
   // the storage listener above. Catch up once without publishing old data.
   syncCurrent()
  }
 }
 function syncCurrent(){
  try{
   const newValue=readDesktop()
   if(newValue!==saved)return syncTab({key:storeKey,newValue})
  }catch{msg('其他标签页的配置不可用')}
 }
 function deferIfEditing(){
  if(!drag&&!dlg.open)return false
  deferredSync=syncCurrent
  return true
 }
 async function syncTab(e){
  if(e.key!==storeKey||e.newValue===null||(ready&&e.newValue===saved))return
  try{
   if(readDesktop()!==e.newValue||pluginDraftOpen())return
   const loaded=await configRepository.open(e.newValue)
   if(readDesktop()!==e.newValue||pluginDraftOpen())return
   const next=loaded.data
   if(!RuntimeProfile.matches(next)){
    // Never resurrect disposed handlers in another open document.
    const checked=Core.validate(next,TARGET_INDEX)
    if(!RuntimeProfile.matches(checked))return PluginLifecycle.restart(checked)
   }
   const changed=Object.keys(Core.pluginKeys).some(id=>Core.installed(state,id)!==Core.installed(next,id)||Core.active(state,id)!==Core.active(next,id))
   if(!changed&&deferIfEditing())return
   deferredSync=null
   closeDeskMenu()
   if(changed){
    ++viewRequest
    requestedFull=undefined
    if(drag)cancelDrag()
    if(dlg.open)dlg.close()
    $('#msg').hidden=true
   }
   if(opened)closeFolder()
   if(choosing)toggleSelect()
   const tileSource=!changed&&feature('tiles')&&currentStyleId()==='tiles'&&Core.siteSource(state,'tiles')
   const tileView=tileSource&&desktopSession?.captureView?.()
   if(!await restore(e.newValue,deferIfEditing,loaded))return
   if(saved!==e.newValue||readDesktop()!==saved)return
   const recovered=!ready
   ready=true
   if(recovered)statusText('')
   if(recovered||$('#msg button'))$('#msg').hidden=true
   paint()
   if(tileView&&currentStyleId()==='tiles'&&tileSource===Core.siteSource(state,'tiles')){
    desktopSession?.restoreView?.(tileView)
   }
   syncStudioView()
   if(recovered)PluginLifecycle.resume()
  }catch{
   try{if(readDesktop()!==e.newValue)return}catch{}
   msg('其他标签页的配置不可用')
  }
 }
}
if(!document.documentElement.hasAttribute('data-startup-failed'))boot()
