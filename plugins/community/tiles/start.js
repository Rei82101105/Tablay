// Animate only the four panes. The hit area stays still, even when the
// shortcut is tapped again before the previous bounce has settled.
function pulseTileStart(){
 const panes=$('#tileStart .startPanes')
 if(!panes||!motionEnabled())return
 for(const animation of panes.getAnimations())animation.cancel()
 panes.animate([[0,1],[42,.9],[85,.82],[165,.82],[255,1],[320,1.07],[415,1.025],[540,1]]
  .map(([time,scale])=>({offset:time/540,transform:'scale('+scale+')'})),540)
}
// One stationary Start target lives outside both desktop renderers. It
// survives the switch and stays clickable while the other view is entering.
function tileReturnTarget(){
 // A second press can arrive before the first switch has committed.
 const current=currentStyleId()
 const previous=current==='tiles'?state.returnLayout:current
 return Core.canView(state,previous)?previous:'minimal'
}
function toggleTileStart(){
 const target=requestedStyleId()==='tiles'?tileReturnTarget():'tiles'
 return view(target!=='minimal',target)
}
function startMode(layout){
 return state.tileStartModes?.[layout]||(['minimal','tiles'].includes(layout)?'show':'hide')
}
function syncTileStart(){
 let start=$('#tileStart')
 const open=state.full&&state.layout==='tiles'
 const mode=startMode(currentStyleId())
 if(privateHost||!Core.canView(state,'tiles')||state.tileStartDisabled||mode==='off'){
  start?.remove()
  return
 }
 if(!start){
  start=document.createElement('button')
  start.id='tileStart'
  // Each pane has a distinct diagonal gradient. Keep the cross transparent
  // and round only the four outside corners of the 40-unit silhouette.
  start.innerHTML=`<svg aria-hidden="true" viewBox="0 0 40 40">
   <defs>
    <linearGradient id="startNW" x2="102%" y2="98%"><stop stop-color="#4fd4ff"/><stop offset="1" stop-color="#24a2e9"/></linearGradient>
    <linearGradient id="startNE" x2="105%" y2="95%"><stop stop-color="#2fafee"/><stop offset="1" stop-color="#0c84da"/></linearGradient>
    <linearGradient id="startSW" x2="102%" y2="98%"><stop stop-color="#27a6e9"/><stop offset=".92" stop-color="#0078d3"/></linearGradient>
    <linearGradient id="startSE" x2="100%" y2="100%"><stop stop-color="#0f89dd"/><stop offset=".96" stop-color="#0078d3"/></linearGradient>
   </defs>
   <g class="startPanes">
    <path fill="url(#startNW)" d="M2 0H19V19H0V2A2 2 0 0 1 2 0Z"/>
    <path fill="url(#startNE)" d="M21 0H38A2 2 0 0 1 40 2V19H21Z"/>
    <path fill="url(#startSW)" d="M0 21H19V40H2A2 2 0 0 1 0 38Z"/>
    <path fill="url(#startSE)" d="M21 21H40V38A2 2 0 0 1 38 40H21Z"/>
   </g>
  </svg>`
  // No hover on touch screens. A tap at the hidden edge reveals the
  // button first so an accidental touch never changes desktop.
  let hideTimer,touch=false
  start.onpointerdown=e=>{
   touch=e.pointerType==='touch'
   if(!touch&&e.isPrimary&&e.button===0)pulseTileStart()
  }
  start.onclick=e=>{
   if(touch&&e.detail&&start.dataset.mode==='hide'&&!start.hasAttribute('data-exposed')){
    start.setAttribute('data-exposed','')
    hideTimer=setTimeout(()=>start.removeAttribute('data-exposed'),2600)
    return
   }
   if(touch||!e.detail)pulseTileStart()
   touch=false
   clearTimeout(hideTimer)
   start.removeAttribute('data-exposed')
   toggleTileStart()
  }
  document.body.append(start)
 }
 start.dataset.mode=mode
 start.removeAttribute('data-exposed')
 const name=open&&Core.desktopFor(tileReturnTarget())?.name
 start.setAttribute('aria-label',start.title=open?'切回'+(name||'极简'):'打开磁贴桌面')
 start.setAttribute('aria-pressed',String(open))
}
function bindTileStartModes(){
 const layout=$('#tileStartLayout'),row=$('#tileStartOptions'),hint=$('#tileStartHint')
 const modeSelect=row.querySelector('[name=tileStartMode]'),toggle=$('#showTileStart')
 const touch=matchMedia('(pointer:coarse)').matches
 for(const item of styles())layout.add(new Option(item.name,item.layout))
 layout.value=currentStyleId()
 function refresh(){
  const mode=startMode(layout.value)
  modeSelect.value=mode
  toggle.checked=!state.tileStartDisabled
  row.hidden=!toggle.checked
  $('#tileStartOffNote').hidden=toggle.checked
  const text={
   edge:touch?'轻触左侧露出的图标即可切换。':'指针靠近左侧时，图标会滑出。',
   hide:touch?'轻触左侧边缘中部唤出图标，再点一次切换。':'鼠标移到左侧边缘中部或按 Tab 聚焦时显示。',
   off:'此桌面不显示图标，也不响应边缘操作。'
  }[mode]
  hint.hidden=!text
  hint.textContent=text||''
 }
 toggle.onchange=()=>{
  if(toggle.checked)delete state.tileStartDisabled
  else state.tileStartDisabled=true
  commitView(syncTileStart)
  refresh()
 }
 layout.onchange=refresh
 modeSelect.onchange=()=>{
  state.tileStartModes={...state.tileStartModes,[layout.value]:modeSelect.value}
  commitView(syncTileStart)
  refresh()
 }
 refresh()
}
function tileStartOptions(){
 const reveal=matchMedia('(pointer:coarse)').matches?'轻触显示':'悬停显示'
 return '<label class="prefRow"><span><b>显示开始图标</b><small id="tileStartOffNote" hidden>所有桌面都隐藏图标，切换快捷键不受影响。</small></span>'+
  '<input type="checkbox" role="switch" aria-label="显示开始图标" id="showTileStart"></label>'+
  '<div id="tileStartOptions" class="prefRow">'+
  '<div><b>显示方式</b><select id="tileStartLayout" aria-label="设置开始图标的桌面"></select></div>'+
  '<select name="tileStartMode" aria-label="开始图标显示方式" aria-describedby="tileStartHint">'+
  '<option value="show">始终显示</option><option value="edge">贴边半隐</option><option value="fade">半透明</option>'+
  '<option value="hide">'+reveal+'</option><option value="off">完全隐藏</option></select>'+
  '<p id="tileStartHint" role="status" hidden></p></div>'
}
