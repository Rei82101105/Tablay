// Mobile editor shortcut. Use the same palettes, thumbnails, shade keys and
// local image format as Appearance, without opening the settings window.
const PhoneWallpaper=(()=>{
 function open(){
  if(!organizing||dlg.open||drag||opened)return
  const tiles=[...Core.palettes].map(([id,{name,group}])=>
   '<button data-paper="'+id+'" class="'+(group==='深色'||id==='black'?'deep':'')+
    '" aria-label="'+esc(name)+'" title="'+esc(name)+'" aria-pressed="'+(!state.bg&&state.mode===id)+'">'+icon('check')+'</button>')
  pop('壁纸','<div id="phoneWallSheet">'+tiles.join('')+
   '<button id="phoneWallLocal" aria-label="本地图片" title="本地图片" aria-pressed="'+!!state.bg+'">'+icon('upload')+'</button>'+
   '<input type="file" id="phoneWallFile" hidden accept="image/png,image/jpeg,image/webp">'+
   '<label>'+icon('paint')+'<input aria-label="壁纸遮罩" type="range" min="0" max="70" id="phoneWallShade"><output for="phoneWallShade"></output></label></div>')
  const owner=state,sheet=$('#phoneWallSheet'),file=$('#phoneWallFile'),local=$('#phoneWallLocal')
  const valid=()=>dlg.open&&sheet.isConnected&&organizing&&state===owner
  const savePaper=()=>{
   if(draw())dlg.close()
  }
  for(const b of sheet.querySelectorAll('[data-paper]')){
   const mode=b.dataset.paper
   b.style.backgroundImage='url('+wallpaperThumb(mode)+')'
   b.onclick=()=>{
    if(!valid())return
    if(state.mode===mode&&!state.bg)return dlg.close()
    state.mode=mode
    delete state.bg
    savePaper()
   }
  }
  const shade=$('#phoneWallShade'),out=sheet.querySelector('output')
  shade.parentElement.hidden=!state.bg&&Core.palettes.get(state.mode).group==='无壁纸'
  shade.value=state[shadeKey()]??0
  out.value=shade.value+'%'
  shade.oninput=()=>{
   if(!valid())return
   const key=shadeKey(),prior=state[key]
   state[key]=Number(shade.value)
   out.value=shade.value+'%'
   applyWallpaperTone()
   if(prior==null)delete state[key]
   else state[key]=prior
  }
  shade.onchange=()=>{
   if(!valid())return
   state[shadeKey()]=Number(shade.value)
   commitView(applyWallpaperTone)
  }
  if(state.bg){
   const preview=document.createElement('img')
   preview.alt='';preview.src=state.bg
   local.firstElementChild.replaceWith(preview)
  }
  local.onclick=()=>file.click()
  file.onchange=async()=>{
   const input=file.files[0]
   if(!input||!valid())return
   file.value=''
   local.disabled=true
   try{
    const data=await wallpaperImage(input)
    if(!valid())return
    state.bg=data
    savePaper()
   }catch{
    if(valid())reportSaveError('图片读取失败，请换一张图片。')
   }finally{local.disabled=false}
  }
  function dismiss(e){
   if(e.target!==dlg||!valid())return
   const r=dlg.getBoundingClientRect()
   if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dlg.close()
  }
  dlg.addEventListener('click',dismiss)
  dlg.addEventListener('close',()=>{
   dlg.removeEventListener('click',dismiss)
   if(!dlg.open&&sheet.isConnected){
    sheet.remove()
    applyWallpaperTone()
   }
  },{once:true})
 }
 return {open}
})()
