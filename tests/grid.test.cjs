const test=require('node:test')
const assert=require('node:assert/strict')
const Grid=require('../src/grid')
const Core=require('../src/core')
const measure=(options={})=>Grid.measure({viewport:1440,height:900,w:108,h:99,widgets:[],...options})
const bar={left:420,right:1020,top:200,bottom:246}
const clock={left:635,right:805,top:82,bottom:182}

test('full screen dimensions and local widget occupancy',()=>{
 const empty=measure(),m=measure({widgets:[clock,bar]})
 assert.deepEqual([m.cols,m.rows,m.capacity],[10,6,52])
 assert.deepEqual([m.top,m.pitch],[empty.top,empty.pitch])
 assert.equal(m.available.length+m.blocked.size,m.size)
 assert.equal(new Set(m.available).size,m.capacity)
 assert.ok(m.available.includes(0)&&m.available.includes(59))
 for(const [s,n] of m.available.entries()){
  if(!m.blocked.has(empty.available[s]))assert.equal(n,empty.available[s])
 }
 const wide=measure({viewport:2000,height:1072,widgets:[clock,bar]})
 assert.deepEqual([wide.cols,wide.rows],[14,8])
})

test('all fixed dimensions, small viewports and per-sheet mapping round trip',()=>{
 for(const viewport of [390,1280,2000]){
  for(let columns=4;columns<=16;columns++)for(let rows=3;rows<=10;rows++){
   const m=measure({viewport,columns,rows,widgets:[clock,bar]})
   assert.ok(m.width/m.cols>=m.w&&m.pitch>=m.h)
   assert.ok(m.cols<=columns&&m.rows<=rows)
   const items=Array.from({length:2*m.capacity+1},(_,slot)=>({slot}))
   const sheets=Grid.partition(m,items)
   assert.deepEqual(sheets.map(s=>s.items.length),[m.capacity,m.capacity,1])
   for(const sheet of sheets)for(const item of sheet.items){
    const cell=sheet.cells.get(item)
    assert.ok(!m.blocked.has(cell%m.size))
    assert.equal(Grid.slotOf(m,cell),item.slot)
   }
  }
 }
})
test('manual drop survives temporary obstruction without overwriting free coordinates',()=>{
 const pin={slot:1,anchor:[10,6,4]},items=[pin,{slot:1},{slot:1},{pos:[.3,.2]}]
 const original=structuredClone(items)
 for(const widgets of [[],[clock],[]]){
  const [s]=Grid.partition(measure({widgets}),items)
  assert.equal(s.cells.get(pin)===4,!widgets.length)
  assert.equal(new Set(s.cells.values()).size,items.length)
 }
 assert.deepEqual(original,items)
})
test('backup validates fixed dimensions and manual positions, tolerates legacy settings',()=>{
 const s=Core.initial()
 delete s.gridRows
 delete s.gridColumns
 const data=Core.validate(s,{})
 assert.equal(data.gridRows,0)
 assert.equal(data.gridColumns,0)
 const item={uid:'example',name:'Site',url:'https://example.com',anchor:[10,6,50],slot:35}
 data.pages[0].items.push(item)
 Object.assign(data,{gridRows:6,gridColumns:10})
 assert.deepEqual(Core.validate(data,{}),data)
 for(const invalid of [{gridRows:11},{gridColumns:3},{gridRows:4.5},{gridColumns:'8'}]){
  assert.throws(()=>Core.validate({...data,...invalid},{}))
 }
 item.anchor=[0,1,-1]
 assert.throws(()=>Core.validate(data,{}))
})
