const test=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const Core=require('../src/core')

function load(file,bindings,expression){
 const source=readFileSync(require.resolve('../'+file+'.js'),'utf8')
 return runInNewContext(source+'\n'+expression,bindings,{filename:file+'.js'})
}

// The shared script also ships without a page rail, phone gestures, a
// community renderer, browser bookmark support or a grid implementation.
function workspace(layout){
 const state={...Core.initial(),layout,full:true}
 const bindings={Core,icons:{},state,opened:null,organizing:false,drag:null,
  $:()=>null,document:{querySelectorAll:()=>[]},current:()=>state.pages[state.page],homeIndex:()=>0}
 const desk=load('src/desktop',bindings,'({insert,removeFrom,canPlaceIn,pageRemoval,isHomeScreen,goPage})')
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
 const render=load('src/desktop',{Core,clearTimeout,Directory:class Directory{},icons:{},$:()=>null,state:{full:false}},'renderDesk')
 render()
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
 const widgets=load('plugins/full/desktop-widgets',{Core,state,pageWidgets,enabled:()=>false,clearTimeout,
  document:{addEventListener(){},body:{classList:{toggle(){}}}},
  $:()=>null,q:{form:{}},Brand:{widget:{}}},'DesktopWidgets')
 widgets.prepare()
 widgets.sync()
 assert.deepEqual(state.placements,original)
 assert.deepEqual(pageWidgets,[])
 assert.equal(widgets.supports('clock'),false)
 assert.equal(widgets.supports('music'),false)
})
