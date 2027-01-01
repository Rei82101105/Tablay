const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const source=readFileSync(require.resolve('../plugins/community/tiles/live-groups.js'),'utf8')

function session(effect,order='wave',count=4){
 let next,now=0,ready=0,done=0,cutout=''
 const make=()=>({style:{},classList:{add(){},remove(){}},getBoundingClientRect(){return {left:0,top:0}},setAttribute(){},insertBefore(){},remove(){}})
 const run=runInNewContext(source+';paintLiveTiles',{
  document:{createElement:make,hidden:false},make,performance:{now:()=>now},
  requestAnimationFrame(fn){next=fn;return 1},cancelAnimationFrame(){next=null},clearTimeout
 })
 const cells=Array.from({length:count},(_,i)=>({x:i*100,y:0,w:95,h:95,radius:4,pin:make()}))
 const stop=run({root:make(),section:make(),live:{source:'wallpaper',effect,order},
  geometry:{left:0,top:0,width:count*100,height:100,cells},cut:(_,s)=>cutout=s,motion:()=>true,ready:()=>ready++})
 return {
  frame(t){now=t;const f=next;next=null;f?.(t);return JSON.stringify([cutout,cells.map(c=>Object.values(c.pin.style).filter(Boolean))])},
  reverse(quick){stop.reverse(()=>done++,quick)},
  state:()=>({ready,done,scheduled:!!next,cutout})
 }
}
for(const effect of ['cube','flip','left','right','up','down','blinds','fade']){
 test(effect+' returns along the same path, including interrupted wave fronts',()=>{
  const duration=effect==='fade'?440:600,total=duration+360
  for(const end of [total,300,480]){
   const a=session(effect)
   a.frame(0)
   const early=a.frame(end/4),middle=a.frame(end/2)
   a.frame(end)
   a.reverse(false)
   a.reverse(true)
   assert.equal(a.frame(end*1.5),middle)
   assert.equal(a.frame(end*1.75),early)
   a.frame(2*end)
   assert.deepEqual(a.state(),{ready:Number(end===total),done:1,scheduled:false,cutout:''})
  }
 })
}
test('wave/sequence finish together for differently sized groups and return quickly on hover',()=>{
 for(const [order,t] of [['wave',960],['sequence',1080],['together',600]]){
  for(const n of [2,18,82]){
   const a=session('cube',order,n)
   a.frame(0);a.frame(t-1)
   assert.equal(a.state().ready,0)
   a.frame(t);assert.equal(a.state().ready,1)
   a.reverse(true)
   a.frame(t+120);assert.equal(a.state().done,0)
   a.frame(t+240);assert.equal(a.state().done,1)
  }
 }
})
