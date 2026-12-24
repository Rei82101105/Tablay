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
 sidebar:'M3 4h18v16H3zM9 4v16',moreRight:'M7 17 17 7M7 7h10v10'
})
const studio=$('#studio'), content=$('#studioContent')
let section='home',statusTimer,omniData=null
const navPages=[
 ['home','主页外观','paint'],['minimal','主页布局','layout'],['search','基础搜索','lens'],
 ['plugins','插件管理','plugin'],['data','数据与备份','archive']
]
const moduleHandlers={
 omni:{settings:omniPage,sync:syncOmni},
 music:{settings:musicPage,sync:syncMusic},
 full:{settings:shortcutPage,sync:syncDesktop},
 bookmarks:{settings:bookmarkPage},
 clock:{settings:clockPage,sync:syncClock}
}
const modules=Core.plugins.map(m=>({...m,...moduleHandlers[m.id]}))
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
TablayOmni.connect((target,keyword)=>settings('omni',target,keyword))
const settingsKeywords={
 home:'背景 壁纸 纯色 雾蓝 渐变 纯白 纯黑 无壁纸 浅色 深色 明亮 预设 图片 左下角 设置按钮 常驻 遮罩 极简 日常 效率 切换 动画 动效 过渡',
 minimal:'极简 桌面 位置 字体 字号 大小 宽度 高度 时钟 时间 日期 搜索框',
 search:'默认搜索 搜索引擎 回车 添加 备选 自定义 导入 百度 必应 bing google 联想词 关联词 搜索建议 面板 标签 顺序 搜索组 桌面图标 站内搜索 文件夹 高度 其他网站 侧栏',
 plugins:'安装 重装 卸载 启用 停用 模块',
 data:'导出 导入 恢复 迁移 配置 备份',
 ...Object.fromEntries(modules.map(m=>[m.id,m.keywords]))
}
const findSetting=$('#findSetting')
findSetting.parentElement.insertAdjacentHTML('afterbegin',icon('lens'))
// Keep stable control selectors separate from plugin availability. A disabled
// plugin is represented by its management card, never by a stale settings link.
const controlPaths={
 home:[['壁纸','.wallGrid [aria-pressed=true]','浅色 深色 明亮 纯色 渐变 无壁纸 '+[...Core.palettes.values()].map(p=>p.name).join(' ')],['壁纸遮罩','#shadeLevel'],['本地图片','#photoPick'],['常驻设置按钮','[data-toggle=pinSettings]'],['界面动效','[data-toggle=motion]','动画 过渡']],
 minimal:[['搜索框宽度','#mini-searchWidth'],['搜索框高度','#mini-searchHeight'],['搜索框位置','#mini-searchX'],['时钟位置','#mini-clockX'],['时间字号','#mini-timeSize'],['日期字号','#mini-dateSize'],['时间字体','#mini-timeFont'],['日期字体','#mini-dateFont']],
 search:[['管理备选引擎','#engineSettings button, #engineSettings input','添加 自定义 回车 搜索引擎'],['联想词来源','#suggestSource','搜索建议 关联词'],['面板高度','#suggestRows'],['标签顺序','#suggestTabs input'],['网页侧栏','#omniSidebar'],['用桌面图标搜索','[data-toggle=desktopSearch]','站内搜索']],
 data:[['导出配置','#export','备份'],['导入配置','#import','恢复 迁移']],
 full:[['允许重复收藏','[data-toggle=allowRepeats]'],['图标间距','#iconSpacing','紧凑 适中 宽松'],['网格列数','#gridColumns','行列'],['网格行数','#gridRows'],['对齐网格','#snapGrid','自由拖动 容量'],['限制图标区域宽度','[data-toggle=limitWidth]','留白 居中'],['时钟在所有桌面显示','[data-toggle=clockEverywhere]','主屏 时间 日期 小组件'],['搜索框在所有桌面显示','[data-toggle=searchEverywhere]','主屏 小组件'],['左右翻页','[data-toggle=horizontal]','上下 横向'],['分页圆点靠左','[data-toggle=dotsLeft]'],['放大桌面图标','[data-toggle=large]'],['恢复隐藏项','#unhide'],['网站布局','#style','网页导航']],
 bookmarks:[['允许重复收藏','[data-toggle=allowRepeats]'],['自动补全网站图标','[data-toggle=onlineIcons]'],['低清图标增强','[data-toggle=enhanceIcons]'],['导入书签 HTML','#htmlCopy'],['导入收藏夹栏','.barCopy']],
 clock:[['24 小时制','[data-toggle=use24]'],['显示秒数','[data-toggle=seconds]'],['显示日期','[data-toggle=date]']],
 music:[['播放音量','.bgm-level input'],['本地歌单','[data-bgm=add]','音频'],['播放模式','[data-bgm=mode]']]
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
 if(page==='minimal')$(selector.startsWith('#mini-search')?'#mini-search':'#mini-clock')?.click()
 let control=content.querySelector(selector)
 if(!control&&page==='home'&&selector.startsWith('.wallGrid'))control=$('#photoPick')
 if(!control&&page==='full'){
  if(selector.includes('dotsLeft'))control=content.querySelector('[data-toggle=horizontal]')
  control??=$('#snapGrid')||$('#style')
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
   if(id==='minimal'&&selector&&!installed('clock')&&!selector.startsWith('#mini-search'))continue
   const page=manage?'plugins':id
   const result=document.createElement('button')
   result.dataset.section=page
   result.textContent=manage?'插件管理 › '+label:label+(title?' › '+title:'')
   result.title=result.textContent
   result.insertAdjacentHTML('afterbegin',icon(manage?'plugin':symbol))
   result.onclick=()=>locateSetting(page,selector,manage)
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
 s.innerHTML=navPages.map(([id,label,symbol])=>'<button data-section="'+id+'">'+icon(symbol)+label+'</button>').join('')+
  '<strong>已启用插件</strong>'+modules.filter(m=>enabled(m.id)).map(m=>'<button data-section="'+m.id+'">'+icon(m.symbol)+m.name+'</button>').join('')
 s.querySelector('strong').hidden=!modules.some(m=>enabled(m.id))
 s.querySelectorAll('button').forEach(b=>{
  b.title=b.textContent
  b.setAttribute('aria-label',b.title)
  b.setAttribute('aria-current',b.dataset.section===section?'page':'false')
  b.onclick=()=>settings(b.dataset.section)
 })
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
 const views={home:homePage,minimal:Minimal.editor,plugins:pluginsPage,search:searchPage,data:dataPage}
 views[section]()
 bindSettings()
}
function updatePower(){
 const m=moduleFor(section)
 const power=$('#studioPower')
 power.hidden=!m
 if(!m){power.replaceChildren();return}
 power.innerHTML='<label>'+(enabled(m.id)?'已启用':'已停用')+toggle(m.id,m.name)+'</label>'
 power.querySelector('input').onchange=e=>{
  const on=e.target.checked
  if(m.id==='full')view(on).then(()=>renderStudio())
  else{
   Core.setEnabled(state,m.id,on)
   if(choosing&&!state.omni)toggleSelect()
   draw()
   renderStudio()
  }
 }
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
 refreshActions()
})
studio.addEventListener('click',e=>{
 if(e.target!==studio)return
 const r=studio.getBoundingClientRect()
 if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeStudio()
})
function toggle(key,title,checked=enabled(key)){
 return '<input '+(key==='snapGrid'?'id="snapGrid" ':'')+'aria-label="'+title+'" type="checkbox" role="switch" data-key="'+key+'" data-toggle="'+key+'" '+(checked?'checked':'')+'>'
}
function row(title,desc,action){
 return '<div class="prefRow"><div><b>'+title+'</b>'+(desc?'<p>'+desc+'</p>':'')+'</div>'+action+'</div>'
}
function flagRow(key,title,desc=''){
 return row(title,desc,toggle(key,title,state[key]))
}
function layoutChoice(){
 return '<select id="style" aria-label="网站布局"><option value="tablet">手机桌面</option><option value="directory">网页导航</option></select>'
}
function bindSettings(){
 if($('#gridLink'))$('#gridLink').onclick=()=>locateSetting('full','#iconSpacing')
 for(const b of content.querySelectorAll('.barCopy'))b.onclick=LiveBar.enter
 for(const b of content.querySelectorAll('.copyOnly'))b.onclick=importBookmarks
 for(const link of content.querySelectorAll('[data-layout-part]')){
  link.onclick=()=>{settings('minimal');$('#mini-'+link.dataset.layoutPart).click()}
 }
 const style=content.querySelector('#style')
 if(style){
  style.value=state.layout
  style.onchange=()=>{const y=content.scrollTop;state.layout=style.value;draw();renderStudio();content.scrollTop=y;$('#style').focus({preventScroll:true})}
 }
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
 for(const b of content.querySelectorAll('[data-toggle]')){
  b.onchange=async()=>{
   const id=b.dataset.toggle
   const on=b.checked
   if(id==='onlineIcons'&&on&&!await Platform.allowIcons()){
    b.checked=false
    statusText('未授权在线补全，将继续使用本地图标。',true)
    return
   }
   if(id==='full')await view(on)
   else{
    if(moduleFor(id)&&!b.hasAttribute('data-only'))Core.setEnabled(state,id,on)
    else state[id]=on
    if(choosing&&!state.omni)toggleSelect()
    draw()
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
 if(id==='full'){++viewRequest;requestedFull=undefined}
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
 const info=label+badge(m)+'<span><b>'+name+'</b><small>'+m.about+'</small></span>'+
  (present?icon('right')+'</button>':'</div>')
 const actions=present?
  (id==='bookmarks'&&installed('full')&&extensionMode?'<button class="barCopy">'+icon('downfile')+(state.linkedBar?'打开收藏夹栏':'同步收藏夹栏')+' · '+bookmarkIconModeLabel()+'</button>':'')+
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
  const action=actionButton(b,'卸载插件',moduleFor(id).name+' · '+moduleFor(id).removal,()=>changeInstallation(id,false))
  action.dataset.confirmRemove=id
  action.setAttribute('aria-label','卸载'+moduleFor(id).name)
 }
 show()
}
const wallpaperThumbs=new Map()
function homePage(){
 const tile=([id,name])=>'<button data-mode="'+id+'" aria-pressed="'+(!state.bg&&state.mode===id)+'"><span>'+name+'</span></button>'
 const shade=state[shadeKey()]??0
 const flat=!state.bg&&Core.palettes.get(state.mode).group==='无壁纸'
 const paperRows=Object.entries(Core.wallpapers).map(([group,rows])=>
  '<div class="wallRow" role="group" aria-label="'+group+'"><span>'+group+'</span><div class="wallGrid">'+rows.map(tile).join('')+'</div></div>'
 ).join('')
 const presets=[['极简','时间与基础搜索'],['日常','图标与文件夹'],['效率','分类导航与多站搜索']]
 const chosen=!state.full?'0':state.layout==='directory'?'2':'1'
 content.innerHTML='<div class="sectionTitle">主页预设</div><div class="presetGrid">'+presets.map(([t,d],i)=>'<button data-preset="'+i+'" class="presetTile" aria-pressed="'+(chosen===String(i))+'"><div class="mock"><b>10:24</b><i></i><div>'+Array.from({length:12},()=>'<em></em>').join('')+'</div></div><div><b>'+t+'</b><small>'+d+'</small></div></button>').join('')+'</div>'+
 '<div class="sectionTitle wallTitle">壁纸<button id="photoPick" class="soft" aria-pressed="'+!!state.bg+'">'+icon('plus')+'本地图片</button></div>'+
 '<div class="surface wallPapers">'+paperRows+'<input id="wall" type="file" accept="image/png,image/jpeg,image/webp" hidden>'+
 (flat?'':row('壁纸遮罩','', '<input id="shadeLevel" type="range" aria-label="壁纸遮罩" min="0" max="70" value="'+shade+'"><output id="shadeValue">'+shade+'%</output>'))+'</div>'+
 '<div class="sectionTitle">桌面显示</div><div class="surface">'+(installed('full')?row('布局','两种布局共用网站和文件夹',layoutChoice())+flagRow('full','显示网站快捷方式')+gridLink():'')+
 (installed('clock')?flagRow('clock','显示时间').replace('data-toggle','data-only data-toggle')+flagRow('date','显示日期'):'')+flagRow('pinSettings','常驻设置按钮','关闭后移到左下角显示，也可以右键或长按空白处打开设置。')+flagRow('motion','界面动效','系统开启减少动态效果时自动停用。')+'</div>'
 for(const b of content.querySelectorAll('[data-mode]')){
  const mode=b.dataset.mode
  if(!wallpaperThumbs.has(mode)){
   const c=document.createElement('canvas')
   landscape(mode,c,true)
   wallpaperThumbs.set(mode,c.toDataURL())
  }
  b.style.backgroundImage='url('+wallpaperThumbs.get(mode)+')'
  b.onclick=()=>{
   const scroll=content.scrollTop
   state.mode=mode;delete state.bg;draw();renderStudio()
   content.scrollTop=scroll
   content.querySelector('[data-mode="'+mode+'"]')?.focus({preventScroll:true})
  }
 }
 content.querySelectorAll('.mock').forEach(el=>el.style.backgroundImage='url('+(state.bg||wallpaperThumbs.get(state.mode))+')')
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
   const im=await createImageBitmap(file),c=document.createElement('canvas')
   const ratio=Math.min(1,1920/Math.max(im.width,im.height))
   c.width=im.width*ratio;c.height=im.height*ratio;c.getContext('2d').drawImage(im,0,0,c.width,c.height);im.close()
   state.bg=c.toDataURL('image/jpeg',.8);draw();renderStudio()
  }catch{statusText('图片读取失败',true)}
 }
 content.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{
  const i=Number(b.dataset.preset),old=structuredClone(state)
  const missing=['clock',...(i?['full']:[]),...(i===2?['omni']:[])].filter(id=>!installed(id))
  if(missing.length){
   pop('需要先安装插件','<p>「'+presets[i][0]+'」需要'+missing.map(id=>moduleFor(id).name).join('、')+'。</p><button class="btn primary wide" id="showMissing">查看未安装插件</button>')
   $('#showMissing').onclick=()=>{dlg.close();studio.dataset.filter='';studio.dataset.tab='未安装';settings('plugins')}
   return
  }
  const info='将'+(i?'开启网站快捷方式':'隐藏网站快捷方式')+'，'+(i===2?'开启':'关闭')+' OmniSearch，显示日期和时间。保留原来的网址、壁纸和搜索目标。'
  pop('应用「'+presets[i][0]+'」','<p>'+info+'</p><div class="line"><button class="btn" id="back">取消</button><button class="btn primary" id="apply">应用预设</button></div>')
  $('#back').onclick=()=>dlg.close()
  $('#apply').onclick=async()=>{
   state.omni=i===2;state.clock=state.date=true
   if(i)state.layout=i===1?'tablet':'directory'
   if(!await view(!!i))return
   closeAfterApply()
   finish('预设已应用',()=>{state=old})
  }
 })
}
function dataPage(){
 content.innerHTML='<div class="sectionTitle">Tablay 配置</div><div class="surface">'+
  row('导出 JSON','保存布局、网址、文件夹、基础搜索和插件状态。OmniSearch 请单独备份。','<button class="soft" id="export">'+icon('downfile')+'导出</button>')+
  row('导入配置或搜索组','支持 Tablay 配置与 OmniSearch 4.0 备份。写入前可预览。','<button class="soft" id="import">'+icon('upload')+'选择文件</button>')+
  '</div><input type="file" id="backup" accept=".json" hidden><div class="sectionTitle">插件数据</div><div class="surface">'+
  (installed('omni')?row('OmniSearch','常用引擎、组和方案单独备份。导入旧版设置请从此处进入。','<button class="soft" id="omniBackup">数据与备份'+icon('right')+'</button>'):'')+
  row('本机内容','JSON 不包含壁纸文件、音乐、浏览器书签原件和浏览器权限。','')+'</div>'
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
   await ensureCatalog()
   const data=JSON.parse(await file.text()),old=structuredClone(state)
   const legacy=data.schemaVersion===undefined
   if(legacy&&file.size>3000000)throw Error('旧版迁移文件超过 3 MB')
   const change=legacy?Core.migrate(data,state,builtin):{state:Core.validate(data,builtin)}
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
    closeFolder()
    updateTargets()
    finish('已导入',()=>{state=old;updateTargets()})
   }
  }catch(err){pop('无法导入','<p>'+esc(err.message)+'</p><small>原配置未改变。</small>')}
 }
}

function clockPage(el){
 el.innerHTML='<div class="sectionTitle">时间显示</div><div class="surface">'+
 flagRow('clock','显示时钟').replace('data-toggle','data-only data-toggle')+
 flagRow('date','显示日期')+flagRow('use24','24 小时制')+flagRow('seconds','显示秒数')+row('主页布局','调整时钟位置、字号和字体。','<button class="soft" data-layout-part="clock">调整布局'+icon('right')+'</button>')+'</div>'
}
function searchPage(){
 content.innerHTML='<div id="engineSettings"></div>'+Suggestions.preferences()+'<div class="sectionTitle">搜索框</div><div class="surface">'+
 row('主页布局','调整搜索框位置、宽度和高度。','<button class="soft" data-layout-part="search">调整布局'+icon('right')+'</button>')+
 (state.omni&&installed('full')?flagRow('desktopSearch','用桌面图标搜索','输入关键词后，点击网站进行站内搜索，点击文件夹预览多站搜索。关闭时照常打开网站和文件夹。'):'')+
 (installed('omni')?row('OmniSearch','管理常用引擎、搜索组与快捷键。','<button data-plugin="omni" class="soft">插件设置'+icon('right')+'</button>'):'')+'</div>'
 Suggestions.bindPreferences()
 if(state.omni&&TablayOmni.canSidebar){
  content.lastElementChild.insertAdjacentHTML('beforeend',sidebarSetting())
  updateSidebar()
 }
 Engines.settings($('#engineSettings'))
}
function gridLink(){
 const dimensions=!state.gridColumns&&!state.gridRows?'自动行列':(state.gridColumns||'自动')+' 列 × '+(state.gridRows||'自动')+' 行'
 const spacing={compact:'紧凑',balanced:'适中',wide:'宽松'}[state.iconSpacing]
 const summary=state.layout!=='tablet'?'网页导航':!state.snapGrid?'自由摆放':dimensions+' · '+spacing+'间距'
 return row('图标与网格','','<button class="soft" id="gridLink">'+summary+icon('right')+'</button>')
}
function gridSetting(){
 if(state.layout!=='tablet')return ''
 const toggleRow=flagRow('limitWidth','限制图标区域宽度','宽屏两侧自动留白，图标区域居中。')+
  flagRow('snapGrid','对齐网格','移走图标后保留空位，关闭后可自由摆放。')
 if(!state.snapGrid)return toggleRow
 function dimension(id,label,min,max){
  const choices=Array.from({length:max-min+1},(_,i)=>'<option value="'+(i+min)+'">'+(i+min)+'</option>')
  return '<label>'+label+'<select id="'+id+'" aria-label="网格'+label+'" aria-describedby="gridSummary">'+
   '<option value="0">自动</option>'+choices.join('')+'</select></label>'
 }
 return toggleRow+'<div id="gridControls">'+
  '<div class="gridInfo"><div class="gridScreen" aria-hidden="true"><div id="gridDiagram"></div></div>'+
  '<div id="gridSummary" role="status"><b></b><p></p><p id="gridLimit" hidden></p></div></div>'+
  '<div class="gridDimensions"><label>图标间距<select id="iconSpacing" aria-label="图标间距">'+
  '<option value="compact">紧凑</option><option value="balanced">适中</option><option value="wide">宽松</option></select></label>'+
  dimension('gridColumns','列数',4,16)+dimension('gridRows','行数',3,10)+'</div></div>'
}
function refreshGridSummary(){
 const diagram=content.querySelector('#gridDiagram')
 if(!diagram)return
 const grid=desktopGrid()
 const {cols,rows}=grid
 const sheets=DeskGrid.partition(grid,current().items.filter(item=>item.hidden!==state.layout))
 const part=currentPart()
 const index=Math.max(0,sheets.findIndex(sheet=>sheet.part===part))
 const {capacity,blocked}=sheets[index]||grid
 const used=sheets[index]?.items.length||0
 const summary=content.querySelector('#gridSummary')
 summary.querySelector('b').textContent=(state.full?'当前':'启用后')+' '+cols+' 列 × '+rows+' 行'+
  (sheets.length>1?' · 第 '+(index+1)+' / '+sheets.length+' 屏':'')
 summary.querySelector('p').textContent='图标 '+used+' 格'+(blocked.size?' · 组件 '+blocked.size+' 格':'')+
  ' · 剩余 '+(capacity-used)+' 格'
 const note=summary.querySelector('#gridLimit')
 note.hidden=capacity>0&&!(state.gridColumns>cols||state.gridRows>rows)
 note.textContent=capacity?'当前区域放不下所选行列，已临时缩减。':'窗口过小，请放大窗口或移开桌面组件。'
 diagram.style.setProperty('--inset',Math.max(0,50-50*grid.width/innerWidth)+'%')
 diagram.style.gridTemplateColumns='repeat('+cols+',1fr)'
 diagram.innerHTML=Array.from({length:cols*rows},(_,i)=>blocked.has(i)?'<i class="reserved"></i>':'<i></i>').join('')
}
window.addEventListener('resize',refreshGridSummary)
// Reserve the cells users can currently see before removing or inserting a tile.
// Keep manual anchors from other window shapes so resizing back restores them.
function freezeVisibleCells(parent,grid){
 if(!state.snapGrid||!state.pages.includes(parent)||(!grid&&state.layout!=='tablet'))return
 const m=grid||desktopGrid(undefined,parent)
 if(!m.capacity)return
 const visible=parent.items.filter(item=>item.hidden!=='tablet')
 const cells=DeskGrid.partition(m,visible)[0].cells
 for(const [item,n] of cells){
  if(!item.anchor)pinToCell(item,m,n)
  else item.slot=DeskGrid.slotOf(m,n)
 }
 return new Set(cells.values())
}
function restoreTiles(entries){
 const grids=new Map(),occupied=new Map()
 for(const {parent,item} of entries){
  if(!state.pages.includes(parent)&&state.snapGrid&&item.slot!=null){
   // A folder has no page breaks. Keep visible siblings in their existing slots.
   if(!occupied.has(parent))occupied.set(parent,new Set(parent.items.filter(x=>x.hidden!==item.hidden).map(x=>x.slot)))
   const used=occupied.get(parent)
   const origin=item.slot
   for(let d=1;used.has(item.slot);d++)item.slot=origin>=d&&!used.has(origin-d)?origin-d:origin+d
   used.add(item.slot)
  }else if(item.hidden==='tablet'&&state.snapGrid&&state.pages.includes(parent)){
   if(!grids.has(parent))grids.set(parent,desktopGrid(undefined,parent))
   const grid=grids.get(parent)
   if(!grid.capacity){delete item.hidden;continue}
   if(!occupied.has(parent))occupied.set(parent,freezeVisibleCells(parent,grid))
   const used=occupied.get(parent)
   const {size,cols,rows}=grid
   const slot=item.slot??0
   const origin=item.anchor?.[0]===cols&&item.anchor[1]===rows?item.anchor[2]:
    DeskGrid.cellAt(grid,slot)
   let base=Math.floor(origin/size)*size
   let best,distance=Infinity
   while(best===undefined){
    for(const n of DeskGrid.forPart(grid,base/size).available){
     if(used.has(base+n))continue
     const d=(n%cols-origin%cols)**2+(Math.floor(n/cols)-Math.floor(origin%size/cols))**2
     if(d<distance){distance=d;best=base+n}
    }
    base+=size
   }
   pinToCell(item,grid,best)
   used.add(best)
  }
  delete item.hidden
 }
}
function hiddenManager(){
 const trigger=$('#unhide'),panel=$('#hiddenPanel'),filter=$('#hiddenFilter'),list=$('#hiddenItems')
 const all=$('#restoreAll'),undo=$('#undoRestore')
 let entries=[],revert
 function collect(parent,path){
  for(const item of parent.items){
   if(item.hidden)entries.push({parent,item,path:path+' · '+(item.hidden==='tablet'?'手机桌面':'网页导航')})
   if(item.items)collect(item,path+' › '+item.name)
  }
 }
 function refresh(){
  entries=[]
  state.pages.forEach(page=>collect(page,pageLabel(page)))
  trigger.textContent='查看隐藏项 ('+entries.length+')'
  trigger.disabled=!entries.length&&!revert
  all.disabled=!entries.length
  undo.hidden=!revert
  if(!panel.hidden)show()
 }
 function restore(items){
  const before=snapshot()
  restoreTiles(items)
  if(draw()){revert=before;refreshGridSummary()}
  refresh()
 }
 function show(){
  const word=filter.value.trim().toLowerCase()
  list.replaceChildren()
  for(const entry of entries){
   const {item,path}=entry
   if(!(item.name+' '+path).toLowerCase().includes(word))continue
   const line=document.createElement('div')
   line.className='prefRow'
   line.innerHTML='<div><b>'+esc(item.name)+'</b><p>'+esc(path)+'</p></div><button class="soft">恢复</button>'
   const b=line.querySelector('button')
   b.setAttribute('aria-label','恢复'+item.name)
   b.onclick=()=>restore([entry])
   list.append(line)
  }
  if(!list.childElementCount)list.textContent=entries.length?'没有匹配的隐藏项':'没有隐藏项'
 }
 trigger.onclick=()=>{
  panel.hidden=!panel.hidden
  trigger.setAttribute('aria-expanded',!panel.hidden)
  if(!panel.hidden){show();filter.focus()}
 }
 filter.oninput=show
 all.onclick=()=>restore(entries)
 undo.onclick=()=>{
  revert()
  if(draw()){revert=null;refreshGridSummary()}
  refresh()
 }
 refresh()
}
const repeatOption=()=>flagRow('allowRepeats','允许重复收藏','手动添加时，同一文件夹可以多次收藏同一网址。')
function shortcutPage(el){
 el.innerHTML='<div class="sectionTitle">布局</div><div class="surface">'+row('网站布局','切换布局后保留网站和文件夹。',layoutChoice())+
 (state.layout==='tablet'?row('所有桌面显示','', '<div class="widgetScope">'+
  (installed('clock')?'<label>时钟'+toggle('clockEverywhere','时钟在所有桌面显示')+'</label>':'')+
  '<label>搜索框'+toggle('searchEverywhere','搜索框在所有桌面显示')+'</label></div>')+
 flagRow('horizontal','左右翻页','开启后分页圆点居中显示在底部，关闭后上下翻页。')+
 (state.horizontal?'':flagRow('dotsLeft','分页圆点靠左','关闭时显示在右侧。')):'')+
 gridSetting()+flagRow('large','放大桌面图标')+row('恢复隐藏项','','<button id="unhide" class="soft" aria-expanded="false" aria-controls="hiddenPanel"></button>')+
 '<div id="hiddenPanel" hidden><div class="line"><input id="hiddenFilter" type="search" aria-label="查找隐藏项" placeholder="搜索名称或文件夹">'+
 '<button id="undoRestore" class="soft" hidden>撤销恢复</button><button id="restoreAll" class="soft">全部恢复</button></div><div id="hiddenItems"></div></div></div>'+
 '<div class="sectionTitle">操作</div><div class="surface">'+repeatOption()+row('切换视图','点击时钟，或按 Alt + M。','')+row('桌面菜单','右键或长按空白处，可新建桌面或设为主屏。按 Home 返回主屏。','')+row('整理图标','拖到图标中央建文件夹，靠近屏幕边缘翻页，拖到末屏右侧或下方新建桌面。Ctrl + Z 撤销移动。','')+'</div>'
 hiddenManager()
}
function bookmarkPage(el){
 el.innerHTML=(installed('full')?((extensionMode?'<div class="barWelcome">'+icon('book')+
  '<div><b>收藏夹栏</b><p>同步会修改浏览器原件。副本只保存在 Tablay。</p></div><button class="soft copyOnly">导入副本</button>'+
  '<button class="barCopy">'+icon('downfile')+(state.linkedBar?'打开收藏夹栏':'同步收藏夹栏')+' · '+bookmarkIconModeLabel()+'</button></div>':'<p>在扩展版中可以直接导入浏览器收藏夹栏。</p>')+
  '<div class="surface">'+(extensionMode?row('自动补全网站图标','关闭时仅用本地图标。开启后，书签插件运行时会从缺少清晰图标的网站通过 HTTPS 请求图标，不发送书签名称或完整路径。停用插件后暂停。',toggle('onlineIcons','自动补全网站图标',state.onlineIcons&&Platform.icons.allowed)):'')+
  repeatOption()+flagRow('enhanceIcons','低清图标增强 · 实验性','仅在本机放大并锐化低分辨率图标，可能改变细节。')+
  row('导入书签 HTML','从其他浏览器导出的书签中挑选网站或文件夹。','<button class="soft" id="htmlCopy">选择文件</button>')+'</div>'):'<p>安装「网站快捷方式」后，可以将书签复制到桌面。</p>')
 async function library(copy){
  const panel=document.createElement('div')
  panel.id='bookmarkPanel';panel.className='surface'
  el.querySelector('#bookmarkPanel')?.remove()
  el.querySelector('#originalList')?.remove()
  el.append(panel)
  await openLibrary(copy,panel)
  if(copy&&panel.isConnected){
   if(extensionMode&&state.bookmarks){
    const back=document.createElement('button')
    back.className='soft'
    back.textContent='返回浏览器书签'
    back.onclick=()=>library(false)
    panel.before(back)
    back.id='originalList'
   }
   panel.querySelector('#import')?.click()
  }
 }
 if(extensionMode&&state.bookmarks)library(false)
 else if(extensionMode)el.insertAdjacentHTML('beforeend','<p>开启右上方的插件开关，还可以在这里查找和编辑原书签。</p>')
 if($('#htmlCopy'))$('#htmlCopy').onclick=()=>library(true)
}
let playerReady
function loadPlayer(){
 if(!playerReady)playerReady=new Promise((resolve,reject)=>{
  const script=document.createElement('script')
  script.src='music.js'
  script.onload=()=>resolve(window.TablayMusic)
  script.onerror=()=>{playerReady=null;reject(Error('无法加载音乐模块'))}
  document.head.append(script)
 })
 return playerReady
}
async function musicPage(el){
 try{
  const player=await loadPlayer()
  if(el.isConnected)player.settings(el)
 }catch{el.textContent='音乐模块未能加载，请重新打开此页。'}
}
async function openOmni(key){
 try{await TablayOmni.open(key,q.value)}
 catch{statusText('OmniSearch 加载失败，请刷新重试',true)}
}
function sidebarSetting(){
 return '<div class="prefRow"><div><b>在其他网站显示 OmniSearch 侧栏</b><p id="sidebarNote"></p></div>'+
  '<input type="checkbox" role="switch" aria-label="网页侧栏" id="omniSidebar" disabled></div>'
}
async function omniPage(el,target,keyword){
 try{
  await TablayOmni.mount(el,target,keyword)
  const host=el.querySelector('#tablay-omnisearch')
  if(!host||host.querySelector('#omniSidebar'))return
  host.innerHTML=sidebarSetting()
  updateSidebar()
 }catch{
  el.textContent='OmniSearch 加载失败，请刷新重试。'
 }
}
function updateSidebar(){
 const control=$('#omniSidebar')
 if(!control)return
 control.disabled=true
 control.checked=false
 $('#sidebarNote').textContent=!TablayOmni.canSidebar?'本地预览和 Firefox 仅支持新标签页内的搜索功能。':
  state.omni?'默认仅在新标签页使用。开启需授权访问网站，显示范围可在 OmniSearch 的外观与交互中调整。':'请先启用 OmniSearch。'
 if(TablayOmni.canSidebar&&state.omni){
  TablayOmni.sidebar().then(on=>{if(state.omni){control.checked=on;control.disabled=false}}).catch(()=>statusText('读取侧栏状态失败',true))
  control.onchange=async()=>{
   control.disabled=true
   const wanted=control.checked
   try{
    control.checked=await TablayOmni.setSidebar(wanted)
    if(wanted!==control.checked)statusText('未获授权，网页侧栏仍已关闭',true)
    else statusText('已保存')
   }catch{control.checked=!wanted;statusText('未能修改侧栏设置',true)}
   control.disabled=false
  }
 }
}
async function refreshOmni(){
 if(!state.omni)return
 try{
  const data=await TablayOmni.get()
  if(!state.omni||!data)return
  omniData=data
  if(!sug.hidden)Suggestions.refreshOmni()
 }catch{statusText('无法读取增强搜索设置',true)}
}
window.addEventListener('tablay-omni-change',refreshOmni)
// A plugin synchronizes once per state transition, including restores from other tabs.
const runningModules=new Map()
function syncModules(){
 for(const m of modules){
  if(!m.sync)continue
  const present=installed(m.id),on=enabled(m.id)
  const next=!present?'removed':on?'running':'stopped'
  if(runningModules.get(m.id)===next)continue
  m.sync(on,present)
  runningModules.set(m.id,next)
 }
}
let clockTimer
function syncClock(on){
 if(on&&!clockTimer){
  clockTimer=setInterval(()=>{
   if(!tick())return
   Minimal.apply()
   if(state.full&&state.snapGrid&&state.layout==='tablet')scheduleDeskLayout()
  },1000)
 }else if(!on&&clockTimer){
  clearInterval(clockTimer)
  clockTimer=null
 }
}
function syncOmni(on,present){
 if(!on)omniData=null
 TablayOmni.enable(on,present).then(refreshOmni).catch(()=>statusText('未能加载增强搜索',true))
}
function syncMusic(on,present){
 if(!present)window.TablayMusic?.dispose()
 else if(on)loadPlayer().then(player=>player.sync(enabled('music'))).catch(()=>statusText('无法加载音乐模块，请刷新重试',true))
 else window.TablayMusic?.sync(false)
}
