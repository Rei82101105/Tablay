// Data-only adapters for scripted scene packages. Never evaluate author code.
// Only accept literal JSON declarations and paths resolved inside this package.
const SceneBank=(()=>{
 function literal(text,name){
  const match=new RegExp('\\b(?:const|let|var)\\s+'+name+'\\s*=\\s*([\\[{])').exec(text)
  if(!match)return
  const start=match.index+match[0].length-1
  let string=false,depth=0
  for(let i=start;i<Math.min(text.length,start+524288);i++){
   const c=text[i]
   if(string&&c==='\\'){i++;continue}
   if(c==='"')string=!string
   if(string)continue
   if(c==='['||c==='{')depth++
   if((c===']'||c==='}')&&!--depth){
    if(!/^\s*(?:;|$)/.test(text.slice(i+1,i+100)))return
    try{return JSON.parse(text.slice(start,i+1))}catch{return}
   }
  }
 }
 function valid(row){
  const a=row?.source_canvas,b=row?.bbox
  return Number.isSafeInteger(row?.id)&&Array.isArray(a)&&a.length===2&&a.every(v=>v>0&&v<=16384&&Number.isFinite(v))&&
   Array.isArray(b)&&b.length===4&&b.every(Number.isFinite)&&b[0]>=0&&b[1]>=0&&b[2]<=a[0]&&b[3]<=a[1]&&
   b[2]>b[0]&&b[3]>b[1]&&typeof row.model==='string'&&/^models\/.+\.json$/i.test(row.model)
 }
 const types={wav:'audio/wav',ogg:'audio/ogg',mp3:'audio/mpeg',m4a:'audio/mp4',opus:'audio/ogg',flac:'audio/flac'}
 function sound(read,path,probe=false){
  if(typeof path!=='string')return
  const ext=/\.(ogg|opus|mp3|m4a|wav|flac)$/i.exec(path)?.[1].toLowerCase()
  if(ext)return probe?read.has(path,67108864):read(path,67108864,types[ext])
 }
 async function inspect(file,meta){
  const props=meta.general?.properties||{}
  const key=Object.keys(props).find(k=>/^(?:music|bgm|soundtrack|track|song)(?:_?(?:select|choice|file|track))?$/i.test(k)&&
   props[k]?.type==='combo'&&Array.isArray(props[k].options))
  if(!key&&!props.clickresponse&&!props.idlevoice)return
  const read=await ProjectClip.archive(file)
  if(!read)return
  const json=async(name,max=131072)=>JSON.parse((await read(name,max).text()).replace(/^\uFEFF/,''))
  const scene=await json('scene.json',4194304)
  if(!Array.isArray(scene.objects)||scene.objects.length>4096)return
  const tracks=new Map(),actions=new Map()
  let replies=[],ids=[]
  const options=props[key]?.options?.slice(0,100)||[]
  const standard=scene.objects.some(obj=>obj?.sound)
  function collect(mapping){
   if(standard)return
   for(const opt of options){
    const id=opt?.value
    if(!['string','number'].includes(typeof id)||tracks.has(id))continue
    const path=mapping?.[id]??id
    if(sound(read,path,true))tracks.set(id,path)
   }
  }
  collect()
  for(const obj of scene.objects){
   for(const field of Object.values(obj||{})){
    const script=field?.script
    if(typeof script!=='string')continue
    for(const name of ['MUSIC_FILES','BGM_FILES','TRACKS']){
     const mapping=literal(script,name)
     if(mapping)collect(mapping)
    }
    const voice=literal(script,'replySounds')
    if(Array.isArray(voice)&&voice.length<=128)replies=voice.map(path=>sound(read,path,true)?path:null)
    // Only a literal list of existing model IDs can identify dance loops.
    const list=/danceFloorEligible\s*\([^)]{0,120}\)\s*\{[^}]{0,360}?\[([\d,\s]{1,500})\]\.includes\(\w+\.id\)/.exec(script)
    if(list)ids=list[1].split(',').filter(s=>s.trim()).map(Number)
    const bank=literal(script,'BANK')
    if(!standard&&Array.isArray(bank)&&bank.length>=2&&bank.length<=256){
     for(const entry of bank)if(valid(entry)&&read.has(entry.model,131072))actions.set(entry.id,entry)
    }
   }
  }
  if(!tracks.size&&actions.size<2)return
  const value=(id,fallback)=>props[id]?.value??fallback
  const dances=[...new Set(ids)].map(id=>actions.get(id)).filter(a=>a&&a.id!==0)
  if(!dances.length)for(const a of actions.values())
   if(a.id!==0&&/dance|rhythm|groove/i.test([a.name,a.tag,a.model].join(' ')))dances.push(a)
  return {scene,read,json,actions,key,tracks,value,replies,dances}
 }
 // One local stream per active scene. The parent owns the tab lock and fade.
 function audio({read,value,key,tracks,replies}){
  const song=document.createElement('audio'),effect=document.createElement('audio')
  song.loop=true
  let ctx,meter,bins,current=value(key),volume=0,paused=false,effectGain,reply=0
  function clear(el){
   el.pause()
   if(!el.hasAttribute('src'))return
   URL.revokeObjectURL(el.src)
   el.removeAttribute('src');el.load()
  }
  function load(el,path){
   const blob=sound(read,path)
   if(blob)el.src=URL.createObjectURL(blob)
  }
  const scale=id=>volume*Math.min(1,Math.max(0,Number(value(id,100))/100||0))
  function update(){
   song.volume=scale('musicvolume')
   effect.volume=scale(effectGain)
   if(paused||!volume){song.pause();effect.pause();return}
   if(!tracks.has(current)||!song.volume){song.pause();return}
   if(!song.hasAttribute('src')){
    clear(effect)
    load(song,tracks.get(current))
   }
   if(!ctx&&window.AudioContext){
    try{
     ctx=new AudioContext()
     meter=ctx.createAnalyser()
     meter.fftSize=1024;meter.smoothingTimeConstant=.57
     bins=new Uint8Array(meter.frequencyBinCount)
     ctx.createMediaElementSource(song).connect(meter).connect(ctx.destination)
    }catch{meter=null}
   }
   if(ctx?.state==='suspended')ctx.resume().catch(()=>{})
   if(song.paused)song.play().catch(()=>{})
  }
  return {
   select(id){if(id!==current){clear(song);current=id;update()}},
   level(v){volume=v;update()},
   pause(v){paused=v;update()},
   sample(){
    if(!meter||song.paused||paused||!volume)return
    meter.getByteFrequencyData(bins)
    return bins
   },
   feedback(id,dancing=false){
    if(!volume||paused)return
    let path
    if(dancing||!song.paused){
     if(!value('snapsound'))return
     effectGain='snapvolume';path='sounds/player_snap.ogg'
    }else{
     if(!replies.length||!value('idlevoice')||!effect.paused)return
     effectGain='idlevolume'
     const pool=[6,13].includes(id)?[7,0]:id===14?[3,23,9]:[1,2,4].includes(id)?[3,4,0,10]:
      [8,9,10,11].includes(id)?[5,6,8,24]:[3,5].includes(id)?[1,2,5]:[0,1,2,9]
     path=replies.length===25?replies[pool[reply++%pool.length]]:replies[reply++%replies.length]
    }
    clear(effect);load(effect,path)
    effect.volume=scale(effectGain)
    if(effect.hasAttribute('src'))effect.play().catch(()=>{})
   },
   destroy(){clear(song);clear(effect);ctx?.close().catch(()=>{})}
  }
 }
 // A TEXS0003 page index is uint32 in some multi-page exports. The general
 // renderer also accepts float IDs, so disambiguate only for validated banks.
 async function texture(pack,model){
  const material=await pack.json((await pack.json(model)).material)
  const name=material.passes[0].textures[0]
  const bytes=new Uint8Array(await pack.read('materials/'+name+'.tex',33554432).arrayBuffer())
  const tex=WebWallGL.textureCodec.parseTex(bytes)
  if(tex.format!==4||tex.images.length>64||tex.isVideo)throw Error('Unsupported sprite format')
  const frames=tex.frames?.list||[{imageId:0,x:0,y:0,width:tex.width,height:tex.height,duration:1}]
  const offset=bytes.length-frames.length*32
  if(tex.images.length>1&&offset>=21&&new TextDecoder().decode(bytes.subarray(offset-21,offset-13))==='TEXS0003'){
   const view=new DataView(bytes.buffer)
   frames.forEach((frame,i)=>{
    const id=view.getUint32(offset+32*i,true)
    if(id<tex.images.length)frame.imageId=id
   })
  }
  let length=0
  for(const f of frames){
   const m=tex.images[f.imageId]?.[0]
   if(!m||m.width>8192||m.height>8192||m.width*m.height>20480000||m.width%4||m.height%4||
      (m.uncompressedSize??m.data.length)!==m.width*m.height||
      ![f.x,f.y,f.width,f.height].every(Number.isInteger)||f.x<0||f.y<0||f.rotated||
      f.width<=0||f.height<=0||f.x+f.width>m.width||f.y+f.height>m.height)throw Error('Invalid sprite')
   length+=f.duration>0&&f.duration<=60?f.duration:1/12
   f.end=length
  }
  return {frames,length,images:tex.images}
 }
 // Keep a single active atlas. Fast path uploads BC3 blocks directly.
 // Software fallback crops whole 4x4 blocks before expanding to RGBA.
 function decoder(){
  const out=document.createElement('canvas')
  const gl=out.getContext('webgl',{alpha:true,antialias:false,premultipliedAlpha:false})
  const ext=gl?.getExtension('WEBGL_compressed_texture_s3tc')
  const limit=ext?gl.getParameter(gl.MAX_TEXTURE_SIZE):0
  const cpu=document.createElement('canvas'),ctx=cpu.getContext('2d')
  let page,blocks,rect,texture
  if(ext){
   const p=gl.createProgram()
   function shader(type,text){
    const s=gl.createShader(type)
    gl.shaderSource(s,text);gl.compileShader(s);gl.attachShader(p,s);gl.deleteShader(s)
   }
   shader(gl.VERTEX_SHADER,'attribute vec2 a;uniform vec4 rect;varying vec2 uv;void main(){gl_Position=vec4(a,0.,1.);uv=rect.xy+(a*vec2(.5,-.5)+.5)*rect.zw;}')
   shader(gl.FRAGMENT_SHADER,'precision highp float;uniform sampler2D tex;varying vec2 uv;void main(){gl_FragColor=texture2D(tex,uv);}')
   gl.linkProgram(p)
   if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error('Sprite shader unavailable')
   gl.useProgram(p)
   rect=gl.getUniformLocation(p,'rect')
   const attr=gl.getAttribLocation(p,'a')
   gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
   gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW)
   gl.enableVertexAttribArray(attr);gl.vertexAttribPointer(attr,2,gl.FLOAT,false,0,0)
   texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture)
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
   for(const param of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,param,gl.CLAMP_TO_EDGE)
  }
  return {
   draw(sheet,{imageId,x,y,width:w,height:h}){
    const m=sheet.images[imageId][0],codec=WebWallGL.textureCodec
    const gpu=ext&&!gl.isContextLost()&&Math.max(m.width,m.height)<=limit
    if(m!==page){
     page=m
     blocks=m.raw?codec.lz4Decompress(m.raw,m.uncompressedSize):m.data
     if(gpu)gl.compressedTexImage2D(gl.TEXTURE_2D,0,ext.COMPRESSED_RGBA_S3TC_DXT5_EXT,m.width,m.height,0,blocks)
    }
    if(gpu){
     if(out.width!==w||out.height!==h){out.width=w;out.height=h;gl.viewport(0,0,w,h)}
     gl.uniform4f(rect,x/m.width,y/m.height,w/m.width,h/m.height)
     gl.drawArrays(gl.TRIANGLE_STRIP,0,4)
     return out
    }
    const left=x&3,top=y&3,sw=Math.ceil((w+left)/4)*4,sh=Math.ceil((h+top)/4)*4
    const region=new Uint8Array(sw*sh)
    for(let i=0;i<sh;i+=4){
     const start=(y-top+i)*m.width+(x-left)*4
     region.set(blocks.subarray(start,start+sw*4),i*sw)
    }
    const rgba=codec.decodePixels(4,region,sw,sh)
    if(cpu.width!==w||cpu.height!==h){cpu.width=w;cpu.height=h}
    ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer),sw,sh),-left,-top)
    return cpu
   },
   close(){page=blocks=null;gl?.getExtension('WEBGL_lose_context')?.loseContext()}
  }
 }
 async function background(pack,decode,w,h,front=false){
  const objects=pack.scene.objects
  const named=objects.some(o=>o.name==='Panels')&&objects.some(o=>o.name==='Depth')
  const theme=pack.value('background')
  if(front&&(!named||theme!=='bar'&&!pack.value('djbooth')))return
  const canvas=document.createElement('canvas')
  canvas.width=w;canvas.height=h
  const ctx=canvas.getContext('2d')
  if(!front){ctx.fillStyle='#181921';ctx.fillRect(0,0,w,h)}
  if(!front&&theme==='custom'){
   const blob=SceneImages.get(pack.value('customimage'))
   const image=blob&&await createImageBitmap(blob).catch(()=>null)
   if(image){
    const scale=Math.max(w/image.width,h/image.height)
    const width=image.width*scale,height=image.height*scale
    try{ctx.drawImage(image,(w-width)/2,(h-height)/2,width,height)}finally{image.close()}
    return canvas
   }
  }
  const names=front?(pack.value('djbooth')?['DJ Booth']:['Foreground','Bar keys','Bar glass 0','Bar glass 1','Bar glass 2','Bar shade']):
   theme==='bar'?['Bar base']:theme==='gallery'?['Gallery base','gallery_0_00']:['Panels','Depth']
  const layers=named?objects.filter(o=>names.includes(o.name)):
   objects.filter(o=>o.image&&o.visible!==false&&o.visible?.value!==false)
  const pair=(v,defaults)=>typeof v==='string'?v.split(/\s+/).map(Number):defaults
  let count=0
  for(const o of layers.slice(0,6)){
   try{
    const sheet=await texture(pack,o.image)
    const f=sheet.frames[0]
    const [x,y]=pair(o.origin,[w/2,h/2]),[sx,sy]=pair(o.scale,[1,1]),[a,b]=pair(o.size,[f.width,f.height])
    ctx.drawImage(decode.draw(sheet,f),x-a*sx/2,h-y-b*sy/2,a*sx,b*sy)
    count++
   }catch{}
  }
  if(!front&&!count&&layers.length)throw Error('No compatible background')
  return canvas
 }
 // Separate "sound has started/stopped" from beat detection. Midrange-only
 // sources can enter music mode, and brief quiet beats don't reset the pose.
 function rhythm(value){
  const state={dancing:false,mirror:false,rate:1}
  let attack=0,hold=0,average=0,elapsed=0,lastBeat=-1,period=.5,flip=0
  const mode=value('beatflip','off')
  return (dt,bins,audible)=>{
   let peak=0,bass=0
   if(bins){
    for(let i=1;i<Math.min(320,bins.length);i++){
     peak=Math.max(peak,bins[i]/255)
     if(i<=5)bass+=bins[i]/1275
    }
   }
   const sound=audible||peak>(state.dancing ? .055 : .1)
   attack=sound?attack+dt:0
   hold=sound?.72:hold-dt
   if(attack>=.12)state.dancing=true
   if(hold<=0)state.dancing=false
   if(!state.dancing){
    state.rate=1;state.mirror=false;elapsed=flip=average=0;lastBeat=-1;period=.5
    return state
   }
   elapsed+=dt
   if(bass>.065&&bass>average*1.16+.026&&elapsed-lastBeat>.23){
    if(lastBeat>0&&elapsed-lastBeat<=1)period+=.28*(elapsed-lastBeat-period)
    lastBeat=elapsed;state.rate=1.32
   }
   average+=(bass-average)*(1-Math.exp(-dt*3))
   state.rate+=(1-state.rate)*(1-Math.exp(-dt*6))
   if(mode!=='off'){
    const interval=mode==='custom'?Math.max(.25,Math.min(2,Number(value('flipinterval',500))/1000||.5)):
     period*(mode==='four'?4:mode==='two'||mode==='auto'?2:1)
    flip+=dt
    if(flip>=interval){flip%=interval;state.mirror=!state.mirror}
   }
   return state
  }
 }
 function visualize(ctx,bins,value,w,h){
  const mode=value('visualizer')
  if(!bins||!['bars','heartbeat','wave'].includes(mode))return
  const color=String(value('visualcolor','1 1 1')).split(' ').map(n=>Math.round(n*255))
  const span=w*value('visualsize',100)/100
  const n=56,step=span/n,y=h*value('visualposition',61)/100
  const gain=value('visualsensitivity',100)/100
  const height=h*.12*value('visualamplitude',100)/100
  ctx.save()
  ctx.globalAlpha=Math.min(1,value('visualopacity',65)/100)
  ctx.translate((w-span)/2,0)
  const paint=ctx.createLinearGradient(0,y-height,0,y+height)
  const accent=String(value('visualhighlight',value('visualcolor','1 1 1'))).split(' ').map(n=>Math.round(n*255))
  paint.addColorStop(0,'rgb('+accent.join(',')+')')
  paint.addColorStop(.5,'rgb('+color.join(',')+')')
  paint.addColorStop(1,'rgb('+accent.join(',')+')')
  ctx.strokeStyle=ctx.fillStyle=paint
  ctx.lineWidth=Math.max(1,h/360);ctx.beginPath()
  for(let i=0;i<n;i++){
   const amp=bins[1+Math.floor(160*Math.pow(Math.abs(i*2/n-1),2))]/255
   const dy=Math.min(1,amp*amp*gain)*height
   if(mode==='bars')ctx.fillRect(i*step,y-dy,step*.75,dy*2)
   else ctx.lineTo(i*step,y+dy*(mode==='heartbeat'?(i%2?1:-1):Math.sin(i*.39)))
  }
  ctx.stroke();ctx.restore()
 }
 async function mount(root,pack,dpr,music){
  const {actions,value}=pack
  const {width:w,height:h}=pack.scene.general.orthogonalprojection
  if(![w,h].every(v=>Number.isInteger(v)&&v>=1&&v<=8192)||w*h>16777216)throw Error('Invalid projection')
  const idle=actions.get(0)||actions.values().next().value
  const loops=pack.dances.filter(row=>row!==idle)
  const candidates=[...actions.values()].filter(a=>a!==idle&&!loops.includes(a)&&a.duration>=1&&a.duration<=4)
  if(!candidates.length&&!loops.length)throw Error('No actions')
  const specific=pack.scene.objects.some(o=>o.name==='Director')&&actions.has(16)&&actions.has(14)
  const taps=specific?candidates.filter(a=>a.id<=14||a.id===16):candidates
  const dances=value('extramoves',true)?loops:loops.slice(0,2)
  const vary=value('dancefrequency')==='more'?5:10
  const step=rhythm(value)
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:false})
  const decode=decoder()
  let backdrop,base,overlay
  try{
   base=await texture(pack,idle.model)
   backdrop=await background(pack,decode,w,h)
   overlay=await background(pack,decode,w,h,true)
  }catch(err){decode.close();throw err}
  let action=idle,sheet=base,elapsed=0,previous,fit='cover',fps=60,scaleX,scaleY,dx,dy
  const frame=document.createElement('canvas'),image=frame.getContext('2d')
  let paused=false,dead=false,timer,last=0,request=0,loading=false,next=0,tapTime=0
  let dancing=false,mirror=false,danceIndex=0,variation=0,hand,handTime=0,handId=0
  let signal=false,spectrum,react=true,visual=false
  // Cache a bounded number of compressed pages. Decode only the current frame.
  const cache=new Map()
  function load(row){
   if(row===idle)return base
   if(!cache.has(row)){
    if(cache.size>=3)cache.delete(cache.keys().next().value)
    const promise=texture(pack,row.model)
    cache.set(row,promise)
    promise.catch(()=>{if(cache.get(row)===promise)cache.delete(row)})
   }
   return cache.get(row)
  }
  function dance(){
   variation=0
   change(dances[danceIndex++%dances.length])
  }
  async function change(row){
   const id=++request
   loading=true
   try{
    const incoming=await load(row)
    if(dead||request!==id)return
    sheet=incoming;action=row;previous=null;elapsed=0
    draw()
   }catch{
    if(request===id){sheet=base;action=idle;elapsed=0;previous=null}
   }finally{if(request===id)loading=false}
  }
  function draw(bins){
   const f=sheet.frames.find(f=>f.end>elapsed)||sheet.frames[0]
   const show=!!bins&&value('visualizer','off')!=='off'
   if(previous===f&&!hand&&!show&&!visual&&draw.mirror===mirror)return
   visual=show;draw.mirror=mirror
   // Decode before clearing so a missing page never exposes a blank frame.
   if(previous!==f){
    const sprite=decode.draw(sheet,f)
    if(frame.width!==f.width||frame.height!==f.height){frame.width=f.width;frame.height=f.height}
    image.globalCompositeOperation='copy';image.drawImage(sprite,0,0)
   }
   const [a,b,c,d]=action.bbox,[sw,sh]=action.source_canvas
   ctx.setTransform(1,0,0,1,0,0)
   ctx.fillStyle='#0a0c10';ctx.fillRect(0,0,canvas.width,canvas.height)
   ctx.setTransform(scaleX,0,0,scaleY,dx,dy)
   ctx.drawImage(backdrop,0,0)
   visualize(ctx,bins,value,w,h)
   const k=h/sh*(specific?1110/1080:1)
   if(mirror){ctx.save();ctx.translate(w,0);ctx.scale(-1,1)}
   ctx.drawImage(frame,(w-sw*k)/2+a*k,b*k+(specific?h*27/1080:0),(c-a)*k,(d-b)*k)
   if(mirror)ctx.restore()
   if(overlay)ctx.drawImage(overlay,0,0)
   if(hand){
    const index=Math.floor(handTime*12)
    if(index>=hand.length)hand=null
    else{
     const {frame,x,y,width,height}=hand[index]
     ctx.drawImage(frame,x,y,width,height)
    }
   }
   previous=f
  }
  const hands=new Map()
  async function gesture(name){
   const layer=pack.scene.objects.find(o=>o.name===name)
   if(!layer)return
   if(!hands.has(name)){
    hands.set(name,texture(pack,layer.image).then(sheet=>{
     if(dead||sheet.frames.length>12||sheet.frames.some(f=>f.width*f.height>1048576))return
     const [x,y]=layer.origin.split(' ').map(Number),[sx,sy]=layer.scale.split(' ').map(Number)
     return sheet.frames.map(f=>{
      const frame=document.createElement('canvas')
      frame.width=f.width;frame.height=f.height
      frame.getContext('2d').drawImage(decode.draw(sheet,f),0,0)
      const width=f.width*sx,height=f.height*sy
      return {frame,x:x-width/2,y:h-y-height/2,width,height}
     })
    }).catch(()=>null))
   }
   const token=++handId,result=await hands.get(name)
   if(!dead&&token===handId){hand=result;handTime=0}
  }
  function resize(){
   const width=Math.max(1,Math.round(root.clientWidth*dpr)),height=Math.max(1,Math.round(root.clientHeight*dpr))
   const limit=Math.min(1,8192/width,8192/height,Math.sqrt(33554432/(width*height)))
   canvas.width=Math.max(1,Math.floor(width*limit));canvas.height=Math.max(1,Math.floor(height*limit))
   scaleX=canvas.width/w;scaleY=canvas.height/h
   if(fit!=='stretch')scaleX=scaleY=(fit==='contain'?Math.min:Math.max)(scaleX,scaleY)
   dx=(canvas.width-w*scaleX)/2;dy=(canvas.height-h*scaleY)/2
   previous=null;draw()
  }
  function tick(now){
   if(dead||paused)return
   timer=requestAnimationFrame(tick)
   if(now-last<1000/fps-1)return
   const dt=last?Math.min(.15,(now-last)/1000):0
   last=now
   handTime+=dt
   const bins=react?(spectrum||music.sample()):null
   const state=step(dt,bins,react&&signal)
   mirror=state.mirror
   tapTime-=dt
   if(dancing!==state.dancing){
    dancing=state.dancing
    if(dances.length){
     tapTime=0
     if(dancing)dance()
     else{handId++;hand=null;change(idle)}
    }
   }
   if(dancing)variation+=dt
   elapsed+=dt*state.rate
   if(elapsed>=sheet.length){
    elapsed%=sheet.length
    if(!loading&&tapTime<=0){
     if(dancing&&dances.length){
      if(action===idle||variation>=vary&&dances.length>1)dance()
     }else if(action!==idle)change(idle)
    }
   }
   draw(bins)
  }
  canvas.style.cssText='width:100%;height:100%'
  try{resize()}catch(err){decode.close();throw err}
  root.replaceChildren(canvas);timer=requestAnimationFrame(tick)
  return {
   canvas,captureAsync:async()=>canvas.toDataURL('image/webp',.98),
   setFit(v){fit=v;resize()},setRenderDpr(v){dpr=v;resize()},setFps(v){fps=v},
   pushPointer(){},pointerLeave(){},
   audio(audible,bins){signal=audible;spectrum=bins},
   respond(enabled){react=enabled},
   click(x,y){
    if(paused||!value('clickresponse',true))return
    const u=(x*canvas.width-dx)/(w*scaleX),v=(y*canvas.height-dy)/(h*scaleY)
    if(u<0||v<0||u>1||v>1)return
    const middle=u>=.25&&u<=.75
    if(dancing&&dances.length){
     if(specific)gesture(!middle&&u<.25&&value('background')==='bar'?'Player wag':'Player snap')
     music.feedback(action.id,true)
     return
    }
    if(!taps.length)return
    const row=taps[next++%taps.length]
    music.feedback(row.id)
    tapTime=middle?row.duration*1.9:row.duration
    change(row)
   },
   pause(){paused=true;cancelAnimationFrame(timer)},
   resume(){if(paused){paused=false;last=0;timer=requestAnimationFrame(tick)}},
   destroy(){dead=true;cache.clear();hands.clear();cancelAnimationFrame(timer);decode.close();canvas.remove()}
  }
 }
 return {inspect,audio,mount,rhythm}
})()
