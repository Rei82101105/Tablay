// Runs only inside the opaque-origin scene sandbox. Project paths, handles
// and extension APIs stay in the parent. No SceneScript, web or app entry.
(()=>{
 // CacheStorage's getter throws even on a typeof check for an opaque
 // origin. Advertise its absence so the renderer uses its in-memory cache.
 try{void window.caches}catch{Object.defineProperty(window,'caches',{value:undefined})}
 let instance,port,music,closed=false,serial=0,paused=false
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
  reads.clear();cache.clear();SceneImages.clear()
  port?.close()
  SceneClock.stop()
  SceneMotion.stop()
  music?.destroy()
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
 let config,projection
 function layout(){
  if(!instance||!config)return
  const {fit,x,y}=config
  const main=document.querySelector('main')
  document.body.style.background=fit==='contain'||fit==='none'?'#0a0c10':''
  const style=main.style
  style.cssText=''
  if(projection&&fit!=='fill'&&(x!==50||y!==50||fit==='none')){
   const {width,height}=projection
   const zoom=fit==='none'?1/devicePixelRatio:
    (fit==='contain'?Math.min:Math.max)(innerWidth/width,innerHeight/height)
   const w=width*zoom,h=height*zoom
   // Avoid allocating a huge render target for malformed aspect ratios.
   if(w<=Math.max(innerWidth*2,4096)&&h<=Math.max(innerHeight*2,2160)){
    Object.assign(style,{position:'absolute',width:w+'px',height:h+'px',
     left:(innerWidth-w)*x/100+'px',top:(innerHeight-h)*y/100+'px'})
   }
  }
  instance.setFit(fit==='fill'?'stretch':fit==='contain'?'contain':'cover')
 }
 addEventListener('resize',layout)
 async function start({file,meta,properties={},images={},pixels}){
  const fields=meta.general?.properties||{}
  SceneImages.init(fields,properties,images)
  for(const [id,value] of Object.entries(properties||{})){
   const field=meta.general?.properties?.[id]
   if(field&&typeof field==='object')field.value=value
  }
  SceneClock.use(meta.general?.properties)
  const packed=/\.pkg$/i.test(meta.file)
  const source=packed?WebWallGL.fileSource(file,meta):{
   project:async()=>meta,
   scenePkg:async()=>{throw Error('No package')},
   sceneDir:async()=>({entry:meta.file,read:asset})
  }
  const root=document.querySelector('main')
  const pack=packed&&await SceneBank.inspect(file,meta).catch(()=>null)
  if(closed)return
  let ready
  if(pack){
   music=SceneBank.audio(pack)
   if(pack.actions.size>1)ready=await SceneBank.mount(root,pack,ratio(pixels),music).catch(()=>null)
  }
  const bank=!!ready
  ready??=await WebWallGL.mount(root,{
   source,properties,fit:'cover',volume:0,muted:true,autoplay:true,scriptTrust:'off',scripts:false,localAssets:'off',
   fadeIn:false,renderDpr:ratio(pixels),videoTexScale:1,autoQuality:false,
   quality:{particles:'high',postProcessing:'high',shadows:'high',upscaling:'off'},
   onError:fail
  })
  if(closed)return ready.destroy()
  instance=ready
  const imageKeys=(bank?['customimage']:SceneImages.keys()).filter(id=>fields[id]?.type==='scenetexture')
  send({type:'ready',bank,imageKeys,draggable:SceneMotion.canDrag(),trackKey:pack?.key,tracks:pack?[...pack.tracks.keys()]:[]})
  if(paused)ready.pause()
 }
 // Feed the bank raw bins and give the native shader path a normalized
 // 64-band view. The tab's audible bit alone cannot supply a spectrum.
 let channels
 function audio(data){
  const bins=data.bins instanceof Uint8Array&&data.bins.length===512?data.bins:null
  if(instance?.audio)return instance.audio(data.audible===true,bins)
  if(!instance?.setAudio)return
  if(!bins){
   if(channels){instance.setAudio(null);channels=null}
   return
  }
  if(!channels){
   const levels=new Float32Array(64)
   channels={left:levels,right:levels}
   instance.setAudio({snapshot:()=>channels})
  }
  for(let i=0,start=0;i<64;i++){
   const end=i+1+Math.round(448*((i+1)/64)**2)
   let level=0
   for(let j=start;j<end;j++)level=Math.max(level,bins[j])
   channels.left[i]=level/255
   start=end
  }
 }
 function receive({data}){
  if(closed)return
  if(data.type==='asset'){
   reads.get(data.id)?.(data.bytes)
   reads.delete(data.id)
  }else if(data.type==='stop')stop()
  else if(data.type==='audio')audio(data)
  else if(data.type==='volume'){
   instance?.setVolume?.(data.value)
   music?.level(data.value)
  }
  else if(data.type==='configure'){
   const last=config
   config=data
   instance?.respond?.(data.react!==false)
   if(data.track!==undefined)music?.select(data.track)
   if(last?.fps!==data.fps)instance?.setFps(data.fps)
   if(!data.pointer){instance?.pointerLeave();SceneMotion.drag('cancel')}
   if(last?.fit!==data.fit||last.x!==data.x||last.y!==data.y)layout()
  }else if(data.type==='projection'&&data.width>0&&data.height>0){
   projection=data;layout()
  }else if(data.type==='pointer'&&instance){
   if(!data.value||!config?.pointer)return instance.pointerLeave()
   const rect=instance.canvas.getBoundingClientRect()
   const x=(data.value[0]*innerWidth-rect.left)/rect.width
   const y=(data.value[1]*innerHeight-rect.top)/rect.height
   if(data.drag){SceneMotion.viewport(data.drag,x,y,rect,config.fit);return}
   if(x>=0&&x<=1&&y>=0&&y<=1){
    if(!instance.click)SceneMotion.viewport('move',x,y,rect,config.fit)
    if(data.click&&instance.click)instance.click(x,y)
    else{
     if(data.click)instance.pushPointer(x,y,1,0)
     instance.pushPointer(x,y,0,0)
    }
   }
   else instance.pointerLeave()
  }
  else if(data.type==='pause'){
   paused=data.value
   if(paused)SceneMotion.drag('cancel')
   SceneClock.pause(paused)
   music?.pause(paused)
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
