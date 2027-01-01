// This script runs in the head, before the browser can paint the body.
// Use palette colours only. Never put a stored URL or CSS string into styles.
function paperGradient(mode){
 if(mode!=='silver')return ''
 const [start,end,mint,lilac]=Core.palettes.get(mode).colors
 return 'radial-gradient(ellipse at 10% 94%,'+mint+',transparent 60%),'+
  'radial-gradient(ellipse at 88% 5%,'+lilac+',transparent 50%),'+
  'linear-gradient(145deg,'+start+','+end+')'
}
function customPaper(){return !!(state.bg||state.wall)}
function paperShadeKey(data){
 if(!data.bg&&!data.wall&&(data.mode==='breeze'||data.mode==='silver'))return data.mode+'Shade'
 return 'shade'
}
// Start the local read alongside the rest of the page. A decoded element
// stays detached until the application validates and claims the same key.
function paperStorage(action,key,value){
 return new Promise((resolve,reject)=>{
  if(!globalThis.indexedDB)return reject(Error('当前页面不支持保存本地媒体。'))
  const req=indexedDB.open('tablay.wallpapers.v1',1)
  req.onupgradeneeded=()=>req.result.createObjectStore('media')
  req.onerror=()=>reject(req.error)
  req.onsuccess=()=>{
   const store=req.result
   try{
    const tx=store.transaction('media',action==='get'?'readonly':'readwrite')
    const table=tx.objectStore('media')
    const op=action==='put'?table.put(value,key):table[action](key)
    tx.oncomplete=()=>{store.close();resolve(op.result)}
    tx.onabort=()=>{store.close();reject(tx.error||Error('壁纸读写失败'))}
   }catch(err){store.close();reject(err)}
  }
 })
}
// Hold only an opaque ID while decoding or displaying a local file. The
// browser releases a document's shared locks even if the tab crashes.
const paperLock=id=>'tablay.wallpapers.v1.'+id
function holdPaper(id){
 if(!TablayBase.localFile(id)||!navigator.locks)return
 let release
 const held=new Promise(resolve=>{release=resolve})
 navigator.locks.request(paperLock(id),{mode:'shared'},()=>held).catch(()=>{})
 return release
}
function stagePaper(key,bg,selected){
 const release=holdPaper(key)
 const source=selected||bg?null:paperStorage('get',key)
 let cancelled=false,media,abort,url='',controller
 // Optional renderers can prepare the same saved item while its poster
 // decodes. No module is called until the host has validated its settings.
 function prepare(fn){
  source?.then(item=>{
   if(cancelled||!item?.blob)return
   controller??=new AbortController()
   fn(item,controller.signal,media)
  }).catch(()=>{}) // The normal poster path handles read errors.
 }
 function cancel(){
  if(cancelled)return
  cancelled=true
  release?.()
  controller?.abort()
  abort?.()
  media?.removeAttribute('src')
  media?.load?.()
  if(url)URL.revokeObjectURL(url)
 }
 async function load(){
  const item=selected??await source
  if(cancelled||!bg&&!item?.blob){release?.();return}
  if(item)url=URL.createObjectURL(item.blob)
  if(item?.video){
   media=document.createElement('video')
   media.muted=true;media.loop=true;media.playsInline=true;media.preload='auto'
   let timer
   try{
    await new Promise((resolve,reject)=>{
     abort=media.onerror=()=>reject(Error('当前浏览器无法解码该视频，请改用 WebM 或 H.264。'))
     media.onloadeddata=()=>media.videoWidth?resolve():abort()
     if(selected)timer=setTimeout(abort,15000)
     media.src=url
    })
   }finally{clearTimeout(timer);abort=media.onloadeddata=media.onerror=null}
  }else{
   media=new Image()
   media.id='photo';media.alt='';media.src=url||bg
   try{await media.decode()}catch{
    if(selected||!media.naturalWidth)throw Error('无法读取壁纸图片。')
   }
  }
  if(!cancelled)return {item,media,url,release}
 }
 // A preload may fail before the settings or error UI even exist.
 const result=load().catch(error=>{cancel();return {error}})
 return {key,cancel,result,prepare,selected}
}
let startupPaper,startupMedia
try{
 const raw=window===window.top?localStorage.getItem('tablay.config.v1'):null
 const data=raw===null?{mode:Core.defaultWallpaper}:JSON.parse(raw)
 if(window!==window.top||data?.motion===false||data?.paperEntrance==='instant')document.documentElement.style.setProperty('--paper-intro','none')
 const palette=Core.palettes.get(data?.mode)
 if(palette){
  const {colors,group}=palette
  const shade=data[paperShadeKey(data)]??0
  const alpha=group==='无壁纸'||!Number.isFinite(shade)?0:Math.min(1,Math.max(0,shade/100))
  const rgb=(colors[1]||colors[0]).slice(1).match(/../g)
   .map((v,i)=>Math.round(parseInt(v,16)*(1-alpha)+[4,16,39][i]*alpha))
  const gradient=!data.bg&&!data.wall&&paperGradient(data.mode)
  const veil='linear-gradient(rgba(4,16,39,'+alpha+'),rgba(4,16,39,'+alpha+'))'
  document.documentElement.style.setProperty('--startup-paper',gradient?veil+','+gradient:'rgb('+rgb.join(',')+')')
  if(raw!==null)startupPaper={raw,data}
  if(TablayBase.localFile(data.wall))startupMedia=stagePaper(data.wall)
 }
}catch{} // Normal validation and recovery still run at boot.
// Each endpoint is a single sRGB colour (0..255) or corresponding samples
// of the two surfaces. Measure the browser's blend path and invert its
// perceptual arc length, without running any per-frame script.
function paperTransition(from,to){
 const a=typeof from[0]==='number'?[from]:from
 const b=typeof to[0]==='number'?[to]:to
 const n=Math.max(a.length,b.length)
 if(!n||![a,b].every(set=>set.length===1||set.length===n))throw Error('Unmatched colour samples')
 function linear(v){
  v/=255
  return v<=.04045?v/12.92:((v+.055)/1.055)**2.4
 }
 function oklab(r,g,b){
  const l=Math.cbrt(.41222147*r+.53633254*g+.05144599*b)
  const m=Math.cbrt(.21190350*r+.68069955*g+.10739696*b)
  const s=Math.cbrt(.08830246*r+.28171884*g+.62997870*b)
  return [.21045426*l+.79361779*m-.00407205*s,
   1.97799850*l-2.42859221*m+.45059371*s,
   .02590404*l+.78277177*m-.80867577*s]
 }
 const count=32,distances=[0]
 const starts=Array.from({length:n},(_,i)=>a[i]||a[0])
 const previous=starts.map(rgb=>oklab(...rgb.map(linear)))
 const delta=starts.map((rgb,i)=>rgb.map((v,j)=>((b[i]||b[0])[j]-v)/count))
 const squared=([r,g,b])=>r*r+g*g+b*b
 const rgbStep=Math.sqrt(delta.reduce((sum,d)=>sum+squared(d),0)/(3*delta.length))/255
 for(let k=1;k<=count;k++){
  let sum=0
  for(let i=0;i<delta.length;i++){
   const d=delta[i],last=previous[i],start=starts[i]
   const lab=oklab(linear(start[0]+k*d[0]),linear(start[1]+k*d[1]),linear(start[2]+k*d[2]))
   sum+=(lab[0]-last[0])**2+(lab[1]-last[1])**2+(lab[2]-last[2])**2
   previous[i]=lab
  }
  // RMS keeps light and dark regions from cancelling. An RGB component
  // bounds the speed of individual channels on near-black material.
  distances.push(distances[k-1]+.62*Math.sqrt(sum/delta.length)+.38*rgbStep)
 }
 const length=distances[count]
 // Trim low-contrast transitions more aggressively than dark/light reversals.
 const duration=Math.round(135+430*Math.min(1,length)**1.24)
 // Integrate a raised-cosine speed ramp at both ends. The middle runs
 // at constant perceptual speed instead of accelerating through grey.
 const ramp=.22
 function travel(t){
  if(t>.5)return 1-travel(1-t)
  const x=t<ramp?(t-ramp/Math.PI*Math.sin(Math.PI*t/ramp))/2:t-ramp/2
  return x/(1-ramp)
 }
 let i=1
 const frames=Array.from({length:count+1},(_,k)=>{
  const progress=travel(k/count),target=progress*length
  if(length<.001||k===0||k===count)return {opacity:1-progress}
  while(i<count&&distances[i]<target)i++
  const part=(target-distances[i-1])/(distances[i]-distances[i-1])
  return {opacity:1-(i-1+part)/count}
 })
 return {frames,duration}
}
function wallpaperPixels(){
 const ratio=window.devicePixelRatio||1
 return {width:Math.max(1,Math.ceil(innerWidth*ratio)),height:Math.max(1,Math.ceil(innerHeight*ratio))}
}
function landscape(mode,canvas=document.querySelector('#land'),preview=false){
 const gradient=paperGradient(mode)
 canvas.style.backgroundImage=gradient
 if(gradient){
  canvas.width=canvas.height=1
  return
 }
 const {colors}=Core.palettes.get(mode)
 const flat=colors.length===1
 const size=flat?{width:1,height:1}:preview?{width:320,height:200}:wallpaperPixels()
 const w=canvas.width=size.width,h=canvas.height=size.height
 const c=canvas.getContext('2d')
 if(flat){
  c.fillStyle=colors[0]
  c.fillRect(0,0,1,1)
  return
 }
 if(mode==='breeze'){
  // Sampled sidebar colours. Keep the top cool and concentrate the warmth
  // in the bottom right, in relative coordinates for wide and tall displays.
  const base=c.createLinearGradient(0,0,0,h)
  for(const [i,stop] of [.045,.21,.46,.92].entries())base.addColorStop(stop,colors[i])
  c.fillStyle=base
  c.fillRect(0,0,w,h)
  c.scale(w,h*.45)
  const glow=c.createRadialGradient(1,2.1,0,1,2.1,1)
  glow.addColorStop(0,colors[7])
  glow.addColorStop(.18,colors[7])
  glow.addColorStop(.38,colors[6])
  glow.addColorStop(.56,colors[5])
  glow.addColorStop(.8,colors[4])
  glow.addColorStop(1,colors[4]+'00')
  c.fillStyle=glow
  c.fillRect(0,0,1,1/.45)
  return
 }
 const base=c.createLinearGradient(0,0,w*.46,h)
 base.addColorStop(0,colors[0])
 base.addColorStop(.52,colors[1])
 base.addColorStop(1,colors[2])
 c.fillStyle=base
 c.fillRect(0,0,w,h)
 for(const [x,y,r,color] of [[.02,.83,.65,colors[3]],[.94,.18,.61,colors[4]],[.82,1.14,.51,colors[5]]]){
  const g=c.createRadialGradient(x*w,y*h,0,x*w,y*h,r*w)
  g.addColorStop(0,color+'ba')
  g.addColorStop(.5,color+'59')
  g.addColorStop(1,color+'00')
  c.fillStyle=g
  c.fillRect(0,0,w,h)
 }
}
const shadeKey=()=>paperShadeKey(state)
// This signal is for wallpaper captions only. A tile, its artwork and the
// user's chosen swatch all have their own foreground rules.
let inkRange,inkShade
function updatePaperInk(range,prior){
 inkRange=range
 inkShade=state.shade??0
 const exposure=1-inkShade/100
 const body=document.body.classList
 if(!range||prior===undefined)body.toggle('paperDarkInk',!!range&&range.low*exposure>=121)
 // Moving media needs two distinct, consecutive frames on the same side
 // of a dead band. Mixed or stalled frames preserve the current choice.
 else if(prior){
  if(Math.min(range.low,prior.low)*exposure>=136)body.toggle('paperDarkInk',true)
  else if(Math.max(range.high,prior.high)*exposure<=108)body.toggle('paperDarkInk',false)
 }
}
function applyWallpaperTone(){
 const shade=state[shadeKey()]??0
 const {group}=Core.palettes.get(state.mode)
 const flat=!customPaper()&&group==='无壁纸'
 const light=!customPaper()&&(group==='浅色'||group==='明亮')
 document.body.classList.toggle('breezePaper',!customPaper()&&state.mode==='breeze')
 document.body.classList.toggle('plainPaper',flat)
 document.body.classList.toggle('lightPaper',light)
 document.body.classList.toggle('darkInk',flat?state.mode==='white':light&&shade<(group==='明亮'?30:43))
 document.body.classList.toggle('mediaPaper',customPaper())
 if(inkRange&&(!customPaper()||inkShade!==shade))updatePaperInk(customPaper()?inkRange:null)
 document.body.style.setProperty('--veil',shade/100)
}
