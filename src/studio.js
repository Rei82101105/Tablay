// Installed modules are defined here. Imported settings only supply validated values.
Object.assign(icons,{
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
const navPages=[
 ['home','主页外观','paint'],['search','基础搜索','lens'],['menu','右键菜单','context'],
 ...(Core.lite?[]:[['plugins','插件管理','plugin']]),['data','数据与备份','archive']
]
const modules=Core.lite?[]:Core.plugins.map(m=>({...m,...moduleHandlers[m.id]}))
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
if(!Core.lite)TablayOmni.connect((target,keyword)=>settings('omni',target,keyword))
const settingsKeywords={
 home:'背景 壁纸 纯色 雾蓝 渐变 纯白 纯黑 无壁纸 浅色 深色 明亮 预设 图片 左下角 设置按钮 常驻 遮罩 极简 日常 效率 切换 动画 动效 过渡',
 search:'默认搜索 搜索引擎 回车 添加 备选 自定义 导入 百度 必应 bing google 联想词 关联词 搜索建议 面板 标签 顺序 搜索组 桌面图标 站内搜索 文件夹 高度 其他网站 侧栏',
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
 if(compactStudio.matches&&document.activeElement===findSetting)e.preventDefault()
}
const navLabels={home:'外观',search:'搜索',menu:'菜单',plugins:'插件',data:'备份',
 omni:'Omni',full:'桌面',directory:'导航',clock:'时钟',music:'音乐',bookmarks:'书签'}
findSetting.parentElement.insertAdjacentHTML('afterbegin',icon('lens'))
// Keep stable control selectors separate from plugin availability. A disabled
// plugin is represented by its management card, never by a stale settings link.
const controlPaths={
 home:[['桌面风格','#layoutStyles','切换 主页 手机桌面 网页导航 极简'],['壁纸','.wallGrid [aria-pressed=true]','浅色 深色 明亮 纯色 渐变 无壁纸 '+[...Core.palettes.values()].map(p=>p.name).join(' ')],['壁纸遮罩','#shadeLevel'],['本地图片','#photoPick'],['设置按钮','[name=pinSettings]:checked','常驻 左下角 自动隐藏 始终显示'],['界面动效','[data-toggle=motion]','动画 过渡']],
 directory:[['导航宽度','#navWidth'],['恢复隐藏项','#unhide']],
 search:[['管理备选引擎','#engineSettings button, #engineSettings input','添加 自定义 回车 搜索引擎'],['联想词来源','#suggestSource','搜索建议 关联词'],['面板高度','#suggestRows'],['标签顺序','#suggestTabs input'],['网页侧栏','#omniSidebar'],['输入关键词后点击图标','[name=desktopSearch]:checked','用桌面图标搜索 站内搜索 打开网站']],
 data:[['导出配置','#export','备份'],['导入配置','#import','恢复 迁移']],
 full:[['允许重复收藏','[data-toggle=allowRepeats]'],['图标间距','#iconSpacing','紧凑 适中 宽松'],['网格列数','#gridColumns','行列'],['网格行数','#gridRows'],['图标排列','[name=snapGrid]:checked','对齐网格 网格排列 自由摆放 自由拖动 容量'],['图标区域宽度','[name=limitWidth]:checked','限制图标区域宽度 留白 居中 自适应 宽屏'],['时钟显示范围','[name=clockEverywhere]:checked','时钟在所有桌面显示 仅主屏 时间 日期 小组件'],['搜索框显示范围','[name=searchEverywhere]:checked','搜索框在所有桌面显示 仅主屏 小组件'],['翻页方向','[name=horizontal]:checked','左右翻页 上下翻页 横向 纵向 滑动'],['分页圆点位置','[name=dotsLeft]:checked','分页圆点靠左 左侧 右侧 底部'],['图标大小','[name=large]:checked','放大桌面图标 标准'],['恢复隐藏项','#unhide'],],
 bookmarks:[['允许重复收藏','[data-toggle=allowRepeats]'],['自动补全网站图标','[data-toggle=onlineIcons]'],['低清图标增强','[data-toggle=enhanceIcons]'],['导入书签 HTML','#htmlCopy'],['导入收藏夹栏','.barCopy']],
 clock:[['时间字体','#timeFont'],['日期字体','#dateFont'],['时间制式','[name=use24]:checked','24 小时制 12 小时制 24小时制 12小时制 时间格式'],['显示秒数','[data-toggle=seconds]'],['显示日期','[data-toggle=date]']],
 music:[['播放音量','.bgm-level input'],['本地歌单','[data-bgm=add]','音频'],['播放模式','[data-bgm=mode]'],['播放器样式','[data-bgm=compact][aria-pressed=true]','唱片图标 播放控件']]
}
let searchOrigin
async function locateSetting(page,selector,manage){
 if(manage){
  studio.dataset.tab='全部'
  studio.dataset.filter=manage.name
  if(section==='plugins')renderStudio()
  selector='[data-module="'+manage.id+'"] '+(installed(manage.id)?'input':'[data-install]')
 }
 await settings(page)
 if(section!==page||!selector)return
 let control=content.querySelector(selector)
 if(!control&&page==='home'&&selector.startsWith('.wallGrid'))control=$('#photoPick')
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
function searchResults(nav,word){
 const pages=[...navPages,...modules.map(m=>[m.id,m.name,m.symbol])]
 for(const [id,label,symbol] of pages){
  const matches=(controlPaths[id]||[]).filter(([title,,terms=''])=>(title+' '+terms).toLowerCase().includes(word))
  if(!matches.length){
   if(!(label+' '+settingsKeywords[id]).toLowerCase().includes(word))continue
   matches.push([''])
  }
  const manage=moduleFor(id)&&!enabled(id)?moduleFor(id):null
  for(const [title,selector] of matches){
   if(selector==='#layoutStyles'&&!hasDesktop())continue
   if(!state.omni&&['#suggestTabs input','#omniSidebar','[name=desktopSearch]:checked'].includes(selector))continue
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
function studioNav(){
 const s=$('#studioNav')
 const word=findSetting.value.trim().toLowerCase()
 s.classList.toggle('results',!!word)
 if(word){
  s.replaceChildren()
  return searchResults(s,word)
 }
 $('#noSetting').hidden=true
 const active=modules.filter(m=>enabled(m.id))
 const keys=active.map(m=>m.id).join(' ')
 if(s.dataset.modules!==keys||!s.querySelector('[aria-current]')){
  s.dataset.modules=keys
  const link=(id,label,symbol)=>'<button data-section="'+id+'">'+icon(symbol)+label+'</button>'
  s.innerHTML=navPages.map(args=>link(...args)).join('')+
   (active.length?'<strong>已启用插件</strong>'+active.map(m=>link(m.id,m.name,m.symbol)).join(''):'')
  for(const b of s.querySelectorAll('button')){
   b.title=b.textContent
   b.dataset.short=navLabels[b.dataset.section]||Array.from(b.title).slice(0,3).join('')
   b.setAttribute('aria-label',b.title)
   b.onclick=()=>{
    if(compactStudio.matches)findSetting.blur()
    settings(b.dataset.section)
   }
  }
 }
 for(const b of s.querySelectorAll('button')){
  const value=b.dataset.section===section?'page':'false'
  if(b.getAttribute('aria-current')!==value)b.setAttribute('aria-current',value)
 }
 s.querySelector('[aria-current=page]')?.scrollIntoView({block:'nearest',inline:'nearest'})
}
function renderStudio(target,keyword){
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
 power.hidden=!m
 if(!m){power.replaceChildren();return}
 power.innerHTML='<label>'+(enabled(m.id)?'已启用':'已停用')+toggle(m.id,m.name)+'</label>'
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
// Store the existing boolean preferences, but present both alternatives explicitly.
function choiceRow(key,title,choices,desc='',selected=state[key]){
 const options=Object.entries(choices).map(([text,value])=>
  '<label><input type="radio" name="'+key+'" value="'+Number(value)+'"'+(selected===value?' checked':'')+'><span>'+text+'</span></label>'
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
 const hints={gridMode:'手机桌面',tidyDesktop:'手机桌面',multi:'OmniSearch',connectToolbar:'网页导航',bookmarks:enabled('bookmarks')?'':'需启用插件'}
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
   label.innerHTML='<span>'+name+'</span>'+(hints[id]?'<small>'+hints[id]+'</small>':'')+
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
 if(key==='motion')return commitView(()=>document.body.classList.toggle('motion',state.motion))
 if(key==='pinSettings')return commitView(()=>$('#cornerSettings').classList.toggle('pinned',state.pinSettings))
 if(['allowRepeats','basicSuggestions','desktopSearch'].includes(key))return commitView(()=>{})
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
   const scope=key.endsWith('Everywhere')
   if(scope)Widgets.resetPage(key.slice(0,-10))
   state[key]=input.value==='1'
   const saved=applyPreference(key)
   if(!saved||scope||key==='horizontal'||key==='snapGrid'){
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
   }else state[id]=on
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
 const info=label+badge(m)+'<span><b>'+name+'</b><small>'+m.about+'</small>'+hint+'</span>'+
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
 '<div class="pluginGrid">'+modules.map(pluginRow).join('')+'</div><p id="noModule" hidden></p>'+
 '<p class="pluginNote">停用后仍可调整设置。卸载后隐藏相关入口，保留本机数据，可随时重新安装。</p>'
 const filter=$('#findPlugin')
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
     !(m.name+m.type+m.about+settingsKeywords[m.id]).toLowerCase().includes(filter.value.trim().toLowerCase())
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
 if(!wallpaperThumbs.has(mode)){
  const c=document.createElement('canvas')
  landscape(mode,c,true)
  wallpaperThumbs.set(mode,c.toDataURL())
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
function homePage(){
 const tile=([id,name])=>'<button data-mode="'+id+'" aria-pressed="'+(!state.bg&&state.mode===id)+'" title="'+esc(name)+'" aria-label="'+esc(name)+'"></button>'
 const shade=state[shadeKey()]??0
 const flat=!state.bg&&Core.palettes.get(state.mode).group==='无壁纸'
 const paperRows=Object.entries(Core.wallpapers).map(([group,rows])=>
  '<div class="wallRow" role="group" aria-label="'+group+'"><span>'+group+'</span><div class="wallGrid">'+rows.map(tile).join('')+'</div></div>'
 ).join('')
 const selector=hasDesktop()?'<div id="layoutStyles" class="surface" role="group" aria-label="桌面风格">'+
  styles().map(({layout,name,symbol})=>'<button data-style="'+esc(layout)+'" aria-pressed="'+(layout===currentStyleId())+'">'+icon(symbol)+esc(name)+'</button>').join('')+'</div>':''
 content.innerHTML=selector+'<div class="sectionTitle wallTitle">壁纸<button id="photoPick" class="soft" aria-pressed="'+!!state.bg+'">'+icon('plus')+'本地图片</button></div>'+
 '<div class="surface wallPapers">'+paperRows+'<input id="wall" type="file" accept="image/png,image/jpeg,image/webp" hidden>'+
 (flat?'':row('壁纸遮罩','', '<input id="shadeLevel" type="range" aria-label="壁纸遮罩" min="0" max="70" value="'+shade+'"><output id="shadeValue">'+shade+'%</output>'))+'</div>'+
 '<div class="sectionTitle">桌面显示</div><div class="surface">'+
 (installed('clock')?flagRow('clock','显示时间').replace('data-toggle','data-only data-toggle')+flagRow('date','显示日期'):'')+choiceRow('pinSettings','设置按钮',{[matchMedia('(pointer:coarse)').matches?'隐藏':'悬停显示']:false,始终显示:true})+flagRow('motion','界面动效')+'</div>'
 for(const button of content.querySelectorAll('#layoutStyles button'))button.onclick=async()=>{
  const layout=button.dataset.style
  if(layout===currentStyleId())return
  if(!await view(layout!=='minimal',layout)||section!=='home'||!studio.open)return
  renderStudio()
  content.querySelector('#layoutStyles [aria-pressed=true]')?.focus({preventScroll:true})
 }
 for(const b of content.querySelectorAll('[data-mode]')){
  const mode=b.dataset.mode
  b.style.backgroundImage='url('+wallpaperThumb(mode)+')'
  b.onclick=()=>{
   const scroll=content.scrollTop
   state.mode=mode;delete state.bg;draw();renderStudio()
   content.scrollTop=scroll
   content.querySelector('[data-mode="'+mode+'"]')?.focus({preventScroll:true})
  }
 }
 if(state.bg)$('#photoPick').style.setProperty('--local-photo','url('+state.bg+')')
 if(!flat)$('#shadeLevel').oninput=e=>{
  state[shadeKey()]=Number(e.target.value)
  $('#shadeValue').textContent=e.target.value+'%'
  applyWallpaperTone()
 }
 if(!flat)$('#shadeLevel').onchange=()=>{
  if(!draw())renderStudio()
 }
 $('#photoPick').onclick=()=>$('#wall').click()
 $('#wall').onchange=async e=>{
  const file=e.target.files[0];if(!file)return
  try{
   const owner=state,photo=await wallpaperImage(file)
   if(owner!==state||!e.target.isConnected)return
   state.bg=photo;draw();renderStudio()
  }catch{statusText('图片读取失败',true)}
 }
}
function dataPage(){
 content.innerHTML='<div class="sectionTitle">Tablay 配置</div><div class="surface">'+
  row('导出 JSON',Core.lite?'保存外观、布局和搜索设置。':'保存布局、网址、文件夹、基础搜索和插件状态。OmniSearch 请单独备份。','<button class="soft" id="export">'+icon('downfile')+'导出</button>')+
  row(Core.lite?'导入配置':'导入配置或搜索组',Core.lite?'选择 Tablay 配置文件。':'支持 Tablay 配置与 OmniSearch 4.0 备份。写入前可预览。','<button class="soft" id="import">'+icon('upload')+'选择文件</button>')+
  '</div><input type="file" id="backup" accept=".json" hidden>'+(Core.lite?'':'<div class="sectionTitle">插件数据</div><div class="surface">'+
  (installed('omni')?row('OmniSearch','常用引擎、组和方案单独备份。导入旧版设置请从此处进入。','<button class="soft" id="omniBackup">数据与备份'+icon('right')+'</button>'):'')+
  row('本机内容','JSON 不包含壁纸文件、音乐、浏览器书签原件和浏览器权限。','')+'</div>')
 if($('#omniBackup'))$('#omniBackup').onclick=()=>openOmni('data')
 $('#export').onclick=()=>{
  const {bg,...data}=state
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
   const summary=legacy?'合并 '+change.added+' 个文件夹，跳过 '+change.skipped.length+' 项。仅迁移自定义入口和搜索组，原侧栏设置不变。'+change.skipped.join('、'):'用备份中的 '+next.pages.length+' 页网站和设置替换当前配置。'
   pop('导入预览','<p>'+esc(summary)+'</p><small>保留本机已卸载状态，不会自动开启图标联网或申请书签权限。导入后可以撤销。</small><button id="apply" class="btn primary wide">确认导入</button>')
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
 row('位置与大小','','<button class="soft" id="editSearch">进入编辑模式'+icon('right')+'</button>')+
 (state.omni&&hasDesktop()?choiceRow('desktopSearch','输入关键词后点击图标',{照常打开:false,站内搜索:true}):'')+
 (installed('omni')?row('OmniSearch','','<button data-plugin="omni" class="soft">插件设置'+icon('right')+'</button>'):'')+'</div>'
 $('#editSearch').onclick=()=>{
  closeStudio()
  if(!studio.open)organize(true)
 }
 Suggestions.bindPreferences()
 if(state.omni&&TablayOmni.canSidebar){
  content.lastElementChild.insertAdjacentHTML('beforeend',sidebarSetting())
  updateSidebar()
 }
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
