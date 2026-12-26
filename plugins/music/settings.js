let playerReady
function loadPlayer(){
 if(!playerReady)playerReady=new Promise((resolve,reject)=>{
  const script=document.createElement('script')
  script.src='plugins/music/player.js'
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
function syncMusic(on,present){
 if(!present)window.TablayMusic?.dispose()
 else if(on)loadPlayer().then(player=>player.sync(enabled('music'))).catch(()=>statusText('无法加载音乐模块，请刷新重试',true))
 else window.TablayMusic?.sync(false)
}
registerPlugin('music',{settings:musicPage,sync:syncMusic,
 paths:[['播放音量','.bgm-level input'],['本地歌单','[data-bgm=add]','音频'],['播放模式','[data-bgm=mode]'],['播放器样式','[data-bgm=compact][aria-pressed=true]','唱片图标 播放控件']]
})
