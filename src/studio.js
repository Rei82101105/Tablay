// Installed modules are defined here. Imported settings only supply validated values.
Object.assign(icons,{
 searchBar:'M7 6h10a6 6 0 0 1 0 12H7A6 6 0 0 1 7 6Zm0 4v4m4-2h5',
 omniLens:'M15 9a6 6 0 1 1-12 0 6 6 0 1 1 12 0Zm-1 5 7 7M18 3v6m-3-3h6',
 minimal:'M4 12h16',right:'m9 6 6 6-6 6',left:'m15 6-6 6 6 6',
 layout:'M4 4h16v16H4zM4 10h16M10 10v10',
 music:'M9 17V5l12-2v12M9 17a3 3 0 1 1-3-3h3M21 15a3 3 0 1 1-3-3h3',
 cloud:'M8 18H6a4 4 0 1 1 0-8 6 6 0 0 1 12 0 4 4 0 1 1 0 8h-2M12 21V11m-3 3 3-3 3 3',
 plugin:'M4 4h6a3 3 0 1 1 6 0h4v6a3 3 0 1 0 0 6v4h-6a3 3 0 1 0-6 0H4v-6a3 3 0 1 1 0-6Z',
 time:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
 restore:'M4 10a8 8 0 1 1 1 8M4 4v6h6M12 8v4l3 2',
 archive:'M4 7v13h16V7M3 3h18v4H3zM9 12h6',
 keyboard:'M2 5h20v14H2zM6 9h1m3 0h1m3 0h1m3 0h.1M6 12h1m3 0h1m3 0h1m3 0h.1M8 15h8',
 library:'M4 4v16M9 4v16M14 5l5 14',
 sliders:'M4 7h5m4 0h7M4 17h10m4 0h2M13 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M18 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
 downfile:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
 upload:'M12 16V3m-5 5 5-5 5 5M4 16v4h16v-4',
 context:'M4 4h16v16H4zM8 8h8M8 12h8M8 16h4',
 sidebar:'M3 4h18v16H3zM9 4v16',moreRight:'M7 17 17 7M7 7h10v10'
})
const studio=$('#studio'), content=$('#studioContent')
let section='home',statusTimer,omniData=null
const navPages=privateHost?[['home','主页外观','paint'],['full','手机桌面','grid'],['clock','时钟与日期','time']]:[
 ['home','主页外观','paint'],['search','基础搜索','searchBar'],['menu','右键菜单','context'],
 ['data','数据与备份','archive'],...(Core.lite?[]:[['plugins','插件管理','plugin']])
]
const modules=Core.lite?[]:Core.plugins.filter(m=>!privateHost||['full','clock'].includes(m.id)).map(m=>({...m,...moduleHandlers[m.id]}))
const enabled=id=>Object.hasOwn(Core.pluginKeys,id)?Core.active(state,id):state[id]
const moduleFor=id=>modules.find(m=>m.id===id)
const badge=m=>'<span class="moduleIcon '+m.tint+'">'+icon(m.symbol)+'</span>'
function statusText(text,error=false){
 if(!studio.open){if(error)msg(text);return}
 const label=$('#savedLabel')
 label.textContent=text;label.classList.toggle('error',error)
 clearTimeout(statusTimer)
 if(!error)statusTimer=setTimeout(()=>label.textContent='',2200)
}
let sectionMotion
function settings(page='home',target,keyword=q.value){
 if(privateHost&&!navPages.some(([id])=>id===page))page='home'
 if(moduleFor(page)&&!installed(page)){
  studio.dataset.filter=moduleFor(page).name
  studio.dataset.tab='未安装'
  page='plugins'
  if(studio.open&&section===page)return renderStudio()
 }
 if(studio.open&&section===page){
  if(page==='omni'&&target)return omniPage($('#moduleBody'),target,keyword)
  return
 }
 if(section==='omni'&&!TablayOmni.unmount())return
 hidePanel()
 if(opened)closeFolder()
 const switching=studio.open&&page!==section
 section=page
 if(!studio.open){searchOrigin=null;findSetting.value='';studio.showModal();$('#studioClose').focus({preventScroll:true})}
 const result=renderStudio(target,keyword)
 if(switching&&state.motion&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
  sectionMotion?.cancel()
  sectionMotion=content.animate([{opacity:.55},{opacity:1}],{duration:120,easing:'ease-out'})
 }
 return result
}
if(moduleFor('omni'))TablayOmni.connect((target,keyword)=>settings('omni',target,keyword))
const settingsKeywords={
 home:'背景 壁纸 纯色 雾蓝 渐变 纯白 纯黑 无壁纸 浅色 深色 明亮 预设 图片 遮罩 动画 动效 过渡'+(hasDesktop()?' 极简 切换':'')+(Core.via?'':' 左下角 设置按钮 常驻'),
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
findSetting.parentElement.title='搜索设置'
$('#studioTitle').title=$('.studioVersion').textContent.trim()
function placeSettingSearch(){
 const filter=findSetting.parentElement
 if(compactStudio.matches)$('#studioNav').before(filter)
 else $('#studioPower').before(filter)
}
placeSettingSearch()
compactStudio.addEventListener('change',placeSettingSearch)
findSetting.parentElement.insertAdjacentHTML('afterbegin',icon('lens'))
// Keep stable control selectors separate from plugin availability. A disabled
// plugin is represented by its management card, never by a stale settings link.
const controlPaths={
 home:[['桌面风格','#layoutStyles','切换 主页 手机桌面 网页导航 极简'],['壁纸','.wallGrid [aria-pressed=true]','浅色 深色 明亮 纯色 渐变 无壁纸 '+[...Core.palettes.values()].map(p=>p.name).join(' ')],['壁纸遮罩','#shadeLevel'],[privateHost?'本地图片':'图片与视频','#wallPick',privateHost?'':'本地 导入 mp4 webm'],['动态壁纸','[data-scene]','渐变 潮汐 晚霞 极光'],['高斯模糊','#wallBlur'],['设置按钮','[name=pinSettings]:checked','常驻 左下角 自动隐藏 始终显示'],['界面动效','[data-toggle=motion]','动画 过渡']],
 directory:[['导航布局','[name=directoryStyle]:checked',Object.keys(Core.directoryStyles).join(' ')],['导航宽度','#navWidth'],['恢复隐藏项','#unhide']],
 search:[['管理备选引擎','#engineSettings button, #engineSettings input','添加 自定义 回车 搜索引擎'],['联想词来源','#suggestSource','搜索建议 关联词'],['面板高度','#suggestRows']],
 data:[['导出配置','#export','备份'],['导入配置','#import','恢复 迁移']],
 full:[['图标间距','#iconSpacing','紧凑 适中 宽松'],['网格列数','#gridColumns','行列'],['网格行数','#gridRows'],['图标排列','[name=snapGrid]:checked','对齐网格 网格排列 自由摆放 自由拖动 容量'],['图标区域宽度','[name=limitWidth]:checked','限制图标区域宽度 留白 居中 自适应 宽屏'],['翻页方向','[name=horizontal]:checked','左右翻页 上下翻页 横向 纵向 滑动'],['分页圆点位置','[name=dotsLeft]:checked','分页圆点靠左 左侧 右侧 底部'],['图标风格','[name=iconStyle]:checked','柔和 磁贴 玻璃 原生'],['图标名称','[data-toggle=showLabels]'],['图标大小','[name=large]:checked','放大桌面图标 标准'],['恢复隐藏项','#unhide'],],
 bookmarks:[...(Platform.extension?[['允许重复书签','[data-toggle=bookmarkRepeats]']]:[]),['自动补全网站图标','[data-toggle=onlineIcons]'],['低清图标增强','[data-toggle=enhanceIcons]'],['导入书签 HTML','#htmlCopy'],['导入收藏夹栏','.barCopy']],
 clock:[['时间字体','#timeFont'],['日期字体','#dateFont'],['时间制式','[name=use24]:checked','24 小时制 12 小时制 24小时制 12小时制 时间格式'],['显示秒数','[data-toggle=seconds]'],['显示日期','[data-toggle=date]']],
 music:[['播放音量','.bgm-level input'],['本地歌单','[data-bgm=add]','音频'],['播放模式','[data-bgm=mode]'],['播放器样式','[data-bgm=compact][aria-pressed=true]','唱片图标 播放控件']]
}
if(!Core.lite)controlPaths[privateHost?'full':'data'].push(['允许重复网址','[data-toggle=allowRepeats]','桌面 导航 收藏'])
if(!Core.lite&&!privateHost)controlPaths.full.push(['隐私空间','#openPrivateSpace','解锁 密码 暗号'])
if(Core.via||privateHost)controlPaths.home=controlPaths.home.filter(([,selector])=>!selector.includes('pinSettings'))
if(Core.via){
 controlPaths.search=controlPaths.search.filter(([,selector])=>selector!=='#suggestSource')
 controlPaths.bookmarks=[['打开 Via 书签','#viaOpenBookmarks'],['导入书签 HTML','#viaImport','合并 收藏夹 同步'],['导出书签 HTML','#viaExport','收藏夹 同步']]
}
let searchOrigin
async function locateSetting(page,selector,manage){
 if(manage){
  studio.dataset.tab='全部'
  studio.dataset.filter=manage.name
  if(section==='plugins')renderStudio()
  selector='[data-module="'+manage.id+'"] '+(installed(manage.id)?'input':'[data-install]')
 }
 await settings(page,selector?moduleFor(page)?.target:undefined)
 if(section!==page||!selector)return
 let control=content.querySelector(selector)
 if(!control&&page==='home'&&selector.startsWith('.wallGrid'))control=$('#wallPick')
 if(!control&&page==='full'){
  if(selector.includes('dotsLeft'))control=content.querySelector('[name=horizontal]:checked')
  if(/^#(gridColumns|gridRows|iconSpacing)$/.test(selector))control=content.querySelector('[name=snapGrid]:checked')
 }
 if(!control)return
 control.scrollIntoView({block:'center',inline:'nearest'})
 control.focus({preventScroll:true})
 control.classList.add('settingMatch')
 setTimeout(()=>control.classList.remove('settingMatch'),1500)
}
function settingPaths(id){return moduleFor(id)?.paths||controlPaths[id]||[]}
function searchResults(nav,word){
 const pages=privateHost?navPages:[...navPages,...modules.map(m=>[m.id,m.name,m.symbol])]
 for(const [id,label,symbol] of pages){
  const matches=settingPaths(id).filter(([title,,terms=''])=>(title+' '+terms).toLowerCase().includes(word))
  if(!matches.length){
   if(!(label+' '+settingsKeywords[id]).toLowerCase().includes(word))continue
   matches.push([''])
  }
  const manage=moduleFor(id)&&!enabled(id)?moduleFor(id):null
  for(const [title,selector] of matches){
   if((selector==='#layoutStyles'||selector==='[data-toggle=allowRepeats]')&&!hasDesktop())continue
   if(selector==='[data-toggle=showLabels]'&&state.iconStyle==='glass')continue
   if(selector==='#unhide'&&!hiddenLayout(moduleFor(id).layout).some(page=>hasHiddenItem(page,moduleFor(id).layout)))continue
   if(selector==='[name=desktopSearch]:checked'&&!hasDesktop())continue
   const page=manage?'plugins':id
   const result=document.createElement('button')
   result.dataset.section=page
   result.textContent=manage?'插件管理 › '+label:label+(title?' › '+title:'')
   result.title=result.textContent
   result.insertAdjacentHTML('afterbegin',icon(manage?'plugin':symbol))
   result.onclick=()=>{
    // A collapsed result list would otherwise leave a rail of identical icons.
    if(compactStudio.matches){
     findSetting.blur()
     findSetting.value=''
     searchOrigin=null
     studioNav()
    }
    locateSetting(page,selector,manage)
   }
   nav.append(result)
   if(manage)break
  }
 }
 $('#noSetting').hidden=!!nav.childElementCount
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
findSetting.onkeydown=e=>{
 if(e.isComposing)return
 if(e.key==='Escape'&&findSetting.value){
  e.preventDefault();findSetting.value='';findSetting.oninput()
 }
 if(e.key==='Enter'){
  e.preventDefault();$('#studioNav button')?.click()
 }
}
function sectionLink(id,label,symbol){
 const b=document.createElement('button')
 b.dataset.section=id
 b.title=label
 b.innerHTML=icon(id==='omni'?'omniLens':symbol)+'<span>'+esc(label)+'</span>'
 b.setAttribute('aria-label',label)
 b.onclick=()=>{
  findSetting.blur()
  settings(id)
 }
 return b
}
function highlightSection(nav,id){
 for(const button of nav.querySelectorAll('button')){
  const current=button.dataset.section===id?'page':'false'
  if(button.getAttribute('aria-current')!==current)button.setAttribute('aria-current',current)
 }
 nav.querySelector('[aria-current=page]')?.scrollIntoView({block:'nearest',inline:'nearest'})
}
function studioNav(){
 const s=$('#studioNav'),word=findSetting.value.trim().toLowerCase()
 s.classList.toggle('results',!!word)
 if(word){
  s.replaceChildren()
  delete s.dataset.modules
  return searchResults(s,word)
 }
 $('#noSetting').hidden=true
 const active=privateHost?[]:modules.filter(m=>enabled(m.id))
 const keys=active.map(m=>m.id).join(' ')
 if(s.dataset.modules!==keys){
  s.dataset.modules=keys
  s.replaceChildren(...navPages.map(([id,name,symbol])=>sectionLink(id,name,symbol)))
  if(active.length){
   const group=document.createElement('div')
   group.id='pluginNav'
   group.setAttribute('role','group')
   group.setAttribute('aria-label','已启用插件')
   group.append(...active.map(m=>sectionLink(m.id,m.name,m.symbol)))
   s.append(document.createElement('hr'),group)
  }
 }
 highlightSection(s,!privateHost&&moduleFor(section)&&!enabled(section)?'plugins':section)
}
function renderStudio(target,keyword){
 studio.classList.remove('wallPeeking')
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
 content.className='view-'+section
 content.replaceChildren()
 if(m){
  content.innerHTML='<div id="moduleBody"></div>'
  const shown=m.settings($('#moduleBody'),target,keyword)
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
 power.innerHTML='<label title="'+esc(m.name)+'">'+toggle(m.id,m.name)+'</label>'
 power.querySelector('input').onchange=e=>changePower(m.id,e.target.checked)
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
 if(section==='omni'&&!TablayOmni.unmount())return
 Engines.discard()
 studio.close()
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
 content.replaceChildren()
 $('#savedLabel').textContent=''
 if(state.full)refreshActions()
})
studio.addEventListener('click',e=>{
 if(e.target!==studio)return
 const r=studio.getBoundingClientRect()
 if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeStudio()
})
function toggle(key,title,checked=enabled(key)){
 return '<input aria-label="'+title+'" type="checkbox" role="switch" data-key="'+key+'" data-toggle="'+key+'" '+(checked?'checked':'')+'>'
}
function row(title,desc,action){
 if(action.startsWith('<input ')&&action.includes('role="switch"')){
  return '<label class="prefRow"><span><b>'+title+'</b>'+(desc?'<small>'+desc+'</small>':'')+'</span>'+action+'</label>'
 }
 return '<div class="prefRow"><div><b>'+title+'</b>'+(desc?'<p>'+desc+'</p>':'')+'</div>'+action+'</div>'
}
function flagRow(key,title,desc=''){
 return row(title,desc,toggle(key,title,state[key]))
}
// Choice values are developer-defined, with existing booleans encoded as 0/1.
function choiceRow(key,title,choices,desc=''){
 const options=Object.entries(choices).map(([text,value])=>
  '<label><input type="radio" name="'+key+'" value="'+(typeof value==='boolean'?Number(value):esc(value))+'"'+(state[key]===value?' checked':'')+'><span>'+text+'</span></label>'
 ).join('')
 return row(title,desc,'<div class="prefChoices" role="radiogroup" aria-label="'+title+'">'+options+'</div>')
}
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
 if(key==='motion')return commitView(()=>document.body.classList.toggle('motion',state.motion))
 if(key==='pinSettings')return commitView(()=>$('#cornerSettings').classList.toggle('pinned',state.pinSettings))
 if(['allowRepeats','bookmarkRepeats','basicSuggestions','desktopSearch'].includes(key))return commitView(()=>{})
 return draw()
}
function bindSettings(){
 for(const b of content.querySelectorAll('.barCopy'))b.onclick=LiveBar.enter
 for(const b of content.querySelectorAll('.copyOnly'))b.onclick=importBookmarks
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
 for(const input of content.querySelectorAll('.prefChoices input')){
  input.onchange=()=>{
   const key=input.name,y=content.scrollTop
   state[key]=key==='iconStyle'||key==='directoryStyle'?input.value:input.value==='1'
   const saved=applyPreference(key)
   if(!saved||key==='horizontal'||key==='snapGrid'){
    renderStudio()
    content.scrollTop=y
    content.querySelector('.prefChoices [name="'+key+'"]:checked')?.focus({preventScroll:true})
   }else if(section==='full')refreshGridSummary()
  }
 }
 for(const b of content.querySelectorAll('[data-toggle]')){
  b.onchange=async()=>{
   const id=b.dataset.toggle
   const on=b.checked
   if(id==='onlineIcons'&&on){
    const allowed=await Platform.allowIcons()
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
    if(id==='basicSuggestions'&&on&&state.omni)state.hiddenTabs=state.hiddenTabs.filter(t=>t!=='words')
   }
   if(choosing&&!state.omni)toggleSelect()
   if(applyPreference(id)&&!plugin){
    // Preserve keyboard focus, in-progress edits and nested bookmark folders.
    if(id==='date'||id==='clock'){studioNav();updatePower()}
    if(id==='enhanceIcons'||id==='onlineIcons'){
     const copy=content.querySelector('.barWelcome .barCopy')
     if(copy)copy.lastChild.textContent=(state.linkedBar?'打开收藏夹栏':'双向同步')+' · 图标'+bookmarkIconModeLabel()
     refreshLibraryIcons()
    }
    return
   }
   const y=content.scrollTop
   renderStudio();content.scrollTop=y
   content.querySelector('[data-toggle="'+id+'"]'+(b.hasAttribute('data-only')?'[data-only]':''))?.focus({preventScroll:true})
  }
 }
 content.querySelectorAll('[data-plugin]').forEach(b=>b.onclick=()=>settings(b.dataset.plugin))
}
function changeInstallation(id,present){
 const m=moduleFor(id)
 if(!m||installed(id)===present)return
 const before=state
 state={...before,uninstalled:[...before.uninstalled]}
 Core.setInstalled(state,id,present)
 if(!save()){
  state=before
  return
 }
 // Cancel deferred work and old undo actions before publishing the new state.
 ++viewRequest;requestedFull=undefined
 $('#msg').hidden=true
 $('#msg').replaceChildren()
 draw()
 const y=content.scrollTop
 renderStudio()
 content.scrollTop=y
 const focus=content.querySelector('[data-module="'+id+'"]:not([hidden]) '+(present?'input':'[data-install]'))
 ;(focus||$('#segments [aria-pressed=true]')).focus({preventScroll:true})
 statusText(m.name+(present?' 已安装，可打开开关启用':' 已卸载，数据已保留'))
}
function bookmarkIconModeLabel(){
 return enabled('bookmarks')&&state.onlineIcons&&Platform.icons.allowed?'从网站补全':'仅本地'
}
function pluginRow(m){
 const {id,name}=m
 const present=installed(id)
 const label=present?'<button data-plugin="'+id+'" aria-label="'+name+' 设置">':'<div class="missingPlugin">'
 const deps=m.requires.map(key=>moduleFor(key).name)
 const hint=deps.length?'<small class="dependency">'+(present?'依赖 ':m.requires.some(k=>!installed(k))?'将同时安装 ':'依赖 ')+deps.join('、')+'</small>':''
 const info=label+badge(m)+'<span><b>'+name+'</b>'+hint+'</span>'+
  (present?icon('right')+'</button>':'</div>')
 const actions=present?
  (id==='bookmarks'&&enabled('directory')&&extensionMode?'<button class="barCopy">'+icon('downfile')+(state.linkedBar?'打开收藏夹栏':'同步收藏夹栏')+' · 图标'+bookmarkIconModeLabel()+'</button>':'')+
  toggle(id,name)+'<button class="removePlugin" data-uninstall="'+id+'" aria-label="'+name+'更多操作" title="更多操作">'+icon('more')+'</button>':
  '<button class="soft" data-install="'+id+'" aria-label="重新安装'+name+'">'+icon('plus')+'重新安装</button>'
 return '<article data-module="'+id+'">'+info+actions+'</article>'
}
function pluginsPage(){
 const tabs=['全部','已启用','已停用','未安装']
 content.innerHTML='<div class="filters"><div id="segments">'+tabs.map(s=>'<button>'+s+'</button>').join('')+'</div><label>'+icon('lens')+'<input id="findPlugin" placeholder="查找插件" type="search" aria-label="查找插件"></label></div>'+
 '<div class="pluginGrid">'+modules.map(pluginRow).join('')+'</div><p id="noModule" hidden></p>'
 const filter=$('#findPlugin')
 // Use the same setting names and aliases in both searches.
 const index=new Map(modules.map(m=>[m.id,[m.name,m.type,m.about,settingsKeywords[m.id],
  ...settingPaths(m.id).map(([title,,terms=''])=>title+' '+terms)].join(' ').toLowerCase()]))
 filter.value=studio.dataset.filter||''
 const buttons=Array.from($('#segments').children)
 function show(){
  let count=0
  const tab=studio.dataset.tab||'全部'
  buttons.forEach(b=>b.setAttribute('aria-pressed',b.textContent===tab))
  for(const card of content.querySelectorAll('article')){
   const m=moduleFor(card.dataset.module)
   const status=!installed(m.id)?'未安装':enabled(m.id)?'已启用':'已停用'
   card.hidden=!(tab==='全部'||tab===status)||
     !index.get(m.id).includes(filter.value.trim().toLowerCase())
   if(!card.hidden)count++
  }
  $('#noModule').hidden=!!count
  $('#noModule').textContent=filter.value?'没有匹配的插件':tab==='未安装'?'全部插件均已安装':'暂无'+tab+'的插件'
 }
 buttons.forEach(b=>b.onclick=()=>{studio.dataset.tab=b.textContent;show()})
 filter.oninput=()=>{studio.dataset.filter=filter.value;show()}
 for(const b of content.querySelectorAll('[data-install]'))b.onclick=()=>changeInstallation(b.dataset.install,true)
 for(const b of content.querySelectorAll('[data-uninstall]')){
  const id=b.dataset.uninstall
  const others=Core.affected(state,id).map(m=>m.name)
  const note=others.length?'同时卸载'+others.join('、')+'，保留个人数据。':moduleFor(id).removal
  const action=actionButton(b,'卸载插件',moduleFor(id).name+' · '+note,()=>changeInstallation(id,false))
  action.dataset.confirmRemove=id
  action.setAttribute('aria-label','卸载'+moduleFor(id).name)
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
async function wallpaperImage(file){
 const im=await createImageBitmap(file)
 const c=document.createElement('canvas')
 try{
  const scale=Math.min(1,1920/Math.max(im.width,im.height))
  c.width=Math.max(1,Math.round(im.width*scale))
  c.height=Math.max(1,Math.round(im.height*scale))
  c.getContext('2d').drawImage(im,0,0,c.width,c.height)
 }finally{im.close()}
 const data=c.toDataURL('image/jpeg',.8)
 if(!data.startsWith('data:image/jpeg;base64,'))throw Error()
 return data
}
function selectPaper(mode,photo){
 return PaperMedia.choose('',mode,photo)
}
function homePage(){
 const tile=([id,name])=>'<button data-mode="'+id+'" aria-pressed="'+(!customPaper()&&state.mode===id)+'" title="'+esc(name)+'" aria-label="'+esc(name)+'"></button>'

 const paperRows=Object.entries(Core.wallpapers).map(([group,rows])=>
  '<div class="wallRow" role="group" aria-label="'+group+'"><span>'+group+'</span><div class="wallGrid">'+rows.map(tile).join('')+'</div></div>'
 ).join('')
 const selector=!privateHost&&hasDesktop()?'<div id="layoutStyles" class="surface" role="group" aria-label="桌面风格">'+
  styles().map(({layout,name,symbol})=>'<button data-style="'+esc(layout)+'" aria-pressed="'+(layout===currentStyleId())+'">'+icon(symbol)+esc(name)+'</button>').join('')+'</div>':''
 content.innerHTML=selector+PaperMedia.settingsHTML(paperRows)+
 '<div class="sectionTitle">桌面显示</div><div class="surface">'+
 (Core.via||privateHost?'':choiceRow('pinSettings','设置按钮',{[matchMedia('(pointer:coarse)').matches?'隐藏':'悬停显示']:false,始终显示:true}))+flagRow('motion','界面动效')+'</div>'
 for(const button of content.querySelectorAll('#layoutStyles button'))button.onclick=async()=>{
  const layout=button.dataset.style
  if(layout===currentStyleId())return
  if(!await view(layout!=='minimal',layout)||section!=='home'||!studio.open)return
  renderStudio()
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
 PaperMedia.bind()
}
function dataPage(){
 const excluded=Core.lite?'本地壁纸文件':Core.via?'本地壁纸和 Via 书签原件':'本地壁纸、音乐、浏览器书签原件和权限'
 const legacyGroups=!Core.lite&&!Core.via
 content.innerHTML=(hasDesktop()?'<div class="surface">'+flagRow('allowRepeats','桌面与导航允许重复网址')+'</div>':'')+
  '<div class="surface backupActions">'+
  '<button id="export">'+icon('downfile')+'导出配置（JSON）</button>'+
  '<button id="import">'+icon('upload')+(legacyGroups?'导入配置或搜索组':'导入配置')+'</button>'+
  (!Core.lite&&installed('omni')?'<button id="omniBackup">'+icon('omniLens')+'OmniSearch 备份'+icon('right')+'</button>':'')+
  '</div><input type="file" id="backup" accept=".json" hidden>'+
  '<p class="backupWarning">配置不包含'+excluded+'。'+(installed('omni')?'OmniSearch 需单独备份。':'')+'</p>'
 if($('#omniBackup'))$('#omniBackup').onclick=()=>openOmni('data')
 $('#export').onclick=()=>{
  const {bg,...data}=state
  for(const adapter of Core.adapters)adapter.exportConfig?.(data)
  let text
  try{text=Core.backupText(data)}catch(err){statusText(err.message,true);return}
  const a=document.createElement('a')
  a.download='Tablay.json';a.href=URL.createObjectURL(new Blob([text],{type:'application/json'}))
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
 }
 $('#import').onclick=()=>$('#backup').click()
 $('#backup').onchange=async e=>{
  const file=e.target.files[0];if(!file)return
  e.target.value=''
  try{
   if(!Core.canImport(file.size))throw Error('配置文件超过 8 MB')
   if(!Core.lite)await ensureCatalog()
   const data=JSON.parse(await file.text()),old=structuredClone(state)
   const legacy=data.schemaVersion===undefined
   if(legacy&&Core.via)throw Error('请选择 Tablay 导出的配置文件')
   if(legacy&&file.size>3000000)throw Error('旧版迁移文件超过 3 MB')
   if(legacy&&Core.lite)throw Error('请在完整版中迁移旧版搜索组')
   const change=legacy?Core.migrate(data,state,builtin):{state:Core.validate(data,TARGET_INDEX)}
   const next=change.state
   // An older backup must not reactivate a plugin removed locally.
   next.uninstalled=[...new Set([...state.uninstalled,...next.uninstalled])]
   Core.enforcePlugins(next)
   // An imported backup cannot opt this profile into network requests.
   next.onlineIcons=next.onlineIcons&&state.onlineIcons
   next.linkedBar=state.linkedBar&&next.linkedBar
   if(state.bg)next.bg=state.bg
   for(const adapter of Core.adapters)adapter.importConfig?.(next)
   const summary=legacy?'合并 '+change.added+' 个文件夹，跳过 '+change.skipped.length+' 项。仅迁移自定义入口和搜索组，原侧栏设置不变。'+change.skipped.join('、'):'用备份中的 '+next.pages.length+' 页网站和设置替换当前配置。'
   pop('导入预览','<p>'+esc(summary)+'</p><small>'+(Core.via?'不会修改 Via 书签。':'保留本机已卸载状态，不会自动开启图标联网或申请书签权限。')+'导入后可以撤销。</small><button id="apply" class="btn primary wide">确认导入</button>')
   $('#apply').onclick=()=>{
    state=next
    if(!save()){state=old;return}
    closeAfterApply()
    if(opened)closeFolder()
    updateTargets()
    finish('已导入',()=>{state=old;updateTargets()})
   }
  }catch(err){pop('无法导入','<p>'+esc(err.message)+'</p><small>原配置未改变。</small>')}
 }
}

function searchPage(){
 content.innerHTML='<div id="engineSettings"></div>'+Suggestions.preferences()+'<div class="sectionTitle">搜索框</div><div class="surface">'+
 row('位置与大小','','<button class="soft" id="editSearch" aria-label="进入编辑模式" title="进入编辑模式">'+icon('edit')+'</button>')+
 '</div>'
 $('#editSearch').onclick=()=>{
  closeStudio()
  if(!studio.open)organize(true)
 }
 Suggestions.bindPreferences()
 Engines.settings($('#engineSettings'))
}
// A plugin synchronizes once per state transition, including restores from other tabs.
const runningModules=new Map()
function syncModules(){
 if(!Core.lite&&runningModules.get('desktop')!==state.full){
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
