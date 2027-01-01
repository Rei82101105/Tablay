function wallpaperPage(el){
 if(!enabled('wallpaper')){
  el.innerHTML='<button class="soft" id="enableWallpaper">启用在线壁纸库</button>'
  $('#enableWallpaper').onclick=()=>changePower('wallpaper',true)
  return
 }
 el.innerHTML=Wallpaper.settingsHTML()
 Wallpaper.bind()
}
registerPlugin('wallpaper',{paperShortcut:'phoneWallPlugin',settings:wallpaperPage,sync:Wallpaper.sync,
 paths:Wallpaper.paths,configuration:Wallpaper.configuration})
