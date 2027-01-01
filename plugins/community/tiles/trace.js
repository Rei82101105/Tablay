// Adapted from the supplied Tile Kit. Keep images in memory only while
// editing. Save path geometry, never an input file, object URL or SVG markup.
const TileTrace=(()=>{
 const tracer=new ImageTracer()
 const hex=rgb=>'#'+rgb.map(c=>Math.round(c).toString(16).padStart(2,'0')).join('').toUpperCase()
 const lum=([r,g,b])=>.213*r+.715*g+.072*b
 const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])
 const clamp=n=>Math.min(1,Math.max(0,n))
 function canvas(n){
  const el=document.createElement('canvas')
  el.width=el.height=n
  const ctx=el.getContext('2d',{willReadFrequently:true})
  ctx.imageSmoothingQuality='high'
  return ctx
 }
 // Large flat icons would otherwise retain a full 560×560 RGBA canvas per
 // draft and undo step. Keep exact color runs for retracing, plus a 2×
 // preview for the 64 px inspector. Skip this for tiny or noisy bitmaps.
 function snapshot(source,data){
  const side=source.width
  if(side<256)return {source}
  const words=new Uint32Array(data.buffer)
  let count=1
  for(let i=1;i<words.length;i++){
   if(words[i]!==words[i-1]&&++count>words.length/8)return {source}
  }
  const spans=new Uint32Array(count*2)
  for(let i=1,j=0;i<=words.length;i++){
   if(i<words.length&&words[i]===words[i-1])continue
   spans[j++]=i
   spans[j++]=words[i-1]
  }
  const preview=canvas(128)
  preview.drawImage(source,0,0,128,128)
  source.width=0
  return {source:preview.canvas,spans,sidePixels:side}
 }
 function pixels(photo){
  const {source,spans,sidePixels}=photo
  if(!spans)return source.getContext('2d').getImageData(0,0,source.width,source.height)
  const raster=new ImageData(sidePixels,sidePixels)
  const words=new Uint32Array(raster.data.buffer)
  for(let i=0,start=0;i<spans.length;i+=2){
   words.fill(spans[i+1],start,spans[i])
   start=spans[i]
  }
  return raster
 }
 async function read(input){
  const blob=input instanceof Blob
  if(blob&&(!input.size||input.size>12*1024*1024))throw Error('请使用 12 MB 以内的图片')
  if(!blob&&!/^data:image\/(?:png|jpeg|webp|gif|svg\+xml|x-icon|vnd.microsoft.icon)[;,]/i.test(input))throw Error('没有可用的本地图标')
  // Dragging from an archive or a file manager can leave the MIME type
  // empty. Give the image decoder a hint without loading a live document.
  if(blob&&/\.svg$/i.test(input.name)&&!/^image\//i.test(input.type)){
   input=input.slice(0,input.size,'image/svg+xml')
  }
  const img=new Image()
  const url=blob?URL.createObjectURL(input):input
  try{
   img.src=url
   await img.decode()
  }catch{throw Error('无法读取图片，请选择 PNG、SVG、WebP、ICO 或 JPEG')}
  finally{if(blob)URL.revokeObjectURL(url)}
  const side=Math.max(img.naturalWidth,img.naturalHeight)
  if(!side||side>16384||img.naturalWidth*img.naturalHeight>48000000)throw Error('图片尺寸过大或为空')
  // A tiny declared SVG viewport is not the resolution of its paths. Ask
  // the browser to paint the vectors at trace resolution before sampling.
  const vector=blob?/^image\/svg\+xml(?:;|$)/i.test(input.type):/^data:image\/svg\+xml[;,]/i.test(input)
  const n=vector?560:Math.min(560,Math.max(96,side)),ctx=canvas(n)
  const w=img.naturalWidth*n/side,h=img.naturalHeight*n/side
  ctx.drawImage(img,(n-w)/2,(n-h)/2,w,h)
  const data=ctx.getImageData(0,0,n,n).data,bins=new Map()
  // Make the threshold relative to the artwork's actual opacity. Faint
  // foregrounds can still be traced at the default 50% cut.
  let peak=0
  for(let i=3;i<data.length&&peak<255;i+=4)peak=Math.max(peak,data[i])
  if(!peak)throw Error('图片中没有可见内容')
  let area=0,ink=0,white=0,border=0,saturated=0
  const rim=[0,0,0]
  for(let i=0;i<data.length;i+=4){
   const a=data[i+3]/peak
   if(a<.3)continue
   const high=Math.max(data[i],data[i+1],data[i+2]),low=Math.min(data[i],data[i+1],data[i+2])
   if(high<100)ink+=a
   if(low>200)white+=a
   const key=(data[i]>>4)*256+(data[i+1]>>4)*16+(data[i+2]>>4)
   let bin=bins.get(key)
   if(!bin)bins.set(key,bin={sum:[0,0,0],count:0,edge:0})
   for(let k=0;k<3;k++)bin.sum[k]+=data[i+k]*a
   bin.count+=a
   area+=a
   const x=i/4%n,y=Math.floor(i/4/n)
   if(Math.min(x-(n-w)/2,y-(n-h)/2,(n+w)/2-1-x,(n+h)/2-1-y)<Math.min(w,h)*.065){
    bin.edge+=a
    border+=a
    for(let k=0;k<3;k++)rim[k]+=data[i+k]*a
    if(high-low>55&&low<105)saturated+=a
   }
  }
  if(area<1)throw Error('图片中没有可见内容')
  const ranked=[...bins.values()].map(b=>({...b,c:b.sum.map(x=>x/b.count)})).sort((a,b)=>b.count-a.count)
  const main=ranked[0],edge=ranked.reduce((a,b)=>a.edge>=b.edge?a:b)
  let base=edge.edge>.03*w*h&&edge.count>area*.15?edge:main
  const field=border>.03*w*h&&edge.edge>border*.70
  let secondary=ranked.find(v=>dist(v.c,base.c)>90&&v.count>area*(field?0.008:0.012))||
   (field&&ranked.find(v=>dist(v.c,base.c)>24&&v.count>area*.08))
  // A pale mark on a solid field can share the very same 4-bit color bin.
  // Check the unquantized pixels before proposing an opaque square.
  if(!secondary&&field&&area>w*h*.985&&main.count>area*.90){
   const edgeColor=rim.map(c=>c/border),sum=[0,0,0]
   let count=0
   for(let i=0;i<data.length;i+=4){
    if(data[i+3]<peak*.95)continue
    const dr=data[i]-edgeColor[0],dg=data[i+1]-edgeColor[1],db=data[i+2]-edgeColor[2]
    if(dr*dr+dg*dg+db*db<9)continue
    for(let k=0;k<3;k++)sum[k]+=data[i+k]
    count++
   }
   if(!count)throw Error('图片接近纯色，请换用有清晰轮廓的图标')
   if(count>area*.003&&count<area*.8){
    base={...base,c:edgeColor}
    secondary={c:sum.map(c=>c/count)}
   }
  }
  const score=b=>b.count*(Math.max(...b.c)-Math.min(...b.c))
  const vivid=ranked.filter(v=>v.count>area*.007).sort((a,b)=>score(b)-score(a))[0]?.c||base.c
  const bg=Math.max(...vivid)-Math.min(...vivid)<26?'#20314B':TileArt.legible(hex(vivid))
  const paper=Math.min(...base.c)>235&&base.edge>border*.45
  const block=secondary&&area>w*h*.48&&base.count>area*(field||paper?0.18:0.28)
  // Very small bright details on dark gradients are often split between
  // many antialiasing colors. Palette reduction could lose all of them.
  const detail=!secondary&&area>w*h*.96&&white>area*.002&&ink>area*.45
  // A contrasting outline alone fills in dark holes (eyes, counters) inside
  // a white symbol. Use polarity for ink on paper or white on a strong field.
  const darkColor=lum(edge.c)<148&&Math.max(...edge.c)-Math.min(...edge.c)>55
  const stencil=area>w*h*.48&&white>area*.06&&(
   border>.03*w*h&&saturated>border*.72||block&&darkColor&&edge.count>area*.26)
  const printed=area>w*h*.6&&white>area*.36&&ink>area*.018&&lum(main.c)>190
  // A two-tone field with no dominant edge has no obvious removable
  // background. Preserve both colors. Paper and transparent marks still
  // use their full silhouette, not a single island of the dominant color.
  const split=area>w*h*.91&&!field&&secondary&&secondary.edge>border*.25&&Math.min(...base.c)<220
  const isolated=area<w*h*.65&&!field&&white<area*.1
  let mode='alpha'
  if(stencil)mode='light'
  else if(printed)mode='dark'
  else if(split)mode='original'
  else if(detail||block&&!isolated)mode='contrast'
  else if(area>w*h*.75&&main.count<area*.32||area>w*h*.91&&main.count<area*.985)mode='original'
  return {...snapshot(ctx.canvas,data),side,peak,stencil,base:base.c,delta:dist(secondary?.c||[255,255,255],base.c),bg,mode}
 }
 // Tracing is synchronous. Reuse the two temporary surfaces across edits,
 // clearing their pixels immediately. A draft owns only its original.
 let maskBuffer,traceBuffer
 function mask(photo,mode,threshold){
  const im=pixels(photo),n=im.width,bytes=im.data
  const [r,g,b]=photo.base,noise=Math.min(12,photo.delta*.2),delta=Math.max(1,photo.delta-noise)
  let left=n,right=-1,top=n,bottom=-1
  for(let i=0;i<bytes.length;i+=4){
   let alpha=bytes[i+3]/photo.peak
   if(mode==='contrast')alpha*=clamp((Math.hypot(bytes[i]-r,bytes[i+1]-g,bytes[i+2]-b)-noise)/delta)
   if(mode==='dark'||mode==='light'){
    const y=mode==='light'&&photo.stencil?Math.min(bytes[i],bytes[i+1],bytes[i+2]):
     .213*bytes[i]+.715*bytes[i+1]+.072*bytes[i+2]
    alpha*=clamp(mode==='dark'?(235-y)/170:(y-105)/130)
   }
   if(mode!=='original')bytes[i]=bytes[i+1]=bytes[i+2]=255
   bytes[i+3]=Math.round(alpha*255)
   // An excluded drop shadow must not shrink the visible mark inside its tile.
   if(bytes[i+3]<threshold)continue
   const x=i/4%n,y=Math.floor(i/4/n)
   left=Math.min(x,left);right=Math.max(x,right)
   top=Math.min(y,top);bottom=Math.max(y,bottom)
  }
  if(left>right)throw Error('没有提取到轮廓，请换一种提取方式')
  if(maskBuffer?.canvas.width!==n)maskBuffer=canvas(n)
  maskBuffer.putImageData(im,0,0)
  return {c:maskBuffer.canvas,left,top,w:right-left+1,h:bottom-top+1}
 }
 function trace(photo,{mode=photo.mode,cut=50,fine=false}={}){
  const threshold=cut*2.55
  const m=mask(photo,mode,threshold),box=fine?560:320
  if(traceBuffer?.canvas.width!==box)traceBuffer=canvas(box)
  const q=(box-8)/Math.max(m.w,m.h)
  traceBuffer.drawImage(m.c,m.left,m.top,m.w,m.h,(box-m.w*q)/2,(box-m.h*q)/2,m.w*q,m.h*q)
  maskBuffer.clearRect(0,0,m.c.width,m.c.height)
  const image=traceBuffer.getImageData(0,0,box,box),bytes=image.data,bins=new Map()
  traceBuffer.clearRect(0,0,box,box)
  let filled=0
  const words=new Uint32Array(bytes.buffer)
  for(let i=0;i<bytes.length;i+=4){
   if(bytes[i+3]<threshold){words[i>>2]=0;continue}
   filled++
   bytes[i+3]=255
   if(mode!=='original')continue
   const k=(bytes[i]>>4)*256+(bytes[i+1]>>4)*16+(bytes[i+2]>>4)
   let v=bins.get(k)
   if(!v)bins.set(k,v={r:0,g:0,b:0,a:255,n:0})
   v.r+=bytes[i];v.g+=bytes[i+1];v.b+=bytes[i+2];v.n++
  }
  if(!filled)throw Error('未识别到轮廓，请调低阈值')
  const pal=[{r:0,g:0,b:0,a:0}]
  if(mode!=='original')pal.push({r:255,g:255,b:255,a:255})
  else for(const v of [...bins.values()].sort((a,b)=>b.n-a.n)){
   // Tiny, high-contrast accents can be the only recognizable detail.
   // Keep them without turning antialiasing into a separate color stripe.
   const rare=v.n<filled*(fine?0.003:0.004)
   if(pal.length>1&&v.n<filled*.00045)break
   v.r=Math.round(v.r/v.n);v.g=Math.round(v.g/v.n);v.b=Math.round(v.b/v.n)
   if(pal.some(p=>p.a>0&&Math.hypot(p.r-v.r,p.g-v.g,p.b-v.b)<(rare?145:fine?39:62)))continue
   pal.push(v)
   if(pal.length>=(fine?12:7))break
  }
  // Reject noisy photos before path fitting. Both the horizontal and the
  // vertical boundaries count, including transitions to transparent pixels.
  let edges=0
  function different(i,j){
   return bytes[i+3]!==bytes[j+3]||mode==='original'&&(
    Math.abs(bytes[i]-bytes[j])+Math.abs(bytes[i+1]-bytes[j+1])+Math.abs(bytes[i+2]-bytes[j+2])>96)
  }
  for(let i=4*box;i<bytes.length;i+=4){
   if(different(i,i-4))edges++
   if(different(i,i-4*box))edges++
   if(edges>box*64)throw Error('图片细节太多，请换用轮廓更清晰的图标。')
  }
  const options=tracer.checkoptions({pal,colorquantcycles:1,pathomit:fine?5:12,ltres:fine?.52:1.2,
   qtres:fine?.72:1.8,roundcoords:2,viewbox:true,strokewidth:0,layering:0,rightangleenhance:true,desc:false})
  const data=tracer.imagedataToTracedata(image,options),layers=[]
  for(let i=1;i<data.layers.length;i++){
   const paths=data.layers[i],{r,g,b}=pal[i],parts=[]
   for(let j=0;j<paths.length;j++){
    if(paths[j].isholepath||!paths[j].segments.length)continue
    const d=tracer.svgpathstring(data,i,j,options).match(/ d="([^"]+)"/)?.[1]
    if(d)parts.push(d.trim())
   }
   if(parts.length)layers.push([hex([r,g,b]),parts.join(' ')])
  }
  if(!layers.length)throw Error('未识别到轮廓，请调整提取方式或阈值')
  const skin=TileArt.clean({size:44,bg:photo.bg,box,layers})
  if(!skin)throw Error('图形过于复杂，请选用简洁图标或降低描摹精度')
  return skin
 }
 return {read,trace}
})()
