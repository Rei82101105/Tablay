// Store the user's swatch, never a colour read from the browser or wallpaper.
const TablayAccent=(()=>{
 const presets={'#3269d9':'湖蓝','#008579':'青绿','#7653b7':'藤紫','#b8416a':'玫红','#bc5c18':'琥珀','#4d545c':'石墨'}
 const hex=rgb=>'#'+rgb.map(n=>Math.round(n).toString(16).padStart(2,'0')).join('')
 const mix=(rgb,to,t)=>rgb.map(v=>Math.round(v+(to-v)*t))
 function luminance(rgb){
  const [r,g,b]=rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
  return .2126*r+.7152*g+.0722*b
 }
 function shade(rgb,background,ratio){
  const limit=(background+.05)/ratio-.05
  if(luminance(rgb)<=limit)return rgb
  let lo=0,hi=1
  for(let i=0;i<12;i++){
   const mid=(lo+hi)/2
   if(luminance(mix(rgb,0,mid))>limit)lo=mid
   else hi=mid
  }
  return mix(rgb,0,hi)
 }
 function tones(seed){
  const rgb=seed.slice(1).match(/../g).map(c=>parseInt(c,16))
  const fill=shade(rgb,1,3),tint=mix(fill,255,.9),hover=mix(fill,255,.84)
  // The same accent label sits on both surfaces. Check it against the darker one.
  return {seed,fill:hex(fill),primary:hex(shade(rgb,1,4.5)),tint:hex(tint),
   hover:hex(hover),label:hex(shade(fill,luminance(hover),4.5))}
 }

 let last='',source='',swatch='',stop,refreshWallpaper,version=0
 function paint(seed,description=''){
  const root=document.documentElement.style
  const palette=seed?tones(seed):null
  for(const key of ['seed','fill','primary','tint','hover','label']){
   if(palette)root.setProperty('--theme-'+key,palette[key])
   else root.removeProperty('--theme-'+key)
  }
  source=description
  swatch=seed
  refresh()
 }
 // A theme may supply RGB arrays, hex, named colours or CSS functions. Only
 // opaque, normalised sRGB leaves this function. Never insert theme CSS.
 function readColor(value){
  if(Array.isArray(value))value='rgba('+value.join(',')+')'
  if(typeof value!=='string'||!value||!CSS.supports('color',value))return
  const ctx=document.createElement('canvas').getContext('2d')
  if(!ctx)return
  ctx.fillStyle='transparent'
  ctx.fillStyle=value
  ctx.fillRect(0,0,1,1)
  const [r,g,b,a]=ctx.getImageData(0,0,1,1).data
  if(a>=230)return hex([r,g,b])
 }
 function fallback(){
  // Chromium exposes a system colour, which can differ from the tab strip.
  for(const name of ['AccentColor','Highlight']){
   try{
    const color=readColor(name)
    if(color)return [color,'使用浏览器提供的系统颜色，可能与标签栏不同。']
   }catch{}
  }
  return ['','浏览器未提供主题色，暂用默认配色。']
 }
 function watch(){
  const api=globalThis.browser
  const events=new AbortController(),options={signal:events.signal}
  async function update(){
   const ticket=++version
   if(api?.theme?.getCurrent){
    try{
     const win=await api.windows?.getCurrent?.()
     if(ticket!==version)return
     const {colors}=await (win?.id!=null?api.theme.getCurrent(win.id):api.theme.getCurrent())
     if(ticket!==version)return
     for(const field of ['icons_attention','tab_line','toolbar_field_border_focus','button_background_active','frame','toolbar']){
      const value=readColor(colors?.[field])
      if(value)return paint(value,'已跟随当前窗口的浏览器主题。')
     }
    }catch{}
   }
   if(ticket===version)paint(...fallback())
  }
  const resume=()=>{if(!document.hidden)update()}
  try{api?.theme?.onUpdated?.addListener(update)}catch{}
  window.addEventListener('focus',resume,options)
  window.addEventListener('pageshow',resume,options)
  document.addEventListener('visibilitychange',resume,options)
  for(const q of ['(prefers-color-scheme: dark)','(forced-colors: active)']){
   matchMedia(q).addEventListener?.('change',resume,options)
  }
  stop=()=>{
   ++version
   events.abort()
   try{api?.theme?.onUpdated?.removeListener(update)}catch{}
  }
  update()
 }
 function sync({mode,color}){
  const key=mode+color
  if(last===key)return
  last=key
  stop?.()
  stop=null
  paint(mode==='custom'?color:'')
  if(mode==='browser')watch()
  if(mode==='wallpaper'){
   const ink=document.getElementById('pages')&&!window.frameElement?.tablaySession?updatePaperInk:undefined
   const watcher=WallpaperPalette.watch(PaperMedia.palette,seed=>
    paint(seed,'视频播放时每隔几秒取色。无法读取时使用预设配色。'),ink)
   refreshWallpaper=watcher.refresh
   stop=()=>{refreshWallpaper=null;watcher.stop()}
  }
 }
 function row(){
  const choices=Object.entries(presets).map(([color,title])=>
   '<button type="button" data-swatch="'+color+'" title="'+title+'" aria-label="'+title+'"></button>').join('')
  return '<div class="prefRow" id="accentRow"><div><b>主题色</b><p id="accentHint" aria-live="polite" hidden></p></div>'+
   '<div class="accentValue"><span id="accentSample" aria-hidden="true"></span>'+
   '<select id="accentMode" aria-label="主题色" aria-describedby="accentHint"><option value="default">默认</option><option value="browser">跟随浏览器</option><option value="wallpaper">跟随壁纸</option><option value="custom">自定义</option></select></div>'+
   '<div id="accentTools" hidden><div id="accentChoices" role="group" aria-label="预设颜色">'+choices+'</div>'+
   '<div class="accentInputs"><input id="accentPicker" type="color" aria-label="选择颜色" title="选择颜色">'+
   '<input id="accentHex" type="text" aria-label="十六进制颜色" maxlength="7" spellcheck="false" autocomplete="off">'+
   '<button type="button" id="accentDropper" title="从屏幕取色" aria-label="从屏幕取色" hidden><svg class="uiIcon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M8 6l6 6m-5-5 5-5a2.83 2.83 0 0 1 4 4l-5 5M9 8l-6 6-1 4 4-1 6-6"/></svg></button></div></div></div>'
 }
 function hint(text){
  const note=document.getElementById('accentHint')
  if(note.textContent!==text)note.textContent=text
  note.hidden=!text
 }
 function refresh(){
  const panel=document.getElementById('accentRow')
  if(!panel)return
  const {mode,color}=state.uiAccent
  const custom=mode==='custom'
  panel.querySelector('#accentMode').value=mode
  panel.querySelector('#accentTools').hidden=!custom
  panel.querySelector('#accentSample').hidden=custom
  panel.querySelector('#accentSample').style.backgroundColor=swatch||''
  panel.querySelector('#accentHex').value=color.toUpperCase()
  panel.querySelector('#accentPicker').value=color
  for(const b of panel.querySelectorAll('[data-swatch]')){
   b.setAttribute('aria-pressed',b.dataset.swatch===color)
  }
  // Both custom hints occupy the same space so swatches stay under the pointer.
  hint(source||(custom?(tones(color).primary!==color?'已加深按钮和文字。':'请选择或输入色值。'):''))
 }
 function bind(content){
  const panel=content.querySelector('#accentRow')
  function apply(mode,color=state.uiAccent.color){
   state.uiAccent={mode,color}
   commitView(()=>sync(state.uiAccent))
   refresh()
  }
  for(const b of panel.querySelectorAll('[data-swatch]')){
   b.style.setProperty('--swatch',b.dataset.swatch)
   b.onclick=()=>apply('custom',b.dataset.swatch)
  }
  const picker=panel.querySelector('#accentPicker'),field=panel.querySelector('#accentHex')
  panel.querySelector('#accentMode').onchange=e=>apply(e.target.value)
  picker.onchange=()=>apply('custom',picker.value)
  field.onchange=()=>{
   let value=field.value.trim().replace(/^#/,'').toLowerCase()
   if(/^[0-9a-f]{3}$/.test(value))value=value.replace(/./g,'$&$&')
   if(/^[0-9a-f]{6}$/.test(value))apply('custom','#'+value)
   else{refresh();hint('请用三或六位色码。')}
  }
  field.onkeydown=e=>{
   if(!['Escape','Enter'].includes(e.key)||e.isComposing)return
   e.preventDefault()
   e.stopPropagation()
   if(e.key==='Escape')refresh()
   field.blur()
  }
  const dropper=panel.querySelector('#accentDropper')
  dropper.hidden=!globalThis.EyeDropper
  dropper.onclick=async()=>{
   const previous=state.uiAccent
   try{
    const {sRGBHex}=await new EyeDropper().open()
    if(panel.isConnected&&studio.open&&previous===state.uiAccent&&/^#[0-9a-f]{6}$/i.test(sRGBHex))apply('custom',sRGBHex.toLowerCase())
   }catch(e){
    if(e.name!=='AbortError'&&panel.isConnected)hint('取色失败，请重试。')
   }
  }
  refresh()
 }
 return {sync,row,bind,tones,wallpaperChanged(){refreshWallpaper?.()}}
})()
