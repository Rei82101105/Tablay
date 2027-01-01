'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {getEventListeners}=require('node:events')
const {readFileSync}=require('node:fs')
const {resolve}=require('node:path')
const {runInNewContext}=require('node:vm')
const {createPluginRuntime,createPluginScope}=require('../src/plugin-runtime.js')

test('strict checkJs rejects missing and non-callable members on registered hook pairs',()=>{
 const ts=require('typescript')
 const file=require.resolve('../src/plugin-runtime.js')
 const {options}=ts.convertCompilerOptionsFromJson(require('../tsconfig.json').compilerOptions,resolve(__dirname,'..'))
 const host=ts.createCompilerHost(options),read=host.readFile
 // Append typed calls in memory so they see the real JSDoc without adding globals to the build.
 const calls=[
  "const {register,handlers}=createPluginRuntime(()=>true,[])",
  "const settings=()=>{},no=()=>false",
  "register('plain',{settings})",
  "register('ok',{settings,draft:{active:no,closed:no},shortcuts:{blocked:no,search:no}})",
  "handlers.ok.draft?.closed(document.body)",
  "handlers.ok.shortcuts?.search(document.body)",
  "register('a',{settings,draft:{closed:no}})",
  "register('b',{settings,draft:{active:no,closed:1}})",
  "register('c',{settings,shortcuts:{blocked:no}})",
  "register('d',{settings,shortcuts:{blocked:true,search:no}})"
 ]
 const source=read(file)+'\n'
 host.readFile=path=>resolve(path)===file?source+calls.join('\n'):read(path)
 const errors=ts.getPreEmitDiagnostics(ts.createProgram([file],options,host))
 const lineOffset=source.split('\n').length-1
 assert.deepEqual(errors.map(d=>[d.file.getLineAndCharacterOfPosition(d.start).line-lineOffset,d.code]),
  [[6,2741],[7,2322],[8,2741],[9,2322]])
})

test('registration rejects unusable settings and incomplete callback pairs before publishing either record',()=>{
 const adapters=[],{register,handlers}=createPluginRuntime(id=>id==='demo',adapters)
 const configuration={exportConfig(){}}
 const settings=()=>{},no=()=>false
 const draft={active:no,closed:no},shortcuts={blocked:no,search:no}
 for(const bad of [
  {draft:null},{draft:{closed:no}},{draft:{active:no,closed:1}},
  {shortcuts:null},{shortcuts:{blocked:no}},{shortcuts:{blocked:true,search:no}}
 ]){
  assert.throws(()=>register('demo',{settings,configuration,...bad}),/无效的插件入口/)
 }
 // Only enumerable own properties survive the spread into the studio descriptor.
 const inherited=Object.assign(Object.create({settings}),{configuration})
 assert.throws(()=>register('demo',inherited),/无效的插件入口/)
 assert.deepEqual(Object.keys(handlers),[])
 assert.equal(adapters.length,0)
 register('demo',{settings,configuration,draft,shortcuts})
 assert.equal(handlers.demo.draft.active(),false)
 assert.equal(handlers.demo.draft.closed({}),false)
 assert.equal(handlers.demo.shortcuts.blocked(),false)
 assert.equal(handlers.demo.shortcuts.search({}),false)
 assert.throws(()=>register('demo',{settings,configuration}),/无效的插件入口/)
 assert.equal(adapters.length,1)
})

test('page removal retires the old scope before reload and reinstall starts disabled',async()=>{
 const events=new Set(),target=new EventTarget(),seen=[]
 const event={addListener:fn=>events.add(fn),removeListener:fn=>assert.ok(events.delete(fn))}
 const lifecycle=readFileSync(require.resolve('../src/lifecycle.js'),'utf8')
 const moduleCode=readFileSync(require.resolve('../src/plugin-settings.js'),'utf8')
 function listeners(count){
  assert.equal(events.size,count)
  assert.equal(getEventListeners(target,'change').length,count)
 }
 let queued
 for(let page=0;page<10;page++){
  const host={
   createPluginRuntime,feature:id=>id==='demo',Core:{adapters:[],installed:(next,id)=>next.has(id)},
   modules:[],privateHost:false,viewRequest:0,requestedFull:false,location:{reload:()=>seen.push('reload')}
  }
  const {moduleHandlers,registerPlugin,PluginLifecycle}=runInNewContext(
   moduleCode+'\n'+lifecycle+'\n;({moduleHandlers,registerPlugin,PluginLifecycle})',host)
  let scope
  registerPlugin('demo',{
   async settings(el,target,word){el.textContent=target+' '+word},
   sync(on,present){
    if(!on){scope?.dispose();if(!present)seen.push('stop');return}
    scope=createPluginScope()
    target.addEventListener('change',()=>seen.push('dom'),{signal:scope.signal})
    scope.listen(event,value=>seen.push(value))
   },
   remove(){scope.dispose();seen.push('remove')}
  })
  assert.equal(host.Core.adapters.length,0)
  const m={id:'demo',...moduleHandlers.demo},el={}
  host.modules.push(m)
  m.sync(false,true)
  await m.settings(el,'preferences','demo')
  assert.equal(el.textContent,'preferences demo')
  listeners(0)
  m.sync(true,true)
  listeners(1)
  queued?.('prior page')
  const [old]=events
  m.sync(false,true)
  listeners(0)
  m.sync(true,true)
  listeners(1)
  old('prior mount')
  queued=events.values().next().value
  queued('current')
  target.dispatchEvent(new Event('change'))
  await PluginLifecycle.restart(new Set())
  listeners(0)
  queued('after removal')
  assert.deepEqual(seen.splice(0),['current','dom','stop','remove','reload'])
 }
})
