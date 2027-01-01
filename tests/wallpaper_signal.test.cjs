const {test}=require('node:test')
const assert=require('node:assert/strict')
const {runInNewContext}=require('node:vm')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const flush=()=>new Promise(r=>setImmediate(r))
function fixture(){
 const listeners=new Set(),messages=[]
 const events={addListener:f=>listeners.add(f),removeListener:f=>listeners.delete(f)}
 const tabs={onUpdated:events,onRemoved:events,getCurrent:async()=>({id:8}),query:async()=>[{id:8,audible:true},{id:2,audible:true,mutedInfo:{muted:true}}]}
 const target={sceneItem:{bank:true},signal:m=>messages.push(m)}
 const video={stop(){this.stopped=true}},audio={kind:'audio',stop(){this.stopped=true},addEventListener(k,f){this.end=f}}
 const data={video,audio,requests:0}
 class AudioContext{
  constructor(){data.ctx=this}
  createAnalyser(){return {frequencyBinCount:512,getByteFrequencyData(out){out[21]=151}}}
  createMediaStreamSource(){return {connect(){},disconnect(){}}}
  resume(){return data.resume?.()??Promise.resolve()}
  async close(){this.closed=true}
 }
 const env={Platform:{api:{tabs}},window:{addEventListener(){},dispatchEvent(){}},document:{addEventListener(){},hidden:false},
  Event:class{},privateHost:false,AudioContext,queueMicrotask,clearTimeout,setTimeout,setInterval(fn){data.tick=fn;return 1},clearInterval(){data.tick=null},
  navigator:{mediaDevices:{getDisplayMedia:async opts=>{
   data.opts=opts;data.requests++
   return {getVideoTracks:()=>[video],getAudioTracks:()=>data.noAudio?[]:[audio],getTracks:()=>[audio,video]}
  }}}}
 const s=runInNewContext(readFileSync(join(__dirname,'../plugins/wallengine/signal.js'),'utf8')+'\nProjectSignal',env)
 return {s,tabs,target,listeners,messages,data,doc:env.document}
}
test('music mode observes audible state only, ignores this page and muted tabs, releases listeners',async()=>{
 const {s,tabs,target,listeners,messages,data}=fixture()
 s.bind('one',target,true,false)
 await flush()
 assert.equal(data.requests,0)
 assert.equal(messages.some(m=>m.audible),false)
 assert.ok(listeners.size>=2)
 tabs.query=async opts=>{assert.deepEqual(Object.keys(opts),['audible']);return [{id:10,audible:true}]}
 for(const listener of listeners)listener(10,{audible:true})
 await flush()
 assert.equal(messages.at(-1).audible,true)
 s.bind('one',target,false,false)
 assert.equal(messages.at(-1).audible,false)
 assert.equal(listeners.size,0)
})
test('late tab queries cannot reactivate a previous wallpaper',async()=>{
 const {s,tabs,target,messages}=fixture()
 let send
 tabs.query=()=>new Promise(r=>send=r)
 s.bind('one',target,true,false)
 await flush()
 s.bind(null,null,false,true)
 send([{id:4,audible:true}])
 await flush()
 assert.equal(messages.some(m=>m.audible),false)
})
test('audio sharing requires a click, discards video, provides spectra, releases on end or switch',async()=>{
 const {s,target,data,messages}=fixture()
 s.bind('one',target,true,false)
 assert.equal(data.requests,0)
 await s.connect()
 assert.equal(data.requests,1)
 assert.equal(data.opts.systemAudio,'include')
 assert.equal(data.video.stopped,true)
 data.tick()
 assert.equal(messages.at(-1).bins[21],151)
 data.audio.end()
 assert.equal(data.ctx.closed,true)
 assert.equal(data.audio.stopped,true)
 assert.equal(data.tick,null)
 data.audio.stopped=false
 await s.connect()
 s.bind('two',{...target},true,false)
 assert.equal(data.audio.stopped,true)
 assert.equal(data.ctx.closed,true)
})
test('a silent screen share never leaves capture running',async()=>{
 const {s,target,data}=fixture()
 data.noAudio=true
 s.bind('one',target,true,false)
 await s.connect()
 assert.equal(data.video.stopped,true)
 assert.match(s.info().error,/音频|声音/)
 assert.equal(s.info().connected,false)
})
test('same-scene reconfiguration keeps the selected source, visible pause ends it',async()=>{
 const {s,target,data,doc}=fixture()
 s.bind('one',target,true,false)
 await s.connect()
 const next={...target}
 // The media host synchronously releases the old poster before attaching
 // a new record, including when switching settings on the same scene.
 s.bind(null,null,false,true)
 s.bind(null,null,false,true)
 s.bind('one',next,true,false)
 await flush()
 assert.equal(data.requests,1)
 assert.equal(s.info().connected,true)
 doc.hidden=true
 s.bind('one',next,true,true)
 assert.equal(data.tick,null)
 assert.equal(s.info().connected,true)
 doc.hidden=false
 s.bind('one',next,true,false)
 assert.equal(s.info().connected,true)
 assert.equal(typeof data.tick,'function')
 assert.equal(data.requests,1)
 s.bind('one',next,true,true)
 assert.equal(data.audio.stopped,true)
 assert.equal(data.ctx.closed,true)
 assert.equal(s.info().connected,false)
 assert.equal(s.info().paused,true)
 s.bind('one',next,true,false)
 assert.equal(data.requests,1)
 assert.equal(s.info().paused,false)
})
for(const opening of [false,true])test('returning to a paused scene ends '+(opening?'a starting':'an active')+' share',async()=>{
 const {s,target,data,doc}=fixture()
 let resume
 if(opening)data.resume=()=>new Promise(done=>{resume=done})
 s.bind('one',target,true,false)
 const connected=s.connect()
 await flush()
 doc.hidden=true
 s.bind('one',target,true,true)
 assert.equal(s.info().connected,!opening)
 assert.equal(s.info().pending,opening)
 assert.ok(!data.audio.stopped)
 // Another tab paused this same scene before the standby timeout.
 doc.hidden=false
 s.bind('one',target,true,true)
 assert.equal(data.audio.stopped,true)
 assert.equal(data.ctx.closed,true)
 assert.equal(s.info().pending,false)
 resume?.()
 await connected
 s.bind('one',target,true,false)
 assert.equal(s.info().connected,false)
 assert.equal(data.tick,null)
 assert.equal(data.requests,1)
})
test('paused before the chooser returns releases all tracks without feeding a stale player',async()=>{
 const {s,target,data}=fixture()
 s.bind('one',target,true,false)
 const pending=s.connect()
 s.bind('one',target,true,true)
 await pending
 assert.equal(data.audio.stopped,true)
 assert.equal(data.video.stopped,true)
 assert.equal(s.info().connected,false)
 assert.equal(s.info().pending,false)
 assert.equal(data.ctx,undefined)
})
test('standby releases an acquired track before audio startup settles',async()=>{
 const {s,target,data,doc}=fixture()
 let resume
 data.resume=()=>new Promise(done=>{resume=done})
 s.bind('one',target,true,false)
 const opening=s.connect()
 await flush()
 assert.equal(s.info().pending,true)
 assert.equal(data.video.stopped,true)
 doc.hidden=true
 s.bind('one',target,true,true)
 assert.ok(!data.audio.stopped,'short switch ended the share')
 s.bind(null,null,false,true)
 assert.equal(data.audio.stopped,true)
 assert.equal(data.ctx.closed,true)
 assert.equal(s.info().pending,false)
 assert.equal(data.tick,null)
 // The cancelled promise must not clear a newer session or stop its tracks.
 doc.hidden=false
 data.resume=null
 data.audio.stopped=false
 s.bind('two',target,true,false)
 await s.connect()
 resume()
 await opening
 assert.equal(s.info().connected,true)
 assert.equal(data.audio.stopped,false)
 assert.ok(!data.ctx.closed)
 assert.equal(data.requests,2)
 s.disconnect()
})
test('detaching without a same-turn replacement releases the stream',async()=>{
 const {s,target,data}=fixture()
 s.bind('one',target,true,false)
 await s.connect()
 s.bind(null,null,false,true)
 await flush()
 assert.equal(s.info().connected,false)
 assert.equal(data.audio.stopped,true)
 assert.equal(data.tick,null)
})
