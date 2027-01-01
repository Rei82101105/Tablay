// Recognize common author presets as numeric bindings, never as runnable code.
// The renderer supplies its existing smoothed stereo spectrum and transform set.
const SceneMotion=(()=>{
 const dynamic=[],draggable=[],moved=new Set(),followers=[]
 let dragTarget,width,height
 const code=v=>typeof v?.script==='string'&&v.script.length<65536?v.script:''
 function numeric(field,key,fallback){
  const value=SceneClock.setting(field,key)
  return (typeof value==='string'||typeof value==='number')&&Number.isFinite(+value)?+value:fallback
 }
 function response(field){
  const s=code(field)
  if(!s.includes('registerAudioBuffers(')||!s.includes('.average[')||!s.includes('smoothValue'))return
  const literal=(label,def)=>{
   const n=s.match(new RegExp('\\b'+label+'\\s*=\\s*(-?[\\d.]+)\\s*;'))?.[1]
   return Number.isFinite(+n)?+n:def
  }
  const count=Number(s.match(/AUDIO_RESOLUTION_(16|32|64)/)?.[1])||literal('frequencyResolution',16)
  const bin=numeric(field,'frequency',literal('sourceFrequency',0))
  const lo=numeric(field,'minvalue',literal('minimumValue',0))
  const hi=numeric(field,'maxvalue',literal('maximumValue',1))
  const attack=numeric(field,'smoothing',literal('smoothingRate',15))
  if(![16,32,64].includes(count)||!Number.isInteger(bin)||bin<0||bin>=count||
     Math.max(Math.abs(lo),Math.abs(hi))>100||attack<0||attack>1000)return
  const left='left'+count,right='right'+count
  let smoothed=0
  return (dt,snapshot)=>{
   const a=snapshot?.[left]?.[bin]||0,b=snapshot?.[right]?.[bin]||0
   smoothed+=(Math.min(1,Math.max(0,(a+b)/2))-smoothed)*Math.min(1,dt*attack)
   return lo+(hi-lo)*smoothed
  }
 }
 // Built-in HSV particle preset. Advance on rendered frames only, just
 // like other motion, so pausing never jumps across a wall-clock interval.
 function cycle(layer,field){
  const s=code(field).replace(/\s/g,'')
  if(!s.includes('WEColor.hsv2rgb({x:engine.runtime*scriptProperties.speed,y:scriptProperties.saturation,z:scriptProperties.brightness})'))return
  const speed=numeric(field,'speed',.25),sat=numeric(field,'saturation',1),value=numeric(field,'brightness',1)
  if(Math.abs(speed)>1||sat<0||sat>1||value<0||value>1)return
  let hue=0
  const channel=n=>{
   const k=(n+hue*6)%6
   return value*(1-sat*Math.max(0,Math.min(1,k,4-k)))
  }
  dynamic.push((systems,dt)=>{
   hue=(hue+dt*speed)%1
   if(hue<0)hue++
   const group=systems.get(layer.id)
   if(!group)return
   const rgb=[channel(5),channel(3),channel(1)]
   for(const renderer of group)renderer.setColorOverride?.(rgb)
  })
 }
 function attach(layers,general){
  stop()
  width=Number(general?.orthogonalprojection?.width)
  height=Number(general?.orthogonalprojection?.height)
  for(const layer of layers){
   const raw=layer.srcObject
   if(!raw)continue
   const input=raw.origin,source=code(input)
   const xyz=layer.localOrigin
   if(source&&Array.isArray(xyz)){
    for(const [index,axis] of ['x','y','z'].entries()){
     const name='weizhi'+axis
     if(!source.includes('scriptProperties.'+name)||!Number.isFinite(xyz[index]))continue
     const offset=numeric(input,name,0)
     if(!offset||Math.abs(offset)>65536)continue
     xyz[index]+=offset
     moved.add(layer.id)
    }
    if(!layer.parentId&&/value\.x\s*=\s*input\.cursorWorldPosition\.x\s*;\s*value\.y\s*=\s*input\.cursorWorldPosition\.y\s*;/.test(source))followers.push(layer)
    if(width>0&&height>0&&!layer.parentId&&source.includes('cursorDown(')&&source.includes('cursorUp(')&&
       source.includes('dragOffset')&&source.includes('cursorMove('))draggable.push(layer)
   }
   cycle(layer,raw.instanceoverride?.colorn)
   const scale=response(raw.scale)
   if(scale&&Array.isArray(layer.localScale)){
    const [x,y]=layer.localScale
    dynamic.push((systems,dt,snapshot,dirty)=>{
     const k=scale(dt,snapshot)
     if(layer.localScale[0]===x*k&&layer.localScale[1]===y*k)return
     layer.localScale[0]=x*k;layer.localScale[1]=y*k
     dirty.add(layer.id)
    })
   }
   for(const key of ['rate','speed','count','size','alpha','brightness','lifetime']){
    const field=raw.instanceoverride?.[key],read=response(field)
    const initial=field?.value
    if(!read||!Number.isFinite(initial))continue
    dynamic.push((systems,dt,snapshot)=>{
     const value=initial*read(dt,snapshot)
     for(const renderer of systems.get(layer.id)||[])renderer.setOverrideValue(key,value)
    })
   }
  }
 }
 function frame(systems,dt,snapshot,dirty){
  if(moved.size){
   for(const id of moved)dirty.add(id)
   moved.clear()
  }
  for(const change of dynamic)change(systems,Math.max(0,Math.min(dt,.1)),snapshot,dirty)
 }
 function drag(event,u,v){
  const x=u*width,y=(1-v)*height
  if(event==='cancel'||!Number.isFinite(x)||!Number.isFinite(y)){dragTarget=null;return false}
  if(event==='down'){
   dragTarget=null
   for(const layer of draggable){
    if(!layer.visible||!layer.size||!layer.localScale)continue
    const w=Math.abs(layer.size[0]*layer.localScale[0])/2,h=Math.abs(layer.size[1]*layer.localScale[1])/2
    const dx=x-layer.localOrigin[0],dy=y-layer.localOrigin[1]
    if(w<=width/2&&h<=height/2&&Math.abs(dx)<=w&&Math.abs(dy)<=h)dragTarget={layer,dx,dy,w,h}
   }
  }else if(dragTarget){
   const {layer,dx,dy,w,h}=dragTarget
   layer.localOrigin[0]=Math.min(width-w,Math.max(w,x-dx))
   layer.localOrigin[1]=Math.min(height-h,Math.max(h,y-dy))
   moved.add(layer.id)
   if(event==='up')dragTarget=null
   return true
  }
  return !!dragTarget
 }
 function viewport(event,u,v,rect,fit){
  if(fit!=='fill'&&width>0&&height>0){
   const zoom=(fit==='contain'?Math.min:Math.max)(rect.width/width,rect.height/height)
   u=.5+(u-.5)*rect.width/(width*zoom)
   v=.5+(v-.5)*rect.height/(height*zoom)
  }
  if(event==='move'&&!dragTarget){
   if(width>0&&height>0&&u>=0&&u<=1&&v>=0&&v<=1)for(const layer of followers){
    layer.localOrigin[0]=u*width
    layer.localOrigin[1]=(1-v)*height
    moved.add(layer.id)
   }
   return
  }
  return drag(event,u,v)
 }
 function stop(){
  dynamic.length=0;draggable.length=0;moved.clear();followers.length=0;dragTarget=null
 }
 return {attach,frame,drag,viewport,stop,canDrag:()=>draggable.length>0}
})()
