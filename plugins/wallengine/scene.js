// Runs only inside the opaque-origin scene sandbox. Project paths, handles
// and extension APIs stay in the parent. No SceneScript, web or app entry.
(()=>{
 // CacheStorage's getter throws even on a typeof check for an opaque
 // origin. Advertise its absence so the renderer uses its in-memory cache.
 try{void window.caches}catch{Object.defineProperty(window,'caches',{value:undefined})}
 let instance,port,closed=false,serial=0,paused=false
 const reads=new Map(),cache=new Map()
 function send(message){if(!closed)port.postMessage(message)}
 function fail(){send({type:'error'})}
 function asset(name,signal){
  signal?.throwIfAborted()
  if(!cache.has(name)){
   const id=++serial
   cache.set(name,new Promise(resolve=>{
    reads.set(id,resolve)
    send({type:'asset',id,name})
   }))
  }
  return cache.get(name)
 }
 function stop(){
  if(closed)return
  closed=true
  for(const resolve of reads.values())resolve(null)
  reads.clear();cache.clear()
  port?.close()
  instance?.destroy()
  instance=null
 }
 async function snapshot(){
  // Capture the first fully rendered frame, never the catalogue thumbnail.
  const data=await instance.captureAsync(instance.canvas.width)
  if(!data||!/^data:image\/(png|jpeg|webp);base64,/.test(data))return fail()
  const blob=await (await fetch(data)).blob()
  send({type:'poster',blob})
 }
 // The sandbox can report CSS dimensions scaled independently of its
 // parent, especially on fractional Windows display scaling.
 function ratio({width,height}){
  return Math.max(width/Math.max(innerWidth,1),height/Math.max(innerHeight,1))
 }
 async function start({file,meta,pixels}){
  const packed=/\.pkg$/i.test(meta.file)
  const source=packed?WebWallGL.fileSource(file,meta):{
   project:async()=>meta,
   scenePkg:async()=>{throw Error('No package')},
   sceneDir:async()=>({entry:meta.file,read:asset})
  }
  const ready=await WebWallGL.mount(document.querySelector('main'),{
   source,fit:'cover',volume:0,autoplay:true,scriptTrust:'off',scripts:false,localAssets:'off',
   fadeIn:false,renderDpr:ratio(pixels),videoTexScale:1,autoQuality:false,
   quality:{particles:'high',postProcessing:'high',shadows:'high',upscaling:'off'},
   onError:fail
  })
  if(closed)return ready.destroy()
  instance=ready
  send({type:'ready'})
  if(paused)ready.pause()
 }
 function receive({data}){
  if(closed)return
  if(data.type==='asset'){
   reads.get(data.id)?.(data.bytes)
   reads.delete(data.id)
  }else if(data.type==='stop')stop()
  else if(data.type==='pause'){
   paused=data.value
   if(instance)paused?instance.pause():instance.resume()
  }else if(data.type==='capture'&&instance)snapshot().catch(fail)
  else if(data.type==='density'&&instance)instance.setRenderDpr(ratio(data.pixels))
 }
 addEventListener('message',event=>{
  if(closed||port||event.source!==parent||!event.ports[0]||event.data?.type!=='tablay-scene')return
  port=event.ports[0]
  port.onmessage=receive
  start(event.data).catch(fail)
 })
 addEventListener('pagehide',stop,{once:true})
})()
