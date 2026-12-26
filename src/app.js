let choosing=false, selection=new Set(), painted='', saved=null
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
function save(){
 if(PluginLifecycle.pending)return false
 if(!ready)return reportSaveError('本地配置未加载，无法保存。')
 try{
  const next=JSON.stringify({...state,page:homeIndex()})
  if(next===saved)return true
  if(privateHost){
   if(!privateHost.write(next))return reportSaveError('隐私空间已锁定')
   saved=next
   LayoutHistory.changed()
   return true
  }
  const old=readDesktop()
  if(old!==saved)return reportSaveError('其他页面已修改配置，请关闭当前操作后重试。')
  if(old)localStorage.setItem(storeKey+'.previous',old)
  localStorage.setItem(storeKey,next)
  saved=next
  LayoutHistory.changed()
  statusText('已保存')
  return true
 }catch{return reportSaveError('保存失败，请检查存储空间后重试。')}
}
// Commit before publishing changes to plugins, the desktop and undo history.
function draw(){return commitView(paint)}
function commitView(render){
 Core.enforcePlugins(state)
 Core.rememberLayout(state)
 if(feature('full'))DesktopWidgets.prepare()
 if(state.barOnly&&(!state.linkedBar||!state.bookmarks||state.pages.length!==1||current().toolbar||current().items.length))delete state.barOnly
 if(ready&&!save()){
  const page=current()?.uid
  if(saved){
   const previous=JSON.parse(saved)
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
 if(ready&&!privateHost&&!RuntimeProfile.matches(state)){
  PluginLifecycle.restart(state)
  return true
 }
 render()
 return ready
}
function applyIconStyle(){
 const phone=state.layout==='tablet'
 document.body.dataset.iconStyle=phone?state.iconStyle:'soft'
 if(feature('full'))PhoneEdit.syncIconStyle()
 document.body.classList.toggle('hideLabels',phone&&!state.showLabels)
}
function paint(){
 applyIconStyle()
 if(choosing&&(!state.omni||!state.full))toggleSelect()
 syncMenuPlugins()
 document.body.classList.toggle('motion',state.motion)
 document.body.classList.toggle('full',state.full)
 document.body.classList.toggle('large',state.layout==='tablet'&&state.large)
 applyWallpaperTone()
 if(workspace)siteIcon.syncEnhancement?.()
 syncModules()
 Widgets.sync()
 if(Widgets.visible('clock'))tick()
 document.body.classList.toggle('pure',!state.full&&!Widgets.visible('clock'))
 if(feature('clock')){$('#clock time').hidden=!state.clock;$('#date').hidden=!state.date}
 $('#cornerSettings')?.classList.toggle('pinned',state.pinSettings)
 renderEngine()
 if(feature('full'))DesktopWidgets.sync()
 if(feature('bookmarks'))$('#bookmarks').hidden=!state.bookmarks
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
async function search(id=state.engine,input=q.value){
 const word=input.trim();if(!word)return q.focus()
 if(feature('full')&&PrivacySpace.submit(word))return
 hidePanel()
 try{
  if(privateHost)return privateHost.search(id,word,id==='browser'?null:Core.query(Engines.find(id).url,word))
  if(id==='browser')await Platform.search(word)
  else location.assign(Core.query(Engines.find(id).url,word))
 }catch(e){msg(e.message)}
}
function renderEngine(){
 const engine=state.engine==='browser'?null:Engines.find(state.engine)
 engineButton.replaceChildren(Engines.labelParts('',engine?.icon)[0],Engines.symbol('down'))
 engineButton.title='切换默认搜索引擎 · '+(engine?.name||'浏览器默认搜索')
 engineButton.setAttribute('aria-label',engineButton.title)
 q.placeholder=engine?.name||'输入搜索内容'
 if(feature('full'))DesktopWidgets.engines()
}
function closeEngines(){
 if(engineRow.hidden)return
 engineRow.hidden=true
 engineButton.setAttribute('aria-expanded','false')
}
function positionEngines(){
 if(engineRow.hidden)return
 const bar=q.form.getBoundingClientRect()
 const panel=$('#engineBar')
 panel.classList.toggle('up',bar.bottom+panel.offsetHeight+16>innerHeight)
}
function picker(){
 if(!engineRow.hidden)return closeEngines()
 Suggestions.close()
 engineRow.replaceChildren()
 for(const {id,name,icon:logo} of Engines.list()){
  const b=document.createElement('button')
  b.type='button'
  b.dataset.engine=id
  b.title=name
  b.setAttribute('aria-label',b.title)
  b.setAttribute('aria-pressed',String(state.engine===id))
  b.append(...Engines.labelParts(id==='browser'?'默认':name,logo))
  b.onclick=()=>{
   const previous=state.engine
   state.engine=id
   if(!save())state.engine=previous
   renderEngine()
   q.focus({preventScroll:true})
   closeEngines()
  }
  b.oncontextmenu=e=>{
   e.preventDefault()
   Engines.quick(id)
  }
  engineRow.append(b)
 }
 engineRow.hidden=false
 engineButton.setAttribute('aria-expanded','true')
 positionEngines()
 engineRow.querySelector('[aria-pressed=true]').scrollIntoView({block:'nearest',inline:'nearest'})
}
function scrollEngines(e){
 if(e.ctrlKey||e.metaKey)return
 const delta=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY
 if(!delta||engineRow.scrollWidth<=engineRow.clientWidth)return
 e.preventDefault()
 const unit=e.deltaMode===1?16:e.deltaMode===2?engineRow.clientWidth:1
 engineRow.scrollLeft+=delta*unit
}
let viewRequest=0,requestedFull
function updateTargets(){
 for(const id of Object.keys(byId))if(!builtin[id])delete byId[id]
 for(const e of state.custom)byId[e.id]=e
}
async function restore(raw){
 if(raw){
  const data=startupPaper?.raw===raw?startupPaper.data:JSON.parse(raw)
  startupPaper=null
  if((workspace&&data.full||data.engineOptions?.some(e=>e?.logoId&&!builtin[e.logoId]))){
   const catalog=ensureCatalog()
   if(!ready&&workspace&&data.full)await Promise.all([catalog,siteIcon.prime?.(data)])
   else await catalog
  }
  if(ready&&readDesktop()!==raw)return
  // Validation only needs the built-in IDs, including sites on hidden desktops.
  state=Core.validate(data,TARGET_INDEX)
  state.page=homeIndex()
  if(workspace)parts.set(current(),state.home?.part??0)
  if(/^data:image\/(?:jpeg|png|webp|avif|gif|bmp);base64,[\w+/=]+$/.test(data.bg))state.bg=data.bg
  updateTargets()
 }
 saved=raw
 LayoutHistory.changed()
 if(workspace)deskBatch()?.clear()
}
let deferredSync
function resumeSync(){
 if(!deferredSync||dlg.open||drag)return
 const sync=deferredSync
 deferredSync=null
 sync()
}
async function boot(){
 for(const [id,key] of Object.entries({add:'plus',settings:'settings',go:'lens',folderBack:'left',folderClose:'close',close:'close'})){
  $('#'+id)?.insertAdjacentHTML('afterbegin',icon(key))
 }
 $('#settings').onclick=()=>settings()
 const corner=$('#cornerSettings')
 if(corner){
  corner.innerHTML=icon('settings')
  corner.onclick=()=>settings()
 }
 if(workspace&&feature('omni'))$('#multi').onclick=toggleSelect
 engineButton.onclick=picker
 engineButton.oncontextmenu=e=>{
  e.preventDefault()
  Engines.quick(state.engine)
 }
 const manage=$('#manageEngines')
 manage.append(Engines.symbol('edit'),document.createTextNode('管理'))
 manage.onclick=()=>Engines.quick()
 engineRow.addEventListener('wheel',scrollEngines,{passive:false})
 engineButton.onkeydown=e=>{
  if(e.key!=='ArrowDown')return
  e.preventDefault()
  if(engineRow.hidden)picker()
  engineRow.querySelector('[aria-pressed=true]').focus()
 }
 engineRow.onkeydown=e=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
  e.preventDefault()
  const items=[...engineRow.children],i=items.indexOf(e.target)
  const next=e.key==='Home'?0:e.key==='End'?items.length-1:i+(e.key==='ArrowLeft'? -1:1)
  items[(next+items.length)%items.length].focus()
 }
 window.addEventListener('resize',positionEngines)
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
  if(hasDesktop()&&e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&e.code==='KeyM'){e.preventDefault();if(!e.repeat)switchView();return}
  if(e.key==='/'&&e.target!==q&&!e.ctrlKey){e.preventDefault();focusSearch()}
  if(!sug.hidden)Suggestions.keydown(e)
  else if(e.key==='ArrowDown'&&e.target===q&&q.value.trim()){suggest();if(!sug.hidden)Suggestions.keydown(e)}
 })
 let issue=''
 try{
  const raw=readDesktop()
  if(privateHost&&!raw)throw Error('隐私空间已锁定')
  if(!raw&&Core.via&&state.full){
   Core.seed(state,byId,groups)
   state.initialized=true
  }
  try{await restore(raw)}catch(error){
   // A downgrade must never replace a newer configuration with an old snapshot.
   if(privateHost||error.code==='NEWER_CONFIG')throw error
   const previous=localStorage.getItem(storeKey+'.previous')
   if(!previous)throw Error()
   await restore(previous);localStorage.setItem(storeKey,previous)
   issue='已恢复上一次可用的配置'
  }
  // The Via single-file build already has its styles inline.
  if(typeof profileStylesReady!=='undefined')await profileStylesReady
  ready=true
 }catch(error){issue=error.code==='NEWER_CONFIG'?error.message:'本地配置读取失败，未覆盖原数据。请先导出或检查存储空间。'}
 if(privateHost&&!ready)return privateHost.fail()
 if(feature('bookmarks')&&!privateHost&&Platform.firefox)await Platform.observeIcons()
 Minimal.setupWidgets()
 if(feature('bookmarks'))setupBookmarks()
 if(workspace)setupDesk()
 else organize(false)
 if(!privateHost&&RuntimeProfile.needs('desktops'))DesktopShortcut.start()
 const closeDeskMenu=setupMenu()
 if(Core.via)setupViaBack(closeDeskMenu)
 draw()
 if(issue)msg(issue)
 else if(state.barOnly&&RuntimeProfile.needs('bar'))LiveBar.resume()
 dlg.addEventListener('close',resumeSync)
 if(feature('full'))PrivacySpace.setup()
 if(!privateHost){
  window.addEventListener('storage',syncTab)
  if(ready)PluginLifecycle.resume()
 }
 async function syncTab(e){
  if(e.key!==storeKey||!e.newValue||readDesktop()!==e.newValue)return
  try{
   const next=JSON.parse(e.newValue)
   if(!RuntimeProfile.matches(next)){
    // Never resurrect disposed handlers in another open document.
    const checked=Core.validate(next,TARGET_INDEX)
    if(!RuntimeProfile.matches(checked))return PluginLifecycle.restart(checked)
   }
   const changed=Object.keys(Core.pluginKeys).some(id=>Core.installed(state,id)!==Core.installed(next,id)||Core.active(state,id)!==Core.active(next,id))
   if((drag||dlg.open)&&!changed){
    deferredSync=()=>{if(saved!==e.newValue)syncTab(e)}
    return
   }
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
   await restore(e.newValue)
   if(saved!==e.newValue)return
   if($('#msg button'))$('#msg').hidden=true
   paint()
   if(studio.open)renderStudio()
  }catch{msg('其他标签页的配置不可用')}
 }
}
boot()
