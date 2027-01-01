'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const {runInNewContext}=require('node:vm')
const {createPluginRuntime,createPluginScope}=require('../src/plugin-runtime.js')

test('one settings registration owns its configuration hooks and cannot collide with another entry',()=>{
 const adapters=[{restore(){}}]
 const {register,handlers}=createPluginRuntime(id=>['demo','without','taken'].includes(id),adapters)
 const settings=()=>{},sync=()=>{}
 const configuration={exportConfig(data){data.value='saved'}}
 for(const bad of [null,{},{settings,sync:7},{settings,id:'without'},
   {settings,configuration:{}},{settings,configuration:{previewConfig:false}},
   {settings,configuration:{...configuration,id:'without'}}]){
  assert.throws(()=>register('demo',bad))
 }
 assert.deepEqual(Object.keys(handlers),[])
 assert.equal(adapters.length,1)
 assert.throws(()=>register('missing',{settings,configuration}))
 register('demo',{settings,sync,configuration})
 register('without',{settings})
 assert.deepEqual(handlers.demo,{settings,sync})
 assert.ok(Object.isFrozen(handlers.demo)&&Object.isFrozen(adapters[1]))
 assert.throws(()=>register('demo',{settings,configuration}))
 assert.deepEqual(adapters.map(a=>a.id),[undefined,'demo'])
 const data={}
 configuration.exportConfig=()=>assert.fail('registration must snapshot the hooks')
 adapters[1].exportConfig(data)
 assert.deepEqual(data,{value:'saved'})
 adapters.push({id:'taken'})
 assert.throws(()=>register('taken',{settings,configuration}))
 assert.ok(!handlers.taken)
})

test('one scope disposes both DOM and extension listeners, including queued callbacks',()=>{
 const target=new EventTarget(),callbacks=new Set(),received=[]
 const event={
  addListener(fn){callbacks.add(fn)},
  removeListener(fn){assert.ok(callbacks.delete(fn))}
 }
 const {listen,signal,dispose}=createPluginScope()
 target.addEventListener('change',()=>received.push('dom'),{signal})
 listen(undefined,()=>assert.fail())
 listen(event,(...args)=>received.push(args))
 const [queued]=callbacks
 target.dispatchEvent(new Event('change'))
 queued('one',2)
 dispose()
 dispose()
 listen(event,()=>assert.fail())
 target.dispatchEvent(new Event('change'))
 queued('stale')
 assert.ok(signal.aborted)
 assert.equal(callbacks.size,0)
 assert.deepEqual(received,['dom',['one',2]])
})

test('desktop callbacks belong to a mounted source and are retired before renderer cleanup',()=>{
 const adapters=[],runtime=createPluginRuntime(id=>id==='reading',adapters)
 const calls=[]
 const state={full:true,source:'local',pages:[{uid:'page',items:[
  {uid:'a',name:'Reading',url:'https://example.invalid/page'}
 ]}]}
 const host={
  PageStandby:{asleep:false},
  state,AbortController,organizing:false,registerPlugin:runtime.register,moduleHandlers:runtime.handlers,
  Core:{desktopFor:()=>({community:true,name:'Example'}),siteSource:s=>s.source,web:()=>true},
  document:{createElement:()=>({setAttribute(){},remove(){calls.push('removed')}})},
  $:()=>({append(){}}),siteIcon:{renderer:()=>()=>calls.push('icon')},icon(){},motionEnabled(){},
  Engines:{list:()=>[],find:()=>true},location:{assign:()=>calls.push('open')},
  settings:()=>calls.push('settings'),search:()=>calls.push('search'),view:()=>calls.push('exit'),
  console:{error:()=>calls.push('error')},draw:()=>calls.push('draw'),msg:()=>calls.push('message')
 }
 runInNewContext(readFileSync(join(__dirname,'../src/desktop-host.js'),'utf8'),host)
 let active,fail=false
 function render(api){
  active=api
  api.signal.addEventListener('abort',()=>calls.push('aborted'))
  if(fail)throw Error('render failed')
  return {cleanup(){
   assert.ok(api.signal.aborted)
   api.preferences()
   api.exit()
   calls.push('cleanup')
   throw Error('cleanup failed')
  }}
 }
 render.bridge=()=>({configuration:{exportAssets(){}}})
 host.registerDesktop('reading',render)
 assert.throws(()=>host.registerDesktop('reading',render))
 assert.deepEqual(adapters.map(a=>a.id),['reading'])
 const desktop=runtime.handlers.reading
 assert.ok(Object.isFrozen(desktop))
 desktop.render()
 function interact(){
  active.open('a')
  active.preferences()
  active.webSearch.submit('engine','example')
  active.exit()
 }
 interact()
 assert.deepEqual(calls.splice(0),['open','settings','search','exit'])
 state.source='manual'
 interact()
 assert.equal(active.current(),null)
 assert.equal(active.change('stale'),false)
 host.unmountStyle()
 host.unmountStyle()
 interact()
 active.drawIcon({},'a')
 assert.deepEqual(calls.splice(0),['aborted','cleanup','error','removed'])
 fail=true
 desktop.render()
 assert.ok(!state.full&&active.signal.aborted)
 assert.deepEqual(calls,['error','aborted','removed','draw','message'])
})

test('a sleeping desktop accepts revisions without mounting each intermediate view',()=>{
 const clients=new Set(),events=[]
 const runtime=createPluginRuntime(()=>true,[])
 const host={
  PageStandby:{asleep:true,watch(c){
   clients.add(c)
   c.signal.addEventListener('abort',()=>clients.delete(c),{once:true})
   c.sleep()
  }},
  Core:{desktopFor:()=>({community:true,name:'Style'}),siteSource:s=>s.source,web:()=>true},
  state:{full:true,source:'local',pages:[]},AbortController,registerPlugin:runtime.register,moduleHandlers:runtime.handlers,
  document:{createElement:()=>({setAttribute(){},remove(){}})},$:()=>({append(){}}),
  siteIcon:{renderer:()=>{events.push('icons');return ()=>{}}},Engines:{list:()=>[]},icon(){},motionEnabled(){},
  renderDesk(){host.unmountStyle();runtime.handlers.reading.render()}
 }
 runInNewContext(readFileSync(join(__dirname,'../src/desktop-host.js'),'utf8')+
  '\nthis.session=()=>desktopSession',host)
 host.registerDesktop('reading',({data})=>{
  events.push(data)
  return {restoreView(view){events.push(view.top)}}
 })
 for(const data of ['old','intermediate','current']){
  host.state.desktopData={reading:data}
  const view=host.session()?.captureView?.()||{top:950}
  host.renderDesk()
  host.session().restoreView?.(view)
 }
 assert.deepEqual(events,[])
 assert.equal(clients.size,1)
 host.PageStandby.asleep=false
 for(const c of [...clients])c.wake()
 assert.deepEqual(events,['icons','current',950])
 assert.equal(clients.size,0)
 host.PageStandby.asleep=true
 host.renderDesk()
 host.unmountStyle()
 assert.equal(clients.size,0)
})
