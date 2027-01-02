const studio=$('#studio'), content=$('#studioContent')
bindPreferenceRows(studio)
let section='home',searchOrigin
const navPages=[
 ['home','主页外观','paint'],['search','基础搜索','lens'],['menu','右键菜单','context'],
 ['data','数据与备份','archive']
]
const statusText=bindSettingStatus(studio,Engines.dirty)
function settings(page='home'){
 if(!navPages.some(([id])=>id===page))page='home'
 if(studio.open&&section===page)return
 hidePanel()
 const enter=studio.open&&page!==section&&UIMotion.beginPage()
 if(page!==section||!studio.open)statusText('')
 section=page
 if(!studio.open){searchOrigin=null;findSetting.value='';UIMotion.show(studio);$('#studioClose').focus({preventScroll:true})}
 renderStudio()
 if(enter)enter(content)
}
const hasCorner=!!$('#cornerSettings')
const settingsKeywords={
 home:'背景 壁纸 纯色 青岚 雾蓝 渐变 纯白 纯黑 无壁纸 浅色 深色 明亮 预设 图片 遮罩 动画 动效 过渡 语言 界面语言 英文 English 中文 简体中文 跟随系统 system'+(hasCorner?' 左下角 设置按钮 常驻':''),
 search:'默认搜索 搜索引擎 回车 添加 备选 自定义 百度 必应 bing google 联想词 关联词 搜索建议 面板 高度',
 menu:'右键菜单管理 长按 空白处 快捷操作 上下文菜单',
 data:'导出 导入 恢复 迁移 配置 备份',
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
const controlPaths={
 // Via may switch to image-only storage during setup, after this script loads.
 get home(){return [['界面语言','[name=language]','语言 英文 English 中文 简体中文 跟随系统 system'],...appearancePaths(hasCorner,!PaperMedia.accept.includes('video/'))]},
 search:basicSearchPaths(Platform.showSource!==false),
 menu:[['编辑模式','[data-menu=editMode]','右键菜单']],
 data:backupPaths(),
}
function locateSetting(page,selector){
 settings(page)
 if(section!==page)return
 if(!selector){
  const heading=$('#studioTitle')
  heading.tabIndex=-1
  heading.focus({preventScroll:true})
  return
 }
 let control=content.querySelector(selector)
 if(control&&!control.matches('input,select,button,textarea,[tabindex]'))
  control=control.querySelector('[aria-pressed=true],:checked')||control.querySelector('input,button,select,textarea')||control
 if(!control&&page==='search')control=content.querySelector('#engineSettings input,#engineSettings button')
 if(!control&&page==='home')control=paperSettingFallback(selector)
 if(!control)return
 revealSettingControl(control)
}
function searchResults(word){
 for(const [id,label,symbol] of navPages){
  const matches=settingMatches(word,label,controlPaths[id],settingsKeywords[id])
  for(const [title,selector,rank] of matches){
   finder.add(id,label,title,symbol,rank,()=>locateSetting(id,selector))
  }
 }
 finder.results()
}
findSetting.oninput=()=>{
 if(findSetting.value.trim()){
  searchOrigin??={section,scroll:content.scrollTop}
  studioNav()
  return
 }
 const origin=searchOrigin
 searchOrigin=null
 if(!origin)return studioNav()
 if(section!==origin.section)settings(origin.section)
 else studioNav()
 if(section===origin.section)content.scrollTop=origin.scroll
 findSetting.focus({preventScroll:true})
}
function sectionLink(id,label,symbol){
 const b=document.createElement('button')
 b.dataset.section=id
 b.title=label
 b.innerHTML=icon(symbol)+'<span>'+esc(label)+'</span>'
 b.setAttribute('aria-label',label)
 b.onclick=()=>{
  findSetting.blur()
  settings(id)
 }
 return b
}
function studioNav(){
 const s=$('#studioNav')
 const word=finder.begin()
 if(word)return searchResults(word)
 if(!s.childElementCount)s.replaceChildren(...navPages.map(([id,name,symbol])=>sectionLink(id,name,symbol)))
 Engines.syncDraft()
 highlightSection(s,section)
}
function renderStudio(){
 studio.classList.remove('wallPeeking')
 syncMaterial()
 studioNav()
 $('#studioTitle').textContent=navPages.find(([id])=>id===section)[1]
 content.scrollTop=0
 content.className='view-'+section
 content.replaceChildren()
 const views={menu:menuPage,home:homePage,search:searchPage,data:dataPage}
 views[section]()
 for(const input of content.querySelectorAll('[data-toggle],select.prefSelect')){
  input.onchange=()=>{
   const key=input.dataset.toggle||input.name
   state[key]=input.matches('select')?(key==='language'?input.value:input.value==='1'):input.checked
   if(key==='basicSuggestions')Completion.setEnabled(input.checked)
   if(!draw()){
    if(input.matches('select'))input.value=key==='language'?state[key]:Number(state[key])
    else input.checked=state[key]
    if(key==='basicSuggestions')Completion.setEnabled(input.checked)
   }
   if(key==='windowsSettings')syncMaterial()
  }
 }
}
function closeStudio(){
 if(Engines.dirty()&&!window.confirm('放弃尚未保存的备选引擎修改并关闭设置？'))return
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
 UIMotion.afterClose(studio,()=>{
  content.replaceChildren()
  statusText('')
 })
})
studio.addEventListener('click',e=>{
 if(e.target!==studio)return
 const r=studio.getBoundingClientRect()
 if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeStudio()
})
function menuPage(){
 content.innerHTML='<div class="sectionTitle line">桌面空白处'+
  '<button id="startMenuEdit" class="soft">进入编辑</button><button id="resetMenu" class="soft">恢复默认</button></div>'+
  '<div class="surface menuOptions"><label><span>编辑模式</span><input type="checkbox" role="switch" aria-label="编辑模式" data-menu="editMode"></label></div>'
 const input=content.querySelector('[data-menu=editMode]')
 input.checked=state.menuItems.includes('editMode')
 function saveMenu(show){
  const previous=state.menuItems
  state.menuItems=previous.filter(id=>id!=='editMode')
  if(show)state.menuItems.push('editMode')
  if(!save())state.menuItems=previous
  input.checked=state.menuItems.includes('editMode')
  syncMenu()
 }
 input.onchange=()=>saveMenu(input.checked)
 $('#startMenuEdit').onclick=editLayout
 $('#resetMenu').onclick=()=>saveMenu(true)
}
function editLayout(){
 closeStudio()
 if(!studio.open)organize(true)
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
function homePage(){
 const tile=([id,name])=>'<button data-mode="'+id+'" aria-pressed="'+(!customPaper()&&state.mode===id)+'" title="'+esc(name)+'" aria-label="'+esc(name)+'"></button>'

 const paperRows=Object.entries(Core.wallpapers).map(([group,rows])=>
  '<div class="wallRow" role="group" aria-label="'+group+'"><span>'+group+'</span><div class="wallGrid">'+rows.map(tile).join('')+'</div></div>'
 ).join('')
 content.innerHTML='<div class="surface appearanceSummary">'+materialRow()+TablayAccent.row()+'</div>'+
  '<div class="sectionTitle">语言</div><div class="surface">'+languageRow()+'</div>'+
  PaperMedia.settingsHTML(paperRows)+
 '<div class="sectionTitle">显示与操作</div><div class="surface">'+
 (hasCorner?choiceRow('pinSettings','设置按钮',{[matchMedia('(pointer:coarse)').matches?'隐藏':'悬停显示']:false,始终显示:true}):'')+
 UIMotion.preference()+'</div>'
 for(const b of content.querySelectorAll('[data-mode]')){
  const mode=b.dataset.mode
  b.style.backgroundImage=wallpaperThumb(mode)
  b.onclick=()=>{
   const scroll=content.scrollTop
   PaperMedia.choose('',mode)
   renderStudio()
   content.scrollTop=scroll
   content.querySelector('[data-mode="'+mode+'"]')?.focus({preventScroll:true})
  }
 }
 TablayAccent.bind(content)
 PaperMedia.bind()
}
function dataPage(){
 content.innerHTML='<div class="surface backupActions">'+
  '<button id="export">'+icon('downfile')+'导出配置（JSON）</button>'+
  '<button id="import">'+icon('upload')+'导入配置</button>'+
  '</div><input type="file" id="backup" accept=".json" hidden>'+
  '<p class="backupWarning">备份包含搜索和外观设置。从完整版导入后，还可能包含网址、书签副本、图片磁贴和插件设置。壁纸只保存匹配信息。请妥善保管备份。</p>'
 ConfigBackup.bind({
  read:readConfig,exportConfig:Core.exportConfig,
  prepare:(expected,next,apply)=>configRepository.withStaged(expected,Core.serialize(next),apply),
  preview(data){
   if(data?.schemaVersion===undefined)throw Error('请选择 Tablay 导出的配置文件')
   // Revalidate on a retry to keep the opaque fields attached to this copy.
   const fresh=()=>Core.importConfig(data,state)
   return {next:fresh(),fresh,summary:'用备份中的搜索、外观和其他设置替换当前配置。'}
  }
 })
}

function searchPage(){
 content.innerHTML='<div id="engineSettings"></div>'+Suggestions.preferences()+'<div class="sectionTitle">搜索框</div><div class="surface">'+
 row('位置与大小','拖动搜索框移动位置，拖动边缘调整大小。松手即保存。','<button class="soft" id="editSearch">'+icon('edit')+'进入编辑</button>')+
 '</div>'
 $('#editSearch').onclick=editLayout
 Suggestions.bindPreferences()
 Engines.settings($('#engineSettings'))
}
