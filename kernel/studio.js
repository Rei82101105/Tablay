const studio=$('#studio'), content=$('#studioContent')
bindPreferenceRows(studio)
let section='home',statusTimer,searchOrigin
const navPages=[
 ['home','主页外观','paint'],['search','基础搜索','lens'],['menu','右键菜单','context'],
 ['data','数据与备份','archive']
]
function statusText(text,error=false){
 if(!studio.open){if(error)msg(text);return}
 const label=$('#savedLabel')
 label.textContent=text;label.classList.toggle('error',error)
 clearTimeout(statusTimer)
 if(!error)statusTimer=setTimeout(()=>label.textContent='',2200)
}
let sectionMotion
function settings(page='home'){
 if(!navPages.some(([id])=>id===page))page='home'
 if(studio.open&&section===page)return
 hidePanel()
 const switching=studio.open&&page!==section
 section=page
 if(!studio.open){searchOrigin=null;findSetting.value='';studio.showModal();$('#studioClose').focus({preventScroll:true})}
 renderStudio()
 if(switching&&state.motion&&!reducedMotion.matches){
  sectionMotion?.cancel()
  sectionMotion=content.animate([{opacity:.55},{opacity:1}],{duration:120,easing:'ease-out'})
 }
}
const hasCorner=!!$('#cornerSettings')
const settingsKeywords={
 home:'背景 壁纸 纯色 青岚 雾蓝 渐变 纯白 纯黑 无壁纸 浅色 深色 明亮 预设 图片 遮罩 动画 动效 过渡'+(hasCorner?' 左下角 设置按钮 常驻':''),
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
findSetting.parentElement.title='搜索设置'
$('#studioTitle').title=$('.studioVersion').textContent.trim()
function placeSettingSearch(){
 const filter=findSetting.parentElement
 if(compactStudio.matches)$('#studioNav').before(filter)
 else $('#studioClose').before(filter)
}
placeSettingSearch()
compactStudio.addEventListener('change',placeSettingSearch)
findSetting.parentElement.insertAdjacentHTML('afterbegin',icon('lens'))
const controlPaths={
 home:[
  ['壁纸','.wallGrid [aria-pressed=true]','浅色 深色 明亮 纯色 渐变 无壁纸 '+[...Core.palettes.values()].map(p=>p.name).join(' ')],
  ['壁纸遮罩','#shadeLevel'],['图片与视频','#wallPick','本地 导入 mp4 webm'],
  ['动态壁纸','[data-scene]','渐变 潮汐 晚霞 极光'],['高斯模糊','#wallBlur'],
  ...(hasCorner?[['设置按钮','[name=pinSettings]','常驻 左下角 自动隐藏 始终显示']]:[]),
  ['设置风格','[name=windowsSettings]','设置界面 窗口 外观 Tablay Windows Win 风格'],['界面动效','[data-toggle=motion]','动画 过渡']
 ],
 search:[
  ['管理备选引擎','#engineSettings button, #engineSettings input','添加 自定义 回车 搜索引擎'],
  ...(Platform.showSource===false?[]:[['联想词来源','#suggestSource','搜索建议 关联词']]),
  ['面板高度','#suggestRows'],
  ['搜索框位置与大小','#editSearch','位置 大小 标志 编辑模式']
 ],
 menu:[['编辑模式','[data-menu=editMode]','右键菜单']],
 data:[['导出配置','#export','备份'],['导入配置','#import','恢复 迁移']],
}
function locateSetting(page,selector){
 settings(page)
 if(!selector)return
 let control=content.querySelector(selector)
 if(!control&&page==='home')control=$('#wallPick')
 if(!control)return
 control.scrollIntoView({block:'center',inline:'nearest'})
 control.focus({preventScroll:true})
 control.classList.add('settingMatch')
 setTimeout(()=>control.classList.remove('settingMatch'),1500)
}
function searchResults(nav,word){
 for(const [id,label,symbol] of navPages){
  const matches=controlPaths[id].filter(([title,,terms=''])=>(title+' '+terms).toLowerCase().includes(word))
  if(!matches.length){
   if(!(label+' '+settingsKeywords[id]).toLowerCase().includes(word))continue
   matches.push([''])
  }
  for(const [title,selector] of matches){
   const result=document.createElement('button')
   result.dataset.section=id
   result.textContent=label+(title?' › '+title:'')
   result.title=result.textContent
   result.insertAdjacentHTML('afterbegin',icon(symbol))
   result.onclick=()=>{
    // A collapsed result list would otherwise leave a rail of identical icons.
    if(compactStudio.matches){
     findSetting.blur()
     findSetting.value=''
     searchOrigin=null
     studioNav()
    }
    locateSetting(id,selector)
   }
   nav.append(result)
  }
 }
 $('#noSetting').hidden=!!nav.childElementCount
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
 b.innerHTML=icon(symbol)+'<span>'+esc(label)+'</span>'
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
 const wasSearching=s.classList.contains('results')
 s.classList.toggle('results',!!word)
 if(word){
  s.replaceChildren()
  return searchResults(s,word)
 }
 $('#noSetting').hidden=true
 if(wasSearching||!s.childElementCount)s.replaceChildren(...navPages.map(([id,name,symbol])=>sectionLink(id,name,symbol)))
 highlightSection(s,section)
}
function renderStudio(){
 studio.classList.remove('wallPeeking')
 studio.classList.toggle('winSettings',state.windowsSettings)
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
   state[key]=input.matches('select')?input.value==='1':input.checked
   if(!draw()){
    if(input.matches('select'))input.value=Number(state[key])
    else input.checked=state[key]
   }
   if(key==='windowsSettings')studio.classList.toggle('winSettings',state.windowsSettings)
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
 content.replaceChildren()
 $('#savedLabel').textContent=''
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
 content.innerHTML=PaperMedia.settingsHTML(paperRows)+
 '<div class="sectionTitle">界面与操作</div><div class="surface">'+
  choiceRow('windowsSettings','设置风格',{Tablay:false,Windows:true})+
 (hasCorner?choiceRow('pinSettings','设置按钮',{[matchMedia('(pointer:coarse)').matches?'隐藏':'悬停显示']:false,始终显示:true}):'')+
 flagRow('motion','界面动效',reducedMotion.matches?'已跟随系统减少动态效果。':'')+'</div>'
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
 PaperMedia.bind()
}
function dataPage(){
 content.innerHTML='<div class="surface backupActions">'+
  '<button id="export">'+icon('downfile')+'导出配置（JSON）</button>'+
  '<button id="import">'+icon('upload')+'导入配置</button>'+
  '</div><input type="file" id="backup" accept=".json" hidden>'+
  '<p class="backupWarning">备份不包含本地壁纸文件。</p>'
 $('#export').onclick=()=>{
  if(!ready)return statusText('配置未能读取，无法导出。原数据已保留。',true)
  const data=Core.exportConfig(state)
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
   const raw=await file.text()
   if(!e.target.isConnected||!studio.open)return
   const data=JSON.parse(raw)
   if(data?.schemaVersion===undefined)throw Error('请选择 Tablay 导出的配置文件')
   const old=state,next=Core.importConfig(data,old)
   const message='用备份中的搜索、外观和其他设置替换当前配置。'
   pop('导入预览','<p>'+message+'</p><small>保留本机壁纸文件，导入后可以撤销。</small>'+
    '<button id="apply" class="btn primary wide">确认导入</button>')
   $('#apply').onclick=()=>{
    state=next
    if(!save()){state=old;return}
    closeAfterApply()
    dlg.close()
    paint()
    msg('已导入',()=>{state=old;if(draw())$('#msg').hidden=true})
   }
  }catch(err){pop('无法导入','<p>'+esc(err.message)+'</p><small>原配置未改变。</small>')}
 }
}

function searchPage(){
 content.innerHTML='<div id="engineSettings"></div>'+Suggestions.preferences()+'<div class="sectionTitle">搜索框</div><div class="surface">'+
 row('位置与大小','','<button class="soft" id="editSearch" aria-label="进入编辑模式" title="进入编辑模式">'+icon('edit')+'</button>')+
 '</div>'
 $('#editSearch').onclick=editLayout
 Suggestions.bindPreferences()
 Engines.settings($('#engineSettings'))
}
