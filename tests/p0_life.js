()=>{
 // Evaluated in a disposable Full tab. Never retain a node, decoded frame,
 // file, URL or error text for the lifetime of the run.
 const refs=new Set(),create=document.createElement.bind(document)
 const events={errors:0,rejections:0,consoleErrors:0,mediaErrors:0,freeze:0,resume:0,reads:0}
 window.addEventListener('error',()=>events.errors++)
 window.addEventListener('unhandledrejection',()=>events.rejections++)
 for(const type of ['freeze','resume'])document.addEventListener(type,()=>events[type]++)
 const report=console.error
 console.error=(...args)=>{events.consoleErrors++;report.apply(console,args)}
 const get=IDBObjectStore.prototype.get
 IDBObjectStore.prototype.get=function(key){
  if(this.name==='images')events.reads++
  return get.call(this,key)
 }
 function mediaError(){events.mediaErrors++}
 document.createElement=(tag,...args)=>{
  const el=create(tag,...args)
  if(el instanceof HTMLVideoElement){
   refs.add(new WeakRef(el))
   el.addEventListener('error',mediaError)
  }
  return el
 }
 function players(){
  const all=new Set(document.querySelectorAll('video'))
  for(const ref of refs){
   const video=ref.deref()
   if(!video)refs.delete(ref)
   else if(video.hasAttribute('src')||!video.paused)all.add(video)
  }
  return [...all]
 }
 function point(){
  const videos=players(),tiles=videos.filter(v=>!v.isConnected)
  const wall=document.querySelector('#wallMedia video')
  const photos=[...document.querySelectorAll('.t-photo>img')]
  const painted=document.querySelectorAll('.t-photo[data-media=video] canvas').length
  return {...events,hidden:document.hidden,asleep:PageStandby.asleep,
   top:document.querySelector('.t-scroll')?.scrollTop??null,
   painted,photos:photos.length,sources:photos.filter(i=>i.hasAttribute('src')).length,
   decoded:photos.filter(i=>i.naturalWidth).length,missing:document.querySelectorAll('.t-missing').length,
   wallReady:wall?.readyState??null,poster:!!wall?.poster,
   videos:videos.length,tilePlayers:tiles.length,playing:videos.filter(v=>!v.paused).length,
   unmuted:videos.filter(v=>!v.muted).length,attached:videos.filter(v=>v.hasAttribute('src')).length,
   frames:videos.map(v=>v.getVideoPlaybackQuality().totalVideoFrames)}
 }
 async function seed([clip,count]){
  const store=Core.adapters.find(a=>a.id==='tiles').tileMediaSync()
  const video=new Blob([Uint8Array.from(atob(clip),s=>s.charCodeAt(0))],{type:'video/webm'})
  const media=(await store.stage('a'.repeat(32),video)).id
  const c=document.createElement('canvas'),g=c.getContext('2d')
  c.width=960;c.height=540
  const ids=[]
  for(let i=0;i<4;i++){
   g.fillStyle=['#3579aa','#55a999','#792596','#952673'][i]
   g.fillRect(0,0,c.width,c.height)
   const image=await new Promise(done=>c.toBlob(done))
   ids.push((await store.stage(String(i+1).repeat(32),image)).id)
  }
  const key='tiles-'+Core.siteSource(state,'tiles')
  const model=JSON.parse(state.desktopData[key])
  const photo=i=>({card:'imageCard',size:'m',media:ids[i%ids.length]})
  const pins=Array.from({length:4},()=>({card:'imageCard',size:'m',kind:'video',media}))
  pins.push({...photo(0),slides:ids.slice(1),interval:2},photo(1))
  model.groups.unshift({name:'Mixed media',lane:0,pins})
  model.groups.push({name:'Gallery',lane:0,pins:Array.from({length:count},(_,i)=>photo(i))})
  state.desktopData={...state.desktopData,[key]:JSON.stringify(model)}
  Object.assign(state,{motion:true,seconds:false,onlineIcons:false,suggestSource:'local'})
  return await view(true,'tiles')
 }
 function visible(){
  const s=document.querySelector('.t-scroll'),box=s.getBoundingClientRect(),ids=[]
  for(const el of s.querySelectorAll('.t-board .t-pin:not(.t-widget)')){
   const r=el.getBoundingClientRect()
   if(el.site&&r.height&&r.width&&r.bottom>box.top&&r.top<box.bottom)ids.push(el.site.uid)
  }
  return [s.scrollTop,...ids.sort()].join('/')
 }
 function arm(){
  const before=visible()
  window.p0Wake=new Promise(resolve=>{
   function awake(){
    if(document.hidden)return
    document.removeEventListener('visibilitychange',awake,true)
    const start=performance.now(),result={times:[],painted:[],covers:[]}
    const wall=document.querySelector('#wallMedia video')
    const elapsed=()=>Math.round((performance.now()-start)*10)/10
    function frame(){
     result.times.push(elapsed())
     result.painted.push(document.querySelectorAll('.t-photo[data-media=video] canvas').length)
     result.covers.push(!!wall&&(!!wall.poster||wall.readyState>=2))
     if(result.times.length<2)return requestAnimationFrame(frame)
     result.sameView=before===visible()
     resolve(result)
    }
    requestAnimationFrame(frame)
    // Each player has to present distinct frames. A parked poster, a
    // resolved play() or a retained canvas alone does not prove recovery.
    window.p0Playback=new Promise(done=>{
     const seen=new WeakSet(),times={}
     function check(){
      if(times.wall&&times.tile||elapsed()>5000)return done(times)
      for(const v of players()){
       if(seen.has(v))continue
       seen.add(v)
       const type=v===wall?'wall':'tile'
       v.requestVideoFrameCallback((_,first)=>{
        function next(_,last){
         if(elapsed()>5000)return
         if(!v.paused&&first.mediaTime!==last.mediaTime)times[type]=elapsed()
         else v.requestVideoFrameCallback(next)
        }
        v.requestVideoFrameCallback(next)
       })
      }
      requestAnimationFrame(check)
     }
     check()
    })
   }
   document.addEventListener('visibilitychange',awake,true)
  })
 }
 async function switchTo(layout){
  const start=performance.now()
  if(!await view(layout!=='minimal',layout==='minimal'?undefined:layout))throw Error('View failed')
  await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
  return Math.round((performance.now()-start)*10)/10
 }
 window.p0={point,seed,arm,switchTo}
}
