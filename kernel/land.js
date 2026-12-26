// This script runs in the head, before the browser can paint the body.
// Use palette colours only. Never put a stored URL or CSS string into styles.
function paperGradient(mode){
 if(mode!=='silver')return ''
 const [start,end,mint,lilac]=Core.palettes.get(mode).colors
 return 'radial-gradient(ellipse at 10% 94%,'+mint+',transparent 60%),'+
  'radial-gradient(ellipse at 88% 5%,'+lilac+',transparent 50%),'+
  'linear-gradient(145deg,'+start+','+end+')'
}
function customPaper(){return !!(state.bg||state.wall)}
function paperShadeKey(data){
 if(!data.bg&&!data.wall&&(data.mode==='breeze'||data.mode==='silver'))return data.mode+'Shade'
 return 'shade'
}
let startupPaper
try{
 const raw=window===window.top?localStorage.getItem('tablay.config.v1'):null
 const data=raw===null?{mode:Core.defaultWallpaper}:JSON.parse(raw)
 const palette=Core.palettes.get(data?.mode)
 if(palette){
  const {colors,group}=palette
  const shade=data[paperShadeKey(data)]??0
  const alpha=group==='无壁纸'||!Number.isFinite(shade)?0:Math.min(1,Math.max(0,shade/100))
  const rgb=(colors[1]||colors[0]).slice(1).match(/../g)
   .map((v,i)=>Math.round(parseInt(v,16)*(1-alpha)+[4,16,39][i]*alpha))
  const gradient=!data.bg&&!data.wall&&paperGradient(data.mode)
  const veil='linear-gradient(rgba(4,16,39,'+alpha+'),rgba(4,16,39,'+alpha+'))'
  document.documentElement.style.setProperty('--startup-paper',gradient?veil+','+gradient:'rgb('+rgb.join(',')+')')
  if(raw!==null)startupPaper={raw,data}
 }
}catch{} // Normal validation and recovery still run at boot.
function wallpaperPixels(){
 const ratio=window.devicePixelRatio||1
 return {width:Math.max(1,Math.ceil(innerWidth*ratio)),height:Math.max(1,Math.ceil(innerHeight*ratio))}
}
function landscape(mode,canvas=document.querySelector('#land'),preview=false){
 const gradient=paperGradient(mode)
 canvas.style.backgroundImage=gradient
 if(gradient){
  canvas.width=canvas.height=1
  return
 }
 const {colors}=Core.palettes.get(mode)
 const flat=colors.length===1
 const size=flat?{width:1,height:1}:preview?{width:320,height:200}:wallpaperPixels()
 const w=canvas.width=size.width,h=canvas.height=size.height
 const c=canvas.getContext('2d')
 if(flat){
  c.fillStyle=colors[0]
  c.fillRect(0,0,1,1)
  return
 }
 if(mode==='breeze'){
  // Sampled sidebar colours. Keep the top cool and concentrate the warmth
  // in the bottom right, in relative coordinates for wide and tall displays.
  const base=c.createLinearGradient(0,0,0,h)
  for(const [i,stop] of [.045,.21,.46,.92].entries())base.addColorStop(stop,colors[i])
  c.fillStyle=base
  c.fillRect(0,0,w,h)
  c.scale(w,h*.45)
  const glow=c.createRadialGradient(1,2.1,0,1,2.1,1)
  glow.addColorStop(0,colors[7])
  glow.addColorStop(.18,colors[7])
  glow.addColorStop(.38,colors[6])
  glow.addColorStop(.56,colors[5])
  glow.addColorStop(.8,colors[4])
  glow.addColorStop(1,colors[4]+'00')
  c.fillStyle=glow
  c.fillRect(0,0,1,1/.45)
  return
 }
 const base=c.createLinearGradient(0,0,w*.46,h)
 base.addColorStop(0,colors[0])
 base.addColorStop(.52,colors[1])
 base.addColorStop(1,colors[2])
 c.fillStyle=base
 c.fillRect(0,0,w,h)
 for(const [x,y,r,color] of [[.02,.83,.65,colors[3]],[.94,.18,.61,colors[4]],[.82,1.14,.51,colors[5]]]){
  const g=c.createRadialGradient(x*w,y*h,0,x*w,y*h,r*w)
  g.addColorStop(0,color+'ba')
  g.addColorStop(.5,color+'59')
  g.addColorStop(1,color+'00')
  c.fillStyle=g
  c.fillRect(0,0,w,h)
 }
}
const shadeKey=()=>paperShadeKey(state)
function applyWallpaperTone(){
 const shade=state[shadeKey()]??0
 const {group}=Core.palettes.get(state.mode)
 const flat=!customPaper()&&group==='无壁纸'
 const light=!customPaper()&&(group==='浅色'||group==='明亮')
 document.body.classList.toggle('breezePaper',!customPaper()&&state.mode==='breeze')
 document.body.classList.toggle('plainPaper',flat)
 document.body.classList.toggle('lightPaper',light)
 document.body.classList.toggle('darkInk',flat?state.mode==='white':light&&shade<(group==='明亮'?30:43))
 document.body.style.setProperty('--veil',shade/100)
}
