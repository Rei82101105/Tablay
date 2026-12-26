const test=require('node:test')
const assert=require('node:assert/strict')
const Grid=require('../plugins/full/grid')
const measure=(opts={})=>Grid.measure({viewport:390,height:820,w:84,h:88,columns:4,rows:4,widgets:[],...opts})
const group=(slot=0)=>({largeFolder:true,items:[],slot})
const others=n=>Array.from({length:n},(_,i)=>({slot:i+1}))
function validate(sheets,items){
 const all=new Set(),used=new Set()
 for(const m of sheets){
  for(const item of m.items){
   assert.ok(!all.has(item))
   all.add(item)
   const origin=m.cells.get(item)
   const cells=m.large.get(item)||[origin]
   assert.equal(cells[0],origin)
   for(const n of cells){
    assert.equal(Math.floor(n/m.size),m.part)
    assert.ok(!used.has(n)&&!m.blocked.has(n%m.size))
    if(cells.length>1)assert.equal(m.covered.get(n),item)
    used.add(n)
   }
  }
 }
 assert.equal(all.size,items.length)
}

test('a 2x2 folder at the bottom right moves inward and reflows occupied cells to another screen',()=>{
 const m=measure(),folder=group(15),items=[folder,...others(15)]
 items.forEach((item,i)=>item.anchor=[4,4,i===0?15:i-1])
 const sheets=Grid.partition(m,items)
 assert.deepEqual(sheets[0].large.get(folder),[10,11,14,15])
 assert.equal(sheets[1].items.length,3)
 validate(sheets,items)
 assert.deepEqual(folder.anchor,[4,4,15])
})

test('large folders skip widgets on each part, never crossing row or screen boundaries',()=>{
 const regular=measure(),home=measure({widgets:[{left:0,top:0,right:390,bottom:350}]})
 const m=Grid.withHome(regular,home,0)
 const items=[group(),group(2),group(3),...others(22)]
 const sheets=Grid.partition(m,items)
 assert.equal(sheets[0].large.size,3)
 validate(sheets,items)
 assert.equal(Grid.footprint(m,3),null)
 assert.equal(Grid.footprint(m,0),null)
 assert.deepEqual(Grid.footprint(m,16),[16,17,20,21])
})

test('a one-row grid temporarily uses regular folders without losing preferences',()=>{
 const items=[group(),...others(9)]
 const narrow=Grid.partition(measure({rows:1}),items)
 assert.equal(narrow[0].large.size,0)
 validate(narrow,items)
 assert.equal(Grid.partition(measure(),items)[0].large.size,1)
})

test('projection stays deterministic after rotating and with sparse anchors',()=>{
 for(const viewport of [320,412,840,1440]){
  for(const rows of [2,3,5,8]){
   const m=measure({viewport,rows,columns:7})
   const items=Array.from({length:135},(_,i)=>i%4?{slot:i}:group(i))
   items[0].anchor=[m.cols,m.rows,m.size*48-1]
   const sheets=Grid.partition(m,items)
   validate(sheets,items)
   assert.equal(sheets[0].large.size,34)
   assert.deepEqual([...sheets[0].cells],[...Grid.partition(m,items)[0].cells])
  }
 }
})
