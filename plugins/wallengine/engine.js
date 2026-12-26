// Browsers cannot read Steam's registry or execute Wallpaper Engine. A
// user-installed native messaging host is the only link to that application.
// There is no web server and no untrusted project code runs in this page.
const WallpaperEngine=(()=>{
 const name='io.tablay.wallpaper',permission={permissions:['nativeMessaging']}
 const supported=()=>Platform.extension&&!Core.via&&!privateHost&&!!Platform.api?.runtime?.id
 const allowed=()=>supported()?Platform.api.permissions.contains(permission).catch(()=>false):false
 const request=()=>Platform.api.permissions.request(permission)
 const missing='尚未授权本机连接。'
 const refresh='已授权，但浏览器还未更新连接权限。请刷新此标签页后重试。'
 const decode=encoded=>Uint8Array.fromBase64?Uint8Array.fromBase64(encoded):Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))
 function failure(reason=''){
  const error=(code,message)=>Object.assign(Error(message),{code})
  if(/not found|no such native/i.test(reason))return error('missing','未找到本机壁纸助手。')
  if(/forbidden|not allowed|access.*denied|blocked/i.test(reason))return error('forbidden','浏览器拒绝了连接。请核对扩展目录和浏览器策略。')
  if(/exited|closed/i.test(reason))return error('exited','壁纸助手已退出，请重试连接。')
  if(/failed to start|could not start/i.test(reason))return error('start','无法启动壁纸助手，请检查程序是否被移动或拦截。')
  return error('communication','与壁纸助手通信失败，请重试连接。')
 }

 // Edge can keep the old runtime object after granting nativeMessaging.
 // Load one inert, same-extension document only after confirming the grant.
 // Keep that context for the lifetime of its native ports, including video.
 let channel,epoch=0
 function dropChannel(){
  epoch++
  channel?.dispose()
  channel=null
 }
 async function nativeRuntime(){
  const api=Platform.api
  if(typeof api.runtime.connectNative==='function')return api.runtime
  const current=epoch
  if(!await allowed()||current!==epoch)throw Error(missing)
  if(channel)return channel.ready
  const frame=document.createElement('iframe')
  frame.hidden=true
  frame.src=api.runtime.getURL('plugins/wallengine/channel.html')
  let dispose
  const ready=new Promise((resolve,reject)=>{
   const timer=setTimeout(dropChannel,4000)
   dispose=()=>{
    clearTimeout(timer)
    frame.onload=frame.onerror=null
    frame.remove()
    reject(Error(refresh))
   }
   frame.onerror=dropChannel
   frame.onload=()=>{
    try{
     const other=frame.contentWindow
     const runtime=(other.browser||other.chrome)?.runtime
     if(runtime?.id===api.runtime.id&&typeof runtime.connectNative==='function'){
      clearTimeout(timer)
      resolve(runtime)
      return
     }
    }catch{}
    dropChannel()
   }
  })
  channel={ready,dispose}
  document.body.append(frame)
  return ready
 }
 if(supported())Platform.api.permissions.onRemoved?.addListener(removed=>{
  if(removed.permissions?.includes('nativeMessaging')){
   if(typeof ProjectPlayer!=='undefined')ProjectPlayer.shutdown(true)
   cancelNative()
   stopLive()
   dropChannel()
  }
 })
 function connect(){
  if(!supported())throw Error(missing)
  const waiters=new Map()
  let seq=0,port,closed=false,stopping=false
  function close(reason=Error('本机连接已关闭。')){
   if(closed)return
   closed=true
   for(const {reject,timer} of waiters.values()){
    clearTimeout(timer)
    reject(reason)
   }
   waiters.clear()
   // Revoking the permission may already have destroyed the owning frame.
   try{port?.disconnect()}catch{}
  }
  function bind(runtime){
   try{port=runtime.connectNative(name)}catch(err){throw failure(err.message)}
   port.onDisconnect.addListener(()=>close(failure(runtime.lastError?.message||port.error?.message)))
   port.onMessage.addListener(message=>{
    const item=waiters.get(message.seq)
    if(!item)return
    // Only complete frames may reach the decoder. Keep the original request
    // timeout across all parts, and discard late replies after cancellation.
    if(message.more&&!message.error){
     (item.parts??=[]).push(message.value)
     return
    }
    waiters.delete(message.seq)
    clearTimeout(item.timer)
    if(message.error)item.reject(Error(message.error))
    else if(item.parts){
     item.parts.push(message.value)
     item.resolve(item.parts.join(''))
    }else item.resolve(message.value)
   })
  }
  async function call(op,params={},limit=16000){
   if(!port&&!closed){
    const runtime=await nativeRuntime()
    if(!port&&!closed)bind(runtime)
   }
   if(closed)throw Error('本机连接已关闭。')
   return new Promise((resolve,reject)=>{
    const n=++seq
    const timer=setTimeout(()=>{
     waiters.delete(n)
     reject(Error('本机程序没有响应，请重新扫描。'))
     close()
    },limit)
    waiters.set(n,{resolve,reject,timer})
    try{port.postMessage({op,seq:n,...params})}catch(err){close(failure(err.message))}
   })
  }
  function stop(){
   if(closed||stopping)return
   if(!port)return close()
   stopping=true
   call('stop',{},15000).catch(()=>{}).finally(close)
  }
  return {call,close,stop}
 }
 async function scan(port,valid){
  const first=await port.call('scan',{},60000)
  const items=first.items
  while(items.length<first.total&&valid()){
   const page=await port.call('page',{offset:items.length})
   if(!page.items.length)break
   items.push(...page.items)
  }
  if(valid()&&items.some(p=>p.mime))await ProjectVideo.attach()
  for(const project of items)project.native=true
  return first
 }
 async function read(id,valid,progress,cover=false,scene=false){
  const port=connect(),chunks=[]
  try{
   let offset=0
   while(valid()){
    const part=await port.call(cover?'cover':scene?'scene':'read',{id,offset})
    if(!valid())return
    const bytes=decode(part.data)
    if(!bytes.length||!Number.isSafeInteger(part.total)||offset+bytes.length>part.total||part.total>2147483647)throw Error('无法直接导入此文件。')
    chunks.push(bytes)
    offset+=bytes.length
    if(offset===part.total)return new File(chunks,part.name)
    progress(Math.floor(offset*100/part.total))
   }
  }finally{port.close()}
 }
 async function exportVideo(id){
  const port=connect()
  try{return (await port.call('export',{id},600000)).saved}
  finally{port.close()}
 }

 // A first decoded frame is saved with the wallpaper. It also works when
 // disconnected or reduced motion is enabled. Hand the same open port to
 // the live view once the media transaction commits.
 let pending,live,preparing
 function cancelSelection(){
  if(typeof ProjectPlayer!=='undefined')ProjectPlayer.cancel()
  cancelNative()
 }
 function cancelNative(){
  preparing?.stop()
  preparing=null
  if(pending){
   clearTimeout(pending.timer)
   pending.session.stop()
   pending=null
  }
 }
 function remember(session,id){
  const timer=setTimeout(()=>{
   if(pending?.session===session){pending=null;session.stop()}
  },15000)
  pending={session,id,timer}
 }
 // New video selections use ProjectPlayer. The legacy stream branch below
 // restores existing live records saved before that handoff was available.
 async function prepare(project,valid){
  const port=preparing=connect(),id=project.id
  try{
   const first=await port.call(project.kind==='application'?'app':'play',{id,...wallpaperPixels()},project.kind==='application'?180000:24000)
   if(!valid()||port!==preparing)return
   const blob=new Blob([decode(first)],{type:'image/jpeg'})
   remember(port,id)
   return blob
  }finally{
   if(port===preparing)preparing=null
   if(pending?.session!==port)port.stop()
  }
 }
 let status=''
 function describe(item){
  const project=item?.project
  if(!project)return ''
  const label=project.clip?'场景视频':WallpaperProjects.types[project.kind]||'本地项目'
  return 'Wallpaper Engine · '+label+(project.live?' · '+(status||'静态预览'):project.poster?' · 仅封面':'')
 }
 function report(item,text){
  if(PaperMedia.record!==item)return
  status=text
  const label=$('#wallKind')
  if(label)label.textContent=describe(item)
 }
 function stopLive(){
  if(live){
   const old=live
   live=null
   clearTimeout(old.timer)
   old.port?.stop()
   old.media?.stop()
  }
 }
 const dynamic=item=>!!item?.project?.live&&(item.project.browser||supported())
 function playback(item,paused,image,layer){
  if(item?.project?.browser){
   stopLive()
   ProjectPlayer.playback(item,paused,report)
   return
  }
  ProjectPlayer.clear()
  if(live&&live.item===item){
   if(!paused&&!live.paused)return
   if(live.media&&live.started){
    live.paused=paused
    if(paused){live.media.el.pause();report(item,'已暂停')}
    else live.resume()
    return
   }
  }
  stopLive()
  status=''
  if(!dynamic(item))return
  const {id,kind}=item.project
  let port
  if(pending?.id===id){
   clearTimeout(pending.timer)
   port=pending.session
   pending=null
  }
  if(paused){port?.stop();report(item,'已暂停');return}
  // Executable wallpapers require native confirmation on every launch.
  if(!port&&kind==='application'){report(item,'点选后确认播放');return}
  const owner={item,port}
  live=owner
  const valid=()=>live===owner&&PaperMedia.record===item
  report(item,'连接中')
  if(item.project.stream){
   const media=owner.media=port||ProjectVideo.create(item.project,connect,decode)
   owner.port=null
   function fail(){
    if(!valid())return
    stopLive()
    PaperMedia.blur(state.wallBlur)
    report(item,'静态预览，请重新选择视频')
   }
   owner.resume=()=>{
    media.el.play().then(()=>{if(valid()&&!owner.paused)report(item,'原视频播放')})
     .catch(err=>{if(err.name!=='AbortError')fail()})
   }
   async function play(){
    if(!port){
     if(!await allowed())throw Error(missing)
     if(!valid())return
     await ProjectVideo.attach()
     if(!valid())return
     await media.ready()
    }
    if(!valid())return
    media.el.onerror=fail
    layer.append(media.el)
    PaperMedia.blur(state.wallBlur)
    owner.started=true
    owner.resume()
   }
   play().catch(fail)
   return
  }
  // Resize only once the viewport has settled. Sample the pixel ratio as
  // well so the same CSS-sized tab moves cleanly between different screens.
  let size=wallpaperPixels(),target=size,changed=0
  function frameSize(now){
   const pixels=wallpaperPixels()
   if(target.width!==pixels.width||target.height!==pixels.height){
    target=pixels;changed=now
   }
   if(now-changed>=160)size=target
   return size
  }
  async function next(){
   try{
    let frame
    const start=performance.now()
    if(!owner.port){
     if(!await allowed())throw Error(missing)
     if(!valid())return
     owner.port=connect()
     frame=await owner.port.call('play',{id,...size},24000)
    }else frame=await owner.port.call('frame',frameSize(start))
    if(!valid())return
    if(frame){
     if(owner.last!==frame){
      owner.last=frame
      image.src='data:image/jpeg;base64,'+frame
      await image.decode()
     }
     if(!valid())return
     if(status!=='实时播放')report(item,'实时播放')
    }
    // Exactly one outstanding frame, including JPEG decode, per visible tab.
    owner.timer=setTimeout(next,Math.max(0,1000/24-(performance.now()-start)))
   }catch{
    if(!valid())return
    stopLive()
    report(item,'静态预览，请检查原引擎')
   }
  }
  next()
 }
 function shutdown(){
  if(typeof ProjectPlayer!=='undefined')ProjectPlayer.shutdown()
  cancelSelection()
  stopLive()
  dropChannel()
  status=''
 }
 window.addEventListener('pagehide',shutdown)
 const video=item=>ProjectVideo.create(item,connect,decode)
 return {supported,allowed,request,connect,scan,read,prepare,video,playback,dynamic,describe,cancelSelection,shutdown,exportVideo}
})()
