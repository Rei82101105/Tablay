const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')

// The same classic scripts run in a single private closure in both editions.
// Exercise each boundary with just its declared dependencies, without a DOM.
function load(files,expression){
 const source=files.map(name=>readFileSync(require.resolve('../plugins/community/tiles/'+name+'.js'),'utf8'))
 return runInNewContext("'use strict'\n"+source.join('\n;\n')+'\n;'+expression,{URL})
}
const plain=value=>JSON.parse(JSON.stringify(value))
const restore=options=>load(['art','layout','widgets','model'],'restoreTileModel')(options)
const link=uid=>({uid,name:uid,url:'https://example.org/'+uid})
const off={timeCard:'off',searchCard:'off'}

test('legacy tile finishes use ordinary WinUI without resetting pages or wallpaper',()=>{
 const read=load(['art','layout','widgets','model'],'readData')
 const groups=[{name:'Saved',pins:[{uid:'a',size:'m'}],page:'p-tools'}]
 const tilePages=[{id:'home',name:'Main'},{id:'p-tools',name:'Tools'}]
 for(const glass of [undefined,'classic','frost','liquid','clear','unknown',true]){
  const raw=JSON.stringify({glass,groups,tilePages,tileBackground:'solid',shade:31,bookCorners:'square'})
  const model=plain(read(raw))
  assert.equal(model.glass,glass==='clear'?'clear':'classic')
  assert.deepEqual(model.groups,groups)
  assert.deepEqual(model.tilePages,tilePages)
  assert.equal(model.tileBackground,'solid')
  assert.equal(model.shade,31)
  assert.equal(model.bookCorners,'square')
  assert.deepEqual(plain(read(JSON.stringify(model))),model)
 }
})

test('only the original local sample receives mixed sizes on first open',()=>{
 const Core=require('../src/core')
 const catalog=Object.fromEntries(require('../assets/targets.json').map(item=>[item.id,item]))
 const presets=require('../assets/groups.json')
 const fresh=Core.initial()
 fresh.desktopData={tiles:JSON.stringify({starter:true,bookCorners:'large'})}
 const first=(state,options={})=>restore({tree:state.pages,starterTitle:(row,i)=>Core.starterTitle(row,i,presets),
  data:JSON.stringify({...JSON.parse(state.desktopData.tiles),...off,...options})}).model
 const sizes=model=>plain(model.groups.flatMap(g=>g.pins.map(p=>p.size)))
 // A legacy import before the first visit inherits the unconsumed hint.
 // Four ordinary batches of folders all have a nonempty generic title.
 const imported=Core.migrate({version:'4.0.0',engines:[],
  groups:Array.from({length:40},(_,i)=>({name:'Imported '+i,ids:['github']}))},fresh,catalog).state
 const custom=first(imported)
 assert.equal(custom.groups.length,4)
 assert.equal(custom.starter,undefined)
 assert.deepEqual(sizes(custom),Array(40).fill('full'))
 assert.deepEqual(new Set(sizes(first(imported,{sitePreset:'mixed'}))),new Set(['m','strip']))
 Core.seed(fresh,catalog,presets)
 const sample=first(fresh)
 assert.equal(sample.starter,true)
 assert.deepEqual(new Set(sizes(sample)),new Set(['m','full','strip','short']))
 // Existing profiles can contain the same sites without the first-run hint.
 assert.deepEqual(sizes(first(fresh,{starter:undefined})),Array(19).fill('full'))
 assert.deepEqual(sizes(first(fresh,{sitePreset:'strip'})),Array(19).fill('strip'))
 const reversed=structuredClone(fresh)
 reversed.pages.reverse()
 assert.deepEqual(sizes(first(reversed)),Array(19).fill('full'))
 const edited=structuredClone(fresh)
 edited.pages[0].items[0].url='https://edited.invalid/'
 assert.deepEqual(sizes(first(edited)),Array(19).fill('full'))
 const moved=structuredClone(fresh)
 const folder=moved.pages[0].items.find(item=>item.items)
 folder.items.reverse()
 assert.deepEqual(sizes(first(moved)),Array(19).fill('full'))
 // Once a board exists, the user's stored geometry wins on every reload.
 sample.groups[0].pins[0]={...sample.groups[0].pins[0],size:'s',x:2,y:6}
 assert.deepEqual(plain(first(fresh,sample).groups),plain(sample.groups))
})

test('the same four groups fit at 125% with and without the browser sidebar',()=>{
 const measure=load(['layout'],'planTileLanes')
 const sizing={auto:true,size:100,columns:4}
 for(const [width,viewport] of [[1876,2048],[1833,2002]]){
  const {count,w,space}=measure(sizing,width,viewport,4,4)
  assert.equal(count,4)
  assert.equal(w,412)
  assert.ok(Math.abs(count*w+(count-1)*space-width)<.01)
 }
 for(const auto of [true,false])for(const columns of [3,4]){
  const input={...sizing,columns,auto}
  let before
  for(let width=60;width<=3600;width++){
   const next=measure(input,width,width+120,12,4)
   assert.ok(next.count>=1&&next.count<=12&&next.space>=0&&next.w>0)
   assert.ok(next.count*next.w+(next.count-1)*next.space<width+.01)
   if(!auto)assert.equal(next.w,Math.min(width,columns*104-4))
   if(before)assert.ok(before.count<=next.count&&
     (before.count!==next.count||next.w+.99>=before.w),'avoid sudden changes while resizing')
   before=next
  }
 }
})

test('only a canonical local caption edit can replay on a live board',()=>{
 const {model,items}=restore({tree:[{items:[link('a'),link('b')]}],data:JSON.stringify(off)})
 const replay=load(['model'],'historyLabels')
 const raw=JSON.stringify(model)
 assert.equal(replay(model,items,raw),null)
 const next=JSON.stringify({...model,names:{a:'新的名称'}})
 assert.deepEqual(plain([...replay(model,items,next).captions]),[['a','新的名称']])
 assert.equal(JSON.stringify(model),raw,'preview does not mutate the current board')
 const named=JSON.parse(next)
 assert.deepEqual(plain([...replay(named,items,raw).captions]),[])
 for(const invalid of ['','{',null,'[]','null',JSON.stringify({...named,groups:[]}),
   JSON.stringify({...named,shade:20}),JSON.stringify({...named,names:{unknown:'foo'}}),
   JSON.stringify({...named,names:{a:' '}}),JSON.stringify({...named,names:{a:'a'.repeat(257)}}),
   JSON.stringify({...named,names:{a:42}}),JSON.stringify({...named,names:['a']})]){
  assert.equal(replay(model,items,invalid),null)
 }
})

test('group title undo leaves the current model alone and rejects any additional changes',()=>{
 const replay=load(['model'],'historyLabels')
 const one={name:'Title',pins:[{uid:'a'}]},two={name:'Other',pins:[{card:'searchCard'}]}
 const model={groups:[one,two]}
 const target=(name,first=one,additional={})=>JSON.stringify({groups:[first,{...two,name,...additional}]})
 const labels=replay(model,new Map(),target(''))
 assert.equal(labels.group,two)
 assert.equal(labels.name,'')
 assert.equal(two.name,'Other')
 for(const raw of [target('Changed',{...one,name:'Other'}),target('Changed',one,{pins:[]}),
   target('x'.repeat(257)),target(2),target(null),target('Other')]){
  assert.equal(replay(model,new Map(),raw),null)
 }
})

test('sync preserves collapsed groups, skips unpinned links and inherits existing full rows',()=>{
 const tree=[{items:[{uid:'dir',name:'New',items:['a','b','c'].map(link)}]}]
 const original=structuredClone(tree)
 const data=JSON.stringify({...off,imported:['dir','a','b'],bookNotes:{'https://example.org/a':'note'},
  groups:[{name:'Old',pins:[{uid:'a',size:'full'}],sourceFolder:'dir',sourceTitle:'Old',
   firstLevel:true,lane:1,bookCollapsed:true}]})
 const options={tree,imported:['dir','a','b','c']}
 const {model,changed}=restore({...options,data})
 assert.equal(changed,true)
 assert.deepEqual(plain(model.groups),[{name:'New',pins:[{uid:'a',size:'full'},{uid:'c',size:'full'}],
  sourceFolder:'dir',sourceTitle:'New',firstLevel:true,lane:1,bookCollapsed:true}])
 assert.deepEqual(plain(model.bookNotes),{'https://example.org/a':'note'})
 const saved=JSON.stringify(model)
 const restart=restore({...options,data:saved})
 assert.equal(restart.changed,false,'a remount must not record another edit')
 assert.equal(JSON.stringify(restart.model),saved)
 assert.deepEqual(tree,original)
})

test('folder extraction can roll back local membership, coordinates and duplicate pins',()=>{
 const tree=[{items:['a','b'].map(link)}]
 const data=JSON.stringify({...off,groups:[{name:'Board',pins:[{uid:'tile-folder-1'},{uid:'a'}]}],
  folders:[{uid:'tile-folder-1',name:'Saved',items:['a','a','b','deleted'],
   cells:[{uid:'a',size:'short',x:4,y:3},{uid:'b',x:0,y:1}]}]})
 const {model,items,folderEntries,extractChild,pinnedFolders}=restore({tree,data})
 const parent=items.get('tile-folder-1')
 assert.deepEqual(plain(folderEntries(parent).map(p=>p.entry)),[
  {uid:'a',size:'short',x:4,y:3},{uid:'b',size:'m',x:0,y:1}
 ])
 const before=plain(pinnedFolders(model.groups))
 const edit=extractChild('a',[parent])
 assert.equal(edit.empty,false)
 assert.deepEqual(plain(pinnedFolders(model.groups))[0].items,['b'])
 assert.equal(model.groups[0].pins[1].uid,'a')
 edit.undo()
 assert.equal(items.get(parent.uid),parent)
 assert.deepEqual(plain(pinnedFolders(model.groups)),before)
 assert.deepEqual(tree,[{items:['a','b'].map(link)}])
})

test('widget restore respects opt-out, per-pin search engines and validated skins',()=>{
 const tree=[{items:[link('a')]}]
 const initial=restore({tree,data:JSON.stringify({columns:3,searchEngine:'bing'})})
 assert.deepEqual(plain(initial.model.groups[0].pins),[
  {card:'timeCard',size:'m',style:'classic'},
  {card:'searchCard',size:'w',style:'classic',engine:'bing'},{uid:'a',size:'full'}
 ])
 const data=JSON.stringify({timeCard:'off',searchEngine:'bing',groups:[{pins:[
  {card:'timeCard'},{card:'wordCard',size:'__proto__',style:'invalid'},
  {card:'searchCard',size:'full',engine:'custom',style:'night'},
  {card:'searchCard'},{card:'imageCard',media:'bad'},{card:'constructor'}]}]})
 const restored=restore({tree,data})
 assert.deepEqual(plain(restored.model.groups[0].pins),[
  {card:'wordCard',size:'w',style:'jade'},
  {card:'searchCard',size:'full',style:'night',engine:'custom'},
  {card:'searchCard',size:'w',style:'classic',engine:'bing'}
 ])
})

test('conversion only previews nested folders and keeps each group on a repeat conversion',()=>{
 const nested={uid:'inner',name:'Inner',items:[link('b')]}
 const tree=[{items:[{uid:'outer',name:'Outer',items:[link('a'),nested]}]}]
 const original=structuredClone(tree)
 const first=restore({tree,data:JSON.stringify(off)})
 const before=JSON.stringify(first.model)
 const plan=first.planFolderGroups()
 assert.equal(plan.count,2)
 assert.equal(plan.total,2)
 assert.deepEqual(plain(plan.groups),[
  {name:'Outer',pins:[{uid:'a',size:'m'}]},{name:'Inner',pins:[{uid:'b',size:'m'}]}
 ])
 assert.equal(JSON.stringify(first.model),before)
 const second=restore({tree,data:JSON.stringify({...off,groups:plan.groups})})
 assert.deepEqual(plain(second.planFolderGroups().groups),plain(plan.groups))
 assert.deepEqual(tree,original)
})

test('a long board mounts the visible range, then primes only the next three square rows',()=>{
 const create=load(['viewport'],'createTileViewport')
 const cells=new Map()
 for(let i=0;i<30000;i++)cells.set({uid:i},{x:0,y:i*2,w:2,h:2})
 const scroller={clientHeight:400,offsetTop:0,scrollTop:120000}
 const grid={offsetTop:0,cells,children:[],style:{},hidden:true,insertBefore(el){this.children.push(el)}}
 const primed=[]
 const viewport=create({scroller,pitch:40,gap:4,drawIcon:{prime:uid=>primed.push(uid)},
  buildPin:(grid,group,entry)=>({entry,style:{}})})
 viewport.registerGrid(grid,{})
 viewport.windowPins(true)
 assert.equal(grid.children.length,0,'folded groups reserve their cells without mounting links')
 grid.hidden=false
 viewport.windowPins(true)
 assert.deepEqual(grid.children.map(el=>el.entry.uid),[1497,1498,1499,1500,1501,1502,1503,1504,1505,1506,1507])
 assert.deepEqual(primed,[],'a large jump skips speculative work')
 scroller.scrollTop++
 viewport.windowPins()
 assert.deepEqual(primed,[1508,1509,1510])
 scroller.scrollTop++
 viewport.windowPins()
 assert.deepEqual(primed,[1508,1509,1510],'the same row boundary is primed once')
})

test('a folder panel opens below tall neighbors while a distant keyboard anchor keeps a bounded CSS track',()=>{
 const create=load(['viewport'],'createTileViewport')
 const [trigger,tall,anchor]=[0,1,2].map(uid=>({entry:{uid},style:{}}))
 const grid={children:[trigger,tall,anchor],style:{},cells:new Map([
  [trigger.entry,{x:0,y:0,w:2,h:2}],[tall.entry,{x:2,y:1,w:2,h:4}],[anchor.entry,{x:0,y:60000,w:2,h:2}]
 ])}
 const panel={style:{}}
 const viewport=create({expanded:{grid,trigger,panel}})
 viewport.registerGrid(grid,{})
 viewport.positionGrid(grid)
 assert.equal(panel.style.gridRow,'6')
 assert.equal(tall.style.gridRow,'2 / span 4')
 assert.equal(anchor.style.gridRow,'8 / span 2')
 assert.equal(grid.cells.get(anchor.entry).y,60000)
})

test('drag hit testing uses scroll-adjusted resting cells and keeps a half-step until the pointer crosses it',()=>{
 const findDrop=load(['layout','drop-target'],'findDrop')
 const grid={},g={pins:[{},{}]},section={group:g}
 const slot={grid,section,top:140,bottom:340,rows:4,targets:[]}
 const lane={x:0,width:396,slots:[slot]}
 const d={bounds:{left:0,top:0,right:400,bottom:400},lanes:[lane],g,p:{uid:'a',size:'m'},
  cols:8,gap:4,pitch:50,source:{parentElement:grid},dx:10,dy:12}
 d.drop=findDrop(d,116,116,100)
 assert.equal(d.drop.grid,grid)
 assert.deepEqual([d.drop.x,d.drop.y],[2,1])
 assert.equal(findDrop(d,138,116,100).x,2)
 assert.equal(findDrop(d,141,116,100).x,3)
 assert.equal(findDrop(d,400,116,100),null)
 slot.fold={top:190,bottom:240,height:54}
 assert.equal(findDrop(d,116,116,100),null,'a tile cannot land in the folder panel')
 assert.equal(findDrop(d,116,170,100).y,1)
 slot.folded=true
 slot.bottom=slot.top
 assert.equal(findDrop(d,116,35,100),null,'collapsed groups cannot receive an invisible pin')
})

test('a join follows newly mounted targets after the pointer scrolls and excludes its own folder',()=>{
 const findDrop=load(['layout','drop-target'],'findDrop')
 const button={site:link('b'),entry:{uid:'b'}}
 const grid={children:[],cells:new Map([[button.entry,{x:0,y:0,w:2,h:2}]])}
 const slot={grid,section:{group:{}},top:80,bottom:180,rows:2,targets:null}
 const lane={x:0,width:396,slots:[slot]}
 const d={bounds:{left:0,top:0,right:400,bottom:400},lanes:[lane],p:{uid:'a',size:'m'},
  cols:8,gap:4,pitch:50,source:{},dx:10,dy:12}
 assert.equal(findDrop(d,48,128,0).join,undefined)
 grid.children.push(button)
 assert.equal(findDrop(d,48,128,0).join,button)
 d.inner={trigger:button}
 assert.equal(findDrop(d,48,128,0).join,undefined)
})

test('group insertion keeps lane and section identity across scroll and the edge preview',()=>{
 const findDrop=load(['layout','drop-target'],'findDrop')
 const a={},b={}
 const lane={x:60,width:396,slots:[{section:a,top:100,bottom:200},{section:b,top:260,bottom:350}]}
 const left={x:0,width:100,extra:{},slots:[]},right={x:420,width:120,extra:{},slots:[]}
 const d={bounds:{left:0,top:0,right:540,bottom:420},lanes:[lane],edges:[left,right],cols:8,gap:4,pitch:50}
 const first=findDrop(d,130,85,40)
 assert.equal(first.lane,lane)
 assert.equal(first.next,a)
 assert.equal(findDrop(d,130,86,40).next,b)
 d.drop=findDrop(d,41,165,0)
 assert.equal(d.drop.lane,left)
 assert.equal(findDrop(d,99,165,0).lane,left)
 assert.equal(findDrop(d,100,165,0).lane,lane)
 assert.equal(findDrop(d,475,165,0).lane,right)
 assert.equal(findDrop(d,540,165,0),null)
 const p={uid:'a',size:'m'}
 const pin=findDrop({...d,drop:null,p,g:{pins:[p]},dx:0,dy:0,source:{}},475,165,0)
 assert.equal(pin.lane,right)
 assert.equal(pin.x,4,'a new column uses its own narrower pitch')
})

test('a nested drag keeps its own folder cell out of play and uses the inner grid for an extra row',()=>{
 const findDrop=load(['layout','drop-target'],'findDrop')
 const trigger={entry:{uid:'folder'}},g={pins:[trigger.entry]}
 const grid=trigger.parentElement={cells:new Map([[trigger.entry,{x:0,y:0,w:2,h:2}]])}
 const slot={grid,section:{group:g},top:100,bottom:350,rows:5,targets:[]}
 const lane={x:0,width:396,slots:[slot]}
 const inner={lane,grid:{},trigger,top:200,bottom:300,rows:2,extend:true}
 const d={bounds:{left:0,top:0,right:400,bottom:400},lanes:[lane],g,p:{uid:'child',size:'m'},
  cols:8,gap:4,pitch:50,source:{parentElement:inner.grid},inner,dx:10,dy:10}
 assert.equal(findDrop(d,40,140,0),null)
 d.drop=findDrop(d,172,269,0)
 assert.equal(d.drop.grid,inner.grid)
 assert.deepEqual([d.drop.x,d.drop.y,d.drop.inside],[3,1,true])
 const next=findDrop(d,172,330,0)
 assert.equal(next.grid,inner.grid)
 assert.equal(next.y,2)
})

test('the append preview holds only its original last slot, without mutating the plan',()=>{
 const findDrop=load(['layout','drop-target'],'findDrop')
 const grid={},section={group:{}}
 const slot=Object.freeze({grid,section,top:100,bottom:300,rows:4,targets:[]})
 const lane={x:0,width:396,slots:[slot]}
 const d={bounds:{left:0,top:0,right:400,bottom:400},lanes:[lane],p:{uid:'a',size:'m'},
  cols:8,gap:4,pitch:50,source:{parentElement:grid},dx:10,dy:35}
 assert.equal(findDrop(d,165,282,0).y,3)
 d.drop=findDrop(d,165,330,0)
 assert.equal(d.drop.append,slot)
 assert.equal(findDrop(d,165,282,0).append,slot)
 assert.equal(findDrop(d,165,279,0).append,undefined)
 assert.equal(findDrop(d,165,391,0).grid,undefined)
})

test('disposing an old settings preview cannot detach the newly mounted board',()=>{
 const {attach,current}=load(['desktop','settings'],
  '({attach:attachTileSettings,current:()=>activeTileSettings})')
 const changes=[]
 const old=attach(()=>changes.push('old'),()=>null)
 const next=attach((key,value)=>changes.push([key,value]),()=>null)
 old.release()
 current().preview('bookCorners','square')
 assert.deepEqual(changes,[['bookCorners','square']])
 next.release()
 assert.equal(current(),null)
})

test('both editions register one private desktop before a document or workshop is needed',()=>{
 const local=require('../community-build.cjs')()
 for(const via of [false,true]){
  const registered=[]
  const context={registerDesktop:(...args)=>registered.push(args)}
  runInNewContext(local.renderer('tiles',via),context)
  assert.equal(registered.length,1)
  const [id,render,css]=registered[0]
  assert.equal(id,'tiles')
  assert.equal(typeof render,'function')
  assert.equal(typeof render.settings,'function')
  assert.equal(typeof render.bridge,'function')
  assert.equal(typeof render.pictureBackup,'object')
  assert.ok(render.paths.length&&css.length)
  assert.deepEqual(Object.keys(context),['registerDesktop'])
 }
})

test('desktop host and shortcut handling have no knowledge of tile DOM or artwork',()=>{
 for(const file of ['desktop-host','desktop-shortcut','app']){
  const code=readFileSync(require.resolve('../src/'+file+'.js'),'utf8')
  assert.doesNotMatch(code,/\.t-(?:query|menu|moving|tools)|\.tile(?:Home|Workshop)|workshopOptions|descriptions\b/i)
  if(file==='desktop-host')assert.doesNotMatch(code,/['"]tiles['"]|[cC]loseTileMenu|tileDesktopPinned/)
 }
})

test('only the packaged tile bridge exposes tile-specific behavior, never private network access',()=>{
 const registrations=[]
 const source=require('../community-build.cjs')().renderer('tiles',false)
 const context={registerDesktop:(...args)=>registrations.push(args),privateHost:true,Core:{bookDivider:item=>item.name==='---'},
  Platform:{get extension(){throw Error('Private frame attempted to read public features')}}}
 runInNewContext(source,context)
 const bridge=registrations[0][1].bridge({})
 assert.equal(bridge.allow({name:'Normal',hidden:'some-other-layout'}),true)
 assert.equal(bridge.allow({name:'Normal',hidden:true}),false)
 assert.equal(bridge.allow({name:'---'}),false)
 assert.equal(bridge.allow({name:'---',items:[]}),true)
 assert.ok(!bridge.paths.some(([label])=>label==='补全书签简介'))
 assert.equal(bridge.tools.descriptions,null)
 assert.equal(bridge.mount({imported:['one']}).openPicture,null)
})

test('converting local and linked folders keeps nested groups on the same tile page',()=>{
 const folder={uid:'f',name:'Resources',items:[link('a'),{uid:'nested',name:'Reference',items:[link('b')]}]}
 const tree=[{uid:'root',name:'Home',items:[folder]}]
 const tilePages=[{id:'home',name:'One'},{id:'p-2',name:'Two'}]
 const groups=[{name:'Folder group',page:'p-2',pins:[{uid:'f',size:'m'}]}]
 for(const imported of [[],['f','a','nested','b']]){
  const data=JSON.stringify({...off,tilePages,groups,tileBackground:'solid'})
  const state=restore({tree,data,imported})
  assert.equal(state.model.tileBackground,'solid')
  const plan=plain(state.planFolderGroups())
  assert.deepEqual(plan.groups.map(g=>[g.page,g.pins[0].uid]),[['p-2','a'],['p-2','b']])
  assert.deepEqual(plan.groups.map(g=>g.sourceFolder),imported.length?['f','nested']:[undefined,undefined])
  assert.equal(state.model.groups[0].pins[0].uid,'f')
 }
})
