// All project UI and live playback belong to this module, including the home shortcut.
icons.wallMonitor=symbol20('M3.2 2.4h13.6q1.6 0 1.6 1.6v9.6q0 1.6-1.6 1.6H3.2q-1.6 0-1.6-1.6V4q0-1.6 1.6-1.6ZM10 15.2v3.2m-3.2 0h6.4M8.4 6.4l4 2.4-4 2.4Z')
registerPlugin('wallengine',(()=>{
 const provider={
  describe:WallpaperEngine.describe,playback:WallpaperEngine.playback,
  dynamic:WallpaperEngine.dynamic,schedule:ProjectLibrary.changed,effects:ProjectPlayer.effects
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
  el.innerHTML='<div class="surface wallTools">'+PaperMedia.currentHTML()+
   '<p id="wallNote" role="status"></p>'+ProjectLibrary.html()+'</div>'
  PaperMedia.bindCurrent()
  ProjectLibrary.mount($('#wallWEPanel'))
 }
 Core.adapters.push({importConfig(next){
  if(PaperMedia.record?.project||state.wall&&!PaperMedia.scene(state.wall)&&!PaperMedia.record)
   next.wallengine=state.wallengine&&next.wallengine
 }})
 return {paperShortcut:'phoneWallEngine',settings:page,homeTools,sync,paths:[
  ['本地壁纸项目','#wallProject','Wallpaper Engine 创意工坊 视频 场景 网页 搜索'],
  ['选择项目目录','#wallProject','本地文件夹 Steam 扫描'],
  ['自动查找壁纸','#weAuto','自动扫描 本地授权 Steam 文件访问']
 ]}
})())
