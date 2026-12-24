// This script runs in the head, before the browser can paint the body.
// Use palette colours only. Never put a stored URL or CSS string into styles.
let startupPaper
try{
 const raw=localStorage.getItem('tablay.config.v1')
 const data=JSON.parse(raw)
 const palette=Core.palettes.get(data?.mode)
 if(palette){
  const {colors,group}=palette
  const shade=data.mode==='breeze'?data.breezeShade??0:data.shade
  const alpha=group==='无壁纸'||!Number.isFinite(shade)?0:Math.min(1,Math.max(0,shade/100))
  const rgb=(colors[1]||colors[0]).slice(1).match(/../g)
   .map((v,i)=>Math.round(parseInt(v,16)*(1-alpha)+[4,16,39][i]*alpha))
  document.documentElement.style.setProperty('--startup-paper','rgb('+rgb.join(',')+')')
  startupPaper={raw,data}
 }
}catch{} // Normal validation and recovery still run at boot.
function landscape(mode,canvas=document.querySelector('#land'),preview=false){
 const {colors}=Core.palettes.get(mode)
 const flat=colors.length===1
 const w=canvas.width=flat?1:preview?320:1600,h=canvas.height=flat?1:preview?200:1000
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
 // Leave a quiet field behind the clock and labels.
 for(const [x,y,r,color] of [[.02,.83,.65,colors[3]],[.94,.18,.61,colors[4]],[.82,1.14,.51,colors[5]]]){
  const g=c.createRadialGradient(x*w,y*h,0,x*w,y*h,r*w)
  g.addColorStop(0,color+'ba')
  g.addColorStop(.5,color+'59')
  g.addColorStop(1,color+'00')
  c.fillStyle=g
  c.fillRect(0,0,w,h)
 }
}
const shadeKey=()=>!state.bg&&state.mode==='breeze'?'breezeShade':'shade'
function applyWallpaperTone(){
 const shade=state[shadeKey()]??0
 const {group}=Core.palettes.get(state.mode)
 const flat=!state.bg&&group==='无壁纸'
 const light=!state.bg&&(group==='浅色'||group==='明亮')
 document.body.classList.toggle('breezePaper',!state.bg&&state.mode==='breeze')
 document.body.classList.toggle('plainPaper',flat)
 document.body.classList.toggle('lightPaper',light)
 document.body.classList.toggle('darkInk',flat?state.mode==='white':light&&shade<(group==='明亮'?30:43))
 document.body.style.setProperty('--veil',shade/100)
}
