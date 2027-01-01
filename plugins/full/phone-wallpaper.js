// Editor shortcuts share the core renderer and controls with Appearance.
const PhoneWallpaper=(()=>{
 function dismissible(sheet,onClose){
  function dismiss(e){
   if(e.target!==dlg||!sheet.isConnected)return
   const r=dlg.getBoundingClientRect()
   if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dlg.close()
  }
  dlg.addEventListener('click',dismiss)
  dlg.addEventListener('close',()=>{
   dlg.removeEventListener('click',dismiss)
   if(!dlg.open&&sheet.isConnected){
    UIMotion.afterClose(dlg,()=>sheet.remove())
    onClose?.()
   }
  },{once:true})
 }
 function open(){
  if(!organizing||dlg.open||drag||opened)return
  const tiles=[...Core.palettes].map(([id,{name,group}])=>
   '<button data-paper="'+id+'" class="'+(group==='深色'||id==='black'?'deep':'')+
    '" aria-label="'+esc(name)+'" title="'+esc(name)+'" aria-pressed="'+(!customPaper()&&state.mode===id)+'">'+icon('check')+'</button>')
  const sources=modules.filter(m=>m.paperShortcut&&enabled(m.id)),label=privateHost?'本地图片':'图片 / 视频'
  pop('壁纸','<div id="phoneWallSheet">'+tiles.join('')+
   '<button id="phoneWallLocal" aria-label="'+label+'" title="'+label+'" aria-pressed="'+!!(state.bg||state.wall&&!PaperMedia.scene(state.wall))+'">'+icon('upload')+'</button>'+
   sources.map(m=>'<button class="phoneWallSource" id="'+m.paperShortcut+'" title="'+esc(m.name)+'" aria-label="'+esc(m.name)+'">'+icon(m.symbol)+'</button>').join('')+
   '<input type="file" id="phoneWallFile" hidden accept="'+PaperMedia.accept+'">'+
   '<label>高斯模糊<input aria-label="高斯模糊" type="range" min="0" max="40" id="phoneWallBlur"><output for="phoneWallBlur"></output></label>'+
   '<label>壁纸遮罩<input aria-label="壁纸遮罩" type="range" min="0" max="70" id="phoneWallShade"><output for="phoneWallShade"></output></label></div>')
  const owner=state,sheet=$('#phoneWallSheet'),file=$('#phoneWallFile'),local=$('#phoneWallLocal')
  const valid=()=>dlg.open&&sheet.isConnected&&organizing&&state===owner
  for(const source of sources)$('#'+source.paperShortcut).onclick=()=>{
   if(!valid())return
   dlg.close();settings(source.id)
  }
  for(const b of sheet.querySelectorAll('[data-paper]')){
   const mode=b.dataset.paper
   b.style.backgroundImage=wallpaperThumb(mode)
   b.onclick=()=>{
    if(!valid())return
    if(state.mode===mode&&!customPaper()||selectPaper(mode))dlg.close()
   }
  }
  const shade=$('#phoneWallShade'),slider=$('#phoneWallBlur')
  shade.parentElement.hidden=!customPaper()&&Core.palettes.get(state.mode).group==='无壁纸'
  PaperMedia.bindEffects(shade,slider,valid)
  local.onclick=()=>file.click()
  file.onchange=async()=>{
   const input=file.files[0]
   if(!input||!valid())return
   file.value='';local.disabled=true
   try{if(await PaperMedia.local(input,valid)&&valid())dlg.close()}
   finally{local.disabled=false}
  }
  dismissible(sheet,()=>{applyWallpaperTone();PaperMedia.blur(state.wallBlur)})
 }
 return {open,dismissible}
})()
