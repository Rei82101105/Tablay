'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const {runInNewContext}=require('node:vm')
const source=readFileSync(join(__dirname,'../kernel/wallpaper-palette.js'),'utf8')+'\nWallpaperPalette'
const {seed,pixels}=runInNewContext(source)
const rgb=color=>color.slice(1).match(/../g).map(x=>parseInt(x,16))
const chroma=color=>Math.max(...rgb(color))-Math.min(...rgb(color))
const repeat=(color,n)=>Array(n).fill([...rgb(color),255]).flat()

test('palette preserves hue, bounds saturated seeds and ignores malformed colours',()=>{
 for(const [i,hex] of ['#ff0000','#00ff00','#0000ff'].entries()){
  const color=seed([hex]),channels=rgb(color)
  assert.match(color,/^#[0-9a-f]{6}$/)
  assert.equal(color,seed([rgb(hex)]))
  assert.equal(color,pixels(Uint8ClampedArray.from(repeat(hex,48))))
  assert.equal(channels[i],Math.max(...channels))
  assert.ok(chroma(color)>100&&chroma(color)<210)
 }
 for(const bad of [[],['#abc'],['red'],['url(file:)'],[[256,2,0]],[[0,-1,2]],[[0,0,NaN]],[[0,0]],['#123456\n']])
  assert.equal(seed(bad),'')
 assert.equal(pixels([1,2,3]),'')
 assert.equal(pixels([255,0,0,0]),'')
})

test('monochrome and faint near-white papers stay muted while pastel colours remain distinct',()=>{
 const light=seed(['#ffffff']),dark=seed(['#000000'])
 assert.ok(chroma(light)<30&&chroma(dark)<30)
 assert.ok(rgb(light)[1]>rgb(dark)[1])
 assert.ok(chroma(seed(['#f5fafc','#f2fcfa','#fafaee']))<35)
 const pink=seed(['#efccdc','#fce2dc','#ffadba']),mint=seed(['#bce5db','#d9eee1','#82d4bb'])
 assert.ok(chroma(pink)>44&&rgb(pink)[0]>rgb(pink)[1])
 assert.ok(chroma(mint)>44&&rgb(mint)[1]>rgb(mint)[0])
})

test('built-in wallpaper and CSS scene stops produce valid seeds for the existing accent tones',()=>{
 const {palettes}=require('../kernel/base.js')
 const {tones}=runInNewContext(readFileSync(join(__dirname,'../kernel/accent.js'),'utf8')+'\nTablayAccent')
 const css=readFileSync(join(__dirname,'../kernel/paper-media.css'),'utf8')
 const scenes=[...css.matchAll(/\.wallArt\.\w+\{([^}]+)\}/g)].map(m=>m[1].match(/#[a-f\d]{6}/ig))
 const colors=[...[...palettes.values()].map(p=>p.colors),...scenes].map(seed)
 assert.ok(scenes.length>=3&&new Set(colors).size>10)
 for(const color of colors){
  assert.match(color,/^#[a-f\d]{6}$/)
  const {primary}=tones(color)
  const [r,g,b]=rgb(primary).map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4)
  assert.ok(1.05/(.2126*r+.7152*g+.0722*b+.05)>=4.5)
 }
})

test('black bars, transparent pixels and sparse saturated noise do not override a coherent hue',()=>{
 const blue=repeat('#1655d7',60)
 assert.equal(pixels([...repeat('#010205',180),...blue,255,0,0,1]),pixels(blue))
 assert.ok(chroma(pixels([...repeat('#929292',150),...repeat('#ff00ff',3)]))<30)
 const accent=pixels([...repeat('#d9a484',100),...repeat('#128aa8',38),...repeat('#dddddd',50)])
 assert.ok(rgb(accent)[2]>rgb(accent)[0]+50)
 assert.ok(rgb(seed(['#ffa637']))[0]>rgb(seed(['#ffa637']))[2]+90)
 // Two close reds straddle the wrap on the hue wheel.
 const red=pixels([...repeat('#ef1032',30),...repeat('#ef3410',30),...repeat('#11d211',38)])
 assert.ok(rgb(red)[0]>rgb(red)[1]+70)
})

function fixture(){
 const timers=new Map(),draws=[],colors=[]
 let next=0,canvases=0,last
 const motion=Object.assign(new EventTarget(),{matches:false})
 const window=Object.assign(new EventTarget(),{
  innerWidth:1600,innerHeight:900,matchMedia:()=>motion,
  setTimeout(fn,ms){timers.set(++next,{fn,ms});return next},
  clearTimeout(id){timers.delete(id)}
 })
 const document=Object.assign(new EventTarget(),{
  hidden:false,
  createElement(name){
   assert.equal(name,'canvas')
   canvases++
   const context={
    clearRect(){},
    drawImage(media,...args){last=media;draws.push(args)},
    getImageData(x,y,w,h){
     if(last.denied)throw Error('unreadable')
     assert.ok(w*h<=576)
     return {data:last.data||repeat(last.color,w*h)}
    }
   }
   return {getContext:()=>context}
  }
 })
 const {watch}=runInNewContext(source,{window,document,AbortController})
 function flush(){
  assert.equal(timers.size,1)
  const [id,{fn,ms}]=timers.entries().next().value
  timers.delete(id)
  fn()
  return ms
 }
 function start(read,ink){return watch(read,color=>colors.push(color),ink)}
 return {window,document,motion,timers,draws,colors,flush,start,canvases:()=>canvases}
}
const movie=color=>Object.assign(new EventTarget(),{
 tagName:'VIDEO',videoWidth:1000,videoHeight:1000,readyState:2,paused:false,ended:false,
 style:{objectFit:'cover',objectPosition:'50% 20%'},color
})

test('a static preset needs no canvas and the committed image is sampled only once',()=>{
 const f=fixture()
 let current={colors:['#0033cc']}
 const w=f.start(()=>current)
 assert.equal(f.colors.at(-1),seed(current.colors))
 assert.equal(f.canvases(),0)
 const image=Object.assign(new EventTarget(),{naturalWidth:0,naturalHeight:0,style:{},color:'#e42444'})
 current={media:image}
 w.refresh()
 assert.equal(f.colors.at(-1),'')
 assert.equal(f.timers.size,0)
 image.naturalWidth=600;image.naturalHeight=400
 image.dispatchEvent(new Event('load'))
 f.flush()
 assert.equal(f.colors.at(-1),seed([image.color]))
 w.refresh()
 assert.equal(f.draws.length,1)
 assert.equal(f.timers.size,0)
 w.stop()
})

test('switching between ready media never flashes the fallback colour',()=>{
 const f=fixture()
 let media=movie('#ca0505')
 const w=f.start(()=>({media,colors:['#0855cb']}))
 f.flush()
 const initial=f.colors.at(-1),count=f.colors.length
 media=movie('#03cc28')
 w.refresh()
 assert.equal(f.colors.at(-1),initial)
 f.flush()
 assert.equal(f.colors.length,count+1)
 assert.equal(f.colors.at(-1),seed([media.color]))
 w.stop()
})

test('a repainted canvas and a reused video element can replace the source without replacing the node',()=>{
 const f=fixture()
 let media=Object.assign(new EventTarget(),{width:600,height:800,style:{objectFit:'contain'},color:'#aa3030'})
 const w=f.start(()=>({media}))
 f.flush()
 assert.deepEqual(f.draws[0].slice(0,4),[0,0,600,800])
 media.color='#0566ef';w.refresh();f.flush()
 assert.equal(f.colors.at(-1),seed([media.color]))
 media=movie('#11aa55')
 media.currentSrc='blob:first';w.refresh();f.flush()
 media.currentSrc='blob:second';media.readyState=0;w.refresh()
 assert.equal(f.colors.at(-1),'')
 assert.equal(f.timers.size,0)
 media.readyState=2;media.color='#ddea11';media.dispatchEvent(new Event('loadeddata'))
 f.flush()
 assert.equal(f.colors.at(-1),seed([media.color]))
 w.stop()
})

test('video samples the visible crop, waits for a stable change and reuses one tiny canvas',()=>{
 const f=fixture(),media=movie('#0055ed'),w=f.start(()=>({media}))
 f.flush()
 assert.deepEqual(f.draws[0].slice(0,4),[0,87.5,1000,562.5])
 assert.equal(f.colors.at(-1),seed([media.color]))
 const count=f.colors.length
 for(const color of ['#ee1133','#0056ec','#ee1133','#0056ec','#ee1133']){
  media.color=color
  assert.ok(f.flush()>=2000)
  assert.equal(f.colors.length,count)
 }
 media.color='#ea1533'
 f.flush()
 assert.equal(f.colors.length,count+1)
 assert.equal(f.colors.at(-1),seed([media.color]))
 assert.equal(f.canvases(),1)
 w.stop()
})

test('pause, reduced motion, hidden pages and stop cancel work including queued callbacks',()=>{
 const f=fixture(),media=movie('#0055ed'),current={media},w=f.start(()=>current)
 f.flush()
 const stale=f.timers.values().next().value.fn
 for(const [target,key,event] of [[media,'paused','pause'],[f.motion,'matches','change'],[f.document,'hidden','visibilitychange']]){
  target[key]=true
  target.dispatchEvent(new Event(event))
  assert.equal(f.timers.size,0)
  stale()
  assert.equal(f.draws.length,1)
  target[key]=false
  target.dispatchEvent(new Event(event==='pause'?'playing':event))
  assert.equal(f.timers.size,1)
 }
 current.paused=true;w.refresh()
 assert.equal(f.timers.size,0)
 current.paused=false;w.refresh()
 f.window.dispatchEvent(new Event('pagehide'))
 assert.equal(f.timers.size,0)
 f.window.dispatchEvent(new Event('pageshow'))
 assert.equal(f.timers.size,1)
 const queued=f.timers.values().next().value.fn
 w.stop();w.stop();queued();w.refresh()
 media.dispatchEvent(new Event('playing'))
 f.document.dispatchEvent(new Event('visibilitychange'))
 assert.equal(f.draws.length,1)
 assert.equal(f.timers.size,0)
})

test('switching sources cancels stale reads, waits for loadeddata and falls back on tainted media',()=>{
 const f=fixture(),first=movie('#cc1100'),second=movie('#0055ed')
 let current={media:first}
 const w=f.start(()=>current)
 const stale=f.timers.values().next().value.fn
 second.readyState=0
 current={media:second,colors:['#11aa55']}
 w.refresh();stale()
 first.dispatchEvent(new Event('loadeddata'))
 assert.equal(f.colors.at(-1),seed(current.colors))
 assert.equal(f.draws.length,0)
 assert.equal(f.timers.size,0)
 second.readyState=2;second.denied=true
 second.dispatchEvent(new Event('loadeddata'))
 f.flush()
 assert.equal(f.colors.at(-1),seed(current.colors))
 assert.equal(f.timers.size,0)
 current={media:first}
 w.refresh();f.flush()
 assert.equal(f.colors.at(-1),seed([first.color]))
 assert.equal(f.canvases(),2)
 w.stop()
})

test('stalled video retains the last good seed without rereading or confirming a frozen frame',()=>{
 const f=fixture(),media=movie('#0055ed')
 media.currentTime=1
 const w=f.start(()=>({media}))
 f.flush()
 const original=f.colors.at(-1)
 media.currentTime=2;media.color='#ed3300'
 f.flush()
 f.flush()
 assert.equal(f.draws.length,2)
 assert.equal(f.colors.at(-1),original)
 media.readyState=1
 media.dispatchEvent(new Event('waiting'))
 assert.equal(f.timers.size,0)
 assert.equal(f.colors.at(-1),original)
 media.readyState=2;media.currentTime=3
 media.dispatchEvent(new Event('playing'))
 f.window.dispatchEvent(new Event('resize'))
 assert.ok(f.flush()>=2000)
 assert.equal(f.colors.at(-1),original)
 media.currentTime=4;f.flush()
 assert.equal(f.colors.at(-1),seed([media.color]))
 media.error={code:3}
 media.dispatchEvent(new Event('error'))
 assert.equal(f.colors.at(-1),'')
 assert.equal(f.timers.size,0)
 w.stop()
})

test('hidden startup reads no media and reduced motion leaves only a still first frame',()=>{
 const f=fixture(),media=movie('#0055ed')
 f.document.hidden=true
 let reads=0
 const w=f.start(()=>{reads++;return {media}})
 assert.equal(reads,0)
 assert.equal(f.timers.size,0)
 f.motion.matches=true;f.document.hidden=false
 f.document.dispatchEvent(new Event('visibilitychange'))
 f.flush()
 assert.equal(f.draws.length,1)
 assert.equal(f.timers.size,0)
 media.dispatchEvent(new Event('playing'))
 assert.equal(f.timers.size,0)
 w.stop()
})

test('caption contrast shares the crop and needs two distinct, broadly changed video frames',()=>{
 const f=fixture(),media=movie('#ffffff'),classes=new Set()
 const state={shade:12,wall:'local',mode:'silver'}
 const document={body:{
  classList:{toggle(key,on){if(on)classes.add(key);else classes.delete(key)}},
  style:{setProperty(){}}
 }}
 const land=readFileSync(join(__dirname,'../kernel/land.js'),'utf8')
 const {updatePaperInk,applyWallpaperTone}=runInNewContext(land+'\n;({updatePaperInk,applyWallpaperTone})',
  {document,state,Core:require('../kernel/base.js')})
 const dark=()=>classes.has('paperDarkInk')
 media.currentTime=0
 const w=f.start(()=>({media}),updatePaperInk)
 function frame(color,minority=0){
  media.currentTime++
  media.data=[...repeat(color,336-minority),...repeat('#ffffff',minority)]
  f.flush()
 }
 f.flush()
 assert.ok(dark())
 // Changing the veil should reuse the current sample.
 state.shade=70;applyWallpaperTone()
 assert.ok(!dark())
 state.shade=12;applyWallpaperTone()
 assert.ok(dark())
 assert.equal(f.draws.length,1)
 frame('#000000')
 f.flush() // A stalled decoder is not a second vote.
 frame('#000000')
 assert.ok(dark())
 frame('#000000')
 assert.ok(!dark())
 frame('#111111',54);frame('#111111',54)
 assert.ok(!dark())
 frame('#ffffff')
 media.paused=true;w.refresh()
 assert.equal(f.timers.size,0)
 media.paused=false;w.refresh()
 frame('#ffffff')
 assert.ok(!dark())
 frame('#ffffff')
 assert.ok(dark())
 frame('#888888');frame('#888888')
 assert.ok(dark()) // Inside the dead band the current ink stays in place.
 assert.equal(f.canvases(),1)
 assert.equal(f.draws.length,media.currentTime+1)
 const queued=f.timers.values().next().value.fn
 w.stop()
 media.dispatchEvent(new Event('playing'))
 queued()
 assert.ok(!dark())
 assert.equal(f.timers.size,0)
 assert.equal(f.draws.length,media.currentTime+1)
})
