const test=require('node:test')
const assert=require('node:assert/strict')
const Core=require('../src/core.js')
const {plugins,registry,apiVersion}=require('../src/plugins.js')

test('a plugin cannot shadow the shared conditions that gate removed scripts',()=>{
 const desktop=plugins.find(m=>m.layout==='tablet')
 for(const id of ['workspace','catalog','folders','community','desktops','bar']){
  const addon={...desktop,id,layout:id,community:true,defaults:{['addon'+id]:false}}
  assert.throws(()=>registry([desktop,addon]),/插件清单无效/,id)
 }
})

test('startup excludes transitive dependents even when only the base was removed',()=>{
 const desktop=plugins.find(m=>m.layout==='tablet')
 const child=(id,requires)=>({...desktop,id,layout:id,defaults:{['addon'+id]:false},requires})
 const list=registry([child('reader',['cards']),child('cards',['full']),desktop])
 assert.deepEqual(list.map(m=>m.id),['full','cards','reader'])
 const boot=require('node:fs').readFileSync(require.resolve('../src/boot.js'),'utf8')
 const profile=require('node:vm').runInNewContext(boot+'\n;RuntimeProfile',{
  window:{},TablayPlugins:{plugins:list},TablayBundle:{},profileFeatures:require('../src/profile-features.js'),
  startupPaper:{data:{uninstalled:['full']}},Core:{removed:data=>data.uninstalled}
 })
 assert.deepEqual(list.filter(m=>profile.has(m.id)),[])
 assert.equal(profile.matches({uninstalled:['full','cards','reader']}),true)
 assert.equal(profile.matches({uninstalled:[]}),false)
})

test('registry accepts new desktop styles, freezes metadata and orders dependencies first',()=>{
 const phone=plugins.find(m=>m.layout==='tablet')
 const example={...phone,id:'cards',name:'卡片',layout:'cards',defaults:{cardsEnabled:false},requires:[phone.id]}
 const list=registry([example,phone])
 assert.deepEqual(list.map(m=>m.id),[phone.id,'cards'])
 assert.ok(Object.isFrozen(list))
 for(const m of list){
  assert.ok(Object.isFrozen(m)&&Object.isFrozen(m.defaults)&&Object.isFrozen(m.requires))
 }
 example.defaults.cardsEnabled=true
 example.requires.length=0
 assert.equal(list[1].defaults.cardsEnabled,false)
 assert.deepEqual(list[1].requires,[phone.id])
})

test('invalid manifests cannot shadow modes, claim another switch or create dependency cycles',()=>{
 const phone=plugins.find(m=>m.layout==='tablet')
 const dir=plugins.find(m=>m.layout==='directory')
 for(const patch of [
  {id:dir.id},{id:'constructor'},{id:undefined},{layout:'minimal'},{layout:dir.layout},
  {layout:['cards']},{type:'功能'},{name:'<i>unsafe</i>'},{tint:'untrusted class'},
  {defaults:{pages:true}},{defaults:{engineOptions:true}},{defaults:{tileStartModes:true}},{symbol:'invalid"'},
  {defaults:dir.defaults},{defaults:{full:true}},{defaults:{invalid:'true'}},
  {apiVersion:apiVersion+1},{version:'latest'},{name:''},{requires:['missing']},
  {requires:[dir.id,dir.id]},{requires:[phone.id]}
 ])assert.throws(()=>registry([dir,{...phone,...patch}]),JSON.stringify(patch))
 assert.throws(()=>registry([{...phone,requires:[dir.id]},{...dir,requires:[phone.id]}]))
})

test('legacy combined-view settings upgrade once without losing layouts or bookmarks',()=>{
 for(const layout of ['tablet','directory']){
  const old={...Core.initial(),full:true,layout,bookmarks:true}
  delete old.phoneEnabled
  delete old.directory
  const next=Core.validate(old,{})
  assert.equal(next.layout,layout)
  assert.ok(next.full&&next.phoneEnabled&&next.directory&&next.bookmarks)
  old.uninstalled=['full']
  const removed=Core.validate(old,{})
  assert.deepEqual(Core.layouts(removed),[])
  assert.ok(!removed.full&&removed.bookmarks)
  assert.deepEqual(new Set(removed.uninstalled),new Set(['full','directory']))
  Core.setInstalled(removed,'directory',true)
  Core.setEnabled(removed,'directory',true)
  const restored=Core.validate(removed,{})
  assert.ok(!restored.full&&!restored.phoneEnabled&&restored.directory&&restored.bookmarks)
 }
})

test('all enabled, stopped and removed combinations survive backup with independent bookmark management',()=>{
 const statuses=['enabled','stopped','removed']
 for(const phone of statuses)for(const directory of statuses)for(const bookmarks of statuses){
  const state=Core.initial()
  const transitions={full:phone,directory,bookmarks}
  for(const [id,status] of Object.entries(transitions)){
   if(status==='removed')Core.setInstalled(state,id,false)
   else Core.setEnabled(state,id,status==='enabled')
  }
  const clean=Core.validate(JSON.parse(Core.backupText(state)),{})
  assert.equal(clean.full,false)
  for(const [id,status] of Object.entries(transitions)){
   assert.equal(Core.installed(clean,id),status!=='removed')
   assert.equal(Core.active(clean,id),status==='enabled')
  }
  const root={children:[{id:'1',children:[{id:'2',title:'Example',url:'https://example.org/'}]}]}
  if(bookmarks==='removed'||(phone!=='enabled'&&directory!=='enabled')){
   assert.throws(()=>Core.importToolbar(clean,root,{}))
  }else{
   const result=Core.importToolbar(clean,root,{}).state
   assert.equal(result.layout,phone==='enabled'?'tablet':'directory')
   assert.equal(result.full,true)
   assert.equal(result.bookmarks,clean.bookmarks)
  }
 }
})

test('only removing the current desktop exits to minimal, never mutating the shared collection',()=>{
 for(const [id,layout,other] of [['full','tablet','directory'],['directory','directory','full']]){
  const state={...Core.initial(),full:true,layout,bookmarks:true}
  state.pages[0].items=[{uid:'one',name:'Example',url:'https://example.org/',slot:3}]
  const before=structuredClone(state.pages)
  Core.setEnabled(state,other,false)
  assert.ok(state.full&&Core.canView(state,layout))
  Core.setEnabled(state,other,true)
  Core.setInstalled(state,id,false)
  assert.ok(!state.full&&Core.active(state,other)&&state.bookmarks)
  assert.equal(Core.canView(state,layout),false)
  Core.setInstalled(state,id,true)
  assert.ok(!state.full&&!Core.active(state,id))
  Core.setEnabled(state,id,true)
  assert.ok(!state.full&&Core.canView(state,layout))
  assert.deepEqual(state.pages,before)
 }
})
