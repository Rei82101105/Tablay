'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const {join}=require('node:path')
const scripts=['clip','bank'].map(n=>readFileSync(join(__dirname,'../plugins/wallengine/'+n+'.js'),'utf8'))
const realm={Blob,TextDecoder}
const bank=runInNewContext(scripts.join('\n')+'\nSceneBank',realm)
function u(n){
 const b=Buffer.alloc(4)
 b.writeUInt32LE(n)
 return b
}
function project(script,extra={},objects=[]){
 const scene=JSON.stringify({objects:[{angles:{script}},...objects]})
 const files={'scene.json':scene,...extra}
 const header=[u(8),'PKGV0025',u(Object.keys(files).length)]
 let offset=0
 for(const [path,data] of Object.entries(files)){
  header.push(u(path.length),path,u(offset),u(Buffer.byteLength(data)))
  offset+=Buffer.byteLength(data)
 }
 return new Blob([...header,...Object.values(files)])
}
const meta={general:{properties:{bgm_select:{type:'combo',value:'off',
 options:['off','night','day','escape','bad','sounds/direct.mp3'].map(value=>({value}))}}}}
test('reads local playlists without running author scripts or selecting undeclared files',async()=>{
 const script='globalThis.ran=true; const BGM_FILES = {"night":"sounds/a.ogg","escape":"../escape.mp3","bad":"bad.exe","hidden":"hidden.wav"};'
 const files={'sounds/a.ogg':'test','../escape.mp3':'bad','bad.exe':'bad','hidden.wav':'test','sounds/direct.mp3':'test'}
 const p=await bank.inspect(project(script,files),meta)
 assert.equal(realm.ran,undefined)
 assert.equal(p.key,'bgm_select')
 assert.deepEqual([...p.tracks.keys()].sort(),['night','sounds/direct.mp3'])
 assert.equal(p.read('../escape.mp3'),undefined)
 assert.equal(p.read('sounds/a.ogg',1),undefined)
 assert.equal(await p.read('sounds/a.ogg').text(),'test')
 assert.equal(await bank.inspect(project(script,files,[{sound:['sounds/a.ogg']}]),meta),undefined)
})
test('accepts reusable action data and skips empty, missing and invalid model rows',async()=>{
 const row={id:0,bbox:[0,0,32,40],source_canvas:[32,40],model:'models/a.json'}
 const actions=[row,{...row,id:1,model:null},{...row,id:2,bbox:[2,-1,32,40]},
  {...row,id:3,model:'models/missing.json'},{...row,id:4,model:'models/b.json'}]
 const file=project('const BANK='+JSON.stringify(actions)+';',{'models/a.json':'{}','models/b.json':'{}'})
 const p=await bank.inspect(file,{general:{properties:{clickresponse:{value:true}}}})
 assert.deepEqual([...p.actions.keys()],[0,4])
})
test('ignores JavaScript expressions and unsupported or truncated tables',async()=>{
 for(const expr of ['{"day":"sound.ogg"}.untrusted()', '{day:"sound.ogg"}','{"day":getSound()}','{"day":']){
  assert.equal(await bank.inspect(project('const TRACKS='+expr+';',{'sound.ogg':'data'}),meta),undefined)
 }
 assert.equal(await bank.inspect(new Blob(['PKG']),meta),undefined)
})
test('dance loops come from action data, stay separate from click poses and cannot execute code',async()=>{
 const row={bbox:[0,0,4,4],source_canvas:[4,4],model:'models/a.json'}
 const actions=[0,1,7,12,23].map(id=>({...row,id,duration:id>1?.5:2}))
 const script='const BANK='+JSON.stringify(actions)+'; danceFloorEligible(s){return s.rhythmic && [7,12,99].includes(s.id)}'
 const p=await bank.inspect(project(script,{'models/a.json':'{}'}),{general:{properties:{clickresponse:{value:true}}}})
 assert.deepEqual([...p.dances].map(v=>v.id),[7,12])
})
test('audible flag and midrange spectra drive motion, short gaps and notifications do not switch modes',()=>{
 const step=bank.rhythm((k,d)=>d)
 const bins=new Uint8Array(512)
 function frames(n,signal,flag=false){
  let state
  for(let i=0;i<n;i++)state=step(.04,signal,flag)
  return state.dancing
 }
 assert.equal(frames(12,bins),false)
 assert.equal(frames(1,null,true),false)
 assert.equal(frames(12,null,false),false)
 assert.equal(frames(7,null,true),true)
 assert.equal(frames(8,null),true)
 assert.equal(frames(16,null),false)
 bins[38]=170
 assert.equal(frames(7,bins),true)
 bins.fill(0)
 assert.equal(frames(26,bins),false)
})
test('custom flip interval applies only in dance mode',()=>{
 const step=bank.rhythm(k=>k==='beatflip'?'custom':250)
 let flipped=false
 for(let i=0;i<12;i++)flipped=step(.04,null,true).mirror||flipped
 assert.equal(flipped,true)
 for(let i=0;i<24;i++)flipped=step(.04,null,false).mirror
 assert.equal(flipped,false)
})

