function landscape(mode){
const night=mode==='night',dawn=mode==='dawn'
const c=document.querySelector('#land'),w=c.width=2400,h=c.height=1500,x=c.getContext('2d')
let s=81182
const rand=()=>((s=Math.imul(s,1664525)+1013904223>>>0)/4294967296)
const rgb=(a,b,v)=>'rgb('+a.map((n,i)=>Math.round(n+(b[i]-n)*v)).join(',')+')'
function grad(start,end,colors){const g=x.createLinearGradient(0,start,0,end);colors.forEach((k,i)=>g.addColorStop(i/(colors.length-1),k));return g}
x.fillStyle=grad(0,1200,night?['#070e2b','#182f64','#585892','#cc98a7']:dawn?['#574386','#9c72ab','#f2afad','#ffe4bc']:['#1b528e','#418dd0','#90c9f0','#fbdac3'])
x.fillRect(0,0,w,h)
if(night)for(let i=0;i<800;i++){x.fillStyle='rgba(225,239,255,'+(rand()*.8)+')';x.beginPath();x.arc(rand()*w,rand()*950,rand()**4*1.7+.45,0,7);x.fill()}
const sy=night?385:832,sx=night?1850:545
let light=x.createRadialGradient(sx,sy,3,sx,sy,night?340:1100)
light.addColorStop(0,night?'#b2caff66':'#fff1ceee');light.addColorStop(.44,night?'#8bc2ff12':'#ffdcc178');light.addColorStop(1,'#fff4d400')
x.fillStyle=light;x.fillRect(0,0,w,h)
x.fillStyle=night?'#f7f6ef':'#fff8e1';x.beginPath();x.arc(sx,sy,night?48:76,0,7);x.fill()
function noise(scale){
 const pts=Array.from({length:Math.ceil(w/scale)+2},rand)
 return i=>{let a=i/scale,b=Math.floor(a),t=a-b;return pts[b]*(1-t)+pts[b+1]*t-.5}
}
const haze=night?[116,118,173]:dawn?[212,157,177]:[153,194,227],deep=night?[6,12,39]:dawn?[31,34,77]:[8,41,80]
for(let n=0;n<8;n++){
 const A=[370,135,62,24,10,3].map(noise), ridge=[]
 for(let i=0;i<=w;i++){
  const a=i/w, b=Math.abs(a-.48)*2
  const k=A.reduce((u,g,j)=>u+g(i)*[190,84,45,21,11,6][j],0)
  const depth=n/7
  const top=949+n*74-b**1.35*(315-14*n)+Math.sin(n*2.54+a*5)*b*114+(k*(.35+b*.75))
  ridge.push(top)
 }
 const y=Math.min(...ridge)
 x.beginPath();x.moveTo(0,h);ridge.forEach((p,i)=>x.lineTo(i,p));x.lineTo(w,h);x.closePath()
 const t=n/7
 x.fillStyle=grad(y,y+435,[rgb(haze,deep,Math.min(1,.04+1.02*t)),rgb(haze,deep,Math.max(0,t-.22))]);x.fill()
 if(n>=4){
 x.fillStyle=rgb(haze,deep,Math.min(1,.1+t))
 for(let i=0;i<w;i+=2){
 const r=(n-3)**1.7*(.36+3.6*rand()**2),b=ridge[i]+4
 x.beginPath();x.moveTo(i-r*.18,b);x.lineTo(i,b-r);x.lineTo(i+r*.2,b);x.fill()
 }}
}
let a=x.getImageData(0,0,w,h);for(let i=0;i<a.data.length;i+=4){const v=rand()*6-3;a.data[i]+=v;a.data[i+1]+=v;a.data[i+2]+=v}x.putImageData(a,0,0)
}
