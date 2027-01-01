const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const source=readFileSync(require.resolve('../plugins/community/tiles/media.js'),'utf8')
const flush=()=>new Promise(resolve=>setImmediate(resolve))

test('the final movie subscriber releases its decoder, frame request and local URL exactly once',async()=>{
 let reads=0,released=0,stopped=0,cancelled=0
 const video={videoWidth:8,videoHeight:8,duration:1,currentTime:0,readyState:2,
  set src(url){queueMicrotask(()=>this.onloadeddata())},
  requestVideoFrameCallback(){return 83},
  cancelVideoFrameCallback(id){assert.equal(id,83);cancelled++},
  play(){},pause(){stopped++},load(){},removeAttribute(){}
 }
 const movies=runInNewContext(source+'\n;tileMovies()',{
  TilePictures:{read:async()=>{reads++;return {type:'video/webm'}}},
  document:{createElement:()=>video},AbortController,setTimeout,clearTimeout,
  URL:{createObjectURL:()=>'blob:sample',revokeObjectURL(){released++}}
 })
 const draws=[0,0]
 const stop=draws.map((_,i)=>movies.subscribe('shared',()=>draws[i]++,assert.fail))
 await flush()
 assert.equal(reads,1)
 assert.deepEqual(draws,[1,1])
 stop[0]()
 assert.equal(stopped,0)
 stop[1]()
 stop[0]()
 stop[1]()
 assert.deepEqual({released,stopped,cancelled},{released:1,stopped:1,cancelled:1})
})

test('revealing the front on unmount cannot restart a movie or consume a late read',async()=>{
 let notify,reads=0,finish,opened=0
 const pending=new Promise(resolve=>{finish=resolve})
 const document=new EventTarget()
 document.createElement=tag=>{if(tag==='video')opened++;return {}}
 const create=runInNewContext(source+'\n;createTileMediaDeck',{
  document,AbortController,clearTimeout,
  TilePictures:{read(){reads++;return pending}},
  matchMedia:()=>new EventTarget(),
  IntersectionObserver:class{constructor(fn){notify=fn} observe(){} unobserve(){} disconnect(){}},
  ResizeObserver:class{observe(){} unobserve(){} disconnect(){}},
  make:()=>({setAttribute(){},replaceChildren(){},remove(){},querySelector(){return null}})
 })
 const signal=new AbortController(),deck=create({},signal.signal)
 const host=new EventTarget()
 const player=deck.mount(host,{media:'asset',kind:'video'})
 notify([{target:host,isIntersecting:true,intersectionRect:{width:10,height:10}}])
 assert.equal(reads,1)
 deck.covered(host,true)
 // unmountStyle aborts the group watcher before the history frame handoff.
 signal.abort()
 deck.covered(host,false)
 deck.destroy()
 player.destroy()
 finish({type:'video/webm'})
 await flush()
 assert.equal(reads,1)
 assert.equal(opened,0)
})
