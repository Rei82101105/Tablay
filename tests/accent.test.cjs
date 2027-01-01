const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const path=require('node:path')
const lite=require('../kernel/core.js')
const full=require('../src/core.js')

for(const [label,core] of [['Full',full],['Lite',lite]]){
 test(label+' reads legacy appearance and validates a portable accent without CSS input',()=>{
  const original=core.initial()
  const older={...original}
  delete older.uiAccent
  assert.deepEqual(core.validate(older,{}).uiAccent,{mode:'default',color:'#3269d9'})
  for(const mode of ['default','browser','wallpaper','custom']){
   const uiAccent={mode,color:'#EC8D12',extra:'ignored'}
   const result=core.validate({...original,uiAccent},{})
   assert.deepEqual(result.uiAccent,{mode,color:'#ec8d12'})
   const restored=core.validate(JSON.parse(JSON.stringify(core.serialize?.(result)??result)),{})
   assert.deepEqual(restored.uiAccent,result.uiAccent)
  }
  for(const uiAccent of [null,'purple',[],{mode:'system',color:'#123456'}, {mode:'custom',color:'red;url(foo)'},{mode:'browser',color:'#aaa'},{mode:'wallpaper',color:'blue'},{mode:'default',color:['#abcabc']}]){
   assert.throws(()=>core.validate({...original,uiAccent},{}))
  }
 })
}
test('theme values survive importing a Lite backup into an existing full desktop',()=>{
 const state=lite.initial()
 state.uiAccent={mode:'custom',color:'#00866a'}
 const desktop=full.initial()
 const next=full.validate(lite.serialize(state),{},desktop)
 assert.deepEqual(next.uiAccent,state.uiAccent)
 assert.deepEqual(next.pages,desktop.pages)
})
function palette(){
 const js=fs.readFileSync(path.join(__dirname,'../kernel/accent.js'),'utf8')
 return vm.runInNewContext(js+'\nTablayAccent',{})
}
test('swatches keep their requested value while controls and current labels stay readable',()=>{
 const ui=palette()
 function luminance(color){
  const [r,g,b]=color.slice(1).match(/../g).map(c=>parseInt(c,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
  return .2126*r+.7152*g+.0722*b
 }
 for(const color of ['#ffffff','#ffff00','#f8f9ff','#00ee33','#000000','#eeee01','#ff4264','#737373','#7351bf','#0420ff']){
  const p=ui.tones(color)
  assert.equal(p.seed,color)
  assert.ok(1.05/(luminance(p.fill)+.05)>=3)
  assert.ok(1.05/(luminance(p.primary)+.05)>=4.5,'readable white button label on '+color)
  assert.ok((luminance(p.tint)+.05)/(luminance(p.label)+.05)>=4.5)
  assert.ok(luminance(p.hover)<luminance(p.tint),'distinct hover on '+color)
  assert.ok((luminance(p.hover)+.05)/(luminance(p.label)+.05)>=4.5,'hover label on '+color)
  assert.ok(1.05/(luminance(p.label)+.05)>=4.5)
 }
 assert.equal(ui.tones('#7351bf').fill,'#7351bf')
 assert.equal(ui.tones('#7351bf').primary,'#7351bf')
 assert.equal(ui.tones('#3269d9').primary,'#3269d9')
})
