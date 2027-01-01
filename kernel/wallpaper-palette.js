// @ts-check
// Only the displayed surface or its existing colour stops enter this module.
// The result is a seed. TablayAccent.tones owns text and surface contrast.
const WallpaperPalette=(()=>{
 /** @typedef {HTMLImageElement|HTMLVideoElement|HTMLCanvasElement} Media */
 /** @typedef {ReadonlyArray<string|readonly number[]>} Colors */
 /** @typedef {{media?:Media|null,colors?:Colors,paused?:boolean}} Source */
 /** @param {number} n */
 const byte=n=>Number.isFinite(n)&&n>=0&&n<=255
 /** @param {number[]} rgb */
 const hex=rgb=>'#'+rgb.map(n=>Math.round(n).toString(16).padStart(2,'0')).join('')

 /** @param {ArrayLike<number>} data RGBA samples in sRGB order. */
 function pixels(data){
  if(!data?.length||data.length%4)return ''
  const bins=Array.from({length:24},()=>({count:0,score:0,r:0,g:0,b:0}))
  let opaque=0,visible=0,light=0
  const step=4*Math.ceil(data.length/(4*576))
  for(let i=0;i<data.length;i+=step){
   const r=data[i],g=data[i+1],b=data[i+2],alpha=data[i+3]
   if(!byte(alpha)||alpha<128||!byte(r)||!byte(g)||!byte(b))continue
   opaque++
   const high=Math.max(r,g,b),span=high-Math.min(r,g,b)
   if(high<24)continue // letterboxing and near-black compression noise
   visible++
   light+=.213*r+.715*g+.072*b
   if(span<16)continue
   const sector=high===r?(g-b)/span:high===g?2+(b-r)/span:4+(r-g)/span
   const hue=4*sector,nearest=Math.round(hue)
   // Reduce broad areas of muted peach/tan without suppressing vivid amber.
   const warm=nearest>=1&&nearest<=3&&span<high*.58
   const weight=Math.min(span/115,1)*Math.min((high-20)/85,1)*(warm ? .28 : 1)
   // Adjacent votes keep colours either side of a bin boundary together.
   for(let offset=-1;offset<=1;offset++){
    const bin=bins[(nearest+offset+24)%24],vote=weight*(1-.45*Math.abs(hue-nearest-offset))
    bin.count++;bin.score+=vote
    bin.r+=r*vote;bin.g+=g*vote;bin.b+=b*vote
   }
  }
  if(!opaque)return ''
  const minimum=Math.max(opaque*.025,visible*.06)
  let best
  for(const bin of bins)if(bin.count>=minimum&&(!best||bin.score>best.score))best=bin
  if(!best){
   // Monochrome papers stay slate, with a lighter seed on a lighter surface.
   const level=visible?light/visible*.13:0
   return hex([68+level,79+level,91+level])
  }
  const rgb=[best.r,best.g,best.b].map(n=>n/best.score)
  const low=Math.min(...rgb),range=Math.max(...rgb)-low
  // Preserve the winning hue, lifting dark colours and limiting neon peaks.
  const spread=Math.min(160,46+range*.75),base=110+(low+range/2)*.08-spread/2
  return hex(rgb.map(n=>base+(n-low)*spread/range))
 }

 /** @param {Colors} [colors] Trusted palette stops or prepared RGB triples. */
 function seed(colors=[]){
  if(!Array.isArray(colors))return ''
  const data=[]
  for(const color of colors){
   if(typeof color==='string'){
    if(!/^#[a-f\d]{6}$/i.test(color))continue
    const n=parseInt(color.slice(1),16)
    data.push(n>>16,(n>>8)&255,n&255,255)
   }else if(Array.isArray(color)&&color.length===3&&color.every(byte))data.push(...color,255)
   if(data.length>=4*576)break
  }
  return pixels(data)
 }

 /** @param {string} a @param {string} b */
 function similar(a,b){
  return !!a&&!!b&&[1,3,5].every(i=>Math.abs(parseInt(a.slice(i,i+2),16)-parseInt(b.slice(i,i+2),16))<34)
 }

 /** @param {CanvasRenderingContext2D} ctx @param {Media} media @param {number} w @param {number} h */
 function sample(ctx,media,w,h){
  // Reproduce the visible source crop without querying layout or resizing
  // the actual player. Contain and fill show the entire source.
  const fit=media.style.objectFit||'cover'
  const scale=fit==='none'?1:Math.max(window.innerWidth/w,window.innerHeight/h)
  const crop=scale>0&&(fit==='cover'||fit==='none')
  const sw=crop?Math.min(w,window.innerWidth/scale):w,sh=crop?Math.min(h,window.innerHeight/scale):h
  const [x,y]=media.style.objectPosition?.split(' ').map(s=>s.endsWith('%')?parseFloat(s)/100:.5)||[]
  ctx.clearRect(0,0,24,14)
  ctx.drawImage(media,(w-sw)*(x??.5),(h-sh)*(y??.5),sw,sh,0,0,24,14)
  return ctx.getImageData(0,0,24,14).data
 }

 // Use the same tiny crop as the accent. Measure the whole image, including
 // neutrals and black pixels, so a small vivid region cannot flip captions.
 /** @typedef {{low:number,high:number}} PaperRange */
 /** @param {Uint8ClampedArray} data @returns {PaperRange|null} */
 function levels(data){
  const values=[]
  for(let i=0;i<data.length;i+=4)if(data[i+3]>=128){
   values.push(Math.sqrt(.2126*data[i]**2+.7152*data[i+1]**2+.0722*data[i+2]**2))
  }
  if(!values.length||values.length<data.length/8)return null
  values.sort((a,b)=>a-b)
  return {low:values[Math.floor(values.length*.25)],high:values[Math.floor(values.length*.75)]}
 }

 /**
  * Read only committed media. The host calls refresh after a swap or pause
  * change, and stop on leaving wallpaper mode. No startup work otherwise.
  * @param {()=>Source|null|undefined} read
  * @param {(color:string)=>void} paint
  * @param {(range:PaperRange|null,prior?:PaperRange|null)=>void} [ink]
  */
 function watch(read,paint,ink){
  const events=new AbortController(),options={signal:events.signal}
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)')
  /** @type {Media|null} */
  let media=null
  /** @type {CanvasRenderingContext2D|null} */
  let ctx=null
  let binding=new AbortController(),url='',last='',pending='',published=false
  let timer=0,version=0,blocked=false,sampled=false,suspended=false,lastTime=NaN
  /** @type {PaperRange|null} */
  let prior=null
  /** @param {string} color */
  function emit(color){
   if(published&&color===last)return
   published=true;last=color;pending=''
   paint(color)
  }
  function cancel(){
   version++;window.clearTimeout(timer);timer=0;pending='';prior=null
  }
  /** @param {number} delay */
  function schedule(delay){
   if(timer||events.signal.aborted)return
   const ticket=version
   timer=window.setTimeout(()=>{
    if(ticket!==version)return
    timer=0;update(true)
   },delay)
  }
  const refresh=()=>update(false)
  /** @param {boolean} due */
  function update(due){
   if(events.signal.aborted)return
   if(suspended||document.hidden){cancel();return}
   const source=read()||{},next=source.media||null
   const src=next&&'currentSrc' in next?next.currentSrc||next.src:''
   if(next!==media||src!==url){
    cancel();binding.abort();binding=new AbortController()
    media=next;url=src;sampled=false;blocked=false
    if(media)for(const name of ['load','loadeddata','playing','waiting','pause','ended','emptied','error']){
     media.addEventListener(name,refresh,{signal:binding.signal})
    }
    // If the new surface is ready, hold the previous seed until the first
    // read. The unavailable/blocked paths below still clear stale colour.
   }
   if(!media||blocked){ink?.(null);return emit(seed(source.colors))}
   const video='videoWidth' in media?media:null
   // A preset can repaint the existing canvas without changing a URL.
   if(!due&&!video&&!('naturalWidth' in media))sampled=false
   const w=video?video.videoWidth:'naturalWidth' in media?media.naturalWidth:media.width
   const h=video?video.videoHeight:'naturalHeight' in media?media.naturalHeight:media.height
   if(video&&!video.error&&sampled&&video.readyState===1)return cancel()
   if(!w||!h||video&&(video.error||video.readyState<2)){
    cancel();sampled=false
    ink?.(null)
    return emit(seed(source.colors))
   }
   const live=video&&!video.paused&&!video.ended&&!source.paused&&!reduced.matches
   if(sampled&&!live)return cancel()
   // Let the first paint finish. Still images and paused videos need only
   // one read. Moving pictures get at most one sample per 2.5 seconds.
   if(!due)return schedule(sampled?2500:80)
   // Buffering or a stalled decoder must not confirm the same frame twice.
   if(video&&sampled&&Number.isFinite(video.currentTime)&&video.currentTime===lastTime){
    pending='';prior=null
    return schedule(2500)
   }
   lastTime=video?.currentTime??NaN
   let data
   try{
    if(!ctx){
     const canvas=document.createElement('canvas')
     canvas.width=24;canvas.height=14
     ctx=canvas.getContext('2d',{willReadFrequently:true})
     if(!ctx)throw Error('No canvas')
    }
    data=sample(ctx,media,w,h)
   }catch{
    // A display-only source can taint this canvas. Never reuse it, retry
    // the same read every tick or attempt another load with more access.
    ctx=null;blocked=true
    ink?.(null)
    return emit(seed(source.colors))
   }
   const color=pixels(data)
   if(ink){
    const range=levels(data)
    ink(range,sampled?prior:undefined)
    prior=range
   }
   if(!sampled)emit(color||seed(source.colors))
   else if(!color||similar(last,color))pending=''
   else if(similar(pending,color))emit(color)
   else pending=color
   sampled=true
   if(live)schedule(2500)
  }
  document.addEventListener('visibilitychange',refresh,options)
  reduced.addEventListener('change',refresh,options)
  window.addEventListener('pagehide',()=>{suspended=true;cancel()},options)
  window.addEventListener('pageshow',()=>{suspended=false;refresh()},options)
  // Moving media already recomputes its crop on the next timed sample.
  window.addEventListener('resize',()=>{
   if(media&&!('videoWidth' in media)){cancel();sampled=false;refresh()}
  },options)
  refresh()
  return {refresh,stop(){
   events.abort();binding.abort();cancel()
   ink?.(null)
   media=null;ctx=null;url=''
  }}
 }
 return {seed,pixels,watch}
})()
