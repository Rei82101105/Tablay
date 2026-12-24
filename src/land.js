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
function applyWallpaperTone(){
 const {group}=Core.palettes.get(state.mode)
 const flat=!state.bg&&group==='无壁纸'
 const light=!state.bg&&(group==='浅色'||group==='明亮')
 document.body.classList.toggle('plainPaper',flat)
 document.body.classList.toggle('lightPaper',light)
 document.body.classList.toggle('darkInk',flat?state.mode==='white':light&&state.shade<(group==='明亮'?30:43))
 document.body.style.setProperty('--veil',state.shade/100)
}
