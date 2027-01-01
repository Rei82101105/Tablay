// Only browser-renderable projects need a player. Older records keep their saved poster.
icons.wallMonitor=symbol20('M3.2 2.4h13.6q1.6 0 1.6 1.6v9.6q0 1.6-1.6 1.6H3.2q-1.6 0-1.6-1.6V4q0-1.6 1.6-1.6ZM10 15.2v3.2m-3.2 0h6.4M8.4 6.4l4 2.4-4 2.4Z')
registerPlugin('wallengine',(()=>{
 const status=new WeakMap()
 function dynamic(item){
  const project=item?.project
  return !!(project?.browser&&project.live&&(project.ref||project.file||project.temporary))
 }
 function describe(item){
  const project=item?.project
  if(!project)return ''
  const label=project.clip?'场景视频':WallpaperProjects.types[project.kind]||'本地项目'
  const detail=project.live?(status.get(item)||'静态预览'):project.poster?'仅封面':''
  return 'Wallpaper Engine · '+label+(detail?' · '+detail:'')
 }
 function report(item,text){
  if(PaperMedia.record!==item)return
  status.set(item,text)
  const label=$('#wallKind')
  if(label)label.textContent=describe(item)
  // Recheck after the slot reports readiness or falls back to a poster.
  if(state.uiAccent.mode==='wallpaper')queueMicrotask(TablayAccent.wallpaperChanged)
  if(document.querySelector('#weWait:not([hidden])'))queueMicrotask(ProjectLibrary.changed)
 }
 let movie
 function playback(item,paused,image,layer){
  if(dynamic(item)){
   ProjectPlayback.layout(image,ProjectPrefs.get(item.project.key))
   ProjectPlayer.playback(item,paused,report)
  }else{
   ProjectPlayer.clear()
   const video=item?.project&&item.video&&layer?.querySelector('video')
   if(!video)movie=null
   else if(movie?.el!==video)movie={el:video}
   ProjectPlayback.bind(item?.project?.key,movie,image,paused)
  }
  ProjectLibrary.changed()
 }
 const provider={
  describe,playback,dynamic,prepare:ProjectPlayer.prime,currentVideo:ProjectPlayer.currentVideo,sleep:ProjectPlayer.sleep,
  schedule:ProjectLibrary.changed,effects:ProjectPlayer.effects,supersede:ProjectPlayer.supersede
 }
 function sync(on){
  PaperMedia.watch(provider,on)
  if(!on)ProjectLibrary.reset()
 }
 function homeTools(root){
  const pick=root.querySelector('#wallPick')
  if(!pick||privateHost||Core.via)return
  const button=document.createElement('button')
  button.id='wallQuickProjects'
  button.className='soft'
  button.title='Wallpaper Engine · 本地项目'
  button.innerHTML=icon('wallMonitor')+'壁纸引擎'
  button.onclick=()=>settings('wallengine')
  pick.before(button)
 }
 function page(el){
  if(!enabled('wallengine')){
   el.innerHTML='<button class="soft" id="enableWallEngine">启用壁纸引擎</button>'
   $('#enableWallEngine').onclick=()=>changePower('wallengine',true)
   return
  }
  if(ProjectLibrary.reattach(el))return
  el.innerHTML=ProjectLibrary.html()
  PaperMedia.bindCurrent()
  $('#wallPause').title='暂停或继续播放壁纸 · Alt + Shift + P'
  $('#wallPause').setAttribute('aria-keyshortcuts','Alt+Shift+P')
  ProjectLibrary.mount($('#wallWEPanel'))
 }
 const configuration={
  async describePaper(item){
   if(item?.project&&installed('wallengine'))return {kind:'project',project:await ProjectLibrary.exportBackup(item)}
  },
  async previewConfig({next,paper,ask,notes}){
   if(paper?.kind!=='project'||privateHost)return
   const library=Core.active(next,'wallengine')&&typeof ProjectLibrary!=='undefined'&&ProjectLibrary
   const project=library&&library.restorePlan(paper.project)
   if(project?.valid){
    const steam=project.permission?await SteamWallpapers.access():'unsupported'
    const request=steam==='prompt'?{origins:['file:///*']}:null
    ask('project',request?'读取本地文件，在 '+SteamWallpapers.provider+' 和已授权目录中查找壁纸':'在本机已授权的壁纸库中查找原项目',request)
    if(steam==='details')notes.push('自动查找 '+SteamWallpapers.provider+' 壁纸需在扩展详情中开启「允许访问文件网址」。')
    return {media:tx=>tx.selected.has('project')?library.restoreBackup(paper.project,tx.current,tx.projectPreferences):{error:'已跳过查找原壁纸项目。'}}
   }
   return {media:()=>({error:library?'无法识别原壁纸项目。':'壁纸引擎未安装或未启用。'})}
  },
  async exportConfig(data,warnings){
   if(privateHost||!installed('wallengine'))return
   try{
    const prefs=await ProjectLibrary.exportPreferences()
    if(prefs)data.projectPreferences=prefs
   }catch{warnings.push('未能导出本机壁纸库偏好。')}
  },
  importConfig(next,data){
   // Explicit media replacement is previewed and staged by the host.
   if(data?.paperBackup?.version===1)return
   if(PaperMedia.record?.project||state.wall&&!PaperMedia.scene(state.wall)&&!PaperMedia.record)
    next.wallengine=state.wallengine&&next.wallengine
  },
  restoreSettings(data,tx,paper){
   if(!privateHost&&data.projectPreferences&&Core.installed(tx.next,'wallengine'))
    return ProjectLibrary.stagePreferences(data.projectPreferences,tx,paper)
  }
 }
 return {configuration,paperShortcut:'phoneWallEngine',settings:page,homeTools,sync,paths:[
  ['本机壁纸库','#weBrowse','壁纸库 本地壁纸库 本地壁纸项目 Wallpaper Engine 创意工坊 视频 场景 网页 搜索 收藏 轮播'],
  ['调整壁纸','#weTune','播放 原声 音量 场景音乐 音乐响应 共享音频 频谱 鼠标互动 帧率 速度 画面设置 翻转 位置 作者设置 昼夜切换 时间段 自定义背景 暂停 Alt Shift P'],
  ['选择项目目录','#wallProject','本地文件夹 Steam 扫描'],
  ['自动查找壁纸','#weAuto','自动扫描 本地授权 Steam 文件访问']
 ]}
})())
