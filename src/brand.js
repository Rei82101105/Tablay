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
 const choices={default:'默认',hidden:'隐藏',auto:'跟随搜索引擎',google:'Google',bing:'Bing'}
 function visible(){return !state.full&&!['hidden','default'].includes(state.brand.mode)}
 function drawLogo(el){
  el.hidden=!visible()
  if(el.hidden)return
  const mode=state.brand.mode
  const target=mode==='auto'?Engines.find(state.engine):builtin[mode]
  const src=target?.icon
  const slot=el.firstElementChild
  const local=src&&(src.startsWith('data:image/')||/^omni\/sites\/[\w-]+\.(png|ico|jpg)$/.test(src))
  const key=local?src:'globe'
  if(slot.logo===key)return
  slot.logo=key
  const img=Engines.labelParts('',local?src:null)[0]
  img.onerror=()=>slot.replaceChildren(Engines.symbol('globe'))
  slot.replaceChildren(img)
 }
 function render(){
  $('#pureName').hidden=state.full||state.clock||state.date||state.brand.mode!=='default'
  drawLogo(widget)
  const preview=$('#miniPreview .miniBrand')
  if(preview)drawLogo(preview)
 }
 // Choose the nearest non-overlapping point without changing the saved
 // anchor. A narrow viewport may move a logo, but never the input or clock.
 function place(root,{cx,cy,cw,ch,sx,sy,barWidth,barHeight},draft){
  if(!visible())return
  const {x,y,size}={...state.brand,...draft}
  const areas=[[sx,sy,barWidth,barHeight]]
  if(state.clock||state.date)areas.push([cx,cy,cw,ch])
  const x0=innerWidth*x/100,y0=innerHeight*y/100
  let best,limit=Math.min(size,innerWidth-32,innerHeight-32)
  while(limit>=24&&!best){
   const margin=limit/2+16
   const blocks=areas.map(([a,b,w,h])=>[a,b,w/2+margin,h/2+margin])
   const xs=[x0,...blocks.flatMap(([a,,w])=>[a-w,a+w])]
   const ys=[y0,...blocks.flatMap(([,b,,h])=>[b-h,b+h])]
   for(const px of xs)for(const py of ys){
    const left=Math.max(margin,Math.min(innerWidth-margin,px))
    const top=Math.max(margin,Math.min(innerHeight-margin,py))
    if(blocks.some(([a,b,w,h])=>Math.abs(left-a)<w-.01&&Math.abs(top-b)<h-.01))continue
    const distance=(x0-left)**2+(y0-top)**2
    if(!best||distance<best.distance)best={left,top,distance,size:limit}
   }
   limit=Math.floor(limit*.75)
  }
  root.style.setProperty('--brand-x',(best?.left||0)+'px')
  root.style.setProperty('--brand-y',(best?.top||0)+'px')
  root.style.setProperty('--brand-size',(best?.size||0)+'px')
  root.style.setProperty('--brand-visible',best?'visible':'hidden')
 }
 return {widget,ranges,choices,visible,render,place}
})()
