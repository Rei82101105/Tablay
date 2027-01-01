const {test}=require('node:test')
const assert=require('node:assert/strict')
const {runInNewContext}=require('node:vm')
const {readFileSync}=require('node:fs')
const path=require('node:path')
function setup(layers,props={}){
 const code=['clock','motion'].map(id=>readFileSync(path.join(__dirname,'../plugins/wallengine/'+id+'.js'),'utf8'))
 const [clock,motion]=runInNewContext(code.join('\n')+'\n;[SceneClock,SceneMotion]',{})
 clock.use(props)
 motion.attach(layers,{orthogonalprojection:{width:1920,height:1080}})
 return motion
}
test('spectrum smoothing affects particle rate and scales with explicit author limits',()=>{
 const dynamic={value:2,script:'let frequencyResolution=16;let sourceFrequency=1;let smoothingRate=20;let minimumValue=.25;let maximumValue=1.5;const audioBuffer=engine.registerAudioBuffers(frequencyResolution);let n=audioBuffer.average[sourceFrequency];return initialValue*(smoothValue*valueDelta+minimumValue)'}
 const layer={id:8,srcObject:{instanceoverride:{rate:dynamic},scale:{script:'const audioBuffer=engine.registerAudioBuffers(engine.AUDIO_RESOLUTION_16);const source=audioBuffer.average[scriptProperties.frequency];return initialValue*(smoothValue*valueDelta+scriptProperties.minvalue);',scriptproperties:{frequency:1,maxvalue:1.1,minvalue:.9,smoothing:20}}},localScale:[2,3,1]}
 const motion=setup([layer])
 const output={},renderers=new Map([[8,[{setOverrideValue:(k,v)=>output[k]=v}]]])
 const dirty=new Set()
 motion.frame(renderers,.1,null,dirty)
 assert.equal(output.rate,.5)
 assert.deepEqual([...layer.localScale],[1.8,2.7,1])
 const bands=new Float32Array(16);bands[1]=1
 motion.frame(renderers,.05,{left16:bands,right16:bands},dirty)
 assert.equal(output.rate,3)
 assert.ok(Math.abs(layer.localScale[0]-2.2)<1e-6)
 assert.deepEqual([...dirty],[8])
 motion.frame(renderers,.1,null,dirty)
 assert.equal(output.rate,.5)
})
test('axis controls use original origin once and mark only the bound transform',()=>{
 const layer={id:9,localOrigin:[300,350,1],srcObject:{origin:{script:'value.x = scriptProperties.weizhix + weizhix; value.y=scriptProperties.weizhiy+weizhiy;',scriptproperties:{weizhix:{user:'x',value:0},weizhiy:20}}}}
 const motion=setup([layer],{x:{value:70}})
 const dirty=new Set()
 motion.frame(new Map(),.03,null,dirty)
 assert.deepEqual([...layer.localOrigin],[370,370,1])
 assert.deepEqual([...dirty],[9])
 dirty.clear()
 motion.frame(new Map(),.03,null,dirty)
 assert.deepEqual([...layer.localOrigin],[370,370,1])
 assert.equal(dirty.size,0)
})
test('only visible draggable layers accept a hit, preserve offset and stay on the canvas',()=>{
 const layer={id:6,localOrigin:[960,540,0],size:[200,120],localScale:[1,1,1],visible:true,
  srcObject:{origin:{script:'let isDragging=false;let dragOffset;function cursorDown(event){} function cursorMove(event){} function cursorUp(event){}'}}}
 const motion=setup([layer])
 assert.equal(motion.drag('down',.01,.01),false)
 layer.visible=false
 assert.equal(motion.drag('down',.5,.5),false)
 layer.visible=true
 assert.equal(motion.drag('down',.5,.5),true)
 motion.viewport('move',1,0,{width:1920,height:1080},'cover')
 assert.deepEqual([...layer.localOrigin],[1820,1020,0])
 motion.drag('up',1,0)
 motion.frame(new Map(),.02,null,new Set())
 assert.deepEqual([...layer.localOrigin],[1820,1020,0])
 assert.equal(motion.drag('move',.25,.5),false)
})
test('simple cursor bindings follow a blank screen move with the same cover fit as the wallpaper',()=>{
 const layer={id:42,visible:true,srcObject:{origin:{script:'export function update(value) { value.x = input.cursorWorldPosition.x; value.y = input.cursorWorldPosition.y; return value; }'}},localOrigin:[960,540,7]}
 const motion=setup([layer])
 motion.viewport('move',0,0,{width:540,height:540},'cover')
 assert.deepEqual(layer.localOrigin,[420,1080,7])
 const dirty=new Set()
 motion.frame(new Map(),1/60,null,dirty)
 assert.ok(dirty.has(42))
 motion.viewport('move',.75,.25,{width:540,height:540},'fill')
 assert.deepEqual(layer.localOrigin,[1440,810,7])
 motion.stop()
 motion.viewport('move',.25,.25,{width:540,height:540},'fill')
 assert.deepEqual(layer.localOrigin,[1440,810,7])
})
test('authored HSV cycle on particles uses elapsed animation time, bound speed and local brightness',()=>{
 const field={script:'value=WEColor.hsv2rgb({x:engine.runtime * scriptProperties.speed, y:scriptProperties.saturation,z:scriptProperties.brightness});return value;',scriptproperties:{speed:{user:'speed',value:.25},saturation:1,brightness:.5}}
 const layer={id:8,srcObject:{instanceoverride:{colorn:field}}}
 const motion=setup([layer],{speed:{value:1}})
 const colors=[],out=new Map([[8,[{setColorOverride:rgb=>colors.push([...rgb])}]]])
 motion.frame(out,0,null,new Set())
 assert.deepEqual(colors[0],[.5,0,0])
 for(let i=0;i<4;i++)motion.frame(out,1/12,null,new Set())
 assert.deepEqual(colors.at(-1),[0,.5,0])
 const unsupported=setup([{id:8,srcObject:{instanceoverride:{colorn:{...field,script:'return new Vec3(1,0,1)'}}}}])
 unsupported.frame(out,.1,null,new Set())
 assert.equal(colors.length,5)
})
