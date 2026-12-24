// This decoration never changes the search destination or requests a remote logo.
const Brand=(()=>{
 const widget=document.createElement('div')
 widget.id='brand'
 widget.className='miniBrand'
 widget.hidden=true
 widget.setAttribute('aria-hidden','true')
 widget.append(document.createElement('span'))
 $('#pureName').after(widget)
 const ranges={x:[0,100,50],y:[0,100,20],size:[24,200,72]}
 // Width and height at the original 72 px widget scale, in CSS pixels.
 const marks={
  google:['Google',272,92],bing:['Bing',308,48],baidu:['百度',260,85,'png'],
  sogou:['搜狗搜索',276,68,'png'],so360:['360 搜索',268,60],
  duckduckgo:['DuckDuckGo',296,83],yahoo:['Yahoo',251,70]
 }
 const choices={default:'默认（跟随搜索引擎）',hidden:'隐藏',auto:'跟随搜索引擎（含图标）',
  ...Object.fromEntries(Object.entries(marks).map(([id,[name]])=>[id,name]))}
 function current(){
  const mode=state.brand.mode
  const engine=Engines.find(state.engine)
  const key=['default','auto'].includes(mode)?engine?.logoId||engine?.id:mode
  const id=key==='googlehk'?'google':key
  return Object.hasOwn(marks,id)?id:null
 }
 function visible(){
  return !state.full&&state.brand.mode!=='hidden'&&(state.brand.mode!=='default'||!!current())
 }
 function drawLogo(el){
  el.hidden=!visible()
  if(el.hidden)return
  const id=current()
  const target=Engines.find(state.engine)
  const src=id?'wordmark-'+id+'.'+(marks[id][3]||'svg'):target?.icon
  const slot=el.firstElementChild
  const local=id||src&&(src.startsWith('data:image/')||/^omni\/sites\/[\w-]+\.(png|ico|jpg)$/.test(src))
  const key=local?src:'globe'
  if(slot.logo===key)return
  slot.logo=key
  el.dataset.mark=id||''
  if(id)slot.style.setProperty('--wordmark','url("'+src+'")')
  else slot.style.removeProperty('--wordmark')
  const img=Engines.labelParts('',local?src:null)[0]
  img.onerror=()=>{if(slot.logo===key)slot.replaceChildren(Engines.symbol('globe'))}
  slot.replaceChildren(img)
 }
 function render(){
  $('#pureName').hidden=state.full||state.clock||state.date||state.brand.mode!=='default'||visible()
  drawLogo(widget)
  const preview=$('#miniPreview .miniBrand')
  if(preview)drawLogo(preview)
 }
 function dimensions(size){
  const [,w,h]=marks[current()]||['',72,72]
  const scale=Math.min(size/72,(innerWidth-32)/w,(innerHeight-32)/h)
  return {width:w*scale,height:h*scale}
 }
 // At the default anchor, keep the mark attached to the bar, including when
 // the user moves the bar. Never write responsive offsets to the saved layout.
 function place(root,layout,draft){
  if(!visible())return
  const {x,y,size}={...state.brand,...draft}
  const {cx,cy,cw,ch,sx,barWidth,barHeight}=layout
  const clock=state.clock||state.date
  const docked=x===ranges.x[2]&&y===ranges.y[2]
  let {width,height}=dimensions(size)
  let best
  if(docked){
   const left=Math.max(16+width/2,Math.min(innerWidth-16-width/2,sx))
   const overClock=clock&&Math.abs(left-cx)<(width+cw)/2+16&&cy<layout.sy
   const top=overClock?cy+ch/2+16:16
   const gap=Math.min(30,innerHeight*.035)
   const clockBelow=clock&&cy>layout.sy&&Math.abs(cx-sx)<(cw+barWidth)/2+16
   const bottom=clockBelow?cy-ch/2-16:innerHeight-(state.music||!clock?Math.min(83,innerHeight*.17):12)
   const room=bottom-top-gap-barHeight
   if(room>=24){
    const factor=Math.min(1,room/height)
    height*=factor;width*=factor
    // Reserve the same height for all engines so switching keeps the field still.
    const band=current()?Math.min(room,92*size/72,(innerWidth-32)*92/272):height
    layout.sy=Math.max(layout.sy,top+band+gap+barHeight/2)
    best={left,top:layout.sy-barHeight/2-gap-Math.max(height,band)/2}
   }
  }
  // A custom position can collide after a viewport change. Move the mark
  // to the closest free point, keeping the wordmark's aspect ratio.
  const areas=[[sx,layout.sy,barWidth,barHeight]]
  if(clock)areas.push([cx,cy,cw,ch])
  const x0=innerWidth*x/100,y0=innerHeight*y/100
  while(width>=20&&height>=8&&!best){
   const mx=width/2+16,my=height/2+16
   const blocks=areas.map(([a,b,w,h])=>[a,b,w/2+mx,h/2+my])
   const xs=[x0,...blocks.flatMap(([a,,w])=>[a-w,a+w])]
   const ys=[y0,...blocks.flatMap(([,b,,h])=>[b-h,b+h])]
   for(const px of xs)for(const py of ys){
    const left=Math.max(mx,Math.min(innerWidth-mx,px))
    const top=Math.max(my,Math.min(innerHeight-my,py))
    if(blocks.some(([a,b,w,h])=>Math.abs(left-a)<w-.01&&Math.abs(top-b)<h-.01))continue
    const distance=(x0-left)**2+(y0-top)**2
    if(!best||distance<best.distance)best={left,top,distance}
   }
   if(!best){width*=.75;height*=.75}
  }
  root.style.setProperty('--brand-x',(best?.left||0)+'px')
  root.style.setProperty('--brand-y',(best?.top||0)+'px')
  root.style.setProperty('--brand-width',width+'px')
  root.style.setProperty('--brand-height',height+'px')
  root.style.setProperty('--brand-visible',best?'visible':'hidden')
 }
 return {widget,ranges,choices,visible,render,place}
})()
