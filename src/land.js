function landscape(mode,canvas=document.querySelector('#land'),preview=false){
if(mode==='coast')return coast(canvas)
const night=mode==='night',dawn=mode==='dawn'
const c=canvas,w=c.width=2400,h=c.height=1500,x=c.getContext('2d')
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
if(preview)return
let a=x.getImageData(0,0,w,h);for(let i=0;i<a.data.length;i+=4){const v=rand()*6-3;a.data[i]+=v;a.data[i+1]+=v;a.data[i+2]+=v}x.putImageData(a,0,0)
}
function coast(canvas){
 const w=canvas.width=2000,h=canvas.height=1250,c=canvas.getContext('2d')
 let seed=144
 const rnd=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296)
 function gradient(y1,y2,stops){
  const g=c.createLinearGradient(0,y1,0,y2)
  for(const [offset,color] of stops)g.addColorStop(offset,color)
  return g
 }
 function glow(x,y,r,center,end){
  const g=c.createRadialGradient(x,y,0,x,y,r)
  g.addColorStop(0,center);g.addColorStop(1,end)
  c.fillStyle=g;c.fillRect(0,0,w,h)
 }
 const horizon=868
 c.fillStyle=gradient(0,horizon,[[0,'#101e4b'],[.4,'#335c99'],[.7,'#7496ce'],[.86,'#b0b5df'],[.96,'#efa498'],[1,'#ffc095']])
 c.fillRect(0,0,w,horizon)
 glow(1560,864,840,'#ffa59c99','#ffa89b00')
 for(let i=0;i<1250;i++){
  const x=rnd()*w,y=rnd()*720
  const size=rnd()**6*2+.42
  c.fillStyle='rgba(250,252,255,'+((1-y/700)*(.2+.68*rnd()))+')'
  c.fillRect(x,y,size,size)
 }
 glow(1610,242,164,'#e9eeff44','#e9eeff00')
 c.fillStyle='#fff4dd';c.beginPath()
 c.arc(1610,242,53,0,Math.PI*2);c.fill()
 const cloud=(x,y,length,height)=>{
  for(let j=0;j<100;j++){
   const t=rnd(),s=rnd()*.24+.05
   c.fillStyle='rgba(255,220,210,'+rnd()*.044+')'
   c.beginPath();c.ellipse(x+t*length,y+height*(t*.45+rnd()*.36),s*length,rnd()*height*Math.sin(t*Math.PI)*.37,.022,0,Math.PI*2);c.fill()
  }
 }
 for(const args of [[-80,610,690,29],[1350,708,550,18],[1070,779,680,9],[100,740,450,16],[1610,450,580,18]])cloud(...args)
 c.fillStyle=gradient(horizon,h,[[0,'#b597b4'],[.15,'#5777ac'],[.53,'#224980'],[1,'#0d244a']])
 c.fillRect(0,horizon,w,h-horizon)
 for(let i=0;i<7200;i++){
  const y=rnd()**2*(h-horizon),x=rnd()*w,bright=Math.abs(x-1610)<rnd()*(45+y*.6)
  c.fillStyle=bright?'rgba(255,214,177,'+(.06+rnd()*.24)+')':'rgba(204,217,248,'+rnd()*.12+')'
  c.fillRect(x,y+horizon,(3+rnd()*41)*(y+70)/290,.7+rnd()*1.3)
 }
 function ridge(knots,base,top,bottom,rough,trees=0){
  const n=Array.from({length:48},()=>rnd()-.5)
  const terrain=x=>n.reduce((a,v,i)=>a+v*Math.sin(x/(i*1.6+1)+i*19.32)/(1+i*.13),0)
  let k=1,noise=0
  c.fillStyle=gradient(base-300,base,[[0,top],[1,bottom]])
  c.beginPath();c.moveTo(0,base)
  for(let i=0;i<=w;i+=2){
   while(i>knots[k][0])k++
   const [x1,y1]=knots[k-1],[x2,y2]=knots[k]
   const t=(i-x1)/(x2-x1)
   noise=noise*.84+(rnd()-.5)*rough*.36
   const y=y1+(y2-y1)*t+rough*terrain(i)*.43+noise
   c.lineTo(i,Math.min(base,y-(trees?rnd()**2*trees:0)))
  }
  c.lineTo(w,base);c.fill()
 }
 ridge([[0,570],[420,712],[580,660],[910,822],[1160,755],[1300,806],[1450,834],[1730,663],[1840,719],[2000,620]],870,'#626fa7','#9986a8',9)
 ridge([[0,644],[310,600],[680,797],[980,835],[1150,798],[1410,860],[1610,829],[1760,769],[1900,806],[2000,715]],881,'#455d93','#666795',9)
 ridge([[0,490],[156,643],[240,680],[360,654],[593,799],[788,830],[870,868],[1180,907],[1460,936],[2000,936]],935,'#27477d','#3a5386',10,6)
 ridge([[0,895],[1500,892],[1700,851],[1900,690],[2000,639]],890,'#233d6b','#354b79',8,7)
 ridge([[0,796],[136,779],[310,913],[438,904],[616,971],[768,991],[1150,1070],[2000,1090]],1066,'#183967','#24436f',8,13)
 ridge([[0,1110],[950,1118],[1190,1055],[1510,984],[1650,981],[1830,862],[2000,810]],1100,'#132953','#1b3966',8,20)
 ridge([[0,930],[110,970],[380,1104],[535,1122],[760,1280],[1060,1300],[1750,1108],[2000,951]],1250,'#0c2346','#081b36',10,38)
}
