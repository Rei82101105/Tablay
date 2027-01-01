const test=require('node:test')
const assert=require('node:assert/strict')
const Grid=require('../plugins/full/grid')
const Core=require('../src/core')
const measure=(options={})=>Grid.measure({viewport:1440,height:900,w:108,h:99,widgets:[],...options})
const bar={left:420,right:1020,top:200,bottom:246}
const clock={left:635,right:805,top:82,bottom:182}

test('full screen dimensions and local widget occupancy',()=>{
 const empty=measure(),m=measure({widgets:[clock,bar]})
 assert.deepEqual([m.cols,m.rows,m.capacity],[10,7,62])
 assert.deepEqual([m.top,m.pitch],[empty.top,empty.pitch])
 assert.equal(m.available.length+m.blocked.size,m.size)
 assert.equal(new Set(m.available).size,m.capacity)
 assert.ok(m.available.includes(0)&&m.available.includes(69))
 assert.deepEqual(m.available.slice(0,50),Array.from({length:50},(_,i)=>20+i))
 const wide=measure({viewport:2000,height:1072,widgets:[clock,bar]})
 assert.deepEqual([wide.cols,wide.rows],[11,8])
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
 const pin={slot:1,anchor:[10,7,4]},items=[pin,{slot:1},{slot:1},{pos:[.3,.2]}]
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
 s.limitWidth=false
 delete s.iconSpacing
 delete s.gridRows
 delete s.gridColumns
 const data=Core.validate(s,{})
 assert.equal('limitWidth' in data,false)
 data.pages[0].autoArrange=true
 data.pages[0].freeHeight=1600
 for(const bad of [{autoArrange:'false'},{freeHeight:-1},{freeHeight:NaN}]){
  const copy=structuredClone(data)
  Object.assign(copy.pages[0],bad)
  assert.throws(()=>Core.validate(copy,{}))
 }
 assert.equal(data.iconSpacing,'balanced')
 assert.equal(data.gridRows,0)
 assert.equal(data.gridColumns,0)
 const item={uid:'example',name:'Site',url:'https://example.com',anchor:[10,6,50],slot:35,pos:[.52,.76],posHeight:920,desktopCell:[4,8]}
 data.pages[0].items.push(item)
 Object.assign(data,{gridRows:6,gridColumns:10})
 assert.deepEqual(Core.validate(data,{}),data)
 for(const invalid of [{iconSpacing:'invalid'},{gridRows:11},{gridColumns:3},{gridRows:4.5},{gridColumns:'8'}]){
  assert.throws(()=>Core.validate({...data,...invalid},{}))
 }
 for(const posHeight of [-1,0,10.5,5000001,'1050',NaN]){
  const copy=structuredClone(data)
  copy.pages[0].items.at(-1).posHeight=posHeight
  assert.throws(()=>Core.validate(copy,{}))
 }
 for(const desktopCell of [[0,-1],[1.5,0],[0,NaN],[20001,0],[0,40001],[0],[1,2,3],null]){
  const copy=structuredClone(data)
  copy.pages[0].items.at(-1).desktopCell=desktopCell
  assert.throws(()=>Core.validate(copy,{}))
 }
 item.desktopCols=11
 assert.deepEqual(Core.validate(data,{}),data)
 for(const desktopCols of [0,4,5.4,'10',20002,null]){
  const copy=structuredClone(data)
  copy.pages[0].items.at(-1).desktopCols=desktopCols
  assert.throws(()=>Core.validate(copy,{}))
 }
 item.anchor=[0,1,-1]
 assert.throws(()=>Core.validate(data,{}))
})
test('desktop gutters and icon pitch are independent of the monitor and manual column count',()=>{
 for(const viewport of [390,900,1440,2000,3440]){
  const limited=measure({viewport})
  const wide=measure({viewport,limitWidth:false})
  assert.ok(limited.width<=1440&&limited.width<=wide.width)
  assert.equal(limited.width,wide.width)
  for(const columns of [4,6,12]){
   const m=measure({viewport,columns,rows:3})
   assert.ok(m.width/m.cols<=118&&m.pitch<=117)
  }
 }
 const presets=['compact','balanced','wide'].map(iconSpacing=>measure({columns:6,rows:4,iconSpacing}))
 assert.deepEqual(presets.map(g=>g.width/g.cols),[108,118,136])
})
test('switching from scattered free coordinates groups sites together and preserves originals',()=>{
 const m=measure({widgets:[bar,clock]})
 const items=Array.from({length:40},(_,i)=>i%2?{slot:i*13}:{pos:[1-i/40,i/40]})
 const before=structuredClone(items)
 const screens=Grid.partition(m,items)
 assert.equal(screens.length,1)
 assert.deepEqual([...screens[0].cells.values()],m.available.slice(0,40))
 assert.deepEqual(items,before)
})
test('home is tied to an unnamed desktop id, including continuation screens',()=>{
 const s=Core.initial()
 s.pages.push({uid:'userpage',items:[]})
 s.home={uid:'userpage',part:1}
 assert.deepEqual(Core.validate(s,{}),s)
 s.pages.reverse()
 assert.deepEqual(Core.validate(s,{}).home,s.home)
 s.home.part={'0':'2'}
 assert.deepEqual(Core.validate(s,{}).home,{uid:'userpage',part:2})
 s.pages.shift()
 assert.equal(Core.validate(s,{}).home,undefined)
 s.pages[0].name='旧桌面'
 assert.equal(Core.validate(s,{}).pages[0].name,'旧桌面')
 s.pages[0].items.push({uid:'folder',items:[]})
 assert.throws(()=>Core.validate(s,{}))
})

test('only the home screen reserves local widgets, with reversible dense slots',()=>{
 const normal=measure(),home=measure({widgets:[clock,bar]})
 for(const part of [0,1,2]){
  const grid=Grid.withHome(normal,home,part)
  const items=Array.from({length:2*normal.capacity+home.capacity},(_,slot)=>({slot}))
  const sheets=Grid.partition(grid,items)
  assert.equal(sheets.length,3)
  for(const sheet of sheets){
   assert.equal(sheet.items.length,sheet.part===part?home.capacity:normal.capacity)
   for(const item of sheet.items){
    const cell=sheet.cells.get(item)
    assert.equal(Grid.slotOf(sheet,cell),item.slot)
    assert.equal(Grid.cellAt(grid,item.slot),cell)
    assert.equal(Grid.partOf(grid,item.slot),sheet.part)
    assert.ok(!sheet.blocked.has(cell%sheet.size))
   }
  }
 }
})
test('widget scope is independent and defaults to home on old backups',()=>{
 const config=Core.initial()
 delete config.clockEverywhere
 delete config.searchEverywhere
 const restored=Core.validate(config,{})
 assert.equal(restored.clockEverywhere,false)
 assert.equal(restored.searchEverywhere,false)
 for(const key of ['clockEverywhere','searchEverywhere']){
  assert.equal(Core.validate({...config,[key]:true},{})[key],true)
  assert.throws(()=>Core.validate({...config,[key]:'true'},{}))
 }
})

test('phone grid fits four icons across with room for labels and page controls',()=>{
 for(const viewport of [300,320,345,360,375,390,412,430,480]){
  for(const horizontal of [true,false])for(const w of [80,88])for(const iconSpacing of ['compact','balanced','wide']){
   const m=measure({viewport,height:760,w,h:83,horizontal,iconSpacing})
   assert.equal(m.cols,4)
   assert.ok(m.width/4>=m.w&&m.w>=60)
   assert.ok(m.width<=viewport-(horizontal?24:48))
  }
 }
 assert.equal(measure({viewport:460,w:80,columns:5}).cols,5)
 assert.equal(measure({viewport:540,w:80}).cols,5)
})
test('swipe horizontally by default without overriding saved vertical paging',()=>{
 const s=Core.initial()
 assert.equal(s.horizontal,true)
 s.horizontal=false
 assert.equal(Core.validate(s,{}).horizontal,false)
 delete s.horizontal
 assert.equal(Core.validate(s,{}).horizontal,true)
})

test('automatic phone rows keep a short gap below the search bar in both layouts',()=>{
 for(const height of [640,720,780,812,844,896,915]){
  const bottom=Math.max(235,height*.14+114.5)
  const m=measure({viewport:390,height,w:80,h:83,widgets:[{left:0,right:390,top:72,bottom}]})
  const first=m.top+Math.floor(m.available[0]/m.cols)*m.pitch
  assert.ok(first>=bottom+6&&first<=bottom+24)
  assert.equal(m.pitch,92)
  assert.ok(m.top+(m.rows-1)*m.pitch+m.h<=height-34)
  assert.equal(first,Grid.phoneRows(height,m.h).top+2*m.pitch)
 }
})

test('independent widget screens have reversible slots and separate blocked cells',()=>{
 const normal=measure(),a=measure({widgets:[clock]}),b=measure({widgets:[bar]})
 const grid=Grid.withParts(normal,[[2,b],[0,a]])
 const items=Array.from({length:a.capacity+b.capacity+normal.capacity*2},(_,slot)=>({slot}))
 const sheets=Grid.partition(grid,items)
 assert.deepEqual(sheets.map(s=>s.blocked),[a.blocked,normal.blocked,b.blocked,normal.blocked])
 for(const sheet of sheets)for(const item of sheet.items){
  const n=sheet.cells.get(item)
  assert.equal(Grid.cellAt(grid,item.slot),n)
  assert.equal(Grid.slotOf(sheet,n),item.slot)
  assert.equal(Grid.partOf(grid,item.slot),sheet.part)
  assert.ok(!sheet.blocked.has(n%sheet.size))
 }
})
test('only valid local widget references survive backup import',()=>{
 const s=Core.initial()
 s.widgetPages={clock:{uid:s.pages[0].uid,part:1},brand:{uid:'missing',part:0}}
 assert.deepEqual(Core.validate(s,{}).widgetPages,{clock:s.widgetPages.clock})
 s.clockEverywhere=true
 assert.equal(Core.validate(s,{}).widgetPages,undefined)
 s.clockEverywhere=false
 s.widgetPages.clock.part=-1
 assert.throws(()=>Core.validate(s,{}))
})
