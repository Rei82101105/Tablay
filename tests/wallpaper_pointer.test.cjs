'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const {runInNewContext}=require('node:vm')
const source=['motion','playback'].map(name=>
 readFileSync(join(__dirname,'../plugins/wallengine/'+name+'.js'),'utf8')).join('\n')

// Route the host's messages to a single generated draggable scene layer.
// No project files, author code, timers, user storage or graphics device.
function fixture(){
 const listeners={},frames=new Map(),events=[],prefs={pointer:true}
 let seq=0
 const target={closest:()=>null,contains:t=>t===target}
 function addEventListener(type,fn,opts){
  const fns=listeners[type]??=[]
  if(opts===true||opts?.capture)fns.unshift(fn)
  else fns.push(fn)
 }
 const doc={hidden:false,addEventListener,querySelector:()=>null,elementFromPoint:()=>target}
 const {motion,play}=runInNewContext(source+'\n;({motion:SceneMotion,play:ProjectPlayback})',{
  window:{addEventListener},document:doc,navigator:{},innerWidth:800,innerHeight:600,performance,clearTimeout,
  ProjectPrefs:{get:()=>({...prefs})},ProjectSignal:{bind(){}},
  requestAnimationFrame(fn){frames.set(seq,fn);return seq++},
  cancelAnimationFrame(id){frames.delete(id)}
 })
 const layer={id:1,localOrigin:[400,300,0],size:[100,80],localScale:[1,1,1],visible:true,
  srcObject:{origin:{script:'dragOffset cursorDown() cursorMove() cursorUp()'}}}
 const size={width:800,height:600}
 motion.attach([layer],{orthogonalprojection:size})
 const player=id=>({sceneItem:{draggable:true},volume(){},pointer(value,click,drag){
  events.push({id,phase:drag||(click?'click':value?'hover':'leave'),at:value&&[...value]})
  if(id==='a'&&value)motion.viewport(drag||'move',...value,size,'fill')
 }})
 const a=player('a'),b=player('b')
 function bind(id='a',paused=false){play.bind(id,id==='a'?a:b,null,paused)}
 function fire(type,extra={}){
  const e={type,target,pointerType:'mouse',pointerId:1,isPrimary:true,button:0,buttons:0,
   clientX:400,clientY:300,preventDefault(){this.defaultPrevented=true},...extra}
  for(const fn of listeners[type]||[])fn(e)
  return e
 }
 function tick(){
  for(const [id,fn] of frames){frames.delete(id);fn()}
 }
 bind()
 return {fire,bind,events,layer,frames,tick,phases:()=>events.map(e=>e.phase),
  start:()=>fire('pointerdown',{buttons:1,altKey:true}),
  enable(value){prefs.pointer=value;play.refresh()},
  flip(){prefs.flipX=true;play.refresh()},
  hide(value){doc.hidden=value;fire('visibilitychange')}}
}

test('only the mouse that started Alt-drag can move, end or cancel that layer',()=>{
 for(const type of ['pointerdown','pointercancel','pointerleave']){
  const {fire,start,layer,tick,phases}=fixture()
  assert.equal(start().defaultPrevented,true)
  const touch={pointerId:5,pointerType:'touch'}
  fire(type,touch)
  fire('pointermove',{...touch,buttons:1,clientX:120})
  fire('pointerup',touch)
  fire('pointermove',{buttons:1,clientX:500})
  fire('pointerup',{clientX:520})
  fire('pointermove',{clientX:620});tick()
  assert.equal(layer.localOrigin[0],520,type)
  assert.deepEqual(phases(),['down','move','up','hover'],type)
 }
})

test('a missing button release cannot convert ordinary hover into a drag',()=>{
 const {fire,start,phases,layer,tick}=fixture()
 start()
 fire('pointermove',{clientX:520,buttons:0});tick()
 assert.deepEqual(phases(),['down','cancel','hover'])
 assert.equal(layer.localOrigin[0],400)
})

const interruptions={
 pointercancel:s=>s.fire('pointercancel'),
 pointerleave:s=>s.fire('pointerleave'),
 blur:s=>s.fire('blur'),
 'hiding the tab':s=>{s.hide(true);s.hide(false)},
 'pausing playback':s=>{s.bind('a',true);s.bind()},
 'disabling input':s=>{s.enable(false);s.enable(true)},
 'changing the player':s=>s.bind('b'),
 pagehide:s=>s.fire('pagehide')
}
for(const [reason,stop] of Object.entries(interruptions)){
 test(reason+' clears the active drag, tap and queued hover',()=>{
  const drag=fixture()
  drag.start();stop(drag)
  drag.fire('pointermove',{buttons:1,clientX:540});drag.fire('pointerup')
  assert.deepEqual(drag.events.map(e=>e.id+':'+e.phase),['a:down','a:cancel'])
  assert.equal(drag.layer.localOrigin[0],400)
  const hover=fixture()
  hover.fire('pointermove');stop(hover)
  assert.equal(hover.frames.size,0)
  hover.tick()
  assert.ok(!hover.phases().includes('hover'))
  const tap=fixture()
  tap.fire('pointerdown');stop(tap);tap.fire('click',{detail:1,isTrusted:true})
  assert.deepEqual(tap.phases(),[])
 })
}

test('hover coalesces the latest position and respects flips, clicks and controls',()=>{
 const {fire,frames,tick,events,flip}=fixture()
 for(let x=100;x<=600;x++)fire('pointermove',{clientX:x})
 fire('pointercancel',{pointerId:7,pointerType:'touch'})
 flip()
 assert.equal(frames.size,1)
 tick()
 assert.deepEqual(events,[{id:'a',phase:'hover',at:[.25,.5]}])
 fire('pointermove',{clientX:120})
 fire('pointerdown')
 fire('pointercancel',{pointerId:7,pointerType:'touch'})
 fire('pointerup')
 fire('click',{detail:1,isTrusted:true});tick()
 assert.equal(events.at(-1).phase,'click')
 assert.deepEqual(events.at(-1).at,[.5,.5])
 fire('pointermove',{clientX:120})
 fire('pointermove',{target:{closest:()=>true}})
 fire('pointermove',{pointerType:'touch'})
 tick()
 assert.equal(events.at(-1).phase,'leave')
})

test('reject blocked targets, synthetic clicks, modifiers and a drag that returned to its start',()=>{
 const {fire,events}=fixture()
 const button={closest:()=>true}
 assert.ok(!fire('pointerdown',{altKey:true,target:button}).defaultPrevented)
 const tap={detail:1,isTrusted:true}
 fire('pointerdown');fire('click',{...tap,isTrusted:false})
 fire('pointerdown',{ctrlKey:true});fire('click',tap)
 fire('pointerdown');fire('pointermove',{clientX:404,buttons:1});fire('pointerup');fire('click',tap)
 assert.deepEqual(events,[])
})
