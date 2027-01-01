// The browser exposes an audible flag, not audio samples. Use the flag only
// for motion gates. A user-initiated share is required for a real spectrum.
const ProjectSignal=(()=>{
 const tabs=Platform.api?.tabs
 let key,player,paused=true,watching=false,sequence=0,currentId
 let audible=false,pending,error='',share,timer
 const running=()=>!!player&&!paused&&!document.hidden
 const notify=()=>window.dispatchEvent(new Event('tablay-wallpaper-audio'))
 const info=()=>({connected:!!share,pending:!!pending,error,audible,paused,available:!!navigator.mediaDevices?.getDisplayMedia})
 function push(bins){
  player?.signal({audible:running()&&!share&&audible,bins})
 }
 async function check(){
  const id=++sequence
  try{
   if(currentId==null){
    const self=await tabs.getCurrent()
    if(id!==sequence||self?.id==null)return
    currentId=self.id
   }
   const sounding=await tabs.query({audible:true})
   if(id!==sequence||!watching)return
   const next=sounding.some(tab=>tab.id!==currentId&&tab.audible&&!tab.mutedInfo?.muted)
   if(next!==audible){audible=next;push();notify()}
  }catch{} // Restricted profiles can still use the scene's own audio.
 }
 function changed(id,change){
  if(change.audible!==undefined||change.mutedInfo!==undefined)check()
 }
 function watch(on){
  if(!tabs?.query||!tabs.getCurrent||!tabs.onUpdated||!tabs.onRemoved||on===watching)return
  watching=on
  if(on){
   tabs.onUpdated.addListener(changed)
   tabs.onRemoved.addListener(check)
   check()
  }else{
   ++sequence
   tabs.onUpdated.removeListener(changed)
   tabs.onRemoved.removeListener(check)
   audible=false
  }
 }
 function refresh(){
  watch(!!(running()&&!share&&player.sceneItem?.bank))
  clearInterval(timer);timer=null
  if(running()&&share){
   const active=share
   const sample=()=>{
    if(!running()||share!==active)return
    active.meter.getByteFrequencyData(active.bins)
    push(active.bins)
   }
   sample()
   timer=setInterval(sample,40)
  }else push()
  notify()
 }
 function release(session){
  if(!session?.stream)return
  session.stream.getTracks().forEach(track=>track.stop())
  session.stream=null
  session.source?.disconnect()
  session.ctx?.close().catch(()=>{})
 }
 function disconnect(){
  // resume() can stay pending while a tab is suspended. Its track is
  // already live and must be released when the player goes away.
  const previous=share||pending
  share=pending=null;error=''
  release(previous)
  refresh()
 }
 async function connect(){
  if(!running()||pending||share||!info().available)return
  const session=pending={}
  error='';notify()
  try{
   session.stream=await navigator.mediaDevices.getDisplayMedia({
    video:true,audio:{suppressLocalAudioPlayback:false},systemAudio:'include',selfBrowserSurface:'exclude'
   })
   // The picker requires video. Drop it before constructing any audio graph.
   session.stream.getVideoTracks().forEach(track=>track.stop())
   if(session!==pending)return
   const track=session.stream.getAudioTracks()[0]
   if(!track||track.readyState==='ended'){
    error='未收到声音。请重新选择来源，并勾选共享音频。'
    return
   }
   const ctx=session.ctx=new AudioContext()
   const meter=session.meter=ctx.createAnalyser()
   meter.fftSize=1024;meter.smoothingTimeConstant=.45
   session.bins=new Uint8Array(meter.frequencyBinCount)
   session.source=ctx.createMediaStreamSource(session.stream)
   session.source.connect(meter) // No destination: never echo the selected audio.
   await ctx.resume()
   if(session!==pending)return
   if(track.readyState==='ended')throw Error()
   share=session
   track.addEventListener('ended',()=>{if(share===session)disconnect()},{once:true})
  }catch(err){
   if(session===pending&&err?.name!=='AbortError'&&err?.name!=='NotAllowedError')error='无法读取共享音频，请换一个带声音的来源。'
  }finally{
   if(share!==session)release(session)
   if(session===pending){pending=null;refresh()}
  }
 }
 function bind(id,target,enabled,stopped){
  const item=target?.sceneItem
  const next=enabled&&target?.signal&&(item?.bank||item?.meta?.general?.supportsaudioprocessing)?target:null
  if(!next&&!player)return
  const visiblePause=stopped&&!document.hidden
  if(next===player&&key===id&&paused===stopped){
   // Another tab may have paused this scene during a short absence.
   if(visiblePause&&(share||pending))disconnect()
   return
  }
  if(player&&player!==next)player.signal({audible:false})
  // The host clears the old poster and binds its replacement in the
  // same turn. Stop delivery immediately, but let that one synchronous
  // same-key handoff retain the already granted audio stream.
  if(!target&&!id&&key&&share){
   const previous=share
   player=null;paused=true
   refresh()
   queueMicrotask(()=>{if(!player&&share===previous)disconnect()})
   return
  }
  // A hidden tab suspends the analyser. Explicit pause or a source
  // change revokes the live stream, even if its picker is still open.
  const reset=key!==id||!next||visiblePause
  key=id;player=next;paused=stopped
  if(reset)disconnect()
  else refresh()
 }
 document.addEventListener('visibilitychange',()=>{if(player)refresh()})
 window.addEventListener('pagehide',()=>bind(null,null,false,true))
 return {bind,connect,disconnect,info}
})()
