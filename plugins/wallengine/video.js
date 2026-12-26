// A video remains on disk. The page owns the handle and provides a bounded
// byte stream when its own video element requests an MP4 or WebM range.
const ProjectVideo=(()=>{
 function range(value,size){
  if(!Number.isSafeInteger(size)||size<1)return null
  if(!value)return [0,size-1]
  const match=/^bytes=(\d*)-(\d*)$/i.exec(value)
  if(!match||(!match[1]&&!match[2]))return null
  const start=match[1]?Number(match[1]):Math.max(0,size-Number(match[2]))
  const end=match[1]&&match[2]?Math.min(size-1,Number(match[2])):size-1
  return start<=end&&Number.isSafeInteger(start)&&Number.isSafeInteger(end)?[start,end]:null
 }
 async function attach(){
  if(!Platform.extension||privateHost||Platform.firefox||!navigator.serviceWorker||navigator.serviceWorker.controller)return
  const channel=new MessageChannel()
  let timer
  try{
   await Promise.race([
    navigator.serviceWorker.ready.then(registration=>new Promise(resolve=>{
     channel.port1.onmessage=resolve
     registration.active?.postMessage('tablay-video-claim',[channel.port2])
    })),
    new Promise(resolve=>{timer=setTimeout(resolve,900)})
   ])
  }catch{}finally{clearTimeout(timer);channel.port1.close()}
 }
 function supported(item){
  return !!(item.ready&&item.kind==='video'&&(item.native?
   ['video/mp4','video/webm'].includes(item.mime):/\.(webm|mp4|m4v)$/i.test(item.file?.name)))
 }
 function available(item){
  return !!(item.native&&item.mime&&item.movieSize>0&&Platform.extension&&!Platform.firefox&&
   !privateHost&&navigator.serviceWorker?.controller)
 }
 function create(item,connect,decode){
  const el=document.createElement('video')
  el.muted=true;el.playsInline=true;el.loop=true;el.preload='auto'
  const remote=Platform.api.runtime.getURL('_tablay_video/'+crypto.randomUUID())
  // Offset is explicit on each read. A browser seek or loop can reuse the
  // same file and process instead of re-scanning Steam for each range.
  let closed=false,host
  const readers=new Set()
  function request(e){
   if(closed||e.source!==navigator.serviceWorker.controller||e.data?.type!=='tablay-video'||e.data.url!==remote)return
   const port=e.ports[0]
   if(!port)return
   const size=item.movieSize,bytes=range(e.data.range,size)
   const headers={'Content-Type':item.mime,'Accept-Ranges':'bytes','Cache-Control':'no-store'}
   if(!bytes){
    port.postMessage({status:416,headers:{...headers,'Content-Range':'bytes */'+size},stream:null})
    port.close();return
   }
   let [offset,end]=bytes
   headers['Content-Length']=String(end-offset+1)
   if(e.data.range)headers['Content-Range']='bytes '+offset+'-'+end+'/'+size
   let done=false
   function finish(){
    if(done)return
    done=true;readers.delete(finish)
   }
   readers.add(finish)
   const stream=new ReadableStream({
    async pull(controller){
     if(done||closed)return controller.close()
     try{
      const length=Math.min(end-offset+1,480*1024)
      const chunk=item.readRange?await item.readRange(offset,length):
       decode(await (host??=connect()).call('stream',{id:item.id,offset:String(offset),length}))
      if(done||closed)return controller.close()
      if(!chunk.byteLength||chunk.byteLength>length)throw Error('视频已更改')
      offset+=chunk.byteLength
      controller.enqueue(chunk)
      if(offset>end){finish();controller.close()}
     }catch(error){finish();controller.error(error)}
    },
    cancel:finish
   },{highWaterMark:0})
   try{port.postMessage({stream,status:e.data.range?206:200,headers},[stream])}
   catch{finish()}
   finally{port.close()}
  }
  navigator.serviceWorker.addEventListener('message',request)
  function stop(){
   if(closed)return
   closed=true
   host?.close();host=null
   navigator.serviceWorker.removeEventListener('message',request)
   for(const finish of readers)finish()
   el.onerror=el.onloadeddata=null
   el.pause();el.removeAttribute('src');el.load();el.remove()
  }
  return playback(el,remote,stop)
 }
 function local(file){
  const el=document.createElement('video')
  el.muted=true;el.playsInline=true;el.loop=true;el.preload='auto'
  const url=URL.createObjectURL(file)
  return playback(el,url,()=>{
   el.onerror=el.onloadeddata=null
   el.pause();el.removeAttribute('src');el.load();el.remove()
   URL.revokeObjectURL(url)
  })
 }
 async function disk(entry,valid){
  await attach()
  if(!valid()||!navigator.serviceWorker?.controller)throw Error('无法打开本地视频，请重新载入标签页。')
  const mime=/\.webm$/i.test(entry.name)?'video/webm':'video/mp4'
  return create({mime,movieSize:entry.size,readRange:entry.readRange})
 }
 function playback(el,src,release){
  let abort,done=false
  function stop(){
   if(done)return
   done=true;abort?.();release()
  }
  function ready(){
   return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>end(false),14000)
    function end(ok){
     clearTimeout(timer);abort=null;el.onloadeddata=el.onerror=null
     if(ok&&el.videoWidth&&el.videoHeight)resolve()
     else reject(Error('浏览器无法直接播放此视频。'))
    }
    abort=el.onerror=()=>end(false)
    el.onloadeddata=()=>end(true)
    el.src=src
   })
  }
  async function poster(){
   const canvas=document.createElement('canvas')
   canvas.width=el.videoWidth
   canvas.height=el.videoHeight
   canvas.getContext('2d').drawImage(el,0,0,canvas.width,canvas.height)
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
   if(!blob)throw Error('无法保存视频预览。')
   return blob
  }
  return {el,ready,poster,stop}
 }
 return {create,local,disk,supported,available,range,attach}
})()
