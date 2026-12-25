// The editor renders the same viewport and measurements, scaled to fit its preview.
const Minimal=(()=>{
 const clamp=(v,min,max)=>Math.max(min,Math.min(v,max))
 const fonts={
  system:'"Segoe UI",system-ui,"Microsoft YaHei",sans-serif',
  light:'"Segoe UI Light","Segoe UI",system-ui,sans-serif',
  sans:'Arial,"Microsoft YaHei",sans-serif',
  serif:'Georgia,"Times New Roman","Songti SC",SimSun,serif',
  mono:'Consolas,"SFMono-Regular","Liberation Mono",monospace',
  kai:'KaiTi,STKaiti,"Kaiti SC",cursive'
 }
 function typography(root,p,part){
  const key=p[part+'Font'], family=p[part+'Family'].trim()
  const face=key==='custom'&&family?'"'+family+'",'+fonts.system:fonts[key]||fonts.system
  root.style.setProperty('--'+part+'-face',face)
  root.style.setProperty('--'+part+'-weight',key==='light'?300:400)
  root.style.setProperty('--'+part+'-size',p[part+'Size']+'px')
 }
 const position=desktop=>desktop?state.desktopPosition:state.minimal
 const styleFor=desktop=>desktop?state.desktopStyle:state.minimal
 function geometry(clock,desktop,style=styleFor(desktop),p=position(desktop)){
  const w=innerWidth,h=innerHeight,edge=Math.min(16,w*.035)
  const display=Widgets.visible('clock'),showSearch=Widgets.visible('search')
  const barWidth=Math.min(w-edge*2,style.searchWidth)
  const barHeight=Math.min(style.searchHeight,Math.max(38,h*.25))
  const top=Math.min(72,h*.13),bottom=Widgets.visible('music')||!display?Math.min(83,h*.17):12
  const gap=Math.min(18,h*.035)
  const room=Math.max(1,h-top-bottom-(showSearch?barHeight+gap:0))
  const scale=Math.min(1,(w-edge*2)/Math.max(1,clock.offsetWidth),room/Math.max(1,clock.offsetHeight))
  const cw=clock.offsetWidth*scale,ch=clock.offsetHeight*scale
  const cx=clamp(w*p.clockX/100,edge+cw/2,w-edge-cw/2)
  let cy=clamp(h*p.clockY/100,top+ch/2,h-bottom-ch/2)
  const sx=clamp(w*p.searchX/100,edge+barWidth/2,w-edge-barWidth/2)
  let sy=clamp(h*p.searchY/100,top+barHeight/2,h-bottom-barHeight/2)
  // Prevent a large clock from covering the input. Keep the requested
  // percentages in storage so a temporary resize never rewrites the layout.
  const separation=(ch+barHeight)/2+gap
  if(display&&showSearch&&Math.abs(cx-sx)<(cw+barWidth)/2+gap&&Math.abs(cy-sy)<separation){
   if(p.clockY<=p.searchY){
    sy=Math.min(cy+separation,h-bottom-barHeight/2)
    cy=sy-separation
   }else{
    sy=Math.max(cy-separation,top+barHeight/2)
    cy=sy+separation
   }
  }
  return {cx,cy,cw,ch,sx,sy,barWidth,barHeight,scale}
 }
 // Measure target coordinates, never the in-flight animation or the scaled preview.
 function desktopWidgets(layout){
  if(!layout){
   layout=geometry($('#clock'),true)
   if(state.full)Brand.place(null,layout)
  }
  const {cx,cy,cw,ch,sx,sy,barWidth,barHeight,brand}=layout
  const rect=(x,y,w,h)=>({left:x-w/2,right:x+w/2,top:y-h/2,bottom:y+h/2})
  const bar=rect(sx,sy,barWidth,barHeight)
  const widgets=Widgets.visible('search')?[{...bar,homeOnly:!state.searchEverywhere}]:[]
  if(brand)widgets.push({...rect(brand.left,brand.top,brand.width,brand.height),homeOnly:true})
  if(Widgets.visible('clock'))widgets.push({...rect(cx,cy,cw,ch),homeOnly:!state.clockEverywhere})
  if(Widgets.visible('music'))widgets.push({left:0,right:300,top:innerHeight-78,bottom:innerHeight})
  return widgets
 }
 function arrange(root,clock,search,desktop,style=styleFor(desktop),coords){
  // Widget properties must not invalidate the entire icon grid on each move.
  typography(clock,style,'time')
  typography(clock,style,'date')
  const layout=geometry(clock,desktop,style,coords)
  Brand.place(root,layout,root===$('main')&&drag?.widget===Brand.widget?drag.draft:null)
  const {cx,cy,ch,sx,sy,barWidth,barHeight,scale}=layout,h=innerHeight
  clock.style.setProperty('--clock-x',cx+'px')
  clock.style.setProperty('--clock-y',cy+'px')
  clock.style.setProperty('--clock-scale',scale)
  for(const [k,v] of Object.entries({'bar-x':sx,'bar-y':sy,
   'bar-width':barWidth,'bar-height':barHeight,'field-size':clamp(barHeight*.31,14,26)})){
   search.style.setProperty('--'+k,v+'px')
  }
  search.classList.toggle('above',sy>h*.5)
  search.classList.toggle('compactBar',barWidth<450)
  if(root!==$('main'))return layout
  if(!desktop)return layout
  if(state.layout==='tablet'&&state.snapGrid&&desktopGrid(desktopWidgets(layout),state.pages[homeIndex()]).capacity){
   root.style.removeProperty('--desk-top')
   root.style.removeProperty('--desk-bottom')
   return
  }
  // Pinned widgets stay outside the scrollport. Only the extra space
  // needed on the home sheet travels with its icons.
  const home=freeArea(layout)
  const area=state.layout==='tablet'?freeArea(layout,home):home
  homeInset={top:home.top-area.top,bottom:home.bottom-area.bottom}
  root.style.setProperty('--desk-top',area.top+'px')
  root.style.setProperty('--desk-bottom',area.bottom+'px')
 }
 let homeInset
 function sheetInset(home){return home&&homeInset||{top:0,bottom:0}}
 function freeArea({sy,cy,ch,barHeight,brand},inside){
  const h=innerHeight,bands=[]
  if(brand&&!inside)bands.push([brand.top-brand.height/2,brand.top+brand.height/2+16])
  if(Widgets.visible('search')&&(!inside||state.searchEverywhere))bands.push([sy-barHeight/2,sy+barHeight/2+14])
  if(Widgets.visible('clock')&&(!inside||state.clockEverywhere))bands.push([cy-ch/2,cy+ch/2+16])
  if(inside){
   // Expand the home region up to the nearest pinned band on either side.
   let top=0,bottom=0
   for(const [a,b] of bands){
    if(b<=inside.top)top=Math.max(top,b)
    else bottom=Math.max(bottom,h-a+14)
   }
   return {top:Math.min(top,inside.top),bottom:Math.min(bottom,inside.bottom)}
  }
  let start=0,best=[0,0]
  for(const [a,b] of bands.sort((l,r)=>l[0]-r[0])){
   if(a-start-14>best[1]-best[0])best=[start,a-14]
   start=Math.max(start,b)
  }
  if(h-start>=Math.min(245,h*.38)||h-start>=best[1]-best[0])best=[start,h]
  return {top:Math.max(0,best[0]),bottom:Math.max(0,h-best[1])}
 }
 function apply(){
  const draft=drag?.widget===Brand.widget?null:drag?.draft
  const currentStyle=styleFor(state.full)
  const style=draft&&!drag.moving?{...currentStyle,...draft}:currentStyle
  const coords=draft&&drag.moving?{...position(state.full),...draft}:position(state.full)
  arrange($('main'),$('#clock'),$('main form'),state.full,style,coords)
  const viewport=$('#miniPreview')
  if(!viewport||!studio.open)return
  const scene=viewport.querySelector('.miniScene')
  viewport.style.setProperty('--ratio',innerWidth/innerHeight)
  const fit=viewport.getBoundingClientRect().width/innerWidth
  viewport.style.setProperty('--fit',fit)
  scene.style.width=innerWidth+'px'
  scene.style.height=innerHeight+'px'
  scene.style.transform='scale('+fit+')'
  const clock=scene.querySelector('.miniClock')
  const time=clock.querySelector('.miniTime'),date=clock.querySelector('.miniDate')
  time.hidden=!state.clock
  date.hidden=!state.date
  time.replaceChildren(...Array.from($('time').childNodes,n=>n.cloneNode(true)))
  date.textContent=$('#date').textContent.replaceAll(' ','')
  clock.hidden=!Widgets.visible('clock')
  scene.querySelector('.miniSearch').hidden=!Widgets.visible('search')
  const layout=arrange(scene,clock,scene.querySelector('.miniSearch'),viewport.dataset.view==='desktop')
  const guide=scene.querySelector('.miniGrid')
  if(!guide||guide.hidden)return
  const page=state.pages[homeIndex()]
  const grid=desktopGrid(desktopWidgets(layout),page),key=gridKey(grid)
  if(guide.dataset.layout===key)return
  guide.dataset.layout=key
  const sheets=DeskGrid.partition(grid,page.items.filter(item=>!Core.tileHidden(item,'tablet')))
  const sheet=sheets.find(s=>s.part===grid.profile?.part)||sheets[0]
  const taken=new Set(sheet?.items.map(item=>sheet.cells.get(item)-sheet.base))
  guide.style.width=grid.width+'px'
  guide.style.top=(grid.top+(grid.h-grid.pitch)/2)+'px'
  guide.style.gridTemplateColumns='repeat('+grid.cols+',1fr)'
  guide.style.gridAutoRows=grid.pitch+'px'
  const active=sheet||grid
  guide.innerHTML=Array.from({length:grid.size},(_,i)=>active.blocked.has(i)?'<i></i>':
   taken.has(i)?'<i class="taken"></i>':'<i class="empty"></i>').join('')
  $('#miniCapacity').textContent=grid.cols+' 列 × '+grid.rows+' 行 · 主屏可放 '+active.capacity+' 个图标'
 }
 const ranges={...Core.minimalRanges,...Brand.ranges}
 const axisKey=(part,axis)=>part==='brand'?axis.toLowerCase():part+axis
 function slider(key,label){
  const [min,max]=ranges[key]
  return '<label class="miniRange"><span>'+label+'</span><input type="range" min="'+min+'" max="'+max+
   '" id="mini-'+key+'" data-value="'+key+'"><output for="mini-'+key+'"></output></label>'
 }
 function fontRow(id,label){
  const key=id+'Font'
  return '<div class="miniFont"><label for="mini-'+key+'">'+label+'字体</label>'+
   '<select id="mini-'+key+'" data-value="'+key+'">'+Object.entries(Core.fontNames).map(([k,name])=>
    '<option value="'+k+'">'+name+'</option>').join('')+'</select>'+
   '<input type="text" class="field" maxlength="80" placeholder="输入已安装的字体名" aria-label="'+label+'本机字体名称" data-value="'+id+'Family"></div>'
 }
 const motions=new WeakMap()
 function transition(root,render){
  const animate=motionEnabled()&&(!studio.open||root!==$('main'))
  const nodes=[...root.querySelectorAll('.miniClock,.miniSearch,.miniBrand')].filter(el=>!el.hidden&&!el.inert)
  // Measure the visible frame before cancelling, including a half-finished reversal.
  const before=animate?nodes.map(el=>({rect:el.getBoundingClientRect(),font:getComputedStyle(el).fontSize})):[]
  for(const el of nodes)motions.get(el)?.cancel()
  render()
  if(!animate)return
  const zoom=root.getBoundingClientRect().width/innerWidth||1
  const after=nodes.map(el=>el.getBoundingClientRect())
  nodes.forEach((el,i)=>{
   const a=before[i].rect,b=after[i]
   if(el.inert||!a.width||!b.width||!a.height||!b.height)return
   const {x,y}=centerDelta(a,b)
   const distance=Math.hypot(x,y,a.width-b.width,a.height-b.height)/zoom
   if(distance<.5)return
   const start={translate:x/zoom+'px '+y/zoom+'px'},end={translate:'0px 0px'}
   if(el.classList.contains('miniSearch')){
    // Keep round caps and the engine logo undistorted as the field grows.
    Object.assign(start,{width:a.width/zoom+'px',height:a.height/zoom+'px',fontSize:before[i].font})
    Object.assign(end,{width:b.width/zoom+'px',height:b.height/zoom+'px',fontSize:getComputedStyle(el).fontSize})
   }else if(el.classList.contains('miniClock')){
    const scale=Number(el.style.getPropertyValue('--clock-scale'))||1
    start.transform='translate(-50%,-50%) scale('+scale*a.width/b.width+','+scale*a.height/b.height+')'
    end.transform='translate(-50%,-50%) scale('+scale+','+scale+')'
   }
   motions.set(el,el.animate([start,end],{duration:clamp(145+distance*.15,145,220),easing:motionEase}))
  })
 }
 function editor(){
  let desktop=state.full
  const on=Widgets.visible('clock')
  const allowBrand=!desktop||!Core.desktopFor(state.layout).community
  content.innerHTML=`
   <div class="miniLayout">
    <div class="miniLeft">
     <div class="miniIntro" ${hasDesktop()?'':'hidden'}>
      <div class="miniTabs" id="layoutStyles" role="group" aria-label="桌面风格">
       ${styles().map(({layout,name,symbol})=>'<button id="'+(layout==='minimal'?'miniMinimal':layout==='tablet'?'miniDesktop':'mini-'+layout)+'" data-style="'+layout+'" aria-pressed="'+(layout===currentStyleId())+'">'+icon(symbol)+esc(name)+'</button>').join('')}
      </div>
     </div>
     <div id="miniPreview">
      <div class="miniScene">
       ${state.snapGrid&&state.layout==='tablet'?'<div class="miniGrid" aria-hidden="true"></div>':''}
       ${!allowBrand?'':'<button class="miniBrand" data-part="brand" aria-label="移动品牌标志" hidden><span></span></button>'}
       <button class="miniClock" data-part="clock" aria-label="移动时钟和日期"><span class="miniTime"></span><span class="miniDate"></span></button>
       <button class="miniSearch" data-part="search" aria-label="移动搜索框">
        <span class="miniEngine">${$('#engine').innerHTML}</span><span class="miniText">${esc(q.placeholder)}</span>
        ${icon('lens')}
       </button>
      </div>
     </div>
     ${state.snapGrid&&state.layout==='tablet'?'<p id="miniCapacity"></p>':''}
     <div class="miniPosition">
      <div class="miniCaption"><b id="miniLabel"></b><button id="miniCenter">${icon('layout')}水平居中</button><button id="miniReset">${icon('restore')}重置位置</button></div>
      ${!allowBrand?'':'<div data-for="brand">'+slider('x','水平')+slider('y','垂直')+'</div>'}
      ${['clock','search'].map(id=>'<div data-for="'+id+'">'+slider(id+'X','水平')+slider(id+'Y','垂直')+'</div>').join('')}
     </div>
    </div>
    <div class="miniControls">
     <div class="miniCaption"><b id="miniStyleLabel"></b><button id="miniStyleReset">${icon('restore')}重置样式</button></div>
     <div class="miniTabs">
      <button id="mini-clock">${icon('time')}时钟与日期</button>
      <button id="mini-search">${icon('lens')}搜索框</button>
      ${!allowBrand?'':'<button id="mini-brand">'+icon('globe')+'标志</button>'}
     </div>
     ${!allowBrand?'':'<div data-for="brand"><div class="miniCard"><div class="miniFont"><label for="mini-brandMode">品牌标志</label>'+
      '<select id="mini-brandMode">'+Object.entries(Brand.choices).map(([mode,label])=>'<option value="'+mode+'">'+label+'</option>').join('')+'</select></div>'+
      slider('size','大小')+'</div></div>'}
     <div data-for="clock">
      ${!state.clock||!state.date?'<p>部分内容已隐藏。<button data-plugin="clock">调整显示</button></p>':''}
      <div class="miniCard"><b>时间</b>${slider('timeSize','字号')}${fontRow('time','时间')}</div>
      <div class="miniCard"><b>日期</b>${slider('dateSize','字号')}${fontRow('date','日期')}</div>
     </div>
     <div data-for="search">
      <div class="miniCard"><b>尺寸</b>${slider('searchWidth','宽度')}${slider('searchHeight','高度')}</div>
     </div>
    </div>
   </div>`
  const preview=$('#miniPreview')
  const scene=preview.querySelector('.miniScene')
  const picture=state.bg?document.createElement('img'):document.createElement('canvas')
  if(state.bg)picture.src=state.bg
  else{
   picture.width=960;picture.height=600
   picture.getContext('2d').drawImage($('#land'),0,0,960,600)
  }
  scene.prepend(picture)
  const fields=[...content.querySelectorAll('[data-value]')]
  let selected=on?'clock':'search'
  const percent=key=>key==='x'||key==='y'||/[XY]$/.test(key)
  const values=key=>Object.hasOwn(Brand.ranges,key)?Brand.config():percent(key)?position(desktop):styleFor(desktop)
  const coords=id=>id==='brand'?Brand.config():position(desktop)
  function update(){
   for(const f of fields){
    const key=f.dataset.value,p=values(key)
    if(f.value!==String(p[key]))f.value=p[key]
    if(f.type==='range')f.nextElementSibling.textContent=key==='size'?Math.round(p[key]*100/Brand.ranges.size[2])+'%':p[key]+(percent(key)?'%':' px')
    if(f.tagName==='SELECT')f.nextElementSibling.hidden=f.value!=='custom'
   }
   apply()
   if(desktop||state.full)scheduleDeskLayout()
  }
  function select(part){
   $('.miniPosition').hidden=part==='brand'&&!Brand.visible()
   $('#miniStyleReset').hidden=part==='brand'&&!Brand.visible()
   selected=part
   $('#miniLabel').textContent=part==='clock'?'时钟位置':part==='brand'?'标志位置':'搜索框位置'
   for(const b of preview.querySelectorAll('[data-part]')){
    const active=b.dataset.part===part
    b.setAttribute('aria-pressed',active)
    $('#mini-'+b.dataset.part).setAttribute('aria-pressed',active)
   }
   for(const card of content.querySelectorAll('[data-for]'))card.hidden=card.dataset.for!==part
  }
  $('#mini-clock').hidden=!installed('clock')
  $('#mini-clock').onclick=()=>select('clock')
  $('#mini-search').onclick=()=>select('search')
  if(allowBrand){
   const mode=$('#mini-brandMode')
   mode.value=Widgets.hidden('brand')?'hidden':Brand.config().mode
   function syncLogo(){
    Brand.render()
    $('#mini-size').parentElement.hidden=!Brand.visible()
   }
   syncLogo()
   $('#mini-brand').onclick=()=>select('brand')
   mode.onchange=()=>{
    Widgets.setVisible('brand',true)
    Brand.config().mode=mode.value
    syncLogo()
    select('brand')
    update()
    save()
   }
  }
  function switchPreview(full){
   desktop=full
   preview.dataset.view=full?'desktop':'minimal'
   $('#miniStyleLabel').textContent=full?Core.desktopFor(state.layout).name:'极简样式'
   for(const el of content.querySelectorAll('.miniGrid,#miniCapacity'))el.hidden=!full
   update()
  }
  for(const button of content.querySelectorAll('[data-style]'))button.onclick=async()=>{
   const layout=button.dataset.style
   if(layout===currentStyleId())return
   const selectedPart=selected
   if(!await view(layout!=='minimal',layout)||section!=='minimal'||!studio.open)return
   renderStudio()
   $('#mini-'+selectedPart)?.click()
   document.getElementById(button.id)?.focus({preventScroll:true})
  }
  $('#miniCenter').onclick=()=>{coords(selected)[axisKey(selected,'X')]=50;transition(scene,update);save()}
  $('#miniReset').onclick=()=>{
   const defaults=desktop?Core.desktopDefaults():Core.minimalDefaults()
   for(const axis of ['X','Y']){
    const k=axisKey(selected,axis)
    coords(selected)[k]=selected==='brand'?Brand.ranges[k][2]:defaults[k]
   }
   transition(scene,update);save()
  }
  $('#miniStyleReset').onclick=()=>{
   if(selected==='brand'){
    Brand.config().size=Brand.ranges.size[2]
    update();save();return
   }
   const p=styleFor(desktop)
   const defaults=Core.minimalDefaults()
   for(const key of Object.keys(p))if(!/[XY]$/.test(key))p[key]=defaults[key]
   transition(scene,update);save()
  }
  for(const field of fields){
   field.oninput=()=>{
    if(field.type==='text'&&!Core.validFamily(field.value)){
     statusText('请填写字体名称',true)
     return
    }
    values(field.dataset.value)[field.dataset.value]=field.type==='range'?field.valueAsNumber:field.value
    update()
   }
   field.onchange=()=>{update();save()}
  }
  for(const tile of preview.querySelectorAll('[data-part]')){
   const id=tile.dataset.part,xKey=axisKey(id,'X'),yKey=axisKey(id,'Y')
   let start
   const move=(x,y)=>{
    const p=coords(id)
    p[xKey]=clamp(Math.round(x),0,100)
    p[yKey]=clamp(Math.round(y),0,100)
    update()
   }
   tile.onclick=()=>select(id)
   tile.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return
    e.preventDefault();select(id)
    const p=coords(id)
    move(p[xKey]+Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft'),
         p[yKey]+Number(e.key==='ArrowDown')-Number(e.key==='ArrowUp'))
    save()
   }
   tile.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return
    select(id)
    const r=tile.getBoundingClientRect()
    start={pointer:e.pointerId,dx:e.clientX-r.x-r.width/2,dy:e.clientY-r.y-r.height/2}
    tile.setPointerCapture(e.pointerId)
    preview.classList.add('moving')
   }
   tile.onpointermove=e=>{
    if(start?.pointer!==e.pointerId)return
    const r=preview.getBoundingClientRect()
    const x=e.clientX-r.x-start.dx
    const centered=!e.altKey&&Math.abs(x-r.width/2)<Math.min(6,r.width*.025)
    preview.classList.toggle('centered',centered)
    move(centered?50:100*x/r.width,100*(e.clientY-r.y-start.dy)/r.height)
   }
   tile.onlostpointercapture=()=>{
    start=null
    preview.classList.remove('moving','centered')
    save()
   }
  }
  select(selected)
  switchPreview(desktop)
 }
 // Widget edits stay local to this tab until the pointer is released.
 let drag=null
 function finish(commit=false){
  if(!drag)return
  const {handle,id,widget,draft,initial,moving}=drag
  cancelAnimationFrame(drag.frame)
  drag=null
  widget.classList.remove('sizing','movingWidget')
  $('main').classList.remove('snapCenter')
  if(handle.hasPointerCapture(id))handle.releasePointerCapture(id)
  const logo=widget===Brand.widget
  if(commit&&organizing&&initial===(logo?Brand.config():styleFor(state.full))&&draft){
   Object.assign(!logo&&moving?position(state.full):initial,draft)
   draw()
  }else apply()
 }
 const sizeKeys=clock=>clock?['timeSize','dateSize']:['searchWidth','searchHeight']
 function syncSize(clock){
  if(!organizing||drag||!hasDesktop())return
  for(const key of sizeKeys(clock))state.desktopStyle[key]=state.minimal[key]
  draw()
 }
 function setupWidgets(){
  const clock=$('#clock'),search=q.form
  // A canceled drag may dispatch a click after editing ends.
  let editPress=false
  for(const widget of [clock,Brand.widget])widget.addEventListener('click',e=>{
   if(editPress&&e.detail)e.stopImmediatePropagation()
  },true)
  window.addEventListener('pointerdown',e=>{
   editPress=organizing
   if(drag?.id===e.pointerId)finish()
  },true)
  // A release outside the window may not send pointerup.
  window.addEventListener('pointermove',e=>{
   if(drag?.id===e.pointerId&&!(e.buttons&1))finish(true)
  },true)
  function preview(e){
   if(drag?.id!==e.pointerId)return
   const {widget,x,y,rect,startX,startY,initial,moving}=drag
   const dx=x*(e.clientX-startX),dy=y*(e.clientY-startY)
   if(!drag.draft&&Math.hypot(dx,dy)<3)return
   const draft={}
   function set(key,value,limit=Infinity){
    const [min,max]=ranges[key]
    draft[key]=clamp(Math.round(value),min,Math.min(max,Math.floor(limit)))
   }
   if(moving){
    const part=widget===clock?'clock':widget===Brand.widget?'brand':'search'
    const cx=rect.left+rect.width/2+dx,cy=rect.top+rect.height/2+dy
    const snap=!e.altKey&&Math.abs(cx-innerWidth/2)<=Math.min(14,innerWidth*.025)
    $('main').classList.toggle('snapCenter',snap)
    set(axisKey(part,'X'),snap?50:100*cx/innerWidth)
    set(axisKey(part,'Y'),100*cy/innerHeight)
   }else if(widget===Brand.widget){
    const w=x?rect.width:0,h=y?rect.height:0
    set('size',initial.size*(1+2*(dx*w+dy*h)/(w*w+h*h)))
   }else if(widget===clock){
    // Project a corner drag onto the diagonal to preserve the type proportions.
    const w=x?rect.width:0,h=y?rect.height:0
    const factor=drag.scale*Math.max(0,1+2*(dx*w+dy*h)/(w*w+h*h))
    if(state.clock)set('timeSize',initial.timeSize*factor)
    if(state.date)set('dateSize',initial.dateSize*factor)
   }else{
    if(x)set('searchWidth',rect.width+2*dx,innerWidth-2*Math.min(16,innerWidth*.035))
    if(y)set('searchHeight',rect.height+2*dy,innerHeight*.25)
   }
   drag.draft=draft
   if(e.pointerType!=='touch')apply()
   else drag.frame??=requestAnimationFrame(()=>{
    drag.frame=null
    apply()
   })
  }
  for(const widget of [clock,search,Brand.widget]){
   for(const side of ['w','e','n','s','nw','ne','sw','se']){
    const edge=document.createElement('span')
    edge.className='sizeEdge '+side
    edge.dataset.side=side
    edge.setAttribute('aria-hidden','true')
    edge.title='拖动调整大小，双击恢复默认'
    edge.ondblclick=e=>{
     e.stopPropagation()
     if(!organizing)return
     if(widget===Brand.widget)Brand.config().size=Brand.ranges.size[2]
     else for(const key of sizeKeys(widget===clock))styleFor(state.full)[key]=Core.minimalRanges[key][2]
     draw()
    }
    widget.append(edge)
   }
   widget.onpointerdown=e=>{
    if(!organizing||drag||!ready||!e.isPrimary||e.button!==0)return
    e.preventDefault()
    e.stopPropagation()
    const handle=e.target.closest('.sizeEdge')||widget
    const side=handle.dataset.side||'',moving=!side
    for(const el of [clock,search])motions.get(el)?.cancel()
    handle.setPointerCapture(e.pointerId)
    drag={handle,widget,moving,id:e.pointerId,startX:e.clientX,startY:e.clientY,
     x:moving||side.includes('e')?1:side.includes('w')?-1:0,
     y:moving||side.includes('s')?1:side.includes('n')?-1:0,
     rect:widget.getBoundingClientRect(),initial:widget===Brand.widget?Brand.config():styleFor(state.full),
     scale:Number(clock.style.getPropertyValue('--clock-scale'))||1}
    widget.classList.add(moving?'movingWidget':'sizing')
   }
   widget.onpointermove=preview
   widget.onpointerup=e=>{if(drag?.id===e.pointerId)finish(true)}
   widget.onlostpointercapture=widget.onpointercancel=e=>{if(drag?.id===e.pointerId)finish()}
  }
  window.addEventListener('keydown',e=>{
   if(drag&&e.key==='Escape'){e.preventDefault();finish()}
  },true)
  for(const name of ['blur','resize'])window.addEventListener(name,()=>finish())
  window.addEventListener('storage',e=>{if(e.key===storeKey)finish()})
 }
 window.addEventListener('resize',apply)
 return {apply,editor,desktopWidgets,sheetInset,transition,setupWidgets,syncSize,cancelGesture:()=>finish()}
})()
