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
 function arrange(root,clock,search,display){
  const p=state.minimal,w=innerWidth,h=innerHeight,edge=Math.min(16,w*.035)
  typography(root,p,'time')
  typography(root,p,'date')
  const barWidth=Math.min(w-edge*2,p.searchWidth)
  const barHeight=Math.min(p.searchHeight,Math.max(38,h*.25))
  const top=Math.min(72,h*.13),bottom=state.music||!display?Math.min(83,h*.17):12
  const gap=Math.min(18,h*.035)
  const room=Math.max(1,h-top-bottom-barHeight-gap)
  const scale=Math.min(1,(w-edge*2)/Math.max(1,clock.offsetWidth),room/Math.max(1,clock.offsetHeight))
  const cw=clock.offsetWidth*scale,ch=clock.offsetHeight*scale
  const cx=clamp(w*p.clockX/100,edge+cw/2,w-edge-cw/2)
  let cy=clamp(h*p.clockY/100,top+ch/2,h-bottom-ch/2)
  const sx=clamp(w*p.searchX/100,edge+barWidth/2,w-edge-barWidth/2)
  let sy=clamp(h*p.searchY/100,top+barHeight/2,h-bottom-barHeight/2)
  // Prevent a large clock from covering the input. Keep the requested
  // percentages in storage so a temporary resize never rewrites the layout.
  const separation=(ch+barHeight)/2+gap
  if(display&&Math.abs(cx-sx)<(cw+barWidth)/2+gap&&Math.abs(cy-sy)<separation){
   if(p.clockY<=p.searchY){
    sy=Math.min(cy+separation,h-bottom-barHeight/2)
    cy=sy-separation
   }else{
    sy=Math.max(cy-separation,top+barHeight/2)
    cy=sy+separation
   }
  }
  for(const [k,v] of Object.entries({'clock-x':cx,'clock-y':cy,'bar-x':sx,'bar-y':sy,
   'bar-width':barWidth,'bar-height':barHeight,'field-size':clamp(barHeight*.31,14,20)})){
   root.style.setProperty('--'+k,v+'px')
  }
  root.style.setProperty('--clock-scale',scale)
  search.classList.toggle('above',sy>h*.55)
  search.classList.toggle('compactBar',barWidth<450)
  if(root!==$('main'))return
  // Only continuous layouts need a single unobstructed scrolling area.
  if(state.snapGrid&&state.layout==='tablet'&&desktopGrid().capacity){
   root.style.removeProperty('--desk-top')
   root.style.removeProperty('--desk-bottom')
   return
  }
  const bands=[[sy-barHeight/2,sy+barHeight/2+36]]
  if(display)bands.push([cy-ch/2,cy+ch/2+16])
  let start=0,best=[0,0]
  for(const [a,b] of bands.sort((l,r)=>l[0]-r[0])){
   if(a-start-14>best[1]-best[0])best=[start,a-14]
   start=Math.max(start,b)
  }
  if(h-start>=Math.min(245,h*.38)||h-start>=best[1]-best[0])best=[start,h]
  root.style.setProperty('--desk-top',best[0]+'px')
  root.style.setProperty('--desk-bottom',Math.max(0,h-best[1])+'px')
 }
 function apply(){
  arrange($('main'),$('#clock'),$('main form'),state.clock||state.date)
  const viewport=$('#miniPreview')
  if(!viewport)return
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
  clock.hidden=!state.clock&&!state.date
  arrange(scene,clock,scene.querySelector('.miniSearch'),!clock.hidden)
  const guide=scene.querySelector('.miniGrid')
  if(!guide)return
  const grid=desktopGrid(),key=gridKey(grid)
  if(guide.dataset.layout===key)return
  guide.dataset.layout=key
  const sheets=DeskGrid.partition(grid,current().items.filter(item=>item.hidden!==state.layout))
  const sheet=sheets.find(s=>s.part===currentPart())||sheets[0]
  const taken=new Set(sheet?.items.map(item=>sheet.cells.get(item)-sheet.base))
  guide.style.width=grid.width+'px'
  guide.style.top=(grid.top+(grid.h-grid.pitch)/2)+'px'
  guide.style.gridTemplateColumns='repeat('+grid.cols+',1fr)'
  guide.style.gridAutoRows=grid.pitch+'px'
  guide.innerHTML=Array.from({length:grid.size},(_,i)=>grid.blocked.has(i)?'<i></i>':
   taken.has(i)?'<i class="taken"></i>':'<i class="empty"></i>').join('')
  $('#miniCapacity').textContent=grid.cols+' 列 × '+grid.rows+' 行 · 每屏可放 '+grid.capacity+' 个图标'
 }
 function slider(key,label){
  const [min,max]=Core.minimalRanges[key]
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
 function editor(){
  const p=state.minimal
  const on=state.clock||state.date
  content.innerHTML=`
   <div class="miniIntro">
    <span>拖动预览中的时钟或搜索框，调整它们的位置。</span>
    <button class="soft" id="miniReset">${icon('restore')}恢复默认</button>
   </div>
   <div class="miniLayout">
    <div class="miniLeft">
     <div id="miniPreview">
      <div class="miniScene">
       ${state.full&&state.snapGrid&&state.layout==='tablet'?'<div class="miniGrid" aria-hidden="true"></div>':''}
       <button class="miniClock" data-part="clock" aria-label="移动时钟和日期"><span class="miniTime"></span><span class="miniDate"></span></button>
       <button class="miniSearch" data-part="search" aria-label="移动搜索框">
        <span class="miniEngine">${$('#engine').innerHTML}</span><span class="miniText">${esc(q.placeholder)}</span>
        ${state.omni?icon('group'):''}${icon('lens')}
       </button>
      </div>
     </div>
     ${state.full&&state.snapGrid&&state.layout==='tablet'?'<p id="miniCapacity"></p>':''}
     <div class="miniPosition">
      <div class="miniCaption"><b>位置</b><button id="miniCenter">${icon('layout')}水平居中</button></div>
      ${['clock','search'].map(id=>'<div data-for="'+id+'">'+slider(id+'X','水平')+slider(id+'Y','垂直')+'</div>').join('')}
     </div>
    </div>
    <div class="miniControls">
     <div class="miniTabs">
      <button id="mini-clock">${icon('time')}时钟与日期</button>
      <button id="mini-search">${icon('lens')}搜索框</button>
     </div>
     <div data-for="clock">
      ${!state.clock||!state.date?'<p>部分内容已隐藏。<button data-plugin="clock">调整显示</button></p>':''}
      <div class="miniCard"><b>时间</b>${slider('timeSize','字号')}${fontRow('time','时间')}</div>
      <div class="miniCard"><b>日期</b>${slider('dateSize','字号')}${fontRow('date','日期')}</div>
     </div>
     <div data-for="search">
      <div class="miniCard"><b>尺寸</b>${slider('searchWidth','宽度')}${slider('searchHeight','高度')}</div>
     </div>
     <p>极简和桌面共用这套布局。可用方向键微调位置。</p>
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
  function update(){
   for(const f of fields){
    const key=f.dataset.value
    if(f.value!==String(p[key]))f.value=p[key]
    if(f.type==='range')f.nextElementSibling.textContent=p[key]+(/[XY]$/.test(key)?'%':' px')
    if(f.tagName==='SELECT')f.nextElementSibling.hidden=f.value!=='custom'
   }
   apply()
   scheduleDeskLayout()
  }
  function select(part){
   selected=part
   for(const b of preview.querySelectorAll('[data-part]')){
    const active=b.dataset.part===part
    b.setAttribute('aria-pressed',active)
    $('#mini-'+b.dataset.part).setAttribute('aria-pressed',active)
   }
   for(const card of content.querySelectorAll('[data-for]'))card.hidden=card.dataset.for!==part
  }
  $('#mini-clock').onclick=()=>select('clock')
  $('#mini-search').onclick=()=>select('search')
  $('#miniCenter').onclick=()=>{p[selected+'X']=50;update();save()}
  $('#miniReset').onclick=()=>{
   Object.assign(p,Core.minimalDefaults())
   update();save()
  }
  for(const field of fields){
   field.oninput=()=>{
    if(field.type==='text'&&!Core.validFamily(field.value)){
     statusText('请填写字体名称',true)
     return
    }
    p[field.dataset.value]=field.type==='range'?field.valueAsNumber:field.value
    update()
   }
   field.onchange=()=>{update();save()}
  }
  for(const tile of preview.querySelectorAll('[data-part]')){
   const id=tile.dataset.part
   let start
   const move=(x,y)=>{
    p[id+'X']=clamp(Math.round(x),0,100)
    p[id+'Y']=clamp(Math.round(y),0,100)
    update()
   }
   tile.onclick=()=>select(id)
   tile.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return
    e.preventDefault();select(id)
    move(p[id+'X']+Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft'),
         p[id+'Y']+Number(e.key==='ArrowDown')-Number(e.key==='ArrowUp'))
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
    move(100*(e.clientX-r.x-start.dx)/r.width,100*(e.clientY-r.y-start.dy)/r.height)
   }
   tile.onlostpointercapture=()=>{
    start=null
    preview.classList.remove('moving')
    save()
   }
  }
  select(selected)
  update()
 }
 window.addEventListener('resize',apply)
 return {apply,editor}
})()
