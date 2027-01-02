const test=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const Core=require('../src/core')

test('clock and calendar overrides survive backup without changing plugin defaults',()=>{
 const state=Core.initial()
 const base={page:state.pages[0].uid,part:0,x:50,y:45}
 state.placements=[
  {...base,type:'clock',uid:'legacy',timeSize:72,dateSize:14},
  {...base,type:'clock',uid:'time',clockDisplay:'clock',use24:false,seconds:true},
  {...base,type:'clock',uid:'date',clockDisplay:'date',use24:true,seconds:false},
  {...base,type:'clock',uid:'both',clockDisplay:'both'},
  {...base,type:'calendar',uid:'week',mode:'week',sundayStart:true},
  {...base,type:'calendar',uid:'month',mode:'month',sundayStart:false},
 ]
 const restored=Core.validate(JSON.parse(Core.backupText(state)),{})
 assert.deepEqual(restored.placements,state.placements)
 for(const key of ['clock','date','use24','seconds'])assert.equal(restored[key],state[key])
 for(const bad of [
  {type:'clock',clockDisplay:'unknown'},{type:'clock',clockDisplay:null},
  {type:'clock',use24:'12'},{type:'clock',seconds:0},
  {type:'calendar',mode:'month',sundayStart:'false'}
 ])assert.throws(()=>Core.validatePlacements([{...base,uid:'test',...bad}],state.pages))
})

test('linked clock typography survives backups and preserves the independent styles',()=>{
 const state=Core.initial()
 assert.equal(state.sharedClockStyle,undefined)
 state.sharedClockStyle={...state.minimal,timeSize:85,dateSize:18,timeFont:'mono',dateFont:'custom',dateFamily:'Arial'}
 const restored=Core.validate(JSON.parse(Core.backupText(state)),{})
 assert.deepEqual(restored.sharedClockStyle,{
  timeSize:85,dateSize:18,timeFont:'mono',dateFont:'custom',timeFamily:'',dateFamily:'Arial'
 })
 assert.deepEqual(restored.minimal,state.minimal)
 assert.deepEqual(restored.desktopStyle,state.desktopStyle)
 for(const bad of [false,null,[],{timeFont:'bogus'},{dateSize:100},{timeSize:0},{dateFamily:'bad;'}])
  assert.throws(()=>Core.validate({...state,sharedClockStyle:bad},{}))
})

function clockElement(){
 const time={dataset:{},hidden:false,append(sup){this.textContent+=sup.textContent}}
 const date={hidden:false}
 return {time,date,dataset:{},style:{},remove(){},querySelector:s=>s==='time'?time:date}
}

function fixture(){
 const state={...Core.initial(),full:true,clock:true,date:true,seconds:false,use24:true}
 const root=clockElement(),pageWidgets=[]
 const doc={addEventListener(){},body:{classList:{toggle(){}}},
  createElement:tag=>tag==='div'?clockElement():{}}
 const settings=readFileSync(require.resolve('../plugins/clock/settings.js'),'utf8')
 const desktop=readFileSync(require.resolve('../plugins/full/desktop-widgets.js'),'utf8')
 const widgets=runInNewContext(settings.split('function clockPage(')[0]+desktop+'\nDesktopWidgets',{
  Core,state,pageWidgets,document:doc,clearTimeout,enabled:id=>Core.active(state,id),
  I18n:{language:'zh',text:value=>value,month:m=>(m+1)+'月',
   weekday:(d,short=false)=>short?'日一二三四五六'[d]:'星期'+'日一二三四五六'[d]},
  $:s=>s==='#clock'?root:{querySelector(){return null},before(){}},
  q:{form:{}},Brand:{widget:{}},Minimal:{bindWidget(){}},WidgetSwitch:{sync(){}}
 })
 return {widgets,state,root,pageWidgets}
}

test('a seconds-enabled clock ticks even when the first clock shows only the date',()=>{
 const {state,widgets,root,pageWidgets}=fixture()
 state.placements=[
  {type:'clock',uid:'one',clockDisplay:'date'},
  {type:'clock',uid:'two',clockDisplay:'clock',seconds:true,use24:false}
 ]
 widgets.sync()
 const copy=pageWidgets[1][1]
 const midnight=new Date(2026,0,1,0,0,1)
 widgets.clocks(midnight)
 assert.equal(root.time.hidden,true)
 assert.equal(root.date.textContent,'1月1日　星期四')
 assert.equal(copy.date.hidden,true)
 assert.equal(copy.time.textContent,'12:00:01AM')
 assert.equal(widgets.clocks(midnight),false)
 assert.equal(widgets.clocks(new Date(2026,0,1,0,0,2)),true)
 assert.equal(copy.time.textContent,'12:00:02AM')
 widgets.clocks(new Date(2026,0,1,12,0,2))
 assert.equal(copy.time.textContent,'12:00:02PM')
 state.placements.shift()
 widgets.sync()
 widgets.clocks(midnight)
 assert.equal(root.time.hidden,false)
 assert.equal(root.date.hidden,true)
 assert.equal(root.time.textContent,'12:00:01AM')
 widgets.renderClock(root,{},midnight)
 assert.equal(root.time.textContent,'00:00')
 assert.equal(root.date.hidden,false)
 Core.setEnabled(state,'clock',false)
 widgets.sync()
 assert.equal(root.hidden,true)
 assert.equal(pageWidgets.length,0)
 Core.setEnabled(state,'clock',true)
 widgets.sync()
 widgets.clocks(midnight)
 assert.equal(root.hidden,false)
 assert.equal(root.date.hidden,true)
 assert.equal(root.time.textContent,'12:00:01AM')
})

test('changing the first weekday rerenders the same calendar without changing today',()=>{
 const {widgets}=fixture()
 const el={dataset:{}},now=new Date(2026,0,4)
 widgets.renderCalendar(el,'week',now)
 assert.match(el.innerHTML,/星期日/)
 assert.match(el.innerHTML,/<span>一<\/span>.*<span class="outside">29<\/span>/)
 const monday=el.innerHTML
 widgets.renderCalendar(el,'week',now,true)
 assert.notEqual(el.innerHTML,monday)
 assert.match(el.innerHTML,/星期日/)
 assert.match(el.innerHTML,/<span>日<\/span>.*<span aria-current="date">4<\/span><span>5<\/span>/)
 widgets.renderCalendar(el,'week',now,false)
 assert.equal(el.innerHTML,monday)
})

test('hidden tabs stop the clock and catch up once on return, even after repaints',()=>{
 const source=readFileSync(require.resolve('../plugins/clock/settings.js'),'utf8')
 const document=new EventTarget(),timers=new Set()
 let ticks=0
 const sync=runInNewContext(source.slice(source.indexOf('let clockTimer'),source.indexOf("registerPlugin('clock'"))+'\nsyncClock',{
  document,setInterval(fn){timers.add(fn);return fn},clearInterval(id){timers.delete(id)},
  tick(){ticks++;return false}
 })
 const hidden=value=>{
  document.hidden=value
  document.dispatchEvent(new Event('visibilitychange'))
 }
 sync(true);sync(true)
 assert.equal(timers.size,1)
 hidden(true)
 assert.equal(timers.size,0)
 sync(true)
 assert.equal(timers.size,0)
 const before=ticks
 hidden(false);hidden(false)
 assert.equal(ticks,before+1)
 assert.equal(timers.size,1)
 hidden(true);sync(false);hidden(false)
 assert.equal(timers.size,0)
 assert.equal(ticks,before+1)
})
