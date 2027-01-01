const {test}=require('node:test')
const assert=require('node:assert/strict')
const {runInNewContext}=require('node:vm')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const prefs=runInNewContext(readFileSync(join(__dirname,'../plugins/wallengine/preferences.js'),'utf8')+'\nProjectPrefs')
const meta=properties=>({general:{properties}})
const clone=v=>JSON.parse(JSON.stringify(v))
test('author conditions follow drafts, preserve precedence, never interpret code',()=>{
 const p={time:{value:'1'},auto:{value:false},color:{value:'red'},bg:{value:'off'}}
 const show=(filter,draft={})=>prefs.visible(filter,p,draft)
 assert.equal(show('time.value == 1 && auto.value'),false)
 assert.equal(show('time.value == 1 && auto.value==true',{auto:true}),true)
 assert.equal(show('time.value == 1 && auto.value==true',{time:2,auto:true}),false)
 assert.equal(show('!auto.value && (color.value == "blue" || bg.value != "off")'),false)
 assert.equal(show("auto.value || (color.value == 'red' && !bg.value)",{bg:false}),true)
 assert.equal(show('auto.value && time.value == 1 || color.value == "red"'),true)
 assert.equal(show('time.value >= 3',{time:'2'}),false)
 assert.equal(show('auto.value && unknown.value'),true)
 assert.equal(show('false || constructor.constructor("throw 1")()'),true)
 assert.equal(show('false; alert(1)'),true)
 assert.equal(show('('.repeat(50000)),true)
})
test('long property lists round trip through backup including conditional overrides',()=>{
 const defs=Object.fromEntries(Array.from({length:189},(_,i)=>['row'+i,{type:'slider',value:0,order:190-i,min:0,max:4}]))
 defs.row0.condition='row1.value==2'
 const raw=Object.fromEntries(Object.keys(defs).map(k=>[k,3]))
 assert.equal(prefs.fields(meta(defs)).length,189)
 assert.equal(prefs.fields(meta(defs))[0].id,'row188')
 const backup=prefs.portable({properties:raw})
 assert.deepEqual(clone(prefs.values(meta(defs),backup)),raw)
})
test('normalized labels, typed options, slider precision and safe empty fields',()=>{
 const defs={
  timeofday:{type:'combo',value:1,text:'<h4>Time of Day</h4>',options:[{value:'1',label:'Auto'},{value:'2',label:'Night'}]},
  amount:{type:'slider',min:'0',max:'1',value:'.3',fraction:true,precision:'3',text:'<b>测试</b>&nbsp;滑块'},
  flag:{type:'bool',value:'false'},tint:{type:'color',text:'ui_browse_properties_scheme_color'},
  bad:{type:'slider',min:3,max:1},badname:{type:'combo',options:[{label:'x'}]},
  file:{type:'file'},unsafe:{type:'textinput',hidden:true},prototype:{type:'bool'}
 }
 const fields=Object.fromEntries(prefs.fields(meta(defs)).map(f=>[f.id,f]))
 assert.deepEqual(Object.keys(fields),['timeofday','amount','flag','tint'])
 assert.equal(fields.timeofday.label,'时间段')
 assert.equal(fields.timeofday.value,'1')
 assert.equal(fields.timeofday.options[1].label,'夜晚')
 assert.equal(fields.amount.step,.001)
 assert.equal(fields.amount.label,'测试 滑块')
 assert.equal(fields.flag.value,false)
 assert.equal(fields.tint.label,'主题颜色')
 assert.deepEqual(clone(prefs.values(meta(defs),{properties:{timeofday:2,amount:1.2,flag:'false',tint:'0  0.5 2',unsafe:'x'}})),
  {timeofday:'2',amount:1,flag:false,tint:'0 0.5 1'})
})
test('scene texture inputs persist only local raster blobs, never property paths or backup content',async()=>{
 const data=new Map(),key='a'.repeat(32)
 const prefs=runInNewContext(readFileSync(join(__dirname,'../plugins/wallengine/preferences.js'),'utf8')+'\nProjectPrefs',{
  Blob,privateHost:false,paperStorage:async(op,k,v)=>op==='put'?data.set(k,v):op==='delete'?data.delete(k):data.get(k)
 })
 const schema=meta({wall:{type:'scenetexture',value:'https://example.org/photo.png'},obj:{type:'file'},other:{type:'textinput'}})
 const photo=new Blob(['pixels'],{type:'image/png'})
 assert.equal(prefs.fields(schema)[0].value,'')
 assert.deepEqual(clone(prefs.values(schema,{properties:{wall:'file:///test.png',obj:'test'}})),{})
 assert.deepEqual(clone(prefs.portable({properties:{wall:photo}})).properties,{})
 assert.deepEqual(clone(await prefs.images(key,schema)),{})
 await prefs.saveImages(key,schema,{wall:photo,extra:photo,obj:photo,other:photo})
 assert.equal(data.size,1)
 const result=await prefs.images(key,schema)
 assert.deepEqual(Object.keys(result),['wall'])
 assert.equal(await result.wall.text(),'pixels')
 assert.deepEqual(clone(await prefs.images('b'.repeat(32),schema)),{})
 await assert.rejects(prefs.saveImages(key,schema,{wall:new Blob(['<svg/>'],{type:'image/svg+xml'})}))
 await assert.rejects(prefs.saveImages('untrusted',schema,{wall:photo}))
 await prefs.saveImages(key,schema,{})
 assert.equal(data.size,0)
})
test('only an explicitly selected image can override a resolved material or instance texture',()=>{
 const images=runInNewContext(readFileSync(join(__dirname,'../plugins/wallengine/images.js'),'utf8')+'\nSceneImages',{Blob})
 const fields=Object.fromEntries(['portrait','poster','trail','absent','unbound'].map(name=>[name,{type:'scenetexture',value:'wall/test.jpg'}]))
 const properties={portrait:'https://example.com/unknown.png',absent:'file:///test.png'}
 const blob=new Blob(['pixels'],{type:'image/png'})
 images.init(fields,properties,{poster:blob,portrait:blob,absent:'url'})
 const a={solid:true,textureName:'default'},b={srcObject:{instance:{usertextures:['portrait']}},solid:true}
 const c={solid:true,textureName:'unchanged'}
 images.slots(a,[{name:'poster'},'$reserved'])
 const slots=images.slots(b,['fallback'])
 assert.equal(slots[0],'portrait')
 images.slots(c,['absent'])
 images.apply(new Map([['poster',{}],['portrait',{}],['absent',{}]]),new Set(['trail']))
 assert.equal(a.textureName,'poster')
 assert.equal(b.textureName,'portrait')
 assert.equal(b.solid,false)
 assert.equal(c.textureName,'unchanged')
 assert.equal(fields.absent.value,'')
 assert.equal(properties.absent,undefined)
 assert.equal(images.get(properties.poster),blob)
 assert.deepEqual(Array.from(images.keys()).sort(),['absent','portrait','poster','trail'])
 images.clear()
 assert.equal(images.keys().length,0)
 assert.equal(images.get(properties.poster),undefined)
})
