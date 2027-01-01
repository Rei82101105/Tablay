const test=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const Core=require('../src/core')

// Match the classic-script order in tools/compose.cjs, without providing
// any optional plane implementation to the directory or import tests.
const workspaceFiles=['src/desktop-geometry','src/desktop']
function load(files,bindings,expression){
 const source=files.map(file=>readFileSync(require.resolve('../'+file+'.js'),'utf8')).join('\n;\n')
 return runInNewContext(source+'\n'+expression,bindings,{filename:files.at(-1)+'.js'})
}

// The shared script also ships without a page rail, phone gestures, a
// community renderer, browser bookmark support or a grid implementation.
function workspace(layout){
 const state={...Core.initial(),layout,full:true}
 const bindings={Core,icons:{},state,opened:null,organizing:false,drag:null,
  $:()=>null,document:{querySelectorAll:()=>[]},current:()=>state.pages[state.page],homeIndex:()=>0}
 const desk=load(workspaceFiles,bindings,'({insert,removeFrom,canPlaceIn,pageRemoval,isHomeScreen,goPage})')
 return {state,desk}
}

test('directory folders and page navigation work without a phone or live toolbar',()=>{
 const {state,desk}=workspace('directory')
 const page=state.pages[0],folder={uid:'dir',name:'Folder',items:[]}
 desk.insert(page,folder)
 desk.insert(folder,{uid:'link',name:'Link',url:'https://example.org/'})
 assert.equal(folder.items[0].slot,0)
 assert.equal(desk.canPlaceIn(folder,folder),false)
 assert.ok(desk.pageRemoval(page))
 desk.removeFrom(page,folder)
 assert.equal(desk.pageRemoval(page),'')
 assert.equal(desk.isHomeScreen(),true)
 desk.goPage(1)
 assert.equal(state.page,0)
})

test('Firefox native Directory does not install the navigation renderer',()=>{
 const render=load(workspaceFiles,{Core,clearTimeout,Directory:class Directory{},icons:{},$:()=>null,state:{full:false}},'renderDesk')
 render()
})

test('a hidden folder drops its layout after a drag has finished using the source grid',async()=>{
 const folder={items:[]},grid={tiles:new Map()},scroll={scrollTop:184}
 const inside={model:folder,metrics:grid,parentElement:scroll,replaceChildren(){this.empty=true}}
 const layer={style:{},querySelector:()=>null}
 const elements={'#folderLayer':layer,'#inside':inside,'#folderRename':{hidden:true}}
 let released=0
 const bindings={Core,icons:{},state:{layout:'tablet'},$:key=>elements[key],opened:folder,
  deferredSync:false,cancelAnimationFrame(){},clearTimeout,queueMicrotask,
  drag:{el:inside,tile:{classList:{remove(){}}}},siteIcon:{releaseDetached(){released++}}}
 const desk=load(workspaceFiles,bindings,'({closeFolder,cancelDrag,offset:x=>folderOffsets.get(x)})')
 desk.closeFolder()
 assert.equal(desk.offset(folder),184)
 assert.equal(layer.hidden,true)
 assert.equal(inside.metrics,grid)
 desk.cancelDrag(false)
 // dropTile still reads the source metrics synchronously after cancelDrag.
 assert.equal(inside.metrics,grid)
 await Promise.resolve()
 assert.equal(inside.empty,true)
 assert.equal(inside.model,null)
 assert.equal(inside.metrics,null)
 assert.equal(released,1)
 desk.closeFolder()
 assert.equal(released,1)
})

test('only the latest dragged tile suppresses compatibility clicks, until its deadline',()=>{
 let now=3
 const bindings={Core,icons:{},$:()=>null,performance:{now:()=>now}}
 const desk=load(workspaceFiles,bindings,'({suppressDragClick,isDragClick})')
 const a={},b={},click={detail:1}
 desk.suppressDragClick(a,750)
 assert.ok(desk.isDragClick(click,a))
 assert.ok(!desk.isDragClick({detail:0},a))
 desk.suppressDragClick(b,240)
 assert.ok(!desk.isDragClick(click,a))
 now+=239
 assert.ok(desk.isDragClick(click,b))
 now++
 assert.ok(!desk.isDragClick(click,b))
})

test('bookmark imports preserve sparse slots without a mounted desktop',()=>{
 const {state,desk}=workspace('tiles')
 state.full=false
 const page=state.pages[0]
 page.items.push({uid:'first',slot:0},{uid:'third',slot:2})
 const site={uid:'second',url:'https://example.org/',pos:[.25,.5],anchor:[4,4,2]}
 desk.insert(page,site)
 assert.deepEqual(site,{uid:'second',url:'https://example.org/',slot:1})
 assert.equal(page.items[1].slot,2)
})

test('phone placements survive absent clock and music plugins without rendering copies',()=>{
 const state={...Core.initial(),layout:'tablet',full:true}
 state.placements=['clock','music'].map(type=>({uid:type,type,page:state.pages[0].uid,part:0,x:50,y:50}))
 const original=structuredClone(state.placements)
 const pageWidgets=[]
 const widgets=load(['plugins/full/desktop-widgets'],{Core,state,pageWidgets,enabled:()=>false,clearTimeout,
  document:{addEventListener(){},body:{classList:{toggle(){}}}},
  $:()=>null,q:{form:{}},Brand:{widget:{}}},'DesktopWidgets')
 widgets.prepare()
 widgets.sync()
 assert.deepEqual(state.placements,original)
 assert.deepEqual(pageWidgets,[])
 assert.equal(widgets.supports('clock'),false)
 assert.equal(widgets.supports('music'),false)
})
