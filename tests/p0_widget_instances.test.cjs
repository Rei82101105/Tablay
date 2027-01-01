const test=require('node:test')
const assert=require('node:assert/strict')
const Core=require('../src/core')
const Base=require('../kernel/base')

test('each widget keeps its own choices in a portable backup',()=>{
 const s=Core.initial()
 const row={page:s.pages[0].uid,part:0,x:55,y:30}
 s.engineOptions.push({id:'option-example',name:'示例',url:'https://example.invalid/?q=%s'})
 s.placements=[
  {...row,type:'search',uid:'one',engine:'google'},
  {...row,type:'search',uid:'two',engine:'option-example'},
  {...row,type:'clock',uid:'here'},
  {...row,type:'clock',uid:'there',timeZone:'America/New_York'},
  {...row,type:'weather',uid:'rain',weather:{name:'上海',lat:31.23,lon:121.474}},
  {...row,type:'weather',uid:'snow'}
 ]
 const stored=Core.validate(JSON.parse(Core.backupText(s)),{})
 assert.deepEqual(stored.placements,s.placements)
 assert.equal(stored.engine,s.engine)
 for(const bad of [
  {type:'clock',timeZone:'invalid/City'},{type:'clock',timeZone:123},
  {type:'search',engine:'https://example.invalid'},{type:'search',engine:'constructor'},
  {type:'weather',weather:{lat:91,lon:180,name:'test'}},
 ])assert.throws(()=>Core.validatePlacements([{...row,uid:'bad',...bad}],s.pages))
})

test('zone dates cross midnight and observe daylight saving time',()=>{
 const date=new Date('2026-03-08T06:59:59Z')
 assert.deepEqual(Base.zoneParts(date,'America/New_York'),
  {year:2026,month:3,day:8,weekday:0,hour:1,minute:59,second:59})
 assert.equal(Base.zoneParts(new Date(+date+1000),'America/New_York').hour,3)
 assert.deepEqual(Base.zoneParts(new Date('2025-12-31T16:00Z'),'Asia/Shanghai'),
  {year:2026,month:1,day:1,weekday:4,hour:0,minute:0,second:0})
 assert.equal(Base.zoneParts(date,'').hour,date.getHours())
 assert.equal(Base.timeZone('Mars/New_York'),undefined)
 const entries=Base.timeZones()
 assert.deepEqual(entries[0],['','本地时间'])
 assert.equal(new Set(entries.map(([id])=>id)).size,entries.length)
 for(const [id] of entries.slice(1))assert.equal(Base.timeZone(id),id)
})

test('coordinates are bounded, trimmed and rounded before persistence',()=>{
 const valid={name:'  上海 ',lat:31.2304,lon:121.4737}
 assert.deepEqual(Base.normalizeWeather({...valid,extra:1}),{name:'上海',lat:31.23,lon:121.474})
 for(const bad of [null,'',{}, {...valid,name:'  '},{...valid,name:'A'.repeat(49)},
  {...valid,lat:Infinity},{...valid,lon:'0'},{...valid,lat:-90.001},{...valid,lon:180.0001}])
  assert.equal(Base.normalizeWeather(bad),undefined)
 assert.deepEqual(Base.normalizeWeather({name:'极点',lat:-90,lon:180}),{name:'极点',lat:-90,lon:180})
})
