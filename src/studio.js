// Installed modules are defined here. Imported settings only supply validated values.
Object.assign(icons,{
 omniLens:symbol20('M12.8 8.8a5.6 5.6 0 1 1-11.2 0 5.6 5.6 0 1 1 11.2 0ZM11.2 12.8l5.6 5.6M16.4 1.6v4.8M14 4h4.8'),
 layout:symbol20('M4 2.4h12q1.6 0 1.6 1.6v12q0 1.6-1.6 1.6H4q-1.6 0-1.6-1.6V4q0-1.6 1.6-1.6ZM2.4 7.2h15.2M8 7.2v10.4'),
 cloud:'M8 18H6a4 4 0 1 1 0-8 6 6 0 0 1 12 0 4 4 0 1 1 0 8h-2M12 21V11m-3 3 3-3 3 3',
 plugin:symbol20('M3.2 4h4.4a2.4 2.4 0 0 1 4.8 0h4.4v4a2.4 2.4 0 0 0 0 4.8v4.8h-4.4a2.4 2.4 0 1 0-4.8 0H3.2v-4.8a2.4 2.4 0 1 1 0-4.8Z'),
 time:symbol20('M18.4 10a8.4 8.4 0 1 1-16.8 0 8.4 8.4 0 1 1 16.8 0ZM10 5v5l3.4 2'),
 restore:'M4 10a8 8 0 1 1 1 8M4 4v6h6M12 8v4l3 2',
 keyboard:'M2 5h20v14H2zM6 9h1m3 0h1m3 0h1m3 0h.1M6 12h1m3 0h1m3 0h1m3 0h.1M8 15h8',
 library:'M4 4v16M9 4v16M14 5l5 14',
 sidebar:'M3 4h18v16H3zM9 4v16',moreRight:'M7 17 17 7M7 7h10v10'
})
icons.minimal=icons.mini
const studio=$('#studio'), content=$('#studioContent')
bindPreferenceRows(studio)
let section='home',omniData=null,studioTrigger,studioRoute=0
const navPages=privateHost?[['home','主页外观','paint'],['full','桌面','desktopLayout'],...(feature('clock')?[['clock','时钟与日期','time']]:[])]:[
 ['home','主页外观','paint'],['search','基础搜索','lens'],['menu','右键菜单','context'],
 ['data','数据与备份','archive'],['plugins','插件管理','plugin']
]
const modules=Core.plugins.filter(m=>!privateHost||['full','clock'].includes(m.id)).map(m=>({...m,...moduleHandlers[m.id],symbol:Object.hasOwn(icons,m.symbol)?m.symbol:'plugin'}))
const enabled=id=>Object.hasOwn(Core.pluginKeys,id)?Core.active(state,id):state[id]
const moduleFor=id=>modules.find(m=>m.id===id)
const moduleSymbol=(id,symbol)=>id==='omni'?'omniLens':symbol
const badge=m=>'<span class="moduleIcon '+m.tint+'">'+icon(moduleSymbol(m.id,m.symbol))+'</span>'
const statusText=bindSettingStatus(studio,Engines.dirty)
function settings(page='home',target,keyword=q.value){
 ++studioRoute
 if(privateHost&&!navPages.some(([id])=>id===page))page='home'
 if(moduleFor(page)&&!installed(page)){
  studio.dataset.filter=moduleFor(page).name
  studio.dataset.tab='已移除'
  page='plugins'
  if(studio.open&&section===page)return renderStudio()
 }
 if(studio.open&&section===page){
  if(document.activeElement===document.body)focusStudioTitle()
  if(page==='omni'&&target)return omniPage($('#moduleBody'),target,keyword)
  return
 }
 if(section==='omni'&&!TablayOmni.unmount())return
 const opening=!studio.open
 // Suggestion buttons disappear when the search panel closes.
 if(opening)studioTrigger=sug.contains(document.activeElement)?q:document.activeElement
 hidePanel()
 if(opened)closeFolder()
 const enter=studio.open&&page!==section&&UIMotion.beginPage()
 if(page!==section||!studio.open)statusText('')
 section=page
 if(opening){searchOrigin=null;findSetting.value='';UIMotion.show(studio)}
 const result=renderStudio(target,keyword)
 // Rendering clears the compact finder's inert shield from the previous visit.
 if(opening)$('#studioClose').focus({preventScroll:true})
 else if(document.activeElement===document.body)focusStudioTitle()
 if(enter)enter(content)
 return result
}
if(feature('omni'))TablayOmni.connect((target,keyword)=>settings('omni',target,keyword))
const settingsKeywords={
 home:'背景 壁纸 纯色 青岚 雾蓝 渐变 纯白 纯黑 无壁纸 浅色 深色 明亮 预设 图片 遮罩 动画 动效 过渡 语言 界面语言 英文 English 中文 简体中文 跟随系统 system'+(hasDesktop()?' 极简 切换':'')+(Core.via?'':' 左下角 设置按钮 常驻'),
 search:'默认搜索 搜索引擎 回车 添加 备选 自定义 百度 必应 bing google 联想词 关联词 搜索建议 面板 高度',
 menu:'右键菜单管理 长按 空白处 快捷操作 上下文菜单',
 plugins:'安装 重装 卸载 启用 停用 模块',
 data:'导出 导入 恢复 迁移 配置 备份',
 ...Object.fromEntries(modules.map(m=>[m.id,m.keywords]))
}
const findSetting=$('#findSetting')
const compactStudio=matchMedia('(max-width:740px)')
// Keep a tap on an expanded category over the same button until click.
// A native mousedown would blur the field and collapse the rail too early.
$('#studioNav').onmousedown=e=>{
 if(document.activeElement===findSetting)e.preventDefault()
}
findSetting.setAttribute('aria-label','搜索设置')
findSetting.title='搜索设置'
$('#studioTitle').title=$('.studioVersion').textContent.trim()
findSetting.parentElement.insertAdjacentHTML('afterbegin',icon('lens'))
const finder=bindSettingFinder(findSetting,$('#studioNav'),compactStudio,studioNav,()=>{searchOrigin=null})
// Keep stable control selectors separate from plugin availability. A disabled
// plugin is represented by its management card, never by a stale settings link.
const controlPaths={
 home:[
  ['桌面模式','#layoutStyles','默认主页 默认桌面 新标签页打开 首页 切换桌面 桌面切换 切换布局 主页模式 主页 极简 '+Core.desktops.filter(m=>installed(m.id)).map(m=>m.name).join(' ')],
  ['界面语言','[name=language]','语言 英文 English 中文 简体中文 跟随系统 system'],
  ...appearancePaths(!Core.via&&!privateHost,!!privateHost)
 ],
 search:[...basicSearchPaths(!Core.via),
  ['调整搜索框宽高','#sizeSearch','搜索框大小 搜索框尺寸 搜索框宽度 搜索框高度 搜索框宽高 缩小搜索框 放大搜索框']],
 data:backupPaths(typeof WebDavHost!=='undefined'&&WebDavHost.available),
}
if(!privateHost)controlPaths.data.push(['允许重复网址','[data-toggle=allowRepeats]','桌面 导航 收藏 防止重复添加 去重 重复网站'])
if(feature('tiles')&&!privateHost)controlPaths.home.push(
 ['将磁贴设为主页','#layoutStyles [data-style=tiles]','磁贴常驻 常驻磁贴 磁贴主页 默认打开磁贴 默认磁贴'],
 ['开始图标','#showTileStart','开始按钮 显示开始图标 Win 按钮 Win 图标 Windows 按钮 Windows 图标 磁贴 左侧 贴边 半隐 半透明 悬停 常显 始终显示 完全隐藏 仅快捷键'])
if(RuntimeProfile.needs('desktops')&&!privateHost)controlPaths.home.push(['桌面切换快捷键','#recordShortcut','切换 极简 磁贴 快捷方式 Ctrl Win 热键 组合键'])
let searchOrigin
function focusStudioTitle(){
 const heading=$('#studioTitle')
 heading.tabIndex=-1
 heading.focus({preventScroll:true})
}
async function locateSetting(page,selector,manage,target){
 if(manage){
  studio.dataset.tab='全部'
  studio.dataset.filter=manage.name
  if(section==='plugins')renderStudio()
  selector='[data-module="'+manage.id+'"] '+(installed(manage.id)?'input':'[data-install]')
 }
 const plugin=moduleFor(page)
 const shown=settings(page,selector?target||plugin?.target:undefined)
 const route=studioRoute,view=content.firstElementChild,focus=document.activeElement,scroll=content.scrollTop
 const current=()=>studio.open&&section===page&&route===studioRoute&&
  content.firstElementChild===view&&document.activeElement===focus&&content.scrollTop===scroll
 await shown
 if(!current())return
 if(!selector)return focusStudioTitle()
 const lookup=()=>content.querySelector(selector)||plugin?.settingControl?.(content,selector)
 let control=lookup()
 // A second result on the same page can precede its first group preview.
 // Only wait for a missing or disabled target. Ready controls work immediately.
 if(!shown&&view?.layoutReady&&(!control||control.disabled)){
  await view.layoutReady
  if(!current())return
  control=lookup()
 }
 if(control&&!control.matches('input,select,button,textarea,[tabindex]'))
  control=control.querySelector('[aria-pressed=true],:checked')||control.querySelector('input,button,select,textarea')||control
 if(!control&&(selector==='#sizeSearch'||selector==='#editSearch'))
  control=content.querySelector('#editSearch,#addSearch')||content.querySelector('#searchPosition')
 if(!control&&page==='search')control=content.querySelector('#engineSettings input,#engineSettings button')
 if(!control&&page==='home')control=paperSettingFallback(selector)
 if(page==='tiles'&&control?.closest('[hidden]')){
  if(control.ariaLabel==='磁贴边长')control=content.querySelector('[aria-label="磁贴大小"]')
  if(control?.ariaLabel==='名称对齐')control=content.querySelector('[aria-label="图标下方的名称"]')
 }
 if(!control&&page==='full'){
  if(selector.includes('dotsLeft'))control=content.querySelector('[name=horizontal]')
  if(/^#(gridColumns|gridRows|iconSpacing)$/.test(selector))control=content.querySelector('[name=snapGrid]')
 }
 if(!control)return
 if(control.matches('[data-setting-tab][aria-pressed=false]'))control.click()
 // Route through the tab's own handler to keep hidden panels and focus in sync.
 const pane=control.closest('[role="tabpanel"][hidden]')
 if(pane){
  const tab=document.getElementById(pane.getAttribute('aria-labelledby'))
  if(tab?.getAttribute('aria-controls')===pane.id)tab.click()
 }
 if(control.id==='weAuto'&&control.closest('[hidden]')){
  control=content.querySelector('#wallProject')||content.querySelector('#weBrowse')
 }
 revealSettingControl(control)
 // A plugin can render content above the selected control asynchronously.
 // Keep it visible without stealing focus or undoing a subsequent scroll.
 const body=control.closest('#moduleBody'),pending=body?.layoutReady
 if(!pending)return
 const top=content.scrollTop
 await pending
 if(studio.open&&section===page&&route===studioRoute&&body.layoutReady===pending&&content.contains(control)&&
    document.activeElement===control&&content.scrollTop===top)
  control.scrollIntoView({block:'nearest',inline:'nearest'})
}
function settingPaths(id){
 const module=moduleFor(id),paths=module?.paths||controlPaths[id]||[]
 return module?.layout&&Platform.extension&&feature('bookmarks')&&installed('bookmarks')&&!privateHost?
  [['网站来源','[data-site-source]','书签来源 收藏夹栏 本地网站 自动同步 手动副本 检查更新'],...paths]:paths
}
function searchResults(word){
 const pages=privateHost?navPages:[...navPages,...modules.map(m=>[m.id,m.name,m.symbol])]
 for(const [id,label,symbol] of pages){
  const matches=settingMatches(word,label,settingPaths(id),settingsKeywords[id])
  const manage=moduleFor(id)&&!enabled(id)?moduleFor(id):null
  for(const [title,selector,rank,target] of matches){
   if(selector==='.barCopy'&&(!Platform.extension||!RuntimeProfile.needs('bar')||!enabled('directory')))continue
   if(selector==='.copyOnly'&&(!Platform.extension||!hasDesktop()))continue
   if(selector==='#layoutStyles'&&(!hasDesktop()||privateHost))continue
   if((selector==='#recordShortcut'||selector==='[data-toggle=allowRepeats]')&&!hasDesktop())continue
   if((selector==='#showTileStart'||selector==='#layoutStyles [data-style=tiles]')&&!Core.canView(state,'tiles'))continue
   if(selector==='[data-toggle=showLabels]'&&state.snapGrid&&state.iconStyle==='glass')continue
   if(id==='full'&&!state.snapGrid&&['[name=horizontal]','[name=dotsLeft]','[name=iconStyle]','#gridColumns','#gridRows'].includes(selector))continue
   if(id==='full'&&state.snapGrid&&['[data-page-setting=autoArrange]','[data-toggle=desktopIconsVisible]'].includes(selector))continue
   if(selector==='#unhide'&&!manage&&!hiddenLayout(moduleFor(id).layout).some(page=>hasHiddenItem(page,moduleFor(id).layout)))continue
   if(selector==='[name=desktopSearch]'&&!hasDesktop())continue
   const page=manage?'plugins':id
   finder.add(page,manage?'插件管理':label,manage?label:title,manage?'plugin':moduleSymbol(id,symbol),rank,
    ()=>locateSetting(page,selector,manage,target))
   if(manage)break
  }
 }
 finder.results()
}
findSetting.oninput=()=>{
 if(findSetting.value.trim()){
  searchOrigin??={section,scroll:content.scrollTop,filter:studio.dataset.filter||'',tab:studio.dataset.tab||'全部'}
  studioNav()
  return
 }
 const origin=searchOrigin
 searchOrigin=null
 if(!origin)return studioNav()
 studio.dataset.filter=origin.filter
 studio.dataset.tab=origin.tab
 if(section!==origin.section)settings(origin.section)
 else if(section==='plugins')renderStudio()
 else studioNav()
 if(section===origin.section)content.scrollTop=origin.scroll
 findSetting.focus({preventScroll:true})
}
function sectionLink(id,label,symbol){
 const b=document.createElement('button')
 b.dataset.section=id
 b.title=label
 b.innerHTML=icon(moduleSymbol(id,symbol))+'<span>'+esc(label)+'</span>'
 b.setAttribute('aria-label',label)
 b.onclick=()=>{
  findSetting.blur()
  settings(id)
 }
 return b
}
// Group destinations without introducing extra navigation levels. Unknown
// modules keep their direct link even if they have no family yet.
function studioFamilies(active){
 const area=document.createElement('div')
 area.id='pluginNav'
 const links=new Map(navPages.map(([id,name,symbol])=>[id,sectionLink(id,name,symbol)]))
 for(const m of active)links.set(m.id,sectionLink(m.id,m.name,m.symbol))
 function add(name,ids){
  const buttons=ids.filter(id=>links.has(id))
  if(!buttons.length)return
  const group=document.createElement('div')
  group.className='navFamily'
  group.setAttribute('role','group')
  group.setAttribute('aria-label',name)
  for(const id of buttons){group.append(links.get(id));links.delete(id)}
  area.append(group)
 }
 add('主页与搜索',['home','search','omni'])
 add('桌面与书签',['full','directory','tiles','bookmarks'])
 add('壁纸与时间',['wallpaper','wallengine','clock'])
 add('操作与管理',['menu','data','plugins'])
 add('其他功能',[...links.keys()])
 return area
}
function studioNav(){
 const s=$('#studioNav')
 const word=finder.begin()
 if(word)return searchResults(word)
 const active=privateHost?[]:modules.filter(m=>enabled(m.id))
 const keys=active.map(m=>m.id).join(' ')
 if(s.dataset.modules!==keys){
  s.dataset.modules=keys
  if(active.length)s.replaceChildren(studioFamilies(active))
  else s.replaceChildren(...navPages.map(([id,name,symbol])=>sectionLink(id,name,symbol)))
 }
 Engines.syncDraft()
 highlightSection(s,!privateHost&&moduleFor(section)&&!enabled(section)?'plugins':section)
}
function renderStudio(target,keyword){
 studio.classList.remove('wallPeeking')
 syncMaterial()
 if(moduleFor(section)&&!installed(section)){
  section='plugins'
  studio.dataset.filter=''
  studio.dataset.tab='全部'
 }
 if(section==='omni'&&content.querySelector('#tablay-omnisearch')){
  studioNav()
  updatePower()
  updateSidebar()
  return
 }
 studioNav()
 const m=moduleFor(section)
 updatePower()
 $('#studioTitle').textContent=m?.name||navPages.find(([id])=>id===section)[1]
 content.scrollTop=0
 const previousView=content.className==='view-'+section?content.querySelector('#moduleBody')?.captureSettings?.():null
 content.className='view-'+section
 content.replaceChildren()
 if(m){
  content.innerHTML='<div id="moduleBody"></div>'
  const host=$('#moduleBody')
  host.previousView=previousView
  const shown=m.settings(host,target,keyword)
  if((m.layout||m.id==='bookmarks')&&typeof BookmarkSources!=='undefined')
   BookmarkSources.settingsPanel($('#moduleBody'),m.layout)
  bindSettings()
  return shown
 }
 const views={menu:menuPage,home:homePage,plugins:pluginsPage,search:searchPage,data:dataPage}
 views[section]()
 bindSettings()
}
function updatePower(){
 const m=moduleFor(section)
 const power=$('#studioPower')
 power.hidden=!!privateHost||!m
 if(!m){power.replaceChildren();return}
 const current=power.querySelector('input')
 const on=enabled(m.id)
 function describe(){
  power.querySelector('span').textContent=on?'已启用':'已停用'
  power.firstElementChild.title=(on?'停用':'启用')+m.name
 }
 if(current?.dataset.toggle===m.id){current.checked=on;describe();return}
 const restore=!!current&&current===document.activeElement
 power.innerHTML='<label><span aria-hidden="true"></span>'+toggle(m.id,m.name,on)+'</label>'
 describe()
 const input=power.querySelector('input')
 input.onchange=()=>changePower(m.id,input.checked)
 if(restore)input.focus({preventScroll:true})
}
function changePower(id,on){
 ++viewRequest
 requestedFull=undefined
 Core.setEnabled(state,id,on)
 if(choosing&&!state.omni)toggleSelect()
 draw()
 renderStudio()
}
function closeStudio(){
 if(Engines.dirty()&&!window.confirm('放弃尚未保存的备选引擎修改并关闭设置？'))return
 if(section==='omni'){
  if(!TablayOmni.unmount())return
  // A cold mount checks isConnected. Retire its empty host before the exit fades.
  content.querySelector('#moduleBody:empty')?.remove()
 }
 Engines.discard()
 const trigger=studioTrigger
 studioTrigger=null
 studio.close()
 // Respect native restoration. A hidden or removed opener can leave focus
 // on the document or inside the still-painted, closed dialog.
 for(const target of [trigger,$('#cornerSettings'),$('#tileStart'),q]){
  if(studio.open||(document.activeElement!==document.body&&!studio.contains(document.activeElement)))break
  target?.focus({preventScroll:true})
 }
}
function closeAfterApply(){
 if(Engines.dirty())renderStudio()
 else closeStudio()
}
$('#studioClose').innerHTML=icon('close')
$('#studioClose').onclick=closeStudio
studio.addEventListener('cancel',e=>{
 e.preventDefault()
 closeStudio()
})
studio.addEventListener('close',()=>{
 if(studio.open)return
 if($('#wallFile')){PaperMedia.blur(state.wallBlur);applyWallpaperTone()}
 UIMotion.afterClose(studio,()=>{
  content.replaceChildren()
  statusText('')
 })
 if(state.full)refreshActions()
})
studio.addEventListener('click',e=>{
 if(e.target!==studio)return
 const r=studio.getBoundingClientRect()
 if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeStudio()
})
function menuPage(){
 const desktop=Core.desktops.some(m=>installed(m.id))
 const local=installed('full')||installed('directory')
 const bar=Platform.extension&&installed('bookmarks')
 const groups=[
  ['桌面空白处',[desktop&&'deskModes','editMode',local&&'add',desktop&&'switchMode']],
  ['桌面整理',[local&&'quickFolder',local&&'newPage',local&&'setHome',local&&'deletePage',
    installed('full')&&'tidyDesktop',installed('full')&&'gridMode']],
  ['扩展功能',[bar&&installed('directory')&&'connectToolbar',bar&&desktop&&'importToolbar',
    installed('bookmarks')&&'bookmarks',local&&installed('omni')&&'multi']]
 ]
 function saveItems(next){
  const before=state.menuItems
  state.menuItems=next
  if(!save())state.menuItems=before
  syncMenuPlugins()
  for(const input of content.querySelectorAll('[data-menu]'))input.checked=state.menuItems.includes(input.dataset.menu)
 }
 for(const [name,options] of groups){
  const items=options.filter(Boolean)
  if(!items.length)continue
  const head=document.createElement('div')
  head.className='sectionTitle line'
  head.textContent=name
  if(!content.childElementCount){
   const edit=document.createElement('button')
   edit.id='startMenuEdit'
   edit.className='soft'
   edit.textContent='进入编辑'
   edit.onclick=()=>{
    closeStudio()
    if(!studio.open)organize(true)
   }
   const reset=document.createElement('button')
   reset.id='resetMenu'
   reset.className='soft'
   reset.textContent='恢复默认'
   reset.onclick=()=>saveItems([...Core.defaultMenu])
   head.append(edit,reset)
  }
  const grid=document.createElement('div')
  grid.className='surface menuOptions'
  for(const id of items){
   const label=document.createElement('label')
   const name=Core.menuItems[id]
   label.innerHTML='<span>'+name+'</span>'+(id==='bookmarks'&&!enabled('bookmarks')?'<small>需启用插件</small>':'')+
    '<input type="checkbox" role="switch" aria-label="'+name+'" data-menu="'+id+'">'
   const input=label.lastElementChild
   input.checked=state.menuItems.includes(id)
   input.onchange=()=>saveItems(input.checked?[...state.menuItems,id]:state.menuItems.filter(key=>key!==id))
   grid.append(label)
  }
  content.append(head,grid)
 }
}
// A preference without a layout change does not need to rebuild the desktop.
function applyPreference(key){
 if(key==='directoryStyle')return commitView(Directory.applyStyle)
 if(key==='iconStyle'||key==='showLabels')return commitView(applyIconStyle)
 if(key==='windowsSettings')return commitView(syncMaterial)
 if(key==='motion')return commitView(UIMotion.sync)
 if(key==='pinSettings')return commitView(()=>$('#cornerSettings').classList.toggle('pinned',state.pinSettings))
 if(['allowRepeats','bookmarkRepeats','basicSuggestions','desktopSearch'].includes(key))return commitView(()=>{})
 return draw()
}
function bindSettings(){
 if(RuntimeProfile.needs('bar'))for(const b of content.querySelectorAll('.barCopy'))b.onclick=LiveBar.enter
 for(const b of content.querySelectorAll('.copyOnly'))b.onclick=()=>BookmarkSources.choose()
 if(content.querySelector('#gridControls')){
  for(const key of ['gridColumns','gridRows','iconSpacing']){
   const select=content.querySelector('#'+key)
   select.value=String(state[key]||0)
   select.onchange=()=>{
    const y=content.scrollTop
    state[key]=key==='iconSpacing'?select.value:Number(select.value)
    if(!draw())select.value=String(state[key]||0)
    refreshGridSummary()
    content.scrollTop=y
   }
  }
  refreshGridSummary()
 }
 for(const input of content.querySelectorAll('select.prefSelect')){
  input.onchange=()=>{
   const key=input.name,y=content.scrollTop
   state[key]=['iconStyle','iconSpacing','desktopIconSize','language'].includes(key)?input.value:input.value==='1'
   const expanded=content.querySelector('#gridControls')?.open
   const saved=applyPreference(key)
   if(!saved||key==='horizontal'||key==='snapGrid'){
    renderStudio()
    const grid=content.querySelector('#gridControls')
    if(grid&&expanded)grid.open=true
    content.scrollTop=y
    content.querySelector('select.prefSelect[name="'+key+'"]')?.focus({preventScroll:true})
   }else if(section==='full')refreshGridSummary()
  }
 }
 for(const b of content.querySelectorAll('[data-toggle]')){
  b.onchange=async()=>{
   const id=b.dataset.toggle
   const on=b.checked
   if(id==='onlineIcons'&&on){
    let allowed=false
    b.disabled=true
    try{allowed=await Platform.allowIcons()}catch{}finally{b.disabled=false}
    if(!b.isConnected||!b.checked)return
    if(!allowed){
     b.checked=false
     statusText('未授权在线补全，将继续使用本地图标。',true)
     return
    }
   }
   const plugin=moduleFor(id)&&!b.hasAttribute('data-only')
   if(plugin){
    ++viewRequest
    requestedFull=undefined
    Core.setEnabled(state,id,on)
   }else{
    state[id]=on
    if(id==='basicSuggestions')Completion.setEnabled(on)
   }
   if(choosing&&!state.omni)toggleSelect()
   if(applyPreference(id)&&!plugin){
    // Preserve keyboard focus, in-progress edits and nested bookmark folders.
    if(id==='date'||id==='clock'){studioNav();updatePower()}
    if(id==='enhanceIcons'||id==='onlineIcons'){
     refreshLibraryIcons()
    }
    return
   }
   const y=content.scrollTop
   renderStudio();content.scrollTop=y
   const next=content.querySelector('[data-toggle="'+id+'"]'+(b.hasAttribute('data-only')?'[data-only]':''))
   const focus=next?.closest('[hidden]')?$('#segments [aria-pressed=true]'):next
   focus?.focus({preventScroll:true})
  }
 }
 content.querySelectorAll('[data-plugin]').forEach(b=>b.onclick=()=>settings(b.dataset.plugin))
}
function bookmarkIconModeLabel(){
 return enabled('bookmarks')&&state.onlineIcons&&Platform.icons.allowed?'从网站补全':'仅本地'
}
function pluginRow(m){
 const {id,name}=m
 const present=installed(id)
 const label=present?'<button data-plugin="'+id+'" aria-label="'+name+' 设置">':'<div class="missingPlugin">'
 const deps=m.requires.map(key=>moduleFor(key).name)
 const hint=deps.length?'<small class="dependency">'+(present?'依赖 ':m.requires.some(k=>!installed(k))?'将同时恢复 ':'依赖 ')+deps.join('、')+'</small>':''
 const info=label+badge(m)+'<span><b>'+name+'</b>'+hint+'</span>'+
  (present?icon('right')+'</button>':'</div>')
 const actions=present?
  (id==='bookmarks'&&Platform.extension&&Core.desktops.some(m=>installed(m.id))?'<button class="copyOnly soft">'+icon('downfile')+'导入收藏夹栏</button>':'')+
  toggle(id,name,enabled(id))+'<button class="removePlugin" data-uninstall="'+id+'" aria-label="'+name+'更多操作" title="更多操作">'+icon('more')+'</button>':
  '<button class="soft" data-install="'+id+'" aria-label="恢复插件'+name+'">'+icon('plus')+'恢复插件</button>'
 const resume=present&&!enabled(id)&&PluginLifecycle.restoring===id?
  '<div class="pluginResume"><span id="resumeStatus">已恢复，尚未启用</span>'+
  '<button type="button" class="soft" data-activate="'+id+'" aria-label="启用并打开'+name+'" aria-describedby="resumeStatus">启用并打开</button></div>':''
 return '<article data-module="'+id+'">'+info+actions+resume+'</article>'
}
function installationSummary(){
 const count=modules.filter(m=>installed(m.id)).length
 const removed=modules.length-count
 const active=modules.filter(m=>enabled(m.id)).length
 const title='已启用 '+active+' 个插件'
 const note=removed?'已移除 '+removed+' 个插件。个人数据已保留。在「已移除」中恢复后，插件仍为停用状态。':
  '点插件名称打开设置。关闭开关会停用插件，保留个人数据。'
 const manifest=TablayBundle.storeEdition?'导出已安装的插件名称，供本地工具包使用。':
  '仅导出已安装的插件清单。可将清单拖到本地工具包中的 Tablay-Manager.cmd。'
 return '<div class="installation">'+icon('folder')+'<div><strong>'+title+'</strong><p>'+note+'</p></div>'+
  (Core.via?'':'<button class="soft" type="button" id="exportInstallation" title="'+manifest+'">'+icon('downfile')+'导出安装清单</button>')+'</div>'
}
function pluginsPage(){
 const tabs=['全部','已启用','已停用','已移除']
 content.innerHTML=installationSummary()+'<div class="filters"><div id="segments">'+tabs.map(s=>'<button>'+s+'</button>').join('')+'</div><label>'+icon('lens')+'<input id="findPlugin" placeholder="查找插件" type="search" aria-label="查找插件"></label></div>'+
  '<div class="pluginGrid">'+modules.map(pluginRow).join('')+'</div><p id="noModule" hidden></p>'
 if(!Core.via)$('#exportInstallation').onclick=PluginLifecycle.download
 const filter=$('#findPlugin')
 // Use the same setting names and aliases in both searches.
 const normalize=text=>text.normalize('NFKC').toLowerCase()
 const index=new Map(modules.map(m=>[m.id,normalize([m.name,m.type,m.about,settingsKeywords[m.id],
  ...settingPaths(m.id).map(([title,,terms=''])=>title+' '+terms)].join(' '))]))
 filter.value=studio.dataset.filter||''
 const buttons=Array.from($('#segments').children)
 function show(){
  let count=0,other=0
  const terms=normalize(filter.value).trim().split(/\s+/)
  const tab=studio.dataset.tab||'全部'
  buttons.forEach(b=>b.setAttribute('aria-pressed',b.textContent===tab))
  for(const card of content.querySelectorAll('article')){
   const m=moduleFor(card.dataset.module)
   const status=!installed(m.id)?'已移除':enabled(m.id)?'已启用':'已停用'
   const matches=terms.every(term=>index.get(m.id).includes(term))
   card.hidden=!matches||!(tab==='全部'||tab===status)
   if(matches&&card.hidden)other++
   if(!card.hidden)count++
  }
  const empty=$('#noModule')
  empty.hidden=!!count
  if(count)return
  empty.textContent=filter.value.trim()?(other?'当前分类没有匹配的插件':'没有匹配的插件'):'暂无'+tab+'的插件'
  const reset=document.createElement('button')
  reset.className='soft'
  reset.textContent=other&&filter.value.trim()?'查看全部匹配项':'显示全部插件'
  reset.onclick=()=>{
   if(!other)filter.value=studio.dataset.filter=''
   buttons[0].click()
   filter.focus({preventScroll:true})
  }
  empty.append(reset)
 }
 buttons.forEach(b=>b.onclick=()=>{
  const glide=UIMotion.capture($('#segments'))
  studio.dataset.tab=b.textContent
  show()
  glide?.()
 })
 $('#segments').onkeydown=e=>{
  const i=buttons.indexOf(e.target)
  if(i<0||e.altKey||e.ctrlKey||e.metaKey)return
  const n=buttons.length,next={ArrowLeft:(i+n-1)%n,ArrowRight:(i+1)%n,Home:0,End:n-1}[e.key]
  if(next==null)return
  e.preventDefault()
  buttons[next].focus()
  buttons[next].click()
 }
 filter.oninput=()=>{studio.dataset.filter=filter.value;show()}
 filter.onkeydown=e=>{
  if(e.key!=='Escape'||!filter.value||e.isComposing)return
  e.preventDefault()
  filter.value=''
  filter.oninput()
 }
 for(const b of content.querySelectorAll('[data-install]'))b.onclick=()=>PluginLifecycle.change(b.dataset.install,true)
 const activate=content.querySelector('[data-activate]')
 if(activate)activate.onclick=()=>{
  const id=activate.dataset.activate
  if(PluginLifecycle.pending||!activate.isConnected||activate.closest('[hidden]')||!installed(id)||enabled(id))return
  changePower(id,true)
  if(enabled(id)&&!PluginLifecycle.pending)locateSetting(id)
 }
 for(const b of content.querySelectorAll('[data-uninstall]')){
  const id=b.dataset.uninstall
  const others=Core.affected(state,id).map(m=>m.name)
  const note=others.length?'同时移除'+others.join('、')+'，保留个人数据。':moduleFor(id).removal
  const action=actionButton(b,'移除插件',moduleFor(id).name+' · '+note+' 仅停止加载，保留安装文件。',()=>PluginLifecycle.change(id,false))
  action.dataset.confirmRemove=id
  action.setAttribute('aria-label','移除'+moduleFor(id).name)
 }
 show()
}
const wallpaperThumbs=new Map()
function wallpaperThumb(mode){
 const gradient=paperGradient(mode)
 if(gradient)return gradient
 if(!wallpaperThumbs.has(mode)){
  const c=document.createElement('canvas')
  landscape(mode,c,true)
  wallpaperThumbs.set(mode,'url('+c.toDataURL()+')')
 }
 return wallpaperThumbs.get(mode)
}
function selectPaper(mode,photo){
 return PaperMedia.choose('',mode,photo)
}
function homePage(){
 const tile=([id,name])=>'<button data-mode="'+id+'" aria-pressed="'+(!customPaper()&&state.mode===id)+'" title="'+esc(name)+'" aria-label="'+esc(name)+'"></button>'

 const paperRows=Object.entries(Core.wallpapers).map(([group,rows])=>
  '<div class="wallRow" role="group" aria-label="'+group+'"><span>'+group+'</span><div class="wallGrid">'+rows.map(tile).join('')+'</div></div>'
 ).join('')
 const shortcuts=!privateHost&&hasDesktop()
 const selector=shortcuts?'<div class="sectionTitle" id="homeChoiceTitle">新标签页打开</div>'+
  '<div id="layoutStyles" class="surface" role="group" aria-labelledby="homeChoiceTitle">'+
  styles().map(({layout,name,symbol})=>'<button data-style="'+esc(layout)+'" aria-pressed="'+(layout===homeStyleId())+'">'+icon(symbol)+esc(name)+'</button>').join('')+'</div>':''
 const start=shortcuts&&Core.canView(state,'tiles')?tileStartOptions():''
 const material=materialRow(start?'<button type="button" id="tileMaterialLink" data-setting-link>磁贴外观</button>':'')
 content.innerHTML=selector+
  '<div class="surface appearanceSummary">'+material+TablayAccent.row()+'</div>'+
  '<div class="sectionTitle">语言</div><div class="surface">'+languageRow()+'</div>'+
  PaperMedia.settingsHTML(paperRows)+
 '<div class="sectionTitle">显示与操作</div><div class="surface">'+
 (Core.via||privateHost?'':choiceRow('pinSettings','设置按钮',{[matchMedia('(pointer:coarse)').matches?'隐藏':'悬停显示']:false,始终显示:true}))+UIMotion.preference()+start+
 (shortcuts?'<div id="desktopShortcut" class="prefRow" role="group" aria-label="桌面切换快捷键"></div>':'')+'</div>'
 if(start){
  bindTileStartModes()
  $('#tileMaterialLink').onclick=()=>locateSetting('tiles','#tileGlass')
 }
 if(shortcuts)DesktopShortcut.settings($('#desktopShortcut'))
 for(const button of content.querySelectorAll('#layoutStyles button'))button.onclick=async()=>{
  const layout=button.dataset.style
  if(layout===currentStyleId()&&layout===homeStyleId()){
   if(requestedFull!==undefined){++viewRequest;requestedFull=undefined}
   return
  }
  const glide=UIMotion.capture($('#layoutStyles'))
  if(!await view(layout!=='minimal',layout,{asHome:true})||section!=='home'||!studio.open)return
  if(!button.isConnected||document.activeElement!==button)return syncStudioView()
  renderStudio()
  glide?.($('#layoutStyles'))
  content.querySelector('#layoutStyles [aria-pressed=true]')?.focus({preventScroll:true})
 }
 for(const b of content.querySelectorAll('[data-mode]')){
  const mode=b.dataset.mode
  b.style.backgroundImage=wallpaperThumb(mode)
  b.onclick=()=>{
   const scroll=content.scrollTop
   selectPaper(mode);renderStudio()
   content.scrollTop=scroll
   content.querySelector('[data-mode="'+mode+'"]')?.focus({preventScroll:true})
  }
 }
 TablayAccent.bind(content)
 PaperMedia.bind()
 for(const m of modules)if(enabled(m.id))m.homeTools?.(content)
}
function dataPage(){
 const legacyGroups=workspace&&!Core.via
 const books=installed('bookmarks'),omni=installed('omni')
 const details='JSON 保存设置'+(workspace?'、网址和桌面布局':'')+(books?'及书签副本':'')+'。'+
  (installed('tiles')?'空间足够时也会保存磁贴素材。':'')+'壁纸只保留匹配信息，原文件需另存。'
 const library=!books?'':enabled('bookmarks')?'独立书签库请在「本机书签库」中逐份导出 HTML。':
  '如需备份独立书签库，请先启用书签管理，再逐份导出 HTML。'
 content.innerHTML=(typeof WebDavHost!=='undefined'?WebDavHost.panel():'')+
  '<div class="sectionTitle">本机备份与恢复</div><div class="surface backupActions">'+
  '<button id="export">'+icon('downfile')+'导出配置（JSON）</button>'+
  '<button id="import">'+icon('upload')+(legacyGroups?'导入配置或搜索组':'导入配置')+'</button>'+
  (omni?'<button id="omniBackup">'+icon('omniLens')+'单独备份搜索配置（OmniSearch）'+icon('right')+'</button>':'')+
  (books?'<button id="backupBooks">'+icon('book')+(enabled('bookmarks')?'前往本机书签库':'前往插件管理，查看书签管理')+icon('right')+'</button>':'')+
  '</div><input type="file" id="backup" accept=".json" hidden>'+
  '<p class="backupWarning">'+details+'<br>'+library+(Core.via?'':'导入时按需申请权限。')+'请妥善保管备份。</p>'+
  (hasDesktop()?'<div class="sectionTitle">添加网址</div><div class="surface">'+
    flagRow('allowRepeats','桌面与导航允许重复网址','关闭后，同一页或文件夹内不能重复添加相同网址。已有内容会保留。')+'</div>':'')
 if(typeof WebDavHost!=='undefined')WebDavHost.redraw()
 if($('#omniBackup'))$('#omniBackup').onclick=()=>openOmni('data')
 if($('#backupBooks'))$('#backupBooks').onclick=()=>{
  if(!enabled('bookmarks'))return locateSetting('plugins','',moduleFor('bookmarks'))
  if(Core.via)return BookmarkFiles.show()
  return locateSetting('bookmarks','#bookFiles')
 }
 ConfigBackup.bind({
  read:readDesktop,partition:ConfigIndex.partition,prepare:withPreparedConfig,
  ...createConfigTransfer({Core,workspace,current:()=>state,modules,ensureCatalog,builtin,targetIndex:TARGET_INDEX}),
  changed(){if(opened)closeFolder();updateTargets()}
 })
}

function searchPosition(){
 if(currentStyleId()==='tiles')return row('搜索磁贴','直接拖动搜索磁贴来移动它，右键可调整大小和样式。','')
 const placements=feature('full')&&DesktopWidgets.active()?DesktopWidgets.localSearches():null
 if(placements?!placements.length:!Widgets.visible('search'))return row('当前页没有搜索框','添加后可在这里调整位置和大小。',
  '<button class="soft" id="addSearch">添加搜索框</button>')
 const move=row('移动搜索框','进入编辑模式，拖动后松手即保存。',
  '<button class="soft" id="editSearch">'+icon('edit')+'移动位置</button>')
 if(placements?.length>1)return move+row('调整宽高','当前页有多个搜索框。右键单击要调整的搜索框，选择大小。','')
 return move+row('搜索框大小','先预览宽高，保存后应用到当前搜索框。','<button class="soft" id="sizeSearch">调整宽高</button>')
}
function searchPage(){
 content.innerHTML='<div id="engineSettings"></div>'+Suggestions.preferences()+'<div class="sectionTitle">搜索框</div>'+
  '<div class="surface" id="searchPosition" tabindex="-1">'+searchPosition()+'</div>'
 const move=$('#editSearch'),size=$('#sizeSearch'),add=$('#addSearch')
 if(move)move.onclick=()=>{
  closeStudio()
  if(!studio.open)organize(true)
 }
 if(add)add.onclick=()=>{
  Widgets.change('search',true)
  if(section==='search'&&studio.open){
   renderStudio()
   ;($('#editSearch')||$('#searchPosition')).focus()
  }
 }
 if(size)size.onclick=()=>{
  const entry=Widgets.available().find(item=>item.id==='search')
  const placements=feature('full')&&DesktopWidgets.active()?DesktopWidgets.localSearches():null
  if(!entry||placements&&placements.length!==1)return renderStudio()
  WidgetEditor.inspect(entry,placements?.[0],{fromSettings:true})
 }
 Suggestions.bindPreferences()
 Engines.settings($('#engineSettings'))
}
// A plugin synchronizes once per state transition, including restores from other tabs.
const runningModules=new Map()
function syncModules(){
 if(workspace&&runningModules.get('desktop')!==state.full){
  syncDesktop(state.full)
  runningModules.set('desktop',state.full)
 }
 for(const m of modules){
  if(!m.sync)continue
  const present=installed(m.id),on=m.id==='clock'?Widgets.visible('clock'):enabled(m.id)
  const next=!present?'removed':on?'running':'stopped'
  if(runningModules.get(m.id)===next)continue
  m.sync(on,present)
  runningModules.set(m.id,next)
 }
}
