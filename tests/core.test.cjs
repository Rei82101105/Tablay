const test = require('node:test')
const assert = require('node:assert/strict')
const C=require('../src/core')
const list=require('../assets/targets.json'),groups=require('../assets/groups.json')
const targets=Object.fromEntries(list.map(t=>[t.id,t]))
const seed=()=>{const s=C.initial();C.seed(s,targets,groups);return s}
const group=()=>seed().pages[0].items.find(x=>x.name==='编程开发')
test('per-desktop Start visibility and shortcut-only choice survive a backup without changing defaults',()=>{
 const s=C.initial()
 assert.equal(C.validate(s,targets).tileStartModes,undefined)
 assert.equal(C.validate(s,targets).tileDesktopPinned,undefined)
 assert.equal(C.validate(JSON.parse(C.backupText({...s,tileDesktopPinned:true})),targets).tileDesktopPinned,true)
 assert.throws(()=>C.validate({...s,tileDesktopPinned:'true'},targets))
 const modes={minimal:'edge',tablet:'fade',directory:'show',tiles:'off','custom-view':'hide'}
 const restored=C.validate(JSON.parse(C.backupText({...s,tileStartModes:modes,tileStartDisabled:true})),targets)
 assert.equal(restored.tileStartDisabled,true)
 assert.throws(()=>C.validate({...s,tileStartDisabled:'true'},targets))
 assert.deepEqual(restored.tileStartModes,modes)
 assert.deepEqual(C.validate(restored,targets).tileStartModes,modes)
 for(const tileStartModes of [null,false,[],{constructor:'hide'},{'<unsafe>':'show'},{tablet:true},{minimal:'always'}]){
  assert.throws(()=>C.validate({...s,tileStartModes},targets))
 }
})
test('desktop shortcut keeps both endpoints, arbitrary keys and an explicit off state',()=>{
 const s=C.initial()
 assert.equal(C.validate(s,targets).desktopShortcut,undefined)
 for(const keys of [[],['Control','Meta'],['Alt','Shift','Digit3'],['F8']]){
  const desktopShortcut={from:'minimal',to:'tiles',keys}
  const saved=C.validate({...s,desktopShortcut},targets).desktopShortcut
  assert.deepEqual(saved,desktopShortcut)
  assert.notEqual(saved.keys,keys)
 }
 const cfg={from:'minimal',to:'tiles',keys:['Control','Meta']}
 for(const returnToPrevious of [true,false]){
  const desktopShortcut={...cfg,returnToPrevious}
  assert.deepEqual(C.validate({...s,desktopShortcut},targets).desktopShortcut,desktopShortcut)
 }
 for(const bad of [{returnToPrevious:'false'},{from:'tiles'},{to:'<button>'},{keys:'Meta'},{keys:['Shift']},
  {keys:['Meta','Meta']},{keys:['KeyA','KeyB']},{keys:[null]}]){
  assert.throws(()=>C.validate({...s,desktopShortcut:{...cfg,...bad}},targets))
 }
})
test('widget targets survive backups, optional desktops and independent phone copies',()=>{
 const s=C.initial()
 assert.equal(C.validate(s,targets).widgetTargets,undefined)
 s.initialized=true
 s.widgetTargets={'minimal.google':'directory','minimal.baidu':'tablet','minimal.clock':'tiles','directory.google':false}
 const rows=C.placements(s)
 rows.find(r=>r.type==='clock').widgetTargets={clock:'directory'}
 const logo={uid:C.uid(),type:'brand',mode:'google',x:40,y:45,page:s.pages[0].uid,part:0,widgetTargets:{google:'tiles',baidu:'directory'}}
 rows.push(logo,{...logo,uid:C.uid(),widgetTargets:{google:false}})
 C.switchLayout(s,'directory')
 const restore=s=>C.validate(JSON.parse(C.backupText(s)),targets)
 const saved=restore(s)
 assert.deepEqual(saved.widgetTargets,s.widgetTargets)
 assert.deepEqual(saved.otherDesktop.placements,rows)
 C.setInstalled(saved,'full',false)
 const disabled=restore(saved)
 assert.equal(disabled.widgetTargets['minimal.baidu'],'tablet')
 assert.equal(C.canView(disabled,'tablet'),false)
 C.setInstalled(disabled,'full',true)
 C.setEnabled(disabled,'full',true)
 C.switchLayout(disabled,'tablet')
 assert.deepEqual(restore(disabled).placements,rows)
})
test('only valid desktop ids and matching widget sources can bind a switch',()=>{
 const s=C.initial()
 for(const widgetTargets of [null,[],0,{'minimal.search':'tablet'},{'tablet.clock':'directory'},
  {'minimal.google':'minimal'},{'directory.google':'directory'},{'minimal.baidu':'constructor'},
  {'minimal.google':'<html>'},{'minimal.clock':true},{'minimal.clock':null},{'minimal.clock':{}},
  {constructor:'tablet'},{'minimal.clock.extra':'tiles'}]){
  assert.throws(()=>C.validate({...s,widgetTargets},targets))
 }
 const [clock,search]=C.placements(s)
 for(const row of [{...clock,widgetTargets:{google:'directory'}},{...clock,widgetTargets:{clock:'tablet'}},
  {...search,widgetTargets:{clock:'directory'}},{...clock,type:'brand',mode:'google',widgetTargets:{clock:'minimal'}}]){
  assert.throws(()=>C.validate({...s,placements:[row]},targets))
 }
})
test('templates and preset references',()=>{
 assert.equal(list.length,579);assert.equal(groups.length,200)
 for(const e of list)assert.ok(C.template(e.url))
 for(const g of groups)for(const id of g.ids)assert.ok(targets[id])
})
test('homepage, search, unicode and punctuation',()=>{
 assert.equal(C.home('github'),'https://github.com/')
 assert.equal(C.identify('https://github.com/a/b'),'github')
 assert.equal(C.identify('https://github.com.example.com/'),undefined)
 for(const word of ['中文 数据','C++ # &','x%20y','A/B?','🚀']){
  const u=new URL(C.query(targets.github.url,word))
  assert.equal(u.searchParams.get('q'),word)
 }
 assert.equal(C.query(targets.github.url,'    '),null)
})
test('folder contents produce a new plan each time',()=>{
 const g=group(),p=()=>C.plan(g.items,'ResizeObserver',targets)
 assert.deepEqual(p().results.map(r=>r.item.id),['github','stackoverflow','juejin'])
 let once=p().results;once.pop()
 assert.equal(p().results.length,3)
 g.items.pop();assert.equal(p().results.length,2)
 g.items[0].include=false;assert.equal(p().results.length,1)
})
test('recursive groups, cycles, unsupported targets, duplicates',()=>{
 const g=group(),items=[g.items[0],g,{url:'https://example.org'}]
 g.items.push(g)
 assert.equal(C.plan(items,'test',targets).results.length,1)
 assert.equal(C.plan(items,'test',targets,true).results.length,3)
})
test('desktop search filters each copy before deduplication and skips hidden subtrees',()=>{
 const items=[
  {id:'github',name:'hidden original',hidden:'tablet'},
  {id:'github',name:'visible copy'},
  {id:'google',name:'visible original'},
  {id:'google',name:'hidden copy',hidden:'both'},
  {name:'hidden folder',hidden:'tablet',items:[{id:'bing',name:'child'}]},
  {name:'public folder',items:[{id:'baidu',name:'tablet only',hidden:'directory'}]}
 ]
 const visible=C.plan(items,'query',targets,true,'tablet')
 assert.deepEqual(visible.results.map(r=>r.item.name),['visible copy','visible original','tablet only'])
 assert.deepEqual(visible.skipped,[])
 const directory=C.plan(items,'query',targets,true,'directory')
 assert.deepEqual(directory.results.map(r=>r.item.name),['hidden original','visible original','child'])
 assert.deepEqual(directory.skipped.map(r=>r.item.name),['visible copy'])
 // Preset groups are independent of the current desktop.
 assert.deepEqual(C.plan(items,'query',targets,true).results.map(r=>r.item.id),['github','google','bing','baidu'])
})
test('only retry creation failures',async()=>{
 const todo=C.plan(group().items,'test',targets).results
 const failures=await C.execute(todo,async u=>{if(u.includes('juejin'))throw Error()})
 assert.equal(failures.length,1);assert.equal(failures[0].item.id,'juejin')
})
test('reject unsafe imports before mutation',()=>{
 for(const url of ['javascript:alert(1)','file:///abc','https://me:pass@example.org','data:text/plain,hello','https://%s.example.org/']){
  assert.equal(C.template(url),false)
  const s=seed();s.pages[0].items[0].url=url;assert.throws(()=>C.validate(s,targets))
 }
 assert.throws(()=>C.validate({schemaVersion:9},targets))
 const s=seed();s.pages[0].items.push(s.pages[0].items[0]);assert.throws(()=>C.validate(s,targets))
})
test('backup roundtrip and private data boundary',()=>{
 const s=seed();s.bg='not portable';s.token='secret'
 const restored=C.validate(JSON.parse(JSON.stringify(s)),targets)
 assert.equal(restored.bg,undefined);assert.equal(restored.token,undefined)
 assert.deepEqual(restored.pages,s.pages)
})
test('OmniSearch 4.0 config and share, duplicates, conflict',()=>{
 for(const f of ['full','group']){
  const data=require('./'+f+'.json')
  const first=C.migrate(data,C.initial(),targets)
  assert.equal(first.added,1);assert.equal(C.migrate(data,first.state,targets).added,0)
  if(f==='full')assert.equal(first.state.pages[0].items[0].items.at(-1).url,'')
 }
 assert.throws(()=>C.migrate(require('./conflict.json'),C.initial(),targets))
})
test('old desktops get safe plugin defaults and new preferences round-trip',()=>{
 assert.equal(C.initial().snapGrid,false)
 const old=seed()
 for(const k of ['music','snapGrid','use24','seconds','large','shade'])delete old[k]
 const restored=C.validate(old,targets)
 assert.equal(restored.music,undefined)
 assert.equal(restored.shade,12)
 assert.equal(restored.snapGrid,true)
 assert.equal(C.validate({...old,snapGrid:true},targets).snapGrid,true)
 assert.equal(C.validate({...old,snapGrid:false},targets).snapGrid,false)
 assert.deepEqual(C.validate({...old,glass:true},targets),restored)
 assert.throws(()=>C.validate({...old,snapGrid:1},targets))
 assert.equal(restored.seconds,false)
 const current={...restored,snapGrid:false,use24:false,large:true,seconds:true,shade:70}
 assert.deepEqual(C.validate(JSON.parse(JSON.stringify(current)),targets),current)
 for(const bad of [{shade:71},{shade:-1},{shade:0.1},{seconds:1}]){
  assert.throws(()=>C.validate({...current,...bad},targets))
 }
})
test('minimal layout defaults, round trip and validation',()=>{
 const s=seed()
 delete s.minimal
 assert.deepEqual(C.validate(s,targets).minimal,C.minimalDefaults())
 s.minimal={...C.minimalDefaults(),clockX:13,searchY:76,timeSize:66,dateFont:'custom',dateFamily:'思源宋体 CN'}
 assert.deepEqual(C.validate(JSON.parse(JSON.stringify(s)),targets).minimal,s.minimal)
 for(const bad of [{clockX:-1},{searchY:101},{dateFont:'bad'},{timeSize:0},{timeSize:'72'},{searchWidth:9999},{timeFamily:'url("x")'}]){
  assert.throws(()=>C.validate({...s,minimal:bad},targets))
 }
})
test('legacy widget style is copied once without sharing positions or fonts',()=>{
 const s=seed()
 delete s.desktopStyle
 Object.assign(s.minimal,{timeSize:93,searchHeight:75,dateFont:'mono'})
 const updated=C.validate(s,targets)
 assert.equal(updated.desktopStyle.timeSize,93)
 assert.equal(updated.desktopStyle.searchHeight,75)
 assert.equal(updated.desktopStyle.dateFont,'mono')
 assert.ok(!('clockX' in updated.desktopStyle))
 updated.desktopStyle.timeSize=57
 updated.minimal.searchHeight=50
 const restored=C.validate(JSON.parse(JSON.stringify(updated)),targets)
 assert.deepEqual(restored.desktopStyle,updated.desktopStyle)
 assert.equal(restored.minimal.timeSize,93)
 assert.equal(restored.desktopStyle.searchHeight,75)
 assert.throws(()=>C.validate({...s,desktopStyle:{searchHeight:200}},targets))
})
test('split desktop coordinates migrate once and stay independent of styles',()=>{
 const s=seed()
 delete s.desktopPosition
 s.minimal.searchY=71
 const updated=C.validate(s,targets)
 assert.deepEqual(updated.desktopPosition,C.positionOf(s.minimal))
 updated.desktopPosition.searchY=15
 updated.motion=false
 assert.equal(updated.minimal.searchY,71)
 const restored=C.validate(JSON.parse(JSON.stringify(updated)),targets)
 assert.deepEqual(restored.desktopPosition,updated.desktopPosition)
 assert.equal(restored.motion,false)
 assert.throws(()=>C.validate({...s,desktopPosition:{searchX:101}},targets))
 assert.throws(()=>C.validate({...s,motion:'yes'},targets))
})
test('paper entrance is independent of UI motion and defaults to soft on upgrade',()=>{
 const s=seed()
 delete s.paperEntrance
 assert.equal(C.validate(s,targets).paperEntrance,'soft')
 for(const paperEntrance of ['instant','soft','flow']){
  assert.equal(C.validate({...s,paperEntrance,motion:false},targets).paperEntrance,paperEntrance)
 }
 assert.throws(()=>C.validate({...s,paperEntrance:'unknown'},targets))
})
test('toolbar import preserves nesting, order, edits and unrelated pages',()=>{
 const bar={folderType:'bookmarks-bar',id:'42',children:[
  {id:'21',url:'https://www.bilibili.com/',title:'B站'},
  {id:'22',title:'科研',children:[{id:'24',title:'数据',children:[{id:'25',title:'论文',url:'https://arxiv.org/list'}]}]},
  {id:'26',title:'空文件夹',children:[]},
  {id:'27',url:'javascript:void(0)',title:'非网页'}
 ]}
 const root={children:[{id:'2',folderType:'other',children:[]},bar]}
 const old=seed()
 const first=C.importToolbar(old,root,targets)
 assert.equal(first.links,2)
 assert.equal(first.folders,3)
 assert.equal(first.skipped,1)
 const page=first.state.pages[first.state.page]
 assert.deepEqual(page.items.map(x=>x.name),['B站','科研','空文件夹'])
 assert.equal(page.items[0].id,'bilibili')
 assert.equal(page.items[1].items[0].items[0].url,'https://arxiv.org/list')
 assert.deepEqual(old.pages,first.state.pages.slice(0,-1))
 page.items[1].name='已修改'
 page.items[1].slot=12
 bar.children[1].children.push({id:'30',title:'补充',url:'https://example.org'})
 const next=C.importToolbar(C.validate(first.state,targets),root,targets)
 assert.equal(next.links,1)
 assert.equal(next.folders,0)
 const copy=next.state.pages[next.state.page]
 assert.equal(copy.items[1].slot,12)
 assert.equal(copy.items[1].name,'已修改')
 assert.equal(copy.items[1].items[1].name,'补充')
 assert.equal(C.importToolbar(next.state,root,targets).links,0)
})
test('native toolbar roots and empty browser profiles',()=>{
 for(const id of ['1','toolbar_____']){
  const tree={children:[{id:'2',children:[]},{id,children:[{id:'3',title:'',url:'https://example.com/'}]}]}
  const fresh=C.importToolbar(C.initial(),tree,targets).state
  assert.equal(fresh.pages.length,1)
  assert.equal(fresh.pages[0].items[0].name,'example.com')
  assert.equal(fresh.bookmarks,false)
 }
 assert.throws(()=>C.importToolbar(C.initial(),{children:[{id:'2'}]},targets))
 assert.throws(()=>C.importToolbar(C.initial(),{children:[{id:'1',children:[]}]},targets))
})
test('search panel defaults, reordering and invalid settings',()=>{
 assert.equal(C.initial().suggestSource,'bing')
 assert.equal(C.initial().fitSuggestions,true)
 const legacy=seed()
 for(const k of ['suggestTabs','hiddenTabs','suggestRows','suggestSource'])delete legacy[k]
 const config=C.validate(legacy,targets)
 assert.deepEqual(config.suggestTabs,['words','engines','groups'])
 assert.equal(config.suggestSource,'local')
 for(const rows of [4,6,8]){
  const old={...legacy,suggestRows:rows}
  delete old.fitSuggestions
  assert.equal(C.validate(old,targets).fitSuggestions,rows===6)
  assert.equal(C.validate({schemaVersion:1,kernelVersion:1,suggestRows:rows},targets,C.initial()).fitSuggestions,rows===6)
  assert.equal(C.validate({schemaVersion:1,kernelVersion:1,suggestRows:rows},targets).suggestSource,'local')
  assert.equal(C.validate({...old,fitSuggestions:false},targets).fitSuggestions,false)
 }
 assert.throws(()=>C.validate({...legacy,fitSuggestions:1},targets))
 const custom={...config,suggestTabs:['groups','words','engines'],hiddenTabs:['engines'],suggestRows:8}
 assert.deepEqual(C.validate(custom,targets).suggestTabs,custom.suggestTabs)
 assert.deepEqual(C.validate(custom,targets).hiddenTabs,['engines'])
 for(const bad of [{suggestTabs:['words']},{suggestTabs:['words','words','groups']},{hiddenTabs:['groups','groups']},{hiddenTabs:['bad']},{suggestRows:5},{suggestSource:'other'}]){
  assert.throws(()=>C.validate({...custom,...bad},targets))
 }
})

test('return engines and independent search and paging preferences',()=>{
 const legacy=seed()
 delete legacy.engineOptions
 const clean=C.validate(legacy,targets)
 assert.equal(clean.engineOptions.length,6)
 assert.equal(clean.enhanceIcons,false)
 assert.equal(clean.desktopSearch,false)
 assert.equal(clean.basicSuggestions,true)
 const custom={id:'option-local',name:'示例',url:'https://example.org/q=%s'}
 const changed={...clean,engine:custom.id,engineOptions:['browser',custom],horizontal:true,dotsLeft:true,pinSettings:true}
 const result=C.validate(changed,targets)
 assert.deepEqual(result.engineOptions,changed.engineOptions)
 assert.ok(result.horizontal&&result.dotsLeft&&result.pinSettings)
 for(const bad of [{engine:'missing'},{engineOptions:['browser',custom,custom]},{engineOptions:[custom]},{engineOptions:['browser',{...custom,url:'javascript:alert(%s)'}]},{enhanceIcons:'yes'}])assert.throws(()=>C.validate({...changed,...bad},targets))
})

test('installed, stopped and removed are distinct, including after a backup round trip',()=>{
 const s=seed(), pages=structuredClone(s.pages)
 delete s.uninstalled
 const old=C.validate(s,targets)
 assert.deepEqual(old.uninstalled,[])
 old.clock=false
 for(const id of Object.keys(C.pluginKeys)){
  assert.equal(C.installed(old,id),true)
  C.setInstalled(old,id,false)
  assert.equal(C.setEnabled(old,id,true),false)
  assert.equal(C.active(old,id),false)
 }
 const next=C.validate({...old,full:true,music:true,omni:true,clock:true,date:true,bookmarks:true},targets)
 assert.deepEqual(next.pages,pages)
 for(const id of Object.keys(C.pluginKeys)){
  for(const key of C.pluginKeys[id])assert.equal(next[key],false)
  C.setInstalled(next,id,true)
  assert.equal(C.active(next,id),false)
  C.setEnabled(next,id,true)
  assert.equal(C.active(next,id),true)
 }
 assert.equal(next.clock,false)
 assert.equal(next.date,true)
 assert.deepEqual(next.pages,pages)
})
test('backups cannot register plugins or silently restore removed capabilities',()=>{
 const s=C.initial()
 for(const uninstalled of [null,{},['full','full'],['__proto__'],['unknown'],[['omni']]]){
  assert.throws(()=>C.validate({...s,uninstalled},targets))
 }
 C.setInstalled(s,'full',false)
 C.setInstalled(s,'directory',false)
 assert.throws(()=>C.importToolbar(s,{children:[{id:'1',children:[{id:'2',url:'https://example.com'}]}]},targets))
 const result=C.migrate({version:'4.0',groups:[{name:'学习',ids:['google']}],engines:[]},s,targets)
 assert.equal(result.added,1)
 assert.equal(result.state.full,false)
})

test('wallpaper palette and legacy backup migration',()=>{
 const core=require('../src/core.js')
 for(const model of [core,require('../kernel/core.js')]){
  const fresh=model.initial()
  assert.equal(fresh.mode,'silver')
  assert.deepEqual(model.wallpapers['浅色'][0].slice(0,2),['silver','青岚'])
  assert.equal(fresh.silverShade??0,0)
  const saved=model.validate({...fresh,mode:'mist',shade:19},{})
  assert.equal(saved.mode,'mist')
  assert.equal(saved.shade,19)
 }
 assert.equal(core.palettes.size,20)
 for(const id of core.palettes.keys())assert.equal(core.validate({...core.initial(),mode:id},{}).mode,id)
 for(const [old,id] of Object.entries({coast:'mist',sky:'ice',dawn:'coral',night:'ink',linen:'breeze'}))
  assert.equal(core.validate({...core.initial(),mode:old},{}).mode,id)
 assert.throws(()=>core.validate({...core.initial(),mode:'toString'},{}))
})

test('directory layouts share the same data and older backups default to rows',()=>{
 const {directoryStyle,...old}=C.initial()
 assert.equal(directoryStyle,'rows')
 assert.equal(C.validate(old,{}).directoryStyle,'rows')
 for(const style of ['rows','groups','cards','icons']){
  const restored=C.validate({...old,directoryStyle:style},{})
  assert.equal(restored.directoryStyle,style)
  assert.deepEqual(restored.pages,old.pages)
 }
 for(const invalid of ['dark','constructor',false,null])assert.throws(()=>C.validate({...old,directoryStyle:invalid},{}))
})

test('directory width and pale wallpaper shade survive backup validation',()=>{
 const state={...C.initial(),directoryWidth:1298,breezeShade:7}
 const restored=C.validate(state,{})
 assert.equal(restored.directoryWidth,1298)
 assert.equal(restored.breezeShade,7)
 assert.equal(restored.shade,12)
 for(const directoryWidth of [0,319,400.5,1e6,'100%'])assert.throws(()=>C.validate({...state,directoryWidth},{}))
 assert.throws(()=>C.validate({...state,breezeShade:71},{}))
})

test('old engine-linked wordmarks are frozen once and survive a destination change',()=>{
 for(const mode of ['auto','default']){
  const old=C.initial()
  old.engine='google'
  old.brand={mode,x:22,y:17,size:95}
  const updated=C.validate(old,targets)
  assert.deepEqual(updated.brand,{mode:'google',x:22,y:17,size:95})
  updated.engine='bing'
  assert.deepEqual(C.validate(updated,targets).brand,updated.brand)
  old.engine='browser'
  assert.equal(C.validate(old,targets).brand.mode,'hidden')
 }
})
test('hiding in each desktop preserves the other layout and all plugin switches',()=>{
 const state=seed(),item=state.pages[0].items[0]
 C.setTileHidden(item,'tablet',true)
 C.setTileHidden(item,'directory',true)
 state.hiddenWidgets=['minimal.clock','directory.search']
 state.directoryBrand.mode='bing'
 const saved=C.validate(state,targets),x=saved.pages[0].items[0]
 assert.equal(saved.clock,true)
 assert.equal(saved.directoryBrand.mode,'bing')
 assert.deepEqual(saved.hiddenWidgets,state.hiddenWidgets)
 assert.ok(C.tileHidden(x,'tablet')&&C.tileHidden(x,'directory'))
 C.setTileHidden(x,'directory',false)
 assert.ok(C.tileHidden(x,'tablet')&&!C.tileHidden(x,'directory'))
 C.setTileHidden(x,'tablet',false)
 assert.equal(x.hidden,undefined)
 assert.throws(()=>C.validate({...saved,hiddenWidgets:['<bad>']},targets))
})

test('tile pins cannot read or change the visibility of either desktop',()=>{
 for(const hidden of [undefined,'tablet','directory','both']){
  const original=hidden?{hidden}:{}
  for(const layout of ['tiles','minimal','custom-view']){
   const item={...original}
   assert.equal(C.tileHidden(item,layout),false)
   C.setTileHidden(item,layout,true)
   assert.deepEqual(item,original)
   C.setTileHidden(item,layout,false)
   assert.deepEqual(item,original)
  }
 }
})

test('legacy tile hide markers are discarded in nested sites, snapshots and compact file copies only',()=>{
 const s=C.initial(),key='file-'+'b'.repeat(32)
 const link=uid=>({uid,name:'编辑后 '+uid,url:'https://example.test/'+uid})
 const site={...link('saved'),slot:5,description:'保留描述'}
 const folder={uid:'folder',name:'收藏',items:[{...site,hidden:'tiles'}]}
 s.pages[0].items=[folder,...['tablet','directory','both'].map(hidden=>({...link(hidden),hidden}))]
 s.initialized=s.windowsSettings=true
 C.rememberLayout(s)
 s.otherDesktop.pages[0].items[0].hidden='tiles'
 s.fileSources={[key]:{layout:'tablet',id:'book',name:'资料'}}
 const items=[{...link('copy'),hidden:'tiles'},...Array.from({length:250},(_,i)=>link('s'+i))]
 s.siteLibraries={[key]:{layout:'tablet',page:0,pages:[{uid:'page',items}]}}
 const packed=JSON.parse(JSON.stringify(C.storageRecord(s)))
 assert.equal(packed.bookRows.length,250)
 const recovered=C.validate(packed,{})
 assert.equal(recovered.windowsSettings,true)
 assert.deepEqual(recovered.pages[0].items[0].items,[site])
 assert.deepEqual(recovered.pages[0].items.slice(1),s.pages[0].items.slice(1))
 assert.equal(recovered.otherDesktop.pages[0].items[0].hidden,undefined)
 assert.deepEqual(recovered.siteLibraries[key].pages[0].items,[link('copy'),...items.slice(1)])
 assert.equal(packed.pages[0].items[0].items[0].hidden,'tiles')
 for(const raw of [C.backupText(recovered),JSON.stringify(C.storageRecord(recovered))]){
  assert.doesNotMatch(raw,/"hidden":"tiles"/)
  assert.deepEqual(C.validate(JSON.parse(raw),{}),recovered)
 }
 for(const hidden of [true,false,null,'Tiles','tiles ','unknown',{},['tiles']]){
  packed.siteLibraries[key].pages[0].items[0].hidden=hidden
  assert.throws(()=>C.validate(packed,{}))
 }
})

test('icon styles survive backups and older layouts keep visible labels',()=>{
 for(const iconStyle of ['soft','glass','native']){
  const data=C.validate({...C.initial(),iconStyle,showLabels:false,silverShade:19},{})
  assert.equal(data.iconStyle,iconStyle)
  assert.equal(data.showLabels,false)
  assert.equal(data.silverShade,19)
 }
 const old=C.initial()
 delete old.iconStyle
 delete old.showLabels
 assert.equal(C.validate(old,{}).iconStyle,'soft')
 assert.equal(C.validate(old,{}).showLabels,true)
 assert.throws(()=>C.validate({...old,iconStyle:'bad'},{}))
})

test('each desktop has its own page order, folder membership, home and widget geometry',()=>{
 let s=seed()
 s.initialized=true
 const [one,two]=s.pages
 const folder=one.items.find(x=>x.items),site=folder.items[0]
 const original=structuredClone(s.pages)
 C.rememberLayout(s)
 assert.ok(!JSON.stringify(s.otherDesktop).includes('https://'))
 one.items.reverse()
 folder.items.shift()
 two.items.push({...site,anchor:[4,4,1],slot:1,name:'共享名称'})
 s.desktopPosition.searchY=77
 s.home={uid:two.uid,part:1}
 C.placements(s)
 const positions=structuredClone(s.placements)
 C.switchLayout(s,'directory')
 const dir=s.pages[0].items.find(x=>x.uid===folder.uid)
 assert.equal(dir.items[0].name,'共享名称')
 assert.equal(dir.items[0].anchor,undefined)
 assert.deepEqual(s.pages[0].items.map(x=>x.uid),original[0].items.map(x=>x.uid))
 assert.equal(s.home,undefined)
 assert.notEqual(s.desktopPosition.searchY,77)
 dir.name='导航文件夹'
 C.setTileHidden(dir.items[0],'directory',true)
 s.pages.reverse()
 s.desktopPosition.searchY=40
 s=C.validate(JSON.parse(JSON.stringify(s)),targets)
 C.switchLayout(s,'tablet')
 assert.equal(s.pages[0].uid,one.uid)
 assert.deepEqual(s.placements,positions)
 assert.equal(s.desktopPosition.searchY,77)
 assert.deepEqual(s.home,{uid:two.uid,part:1})
 assert.equal(s.page,1)
 const phone=s.pages[1].items.at(-1)
 assert.deepEqual(phone.anchor,[4,4,1])
 assert.equal(C.tileHidden(phone,'tablet'),false)
 s.pages[1].items.pop()
 const added={uid:C.uid(),name:'新增',url:'https://example.org/new'}
 s.pages[0].items.push(added)
 C.switchLayout(s,'directory')
 assert.equal(s.desktopPosition.searchY,40)
 assert.equal(s.pages[1].items.at(-1).uid,added.uid)
 assert.equal(s.pages[1].items.find(x=>x.uid===folder.uid).name,'导航文件夹')
 assert.ok(!JSON.stringify(s.pages).includes(site.uid))
 C.switchLayout(s,'tablet')
 assert.ok(!JSON.stringify(s.pages).includes(site.uid))
})

test('adding a desktop to a fresh core restores its menu without resetting saved choices',()=>{
 const Kernel=require('../kernel/core.js')
 const clean=Kernel.initial()
 const first=C.validate(clean,targets)
 assert.deepEqual(first.menuItems,C.initial().menuItems)
 assert.deepEqual(clean.menuItems,['editMode'])
 clean.menuItems=[]
 assert.deepEqual(C.validate(clean,targets).menuItems,C.defaultMenu.filter(key=>key!=='editMode'))

 const local=seed()
 local.menuItems=['switchMode','multi','editMode']
 local.hiddenWidgets=['tablet.brand','minimal.clock','minimal.brand']
 clean.hiddenWidgets=['minimal.search']
 const imported=C.validate(clean,targets,local)
 assert.deepEqual(imported.menuItems,['switchMode','multi'])
 assert.deepEqual(imported.hiddenWidgets,['tablet.brand','minimal.clock','minimal.search'])
 assert.deepEqual(local.menuItems,['switchMode','multi','editMode'])

 // The minimal controls from a full backup carry the user's deliberate exclusions.
 local.menuItems=['editMode']
 const archived=Kernel.exportConfig(Kernel.validate(local))
 assert.deepEqual(C.validate(archived,targets).menuItems,['editMode'])
})
