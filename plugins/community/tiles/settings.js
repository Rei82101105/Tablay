// Settings can outlive a render and can also open while Tiles is inactive.
// The session identity gates conversion and undo across source switches.
let activeTileSettings=null
function attachTileSettings(preview,planFolderGroups,edit){
 const session={preview,planFolderGroups,edit,width:0,updateLimit:null,release(){
  if(activeTileSettings===session)activeTileSettings=null
  session.preview=session.planFolderGroups=session.edit=session.updateLimit=session.showPinned=null
 }}
 activeTileSettings=session
 return session
}

// All extension tools resolve to local files. Via supplies the factories in
// its own script. A failed or incomplete install must not poison later retries.
function loadTileTool(name){
 return new Promise((resolve,reject)=>{
  const script=document.createElement('script')
  script.src='plugins/tiles/'+name+'.js'
  let factory
  script.connectTiles=tool=>{factory=tool}
  script.onload=script.onerror=()=>{
   script.remove()
   if(typeof factory==='function')resolve(factory)
   else reject(Error('无法载入磁贴工具 '+name))
  }
  document.head.append(script)
 })
}

let mediaEditors,loadingEditors,editorRequest
function editorClosed(dialog,signal){
 if(!dialog?.open||signal.aborted)return false
 return new Promise(resolve=>{
  function done(){
   signal.removeEventListener('abort',done)
   dialog.removeEventListener('close',done)
   resolve(!signal.aborted)
  }
  dialog.addEventListener('close',done)
  signal.addEventListener('abort',done)
 })
}
async function openTileEditor(kind,options){
 const {root,signal,current,section}=options
 if(signal.aborted)return
 const before=current()
 if(before==null)return
 if(!mediaEditors){
  // Retain only the last request if two clicks arrive before the local
  // script. Do not capture the mounted desktop in the cached factory.
  const request=editorRequest={}
  try{
   const factory=typeof tileEditors==='function'?tileEditors:
    await (loadingEditors??=loadTileTool('editors'))
   if(request!==editorRequest)return
   mediaEditors=factory()
  }catch{
   if(request!==editorRequest)return
   if(signal.aborted||!root.isConnected)return
   const dlg=make('dialog','uiSheet',root)
   dlg.textContent='无法打开磁贴编辑器，请检查安装包是否完整。'
   button(dlg,'关闭',()=>dlg.close(),'soft').textContent='关闭'
   dlg.onclose=()=>UIMotion.afterClose(dlg,()=>dlg.remove())
   UIMotion.show(dlg)
   return editorClosed(dlg,signal)
  }finally{
   if(request===editorRequest)loadingEditors=editorRequest=null
  }
 }
 if(signal.aborted||!root.isConnected||section&&!section.isConnected||current()!==before)return
 if(!root.querySelector('style.t-editor-sheet'))make('style','t-editor-sheet',root).textContent=mediaEditors.sheet
 const dialog=mediaEditors[kind](options,{make,button,UIMotion,TilePictures,pictureSizes,openTileVideo,styleTileFrame,
  liveTileGeometry,tileWallpaperWindows,paintLiveTiles,normalizeLiveGroup,liveEffects,liveOrders})
 return editorClosed(dialog,signal)
}

let editor
function loadWorkshop(){
 if(editor)return editor
 if(typeof tileWorkshop==='function')return editor=Promise.resolve(tileWorkshop(TileArt))
 return editor=loadTileTool('workshop').then(factory=>factory(TileArt)).catch(error=>{editor=null;throw error})
}
async function studioFor({owner,current,workshopOptions,commit,target}){
 if(document.querySelector('dialog.tileWorkshop[open]'))return
 const before=current()
 if(before==null)return
 const dialog=make('dialog','tileWorkshop uiSheet',document.body)
 Object.assign(dialog.style,{width:'min(1080px,96vw)',height:'min(754px,94dvh)',maxWidth:'96vw',maxHeight:'94dvh'})
 dialog.setAttribute('aria-label','磁贴工坊')
 dialog.onkeydown=e=>e.stopPropagation()
 // Remounts during an import or cross-tab source switch invalidate the draft.
 const watch=new MutationObserver(()=>{if(!owner.isConnected)dialog.close()})
 watch.observe(document.body,{childList:true,subtree:true})
 dialog.onclose=()=>{
  watch.disconnect()
  UIMotion.afterClose(dialog,()=>dialog.remove())
 }
 UIMotion.show(dialog)
 dialog.textContent='正在载入磁贴工坊…'
 try{
  const [open,options]=await Promise.all([loadWorkshop(),workshopOptions()])
  if(!dialog.open||!owner.isConnected||current()!==before){dialog.close();return}
  const base=readData(before)
  open({dialog,owner,target,...options,art:base.art,save:art=>{
   if(!dialog.open||!owner.isConnected||current()!==before)return '网站来源或布局已更改，请重新打开工坊。'
   const next=JSON.stringify({...base,art})
   if(next.length>options.layoutLimit)return '图标数据过大，请减少选择或降低描摹精度。'
   if(!commit(next,art))return '保存失败。请检查存储空间，或刷新后重试。'
   dialog.close()
   return ''
  }})
 }catch(error){
  console.error(error)
  dialog.textContent='无法打开磁贴工坊，请检查安装包是否完整。'
  button(dialog,'关闭',()=>dialog.close(),'soft').textContent='关闭'
 }
}
// The extractor and preview are fetched locally on the first explicit action.
let descriptionPanel
async function describe({access,sites,current,commit,signal}){
 if(!access||document.querySelector('dialog.tileDescriptions[open]'))return
 const initial=current()
 if(initial==null)return
 const dialog=make('dialog','tileDescriptions uiSheet',document.body)
 dialog.ariaLabel='补全书签简介'
 dialog.textContent='正在整理书签…'
 dialog.addEventListener('close',()=>UIMotion.afterClose(dialog,()=>dialog.remove()),{once:true})
 UIMotion.show(dialog)
 try{
  descriptionPanel??=loadTileTool('descriptions').catch(error=>{descriptionPanel=null;throw error})
  const [open,links]=await Promise.all([descriptionPanel,sites()])
  if(!dialog.open||signal?.aborted||current()!==initial)return dialog.close()
  const model=readData(initial)
  open(dialog,{...access,signal,links,notes:model.bookNotes||{},save(notes){
   if(current()!==initial)return '网站来源或布局已更改，请重新打开。'
   const next=JSON.stringify({...model,bookNotes:notes})
   if(next.length>access.layoutLimit)return '磁贴数据已接近容量上限，请少选一些网站。'
   if(!commit(next,notes))return '保存失败，请检查存储空间或刷新页面后重试。'
   dialog.close()
  }})
 }catch(error){
  console.error(error)
  dialog.textContent='无法打开简介面板，请检查安装包是否完整。'
  button(dialog,'关闭',()=>dialog.close(),'soft').textContent='关闭'
 }
}

render.paths=[
 ['磁贴布局','全屏 窗口 紧凑 面板 左侧列表 磁贴布局'],
 ['仅作为开始菜单','常驻 磁贴常驻 常驻磁贴 磁贴桌面 开始菜单'],
 ['磁贴工坊','打开工坊 导入图标 制作图标 品牌 标志 SVG 批量 图标颜色'],['磁贴大小','自适应 手动'],['磁贴边长','手动大小'],['图标大小','缩放'],['每组列数','三列 四列'],
 ['批量调整网站磁贴','网站磁贴 网站大小 双行书签 整行书签 方形图标 自动搭配 混排 批量调整磁贴'],['磁贴边角','微圆角 直角 大圆角 柔圆卡片 磁贴 通知'],
 ['磁贴背景','纯色背景 显示壁纸 实色背景 磁贴壁纸'],['半透明磁贴','磁贴材质 磁贴透明度 磁贴玻璃 毛玻璃 玻璃效果 降低模糊 磁贴实色 实色磁贴 磁贴风格 WinUI 磁贴'],['图标下方的名称','显示磁贴名称 图标名称 磁贴名称 网站名称'],['名称对齐','左对齐 居中'],['桌面遮罩','透明度 磁贴遮罩'],
 ['添加媒体磁贴','图片磁贴 添加图片 添加图片磁贴 视频磁贴 添加视频 添加视频磁贴 GIF 动图 动图磁贴 轮播 轮播磁贴'],
 ['分组闲置画面','动态磁贴 分组动画 分组 闲置 拼图 壁纸 翻转 立方体 分组动效'],
 ['补全书签简介','网站介绍 页面描述 批量 补全简介'],
 ['时间卡片','时钟'],['搜索卡片','搜索框'],['每行网站','全部网站'],['排列方式','全部网站 靠左 居中']
].map(([label,terms])=>[label,label==='半透明磁贴'?'#tileGlass':'[aria-label="'+label+'"]',terms])
render.settings=(host,{data,scope:sourceKey,active,change,select,startMode,current,workshopOptions,descriptions,previewGroups,editOnBoard,showMaterial,showPinned})=>{
 let model=readData(data)
 function group(title){
  make('h3','sectionTitle',host).textContent=title
  const surface=make('div','surface',host)
  surface.setAttribute('role','group')
  surface.setAttribute('aria-label',title)
  return surface
 }
 function setting(parent,label,tag='div'){
  const row=make(tag,'prefRow',parent)
  const title=make(tag==='label'?'span':'div','',row)
  make('b','',title).textContent=label
  return row
 }
 let activate
 if(startMode){
  const row=setting(group('使用方式'),'仅作为开始菜单','label')
  make('small','',row.firstChild).textContent='用开始按钮或快捷键打开和收起，也可按 Esc 收起。关闭此项后可设为常驻桌面。'
  const toggle=make('input','',row)
  toggle.type='checkbox'
  toggle.setAttribute('role','switch')
  toggle.setAttribute('aria-label','仅作为开始菜单')
  toggle.checked=startMode.menuOnly
  toggle.onchange=()=>{
   if(!startMode.set(toggle.checked))toggle.checked=!toggle.checked
   if(activate)activate.textContent=activate.ariaLabel=activate.title=toggle.checked?'打开开始菜单':'使用磁贴桌面'
  }
 }
 const dynamic=group('动态磁贴')
 const mediaRow=setting(dynamic,'图片、视频与轮播')
 make('small','',mediaRow.firstChild).textContent='选择本地素材，添加到一个分组。'
 const addMedia=button(mediaRow,'添加媒体磁贴',()=>openEditor('picture',addMedia),'soft')
 addMedia.textContent='添加媒体磁贴'
 const liveRow=setting(dynamic,'闲置时切换画面')
 const liveHint=make('small','',liveRow.firstChild)
 const groupChoice=make('select','',liveRow)
 groupChoice.setAttribute('aria-label','选择磁贴分组')
 const editLive=button(liveRow,'分组闲置画面',()=>openEditor('group',editLive),'soft')
 editLive.textContent='分组闲置画面'
 editLive.disabled=groupChoice.disabled=true
 liveRow.classList.add('t-live-setting')
 for(const control of [addMedia,editLive])control.setAttribute('aria-haspopup','dialog')
 const notice=make('small','t-setting-note',dynamic)
 notice.setAttribute('role','status')
 if(!editOnBoard||startMode?.disabled){
  addMedia.disabled=editLive.disabled=true
  notice.textContent='请先启用磁贴桌面，再编辑动态磁贴。'
 }
 let available=[],opening=false
 async function openEditor(kind,trigger){
  if(opening||current()==null)return
  opening=true
  notice.textContent=''
  try{
   if(!await editOnBoard(kind,groupChoice.selectedIndex,current))
    notice.textContent='磁贴来源或布局已变化，请重新打开设置。'
   const raw=current()
   if(raw==null)return
   model=readData(raw)
   refreshGroups()
   trigger.focus({preventScroll:true})
  }catch{
   notice.textContent='未能打开磁贴编辑器，请重试。'
  }finally{opening=false}
 }
 function showGroup(){
  const group=available[groupChoice.selectedIndex]
  editLive.disabled=addMedia.disabled||!group
  groupChoice.hidden=available.length<2
  liveHint.textContent=!group?'先固定网站或添加媒体磁贴，再为分组设置闲置画面。':
   (available.length===1?(group.name||'第 1 组')+' · ':'')+
   (group.live?'已开启 · '+liveEffects[group.live.effect]:'尚未开启。可透出壁纸或显示媒体拼图。')
 }
 groupChoice.onchange=showGroup
 const appearance=group('磁贴外观')
 const sizesRow=setting(appearance,'网站磁贴')
 const sizeSummary=make('small','',sizesRow.firstChild)
 const sizeChoice=button(sizesRow,'批量调整网站磁贴',()=>{
  batch.hidden=!batch.hidden
  sizeChoice.setAttribute('aria-expanded',String(!batch.hidden))
  if(!batch.hidden)batch.scrollIntoView({block:'nearest'})
 },'soft')
 sizeChoice.textContent='批量调整'
 sizeChoice.disabled=true
 sizeChoice.setAttribute('aria-expanded','false')
 const batch=make('div','t-size-options',appearance)
 batch.hidden=true
 batch.setAttribute('role','group')
 batch.setAttribute('aria-label','批量调整网站磁贴')
 const scope=make('small','',batch)
 // Keep the target of a pending action across unrelated tab updates, but
 // never apply an array index from one library to another. Unopened sample
 // groups have temporary IDs, so only resume an identical preview there.
 const resume=host.previousView?.sourceKey===sourceKey?host.previousView:null
 // A group can contain only clocks, search cards or pictures. Reuse a
 // card fingerprint only when it identifies one group in both snapshots.
 const cardKey=g=>g.pins.length&&g.pins.every(p=>p.card)?JSON.stringify(g.pins.map(p=>p.media||p.card)):''
 function uniqueCards(groups,key){
  const index=groups.findIndex(g=>cardKey(g)===key)
  return index>=0&&groups.findLastIndex(g=>cardKey(g)===key)===index?index:-1
 }
 host.captureSettings=()=>{
  const index=groupChoice.selectedIndex,g=available[index]
  if(!g)return resume
  const id=model.groups&&(g.sourceFolder||g.pins.find(p=>p.uid)?.uid)
  const key=model.groups&&!id&&cardKey(g)
  const cards=key&&uniqueCards(available,key)===index?key:null
  return {sourceKey,index,id,cards,preview:!model.groups&&available.map(x=>x.name),batch:!batch.hidden}
 }
 if(resume?.batch){batch.hidden=false;sizeChoice.setAttribute('aria-expanded','true')}
 const choices=make('div','t-size-choices',batch)
 const outcome=make('div','t-size-outcome',batch)
 outcome.setAttribute('role','status')
 function changeSizes(size,label){
  const before=current()
  if(before==null)return
  const next=readData(before)
  // A dormant board can contain outdated pins or have newly imported
  // sites. Resize the same projected pins that were counted in the preview.
  if(!active&&next.groups)next.groups=structuredClone(available)
  applySiteSize(next,size)
  if(!change(JSON.stringify(next),{edit:true}))return
  const after=current()
  if(after==null||before===after)return
  model=readData(after)
  refreshGroups()
  outcome.textContent='已应用「'+label+'」。'
  const undo=button(outcome,'撤销本次调整',()=>{
   if(current()!==after){outcome.textContent='磁贴已更改，原布局未覆盖。';return}
   if(!change(before))return
   model=readData(before)
   refreshGroups()
   outcome.textContent='已撤销本次调整。'
   sizeChoice.focus({preventScroll:true})
  },'soft')
  undo.textContent='撤销本次调整'
  // The applied size is disabled when the examples are refreshed. Keep
  // keyboard navigation in the same task by focusing its next action.
  undo.focus()
 }
 function refreshBatch(){
  const plan=tileBatchPlan(available),size=siteSize({...model,groups:available})
  sizeChoice.disabled=!plan.count
  const allRows=plan.count&&plan.pins.every(p=>isBookmark(p.size))
  const captions=plan.pins.some(p=>!isBookmark(p.size)&&p.size!=='s')
  labelHint.textContent=allRows?'当前都是书签行，书签行始终显示名称。可在「批量调整」中改为方形图标。':
   '书签行始终显示名称，小磁贴不显示。'+(captions?'':'当前仅预设名称和对齐方式。')
  const first=plan.pins[0]?.size
  const style=bulkSizes[size]||(plan.pins.every(p=>p.size===first)?siteSizes[first]:'混排')
  sizeSummary.textContent=plan.count?'当前'+style+' · '+plan.count+' 项':'还没有固定的网站或文件夹。'
  scope.textContent='统一调整当前来源中已固定的网站和文件夹，共 '+plan.count+' 项。文件夹内的内容、媒体和卡片保持不变。'
  choices.replaceChildren()
  tileBatchButtons(choices,plan,changeSizes)
  const mixed=model.mixedPins?'恢复原有混排':'自动搭配'
  const mix=button(choices,mixed,()=>changeSizes('mixed',mixed))
  mix.textContent=mixed
  mix.disabled=!plan.count||style==='混排'&&!model.mixedPins
 }
 let groupRequest=0,bindSizeLimit
 async function refreshGroups(){
  const request=++groupRequest
  const raw=current()
  if(raw==null)return
  refreshMaterial()
  bindSizeLimit?.()
  try{
   const groups=active&&model.groups?model.groups:await previewGroups()
   const latest=current()
   if(request!==groupRequest||latest==null)return
   // An appearance change can save a fresh record without scheduling a
   // preview. Re-read it, keeping the last user selection while we wait.
   if(latest!==raw)return refreshGroups()
   const selection=groupChoice.selectedIndex
   available=groups
   groupChoice.disabled=!groups.length
   const names=new Set(groups.map(g=>g.name))
   groupChoice.replaceChildren(...groups.map((g,i)=>new Option(g.name?
    (names.size<groups.length?(i+1)+' · ':'')+g.name:'第 '+(i+1)+' 组',String(i))))
   if(groups[selection])groupChoice.selectedIndex=selection
   else if(selection===-1&&resume){
    const index=resume.id?groups.findIndex(g=>g.sourceFolder===resume.id||g.pins.some(p=>p.uid===resume.id)):
     model.groups&&resume.cards?uniqueCards(groups,resume.cards):
     !model.groups&&resume.preview?.length===groups.length&&groups.every((g,i)=>g.name===resume.preview[i])?resume.index:-1
    if(index>=0)groupChoice.selectedIndex=index
   }
   showGroup()
   refreshBatch()
  }catch{
   if(request===groupRequest&&current()!=null)notice.textContent='无法读取磁贴分组，请重新打开设置。'
  }
 }
 choice('磁贴布局','tileFrame',[['全屏','full'],['窗口','panel']],value=>{
  if(active)activeTileSettings?.preview('tileFrame',value)
 },appearance)
 choice('磁贴边角','bookCorners',[['微圆角','round'],['直角','square'],['大圆角','large'],['柔圆卡片','soft']],value=>{
  if(active)activeTileSettings?.preview('bookCorners',value)
 },appearance)
 const glass=setting(appearance,'半透明磁贴')
 const glassHint=make('small','t-glass-state',glass.firstChild)
 glassHint.id='tileGlassState'
 make('span','t-glass-normal',glassHint).textContent='Tablay 使用实色。WinUI 默认使用毛玻璃，开启后更通透、模糊更轻。'
 make('span','t-glass-off',glassHint).textContent='浏览器不支持毛玻璃，当前使用实色。'
 make('span','t-glass-reduced',glassHint).textContent='系统已减少透明度，当前使用实色。'
 make('span','t-glass-forced',glassHint).textContent='系统已启用高对比度，当前使用实色。'
 const glassToggle=make('input','',glass)
 glassToggle.type='checkbox'
 glassToggle.setAttribute('role','switch')
 glassToggle.setAttribute('aria-label','半透明磁贴')
 glassToggle.setAttribute('aria-describedby',glassHint.id)
 glassToggle.disabled=document.documentElement.dataset.ui!=='windows'
 glassToggle.checked=!glassToggle.disabled&&model.glass==='clear'
 glassToggle.onchange=()=>{
  const value=glassToggle.checked?'clear':'classic'
  if(change(JSON.stringify({...model,glass:value}),{refresh:false})){
   model.glass=value
   if(active)activeTileSettings?.preview('glass',value)
  }
  glassToggle.checked=model.glass==='clear'
 }
 // Search and the Home link land on the action that is available now.
 const styleLink=showMaterial&&button(glassHint,'界面风格',showMaterial,'t-style-link')
 if(styleLink)styleLink.textContent='界面风格'
 const target=glassToggle.disabled&&styleLink?styleLink:glassToggle
 target.id='tileGlass'
 const title=glass.querySelector('b')
 const caption=make('label','',title.parentElement)
 caption.htmlFor=target.id
 caption.append(title)
 glass.firstChild.prepend(caption)
 const backdrop=choice('磁贴背景','tileBackground',[['跟随界面风格','auto'],['纯色背景','solid'],['显示壁纸','wallpaper']],value=>{
  if(active)activeTileSettings?.preview('tileBackground',value)
  shadeRow.dataset.tileBackground=value
 },appearance)
 const hint=make('small','',backdrop.firstChild)
 hint.id='tileBackgroundHint'
 hint.textContent='跟随时，Tablay 使用纯色背景，WinUI 显示壁纸。'
 backdrop.lastElementChild.setAttribute('aria-describedby',hint.id)
 let catalogRow
 function refreshMaterial(){
  const catalog=active&&activeTileSettings?.catalog
  if(catalog&&!catalogRow){
   catalogRow=setting(appearance,'当前为「全部网站」')
   make('small','',catalogRow.firstChild).textContent='此视图使用默认材质和遮罩。'
   button(catalogRow,'查看已固定的磁贴',showPinned,'soft').textContent='查看已固定'
  }
  if(catalogRow)catalogRow.hidden=!catalog
 }
 refreshMaterial()
 if(workshopOptions){
  const row=setting(appearance,'磁贴工坊')
  make('small','',row.firstChild).textContent='实验性功能。按域名批量制作图标，仅用于当前来源的磁贴。'
  button(row,'磁贴工坊',()=>studioFor({owner:host,current,workshopOptions,commit(next){
   if(!change(next,{edit:true}))return false
   model=readData(current()??next)
   refreshMaterial()
   bindSizeLimit?.()
   return true
  }}),'soft').textContent='打开工坊'
  if(descriptions){
   const notes=setting(appearance,'书签简介')
   make('small','',notes.firstChild).textContent='从网页获取简介，保留手写内容。'
   button(notes,'补全书签简介',()=>describe({access:descriptions,current,sites:async()=>(await workshopOptions()).sites,
    commit(next){
     if(!change(next,{edit:true}))return false
     model=readData(next)
     return true
    }}),'soft').textContent='补全简介'
  }
 }
 const panel=group('磁贴布局')
 function choice(label,key,values,changed,parent=panel){
  const row=setting(parent,label)
  const picker=make('select','',row)
  picker.setAttribute('aria-label',label)
  for(const [text,value] of values)picker.add(new Option(text,String(value)))
  picker.value=String(model[key])
  picker.onchange=()=>{
   const value=values[picker.selectedIndex]?.[1]
   if(value!==undefined&&change(JSON.stringify({...model,[key]:value}),{refresh:!changed})){
    model[key]=value
    changed?.(value)
    if(active&&key==='columns'){
     refreshMaterial()
     bindSizeLimit?.()
    }
   }
   picker.value=String(model[key])
  }
  return row
 }
 function range(label,key,min,max,unit,initial){
  const row=make('div','prefRow t-range t-'+key,panel)
  const title=make('label','',row)
  make('b','',title).textContent=label
  title.style.marginRight='auto'
  const reset=initial===undefined?null:button(row,'恢复默认',()=>commit(initial),'soft rangeReset')
  if(reset){
   reset.type='button'
   reset.textContent='恢复默认'
   reset.title=label+'恢复为 '+initial+unit
  }
  const slider=make('input','',row)
  title.htmlFor=slider.id='tileRange-'+key
  slider.type='range'
  slider.min=min
  slider.max=max
  slider.setAttribute('aria-label',label)
  slider.style.cssText='margin:0;accent-color:var(--accent);width:var(--range-width,min(42%,248px));min-width:0'
  const value=make('output','',row)
  value.style.cssText='width:48px;text-align:right;font-variant-numeric:tabular-nums'
  const display=n=>{
   slider.value=n
   n=slider.valueAsNumber
   // Independent plugin: the native slider also works with older hosts.
   slider.classList.add('settingRange')
   slider.style.setProperty('--range-fill',100*(n-min)/Math.max(1,slider.max-min)+'%')
   value.textContent=n+unit
   slider.setAttribute('aria-valuetext',n+unit)
   if(reset)reset.disabled=n===initial
  }
  // A column or batch edit can remount the board while this control stays
  // open. Bind to the current view, not the detached one from first render.
  if(key==='size'&&active)bindSizeLimit=()=>{
   const view=activeTileSettings
   if(!view)return
   view.updateLimit=()=>{
    if(!row.isConnected){view.updateLimit=null;return}
    slider.max=Math.min(max,Math.max(min,Math.floor(((view.width||Infinity)+4)/model.columns-4)))
    display(model.size)
   }
   view.updateLimit()
  }
  display(model[key])
  slider.oninput=()=>{
   const n=slider.valueAsNumber
   display(n)
   if(active)activeTileSettings?.preview(key,n)
  }
  slider.onchange=()=>commit(slider.valueAsNumber)
  function commit(n){
   if(change(JSON.stringify({...model,[key]:n}),{refresh:false}))model[key]=n
   display(model[key])
   if(active)activeTileSettings?.preview(key,model[key])
  }
  slider.onpointercancel=()=>{
   display(model[key])
   if(active)activeTileSettings?.preview(key,model[key])
  }
  return row
 }
 choice('磁贴大小','auto',[['自适应',true],['手动',false]],auto=>{
  sizeRow.hidden=auto
  if(active)activeTileSettings?.updateLimit?.()
  if(active)activeTileSettings?.preview('auto',auto)
 })
 const sizeRow=range('磁贴边长','size',48,150,'px')
 sizeRow.hidden=model.auto
 range('图标大小','scale',70,160,'%')
 choice('每组列数','columns',[['3 列',3],['4 列',4]])

 const labelRow=setting(panel,'图标下方的名称','label')
 const labelHint=make('small','',labelRow.firstChild)
 labelHint.id='tileLabelsHint'
 const labels=make('input','',labelRow)
 labels.type='checkbox'
 labels.setAttribute('role','switch')
 labels.setAttribute('aria-label','图标下方的名称')
 labels.setAttribute('aria-describedby',labelHint.id)
 labels.checked=model.labels
 labels.onchange=()=>{
  const value=labels.checked
  if(change(JSON.stringify({...model,labels:value}),{refresh:false})){
   model.labels=value
   alignment.hidden=!value
   if(active)activeTileSettings?.preview('labels',value)
  }
  labels.checked=model.labels
 }
 const alignment=choice('名称对齐','labelAlign',[['靠左','left'],['居中','center']],value=>{
  if(active)activeTileSettings?.preview('labelAlign',value)
 })
 alignment.hidden=!model.labels
 alignment.lastElementChild.setAttribute('aria-describedby',labelHint.id)
 const shadeRow=range('桌面遮罩','shade',0,100,'%',defaultShade)
 shadeRow.dataset.tileBackground=model.tileBackground
 make('small','t-wash-note',shadeRow.firstChild).textContent='显示壁纸时生效'
 const cards=group('卡片')
 for(const [key,label] of [['timeCard','时间卡片'],['searchCard','搜索卡片']]){
  const row=setting(cards,label)
  const picker=make('select','',row)
  picker.setAttribute('aria-label',label)
  for(const [name,id] of [...stylesFor(key),['关闭','off']])picker.add(new Option(name,id))
  picker.value=model[key]
  picker.onchange=()=>{
   const next={...model,[key]:picker.value}
   if(next.groups&&picker.value!=='off')next.groups=next.groups.map(g=>Array.isArray(g?.pins)?
    {...g,pins:g.pins.map(p=>p?.card===key?{...p,style:picker.value}:p)}:g)
   if(change(JSON.stringify(next))){
    model=readData(current()??JSON.stringify(next))
    refreshGroups()
   }
   picker.value=model[key]
  }
 }
 if(active&&activeTileSettings){
  const row=setting(panel,'桌面文件夹')
  const prompt=make('div','',panel)
  prompt.setAttribute('aria-live','polite')
  // Only the active source can be converted. Keep one exact, session-local
  // snapshot, and reject an old preview after other edits or a new render.
  const snapshot=()=>current?current():JSON.stringify(model)
  let recent
  function cancel(text=''){
   prompt.replaceChildren()
   start.disabled=false
   if(recent&&(snapshot()!==recent.after||activeTileSettings!==recent.owner))recent=null
   if(text)make('small','',prompt).textContent=text
   if(recent)button(prompt,'撤销本次转换',()=>{
    if(snapshot()!==recent.after||activeTileSettings!==recent.owner)return cancel('磁贴已更改，原布局未覆盖。')
    if(!change(recent.before))return
    model=readData(recent.before)
    refreshGroups()
    recent=null
    cancel('已撤销本次转换。')
    start.focus({preventScroll:true})
   },'soft').textContent='撤销本次转换'
  }
  const start=button(row,'将文件夹转为分组',()=>{
   prompt.replaceChildren()
   const before=snapshot(),owner=activeTileSettings
   if(before==null||!owner)return cancel('磁贴已更改，请重新打开设置。')
   const plan=owner.planFolderGroups()
   const note=make('p','',prompt)
   start.disabled=true
   if(!plan.count){
    note.textContent='没有包含网站的文件夹。'
    button(prompt,'关闭',()=>cancel(),'soft').textContent='关闭'
    return
   }
   note.textContent='将 '+plan.total+' 个网站按文件夹名称固定为 '+plan.count+' 个分组，包含子文件夹和未固定的网站。桌面和网页导航保持不变。转换后可在本页撤销。'
   button(prompt,'确认转换',()=>{
    if(snapshot()!==before||activeTileSettings!==owner)return cancel('磁贴已更改，请重新预览。')
    const next={...model,groups:plan.groups,folders:plan.folders}
    if(!change(JSON.stringify(next)))return
    const after=snapshot()
    model=readData(after)
    refreshGroups()
    if(after!==before)recent={before,after,owner:activeTileSettings}
    else if(recent?.after===after)recent.owner=activeTileSettings
    cancel('已转换为 '+plan.count+' 个分组。')
   },'soft').textContent='确认转换'
   button(prompt,'取消',()=>cancel(),'soft').textContent='取消'
  },'soft')
  start.textContent='将文件夹转为分组'
 }
 const options=group('全部网站')
 const line=setting(options,'每行网站')
 const listHint=make('small','',line.firstChild)
 listHint.id='tileListHint'
 listHint.textContent='仅影响「全部网站」。窗口较窄时会自动减少列数。'
 const columns=make('select','',line)
 columns.setAttribute('aria-label','每行网站')
 columns.setAttribute('aria-describedby',listHint.id)
 for(let i=0;i<=10;i++)columns.add(new Option(i?i+' 个':'自动',i))
 columns.value=model.listColumns
 columns.onchange=()=>{
  const listColumns=Number(columns.value)
  if(change(JSON.stringify({...model,listColumns}),{refresh:false})){
   model.listColumns=listColumns
   if(active)activeTileSettings?.preview('listColumns',listColumns)
  }
  columns.value=model.listColumns
 }
 choice('排列方式','left',[['居中',false],['靠左',true]],value=>{
  if(active)activeTileSettings?.preview('left',value)
 },options)
 if(!active){
  const label=startMode?.menuOnly?'打开开始菜单':'使用磁贴桌面'
  activate=button(host,label,select,'soft t-activate')
  activate.textContent=label
 }
 host.layoutReady=refreshGroups()
 return host.layoutReady
}
