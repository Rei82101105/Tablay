const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const file=require('node:path').join(__dirname,'../plugins/wallengine/clock.js')
function clock(){
 return vm.runInNewContext(fs.readFileSync(file,'utf8')+'\nSceneClock',{setInterval:()=>1,clearInterval(){}})
}
// Representative declarative inputs. No project code should ever execute.
function windowValue(start,end,outside=false,blend=.5){
 const enter='WEMath.smoothStep((START_HOUR - BLEND_DURATION)/24,START_HOUR/24,engine.timeOfDay)'
 const exit='WEMath.smoothStep(END_HOUR/24,(END_HOUR-BLEND_DURATION)/24,engine.timeOfDay)'
 const dark='Math.max(WEMath.smoothStep(START_HOUR/24,(START_HOUR-BLEND_DURATION)/24,engine.timeOfDay),WEMath.smoothStep((END_HOUR-BLEND_DURATION)/24,END_HOUR/24,engine.timeOfDay))'
 return {value:1,script:'const START_HOUR = '+start+'; const END_HOUR = '+end+'; const BLEND_DURATION = '+blend+'; export function update(value){return '+(outside?dark:enter+' * '+exit)+';}'}
}
test('local solar windows blend continuously at both boundaries and wrap at midnight',()=>{
 const c=clock()
 const day=c.rule(windowValue(7,19)),night=c.rule(windowValue(7,19,true))
 for(const [time,amount] of [[0,0],[6.5,0],[6.75,.5],[7,1],[18,1],[18.75,.5],[19,0],[23,0]]){
  assert.equal(day(time),amount)
  assert.equal(night(time),1-amount)
 }
 const late=c.rule(windowValue(22,5))
 assert.deepEqual([2,7,21,23].map(late),[1,0,0,1])
 assert.equal(c.rule(windowValue(-1,10)),null)
 assert.equal(c.rule({value:1,script:'throw Error("unsupported")'}),null)
 assert.equal(c.rule({script:'const START_HOUR=5;const END_HOUR=11;return engine.timeOfDay'}),null)
})
test('manual day and night override the schedule even with string combo values',()=>{
 const c=clock()
 const day={script:'const dayTime=7; const nightTime=18; const blendTime=0.004; export function update(value){ if(engine.userProperties.timeofday != 0){return engine.userProperties.timeofday - 1;} return Math.max(WEMath.smoothStep(dayTime/24,(dayTime-blendTime)/24,engine.timeOfDay),WEMath.smoothStep((nightTime-blendTime)/24,nightTime/24,engine.timeOfDay));}'}
 const opacity={script:day.script.replace(/if\(engine.*$/,'return WEMath.mix(0.4,0.2,WEMath.smoothStep((dayTime-blendTime)/24,dayTime/24,engine.timeOfDay)*WEMath.smoothStep(nightTime/24,(nightTime-blendTime)/24,engine.timeOfDay));}')}
 for(const [mode,a,b] of [['0',0,1],['1',0,0],['2',1,1]]){
  c.use({timeofday:{value:mode}})
  assert.deepEqual([12,22].map(c.rule(day)),[a,b])
 }
 assert.deepEqual([12,22].map(c.rule(opacity)),[.2,.4])
})
test('author schedule values and layers update in place and release cleanly',()=>{
 const c=clock()
 c.use({sunrise:{value:9}})
 const layer={visibleSelf:true,srcObject:{visible:windowValue(5,21),alpha:windowValue(7,18)},effects:[{passes:[{constantshadervalues:{
  multiply:{...windowValue('scriptProperties.start','scriptProperties.end',true),scriptproperties:{start:{user:'sunrise',value:6},end:{value:18}}},
  multiply2:windowValue(1,7),other:{value:.8,script:'return Math.random()'}
 }}]}]}
 const pass=layer.effects[0].passes[0].constantshadervalues
 let changes=0
 c.attach([layer],()=>changes++)
 const at=(h,m=0)=>c.update(new Date(2026,3,1,h,m))
 at(8);assert.equal(pass.multiply.value,1);assert.equal(layer.alpha,1)
 at(12);assert.equal(pass.multiply.value,0);assert.equal(pass.multiply2.value,0)
 at(23);assert.equal(pass.multiply.value,1);assert.equal(layer.visibleSelf,false)
 at(6);assert.equal(pass.multiply2.value,1);assert.equal(layer.visibleSelf,true)
 assert.ok(changes>=2)
 assert.equal(pass.other.value,.8)
 c.stop()
 at(12);assert.equal(pass.multiply.value,1)
})
test('scene text uses local date, author 12 hour setting, seconds, weekday and day part',()=>{
 const c=clock()
 c.use({format:{value:true}})
 const layer=(source,scriptproperties={})=>({isText:true,srcObject:{text:{script:'let time=new Date();'+source,scriptproperties}}})
 const clockFace=layer('time.getHours();time.getMinutes();time.getSeconds();if(scriptProperties.showSeconds){}',
  {delimiter:'：',showSeconds:true,use12hFormat:{user:'format',value:false}})
 const date=layer('time.getFullYear();time.getMonth();time.getDate();',{showYear:true,delimiter:'.'})
 const weekday=layer('let day=new Array("日","一","二","三","四","五","六"); return day[time.getDay()]')
 const period=layer('let hours=time.getHours(); if(hours < 12){value="上午";}else{value="下午";}')
 const unrelated=layer('time.getTime();return "other"')
 c.attach([clockFace,date,weekday,period,unrelated])
 c.update(new Date(2026,11,28,23,5,3))
 assert.equal(clockFace.text,'11：05：03')
 assert.equal(date.text,'2026.12.28')
 assert.equal(weekday.text,'一')
 assert.equal(period.text,'下午')
 c.update(new Date(2026,11,29,0,0,1))
 assert.equal(clockFace.text,'12：00：01')
 assert.equal(weekday.text,'二')
 assert.equal(period.text,'上午')
 assert.equal(unrelated.text,undefined)
})
test('analog clock hands and particle time weights respect the user setting',()=>{
 const c=clock()
 c.use({move:{value:true}})
 const angles={script:'if(scriptProperties.use){value.z=engine.timeOfDay * -720;return value;}',scriptproperties:{use:{user:'move',value:false}}}
 const arm={srcObject:{angles},angles:[0,0,0],localAngles:[0,0,0]}
 const particle={id:9,srcObject:{instanceoverride:{alpha:windowValue(7,19)}}}
 const output={},renderers=new Map([[9,[{setOverrideValue:(k,v)=>{output[k]=v}}]]])
 c.attach([arm,particle])
 c.update(new Date(2026,1,1,9));c.particles(renderers)
 assert.equal(output.alpha,1)
 assert.ok(Math.abs(arm.localAngles[2]+Math.PI*1.5)<1e-6)
 c.update(new Date(2026,1,1,23));c.particles(renderers)
 assert.equal(output.alpha,0)
})
test('a combo-bound author play control only starts the selected sound layer',()=>{
 const c=clock()
 const channel=(i)=>({soundprops:{startsilent:false},srcObject:{volume:{
  script:'if (scriptProperties.play && !thisLayer.isPlaying()) { thisLayer.play(); } else if (!scriptProperties.play && thisLayer.isPlaying()) {thisLayer.stop()}',
  scriptproperties:{play:{user:{name:'track',condition:String(i)},value:true}}
 }}})
 for(const selection of [1,'2',3]){
  c.use({track:{value:selection}})
  const list=[channel(1),channel(2)]
  c.attach(list)
  assert.deepEqual(list.map(l=>l.soundprops.startsilent),[Number(selection)!==1,Number(selection)!==2])
 }
})
test('clock hand foreshortening follows the angle and respects the author switch',()=>{
 const c=clock()
 const angles={script:'if (scriptProperties.use) value.z=engine.timeOfDay * -720;',scriptproperties:{use:{user:'on'}}}
 const scale={script:'var mintime=(engine.timeOfDay.toFixed(5)) % 1; if (mintime >= 0.25 && mintime < 0.5) { value.y = .75 + (mintime - 0.25) * 1; } else if (mintime>0&&mintime<0.25){value.y=1-mintime*1;}'}
 for(const on of [true,false]){
  c.use({on:{value:on}})
  const arm={id:12,srcObject:{angles,scale},localAngles:[0,0,0],localScale:[.5,1,2]}
  c.attach([arm])
  c.update(new Date(2026,11,28,6))
  assert.deepEqual(arm.localScale,[.5,on ? .75 : 1,2])
  c.update(new Date(2026,11,28,12))
  assert.deepEqual(arm.localScale,[.5,1,2])
 }
})
test('automatic color channels can use endpoints different from fixed day and night',()=>{
 const c=clock()
 const field=windowValue(7,19,true)
 field.script=field.script.replace('return Math.max','if(engine.userProperties.timeofday==1)return WEColor.normalizeColor({x:50,y:51,z:52}); if(engine.userProperties.timeofday==2)return WEColor.normalizeColor({x:100,y:101,z:102}); return WEColor.normalizeColor({x:WEMath.mix(255,0,Math.max').replace(';}','),y:153,z:WEMath.mix(0,255,Math.max(0,1))});}')
 c.use({timeofday:{value:'0'}})
 const v=c.rule(field)
 assert.deepEqual([...v(9)],[1,.6,0])
 assert.deepEqual([...v(22)],[0,.6,1])
 c.use({timeofday:{value:'2'}})
 assert.deepEqual([...c.rule(field)(9)],[100/255,101/255,102/255])
})
test('visibility switches only hide the date/time field they clear, even if the seconds flag has dual meanings',()=>{
 const c=clock()
 c.use({hide:{value:true}})
 const layer=(field,source,scriptproperties={})=>({isText:true,srcObject:{text:{value:field,script:'let date=new Date();'+source,scriptproperties}}})
 const off={user:'hide',value:false}
 const list=[
  layer('(42)',"let seconds=date.getSeconds();if (scriptProperties.showSeconds) {seconds = '\\0';} return '('+seconds+')'",{showSeconds:off}),
  layer('clock',"date.getHours();date.getMinutes();date.getSeconds();if (scriptProperties.showSeconds) {value+=seconds;}",{showSeconds:off}),
  layer('week',"let day=new Array('日','一','二','三','四','五','六'); let week=day[date.getDay()]; if(scriptProperties.showWeek){week='\\0';}",{showWeek:off}),
  layer('date',"date.getFullYear();date.getMonth();date.getDate();if(scriptProperties.showDate){value='\\0';}",{showDate:off}),
  layer('period','let hours=date.getHours();if(hours<6){value="Early"+"\\nMorning";}else{value="Day";}'),
  layer('label','let hours=date.getHours();if(hours<12){value="早";}else{value="晚";}if(scriptProperties.showState){value="\\0";}',{showState:off})
 ]
 c.attach(list)
 c.update(new Date(2026,11,28,4,5,3))
 assert.deepEqual(list.map(l=>l.text),['','04:05:03','','','Early\nMorning',''])
 c.use({hide:{value:false}});c.attach(list)
 c.update(new Date(2026,11,28,15,5,3))
 assert.deepEqual(list.map(l=>l.text),['(03)','15:05','一','2026-12-28','Day','晚'])
})
test('simple author day, night and wraparound time gates accept data, not arbitrary expressions',()=>{
 const c=clock()
 const field=(s,scriptproperties)=>({script:"'use strict'; export function update(value){"+s+"}",scriptproperties})
 c.use({dawn:{value:9},dusk:{value:20}})
 const day=c.rule(field('const h=engine.timeOfDay * 24; return h >= scriptProperties.start && h < engine.userProperties.dusk;',
   {start:{user:'dawn',value:6}}))
 const night=c.rule(field('return engine.timeOfDay < 7/24 || engine.timeOfDay >= 18/24 ? 1 : 0;'))
 const step=c.rule(field('let hour = new Date().getHours(); return hour >= 13 ? .2 : .75;'))
 assert.deepEqual([8,9,19.9,20].map(day),[false,true,true,false])
 assert.deepEqual([23,0,6.99,7,18].map(night),[1,1,1,0,1])
 assert.deepEqual([12.99,13].map(step),[.75,.2])
 for(const s of ['return engine.timeOfDay > call();','alert(1);return engine.timeOfDay < .8;',
     'return engine.timeOfDay > 0 || true;','return engine.timeOfDay < 25/24;',
     'return engine.timeOfDay > scriptProperties.missing;','return engine.timeOfDay > .5 ? -100 : 0;']){
   assert.equal(c.rule(field(s)),null)
 }
})
test('localized author arrays switch between weekday and calendar text without evaluating code',()=>{
 const c=clock()
 const src="if (scriptProperties.dayFormat == 1){day=['Su','Mo','Tu','We','Th','Fr','Sa']} if (scriptProperties.dayFormat == 2){day=['日','一','二','三','四','五','六']} if(scriptProperties.monthFormat == 1){months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']} let date=new Date(); if(scriptProperties.showDay==true){return day[date.getDay()]} if(scriptProperties.showDay==false){return date.getDate()+delimiterValue+months[date.getMonth()]+delimiterValue+date.getFullYear()}"
 const layer={isText:true,srcObject:{text:{script:src,scriptproperties:{showDay:{user:'isDay',value:true},dayFormat:{user:'style',value:'1'},monthFormat:1,useDelimiter:true,addDelimiter:'/'}}}}
 for(const [isDay,style,expected] of [[true,1,'Mo'],[true,2,'一'],[false,2,'28/Dec/2026']]){
  c.use({isDay:{value:isDay},style:{value:style}});c.attach([layer])
  c.update(new Date(2026,11,28,7))
  assert.equal(layer.text,expected)
 }
})
