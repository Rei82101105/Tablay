'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const createGeometry=require('../src/desktop-geometry.js')

const geometry=(options={})=>createGeometry({folderBox:m=>({w:2*m.w,h:2*m.h}),...options})
const surface={width:360,span:300,height:200,w:80,h:70,cols:3,rows:2,pitch:90,top:10}
const grid=items=>({...surface,items,cells:new Map(),occupied:new Map(),placed:new Map(),tiles:new Map()})
const paged=()=>({...grid([]),width:300,size:6,base:6,blocked:new Set(),covered:new Map()})

test('a phone sheet keeps absolute cell IDs but measures local pixel coordinates',()=>{
 const {point,gridCell}=geometry()
 const m=paged(),item={uid:'a',slot:7}
 m.cells.set(item,10)
 assert.deepEqual(point(item,m),{x:110,y:100})
 assert.deepEqual(point({slot:7},m),{x:110,y:10})
 const {cells,...beforePartition}=m
 assert.deepEqual(point({slot:7},beforePartition),{x:110,y:10})
 for(let n=6;n<12;n++)assert.equal(gridCell(point({slot:n},m),m),n)
 assert.equal(gridCell({x:-500,y:-500},m),6)
 assert.equal(gridCell({x:800,y:800},m),11)
})

test('manual coordinates survive a larger canvas, grid changes and a return to flow',()=>{
 const {point,setFreePoint,clearFreePoint}=geometry()
 const m={...surface,width:300,stepX:110,height:500,viewport:260,spots:[{x:4,y:7}]}
 const coords=[.5,190/430]
 const item={uid:'manual'}
 assert.equal(setFreePoint(item,coords,m),item)
 assert.deepEqual(item,{uid:'manual',pos:coords,desktopCell:[1,2],desktopCols:3,posHeight:500})
 assert.deepEqual(point(item,{...m,width:520,stepX:160,height:1600}),{x:160,y:190})
 assert.deepEqual(point({uid:'old',pos:coords,posHeight:500},{...m,height:1600}),{x:110,y:190})
 assert.equal(point({slot:0},m),m.spots[0])
 setFreePoint(item,[.5,.5],surface)
 assert.deepEqual(item,{uid:'manual',pos:[.5,.5]})
 clearFreePoint(item)
 assert.deepEqual(item,{uid:'manual'})
})

test('an explicit slot wins and a nearby free projection persists only in its original view',()=>{
 const {projectGrid}=geometry()
 const pinned={uid:'pinned',slot:0},floating={uid:'floating',pos:[0,0]}
 const folder={items:[floating,pinned]},before=structuredClone(folder)
 const first=projectGrid(grid(folder.items),folder)
 assert.equal(first.cells.get(pinned),0)
 assert.equal(first.cells.get(floating),3)
 assert.deepEqual(first.placed.get(floating),{x:40,y:100})
 assert.deepEqual(folder,before)
 assert.equal(projectGrid(grid([floating]),folder).cells.get(floating),3)
 assert.equal(geometry().projectGrid(grid([floating]),folder).cells.get(floating),0)
 assert.equal(projectGrid({...grid([floating]),height:205},folder).cells.get(floating),0)
 projectGrid(grid(folder.items),folder)
 assert.equal(projectGrid(grid([floating]),{items:[floating]}).cells.get(floating),0)
 assert.deepEqual(folder,before)
})

test('temporary overlap repair grows a small surface without saving the projected positions',()=>{
 const {adaptFree,intersects}=geometry()
 const first={pos:[0,0]},second={pos:[0,0]}
 const folder={items:[{slot:0},first,second]},before=structuredClone(folder)
 const m=adaptFree({...surface,width:80,span:80,height:70,cols:1,top:0},folder)
 assert.equal(m.height,230)
 assert.deepEqual(m.placed.get(first),{x:0,y:74})
 assert.deepEqual(m.placed.get(second),{x:0,y:154})
 assert.equal(intersects(m.placed.get(first),m.placed.get(second),m),false)
 assert.deepEqual(folder,before)
})

test('shift previews skip widgets and large folders without committing any cells',()=>{
 const {planShift}=geometry()
 const m=paged(),el={metrics:m},src={items:[]}
 for(let n=6;n<12;n++){
  const item={uid:'site-'+n,slot:n}
  src.items.push(item)
  m.tiles.set(n,{item})
  m.cells.set(item,n)
 }
 m.blocked.add(4)
 m.covered.set(9,{})
 const before=structuredClone(m)
 const d={el,item:src.items[0],src}
 const plan=planShift(d,el,m.tiles.get(11),11)
 assert.deepEqual(plan.moves.map(move=>[move.tile.item.slot,move.slot]),[[11,8],[8,7],[7,6]])
 assert.deepEqual(m,before)
})

test('only a full grid requests a cross-sheet swap from its owning plane',()=>{
 const swaps=[]
 const {planShift}=geometry({swap:(...args)=>{swaps.push(args);return {moves:[]}}})
 const m=paged(),target={metrics:m},d={el:{},src:{items:[]},item:{slot:1}}
 for(let n=6;n<12;n++)m.tiles.set(n,{item:{slot:n}})
 const other=m.tiles.get(9)
 assert.deepEqual(planShift(d,target,other,9),{moves:[]})
 assert.deepEqual(swaps,[[d,target,other]])
 assert.equal(planShift(d,{metrics:surface},other,null),undefined)
 assert.equal(swaps.length,1)
})
