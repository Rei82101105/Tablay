'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const {runInNewContext}=require('node:vm')
const source=['projects','discovery','preferences','video','browser','library']
 .map(name=>readFileSync(join(__dirname,'../plugins/wallengine/'+name+'.js'),'utf8')).join('\n;\n')
const clone=x=>JSON.parse(JSON.stringify(x))
const folder=(name,entries)=>({name,kind:'directory',async *values(){yield*entries},
 async queryPermission(){return 'granted'},async getDirectoryHandle(key){return entries.find(e=>e.name===key)}})
function project(name,meta,assets){
 return folder(name,Object.entries({'project.json':JSON.stringify(meta),...assets}).map(([name,body])=>({
  name,kind:'file',getFile:async()=>new File([body],name)
 })))
}
function setup(userAgent='Windows'){
 const values=new Map(),roots=[],calls=[],frames=[]
 const env={crypto,TextEncoder,TextDecoder,File,Blob,URL,AbortController,AbortSignal,setTimeout,clearTimeout,
  privateHost:false,Core:{via:false},navigator:{userAgent},state:{motion:false},
  window:{addEventListener(){}},document:{addEventListener(){}},indexedDB:{},showDirectoryPicker(){throw Error('unexpected picker')},
  matchMedia:()=>({addEventListener(){}}),devicePixelRatio:1,
  localStorage:{get length(){return values.size},key:i=>[...values.keys()][i],getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)},
  Platform:{extension:true,api:{extension:{isAllowedFileSchemeAccess:async()=>true},runtime:{getURL:x=>'ext://'+x},
   permissions:{contains:async()=>false,request:async()=>{calls.push('request')}}}},
  fetch:async url=>{calls.push(url);throw Error('unexpected request')},
  PaperMedia:{imageBlob:async file=>file.slice(0,file.size,'image/png')},
  ProjectPlayback:{configure(){},bind(){}},
  $:()=>({before(el){frames.push(el);el.onload?.()}}),
  wallpaperPixels:()=>({width:640,height:360}),
  MessageChannel:class {
   constructor(){
    const port=this.port1={close(){},postMessage(m){
     if(m.type==='capture')port.onmessage({data:{type:'poster',blob:new Blob(['frame'])}})
    }}
    this.port2={close(){},postMessage:data=>port.onmessage({data})}
   }
  }}
 env.document.createElement=tag=>{
  assert.equal(tag,'iframe')
  const frame={style:{},setAttribute(){},classList:{add(token){if(token==='weOn')frame.visible=true}},
   remove(){frame.removed=true},contentWindow:{postMessage(data,origin,[port]){
    frame.request=data;port.postMessage({type:'ready'})
   }}}
  return frame
 }
 const [lib,prefs,projects,player,steam]=runInNewContext(source+'\n;[ProjectLibrary,ProjectPrefs,WallpaperProjects,ProjectPlayer,SteamWallpapers]',env)
 projects.handles=async()=>roots
 async function record(kind='image',route='Private/landscape',label='山水',root='original'){
  const id='dir:'+root+'/'+route,key=await prefs.identify({id})
  return {label,blob:new Blob(['old media']),project:{id,key,kind,ref:{id,root,route},file:'D:/private/scene.pkg'}}
 }
 return {env,roots,calls,frames,lib,prefs,projects,player,steam,record}
}
test('a hidden page never starts speculative scene or video work after the poster arrives',async()=>{
 for(const kind of ['scene','video']){
  const {projects,player,env,record}=setup()
  const item=await record(kind)
  Object.assign(item.project,{browser:true,live:true})
  const request=new AbortController()
  let reads=0
  projects.restore=async()=>{reads++;return null}
  env.document.hidden=true
  player.prime(item,request.signal)
  request.abort()
  assert.equal(reads,0)
  env.document.hidden=false
  const visible=new AbortController()
  player.prime(item,visible.signal)
  visible.abort()
  assert.equal(reads,1)
 }
})
test('portable favorites, controls and rotation migrate together, without grants, path data or history',async()=>{
 const {roots,lib,prefs,env,calls}=setup()
 assert.equal(await lib.exportPreferences(),undefined)
 const wallpaper=project('landscape',{title:'山水',file:'photo.png',workshopid:'1234567'},{'photo.png':'photo'})
 roots.push({id:'computerA',handle:wallpaper})
 const key=await prefs.identify({id:'dir:computerA/landscape'})
 prefs.save(key,{fit:'contain',speed:1.5,x:33,properties:{safe:'fine',route:'C:/Private/image',script:'<script>'}})
 prefs.favorite(key,true)
 prefs.write('due',956)
 prefs.write('minutes',15)
 prefs.write('live.'+key,'Secret')
 prefs.write('star.fake',true)
 env.localStorage.setItem('another.app','"unrelated"')
 const data=clone(await lib.exportPreferences())
 assert.equal(data.items.length,1)
 assert.equal(data.items[0].workshop,'1234567')
 assert.equal(data.items[0].preferences.x,33)
 assert.deepEqual(data.items[0].preferences.properties,{safe:'fine'})
 assert.doesNotMatch(JSON.stringify(data),/computerA|landscape|Private|山水|secret|due|fake|another|script/i)
 const fresh=setup()
 fresh.roots.push({id:'computerB',handle:wallpaper})
 const other=await fresh.prefs.identify({id:'dir:computerB/landscape'})
 fresh.prefs.save(other,{x:61})
 fresh.prefs.write('minutes',5)
 fresh.prefs.write('due',1234)
 fresh.prefs.favorite('a'.repeat(32),true)
 const tx={effects:[],current:()=>true,warn:assert.fail}
 await fresh.lib.stagePreferences(data,tx,{kind:'preset'})
 assert.equal(fresh.prefs.get(other).x,61)
 assert.equal(fresh.prefs.favorite(other),false)
 assert.equal(tx.effects[0].commit(),undefined)
 assert.equal(fresh.prefs.get(other).x,33)
 assert.equal(fresh.prefs.favorite(other),true)
 assert.equal(fresh.prefs.favorite(key),false)
 assert.equal(fresh.prefs.read('minutes'),15)
 assert.ok(fresh.prefs.read('due')>Date.now())
 tx.effects[0].undo()
 assert.equal(fresh.prefs.favorite(other),false)
 assert.equal(fresh.prefs.get(other).x,61)
 assert.equal(fresh.prefs.read('minutes'),5)
 assert.equal(fresh.prefs.read('due'),1234)
 assert.equal(fresh.prefs.favorite('a'.repeat(32)),true)
 assert.deepEqual([...calls,...fresh.calls],[])
})
test('disabled wallpaper library can transfer settings without scanning local folders',async()=>{
 const {lib,prefs,env,projects,steam}=setup()
 let reads=0
 steam.access=async()=>{reads++;return 'denied'}
 projects.handles=async()=>{reads++;return []}
 env.state.wallengine=false
 const key='a'.repeat(32)
 prefs.favorite(key,true)
 const data=clone(await lib.exportPreferences())
 assert.equal(data.items[0].key,key)
 data.items[0].workshop='1234567'
 prefs.favorite(key,false)
 const tx={next:{wallengine:false},effects:[],current:()=>true,warn:assert.fail}
 await lib.stagePreferences(data,tx,{kind:'preset'})
 tx.effects[0].commit()
 assert.equal(prefs.favorite(key),true)
 assert.equal(reads,0)
})
test('untrusted library preferences cannot provide storage names, permissions or a directory to scan',async()=>{
 const {lib,prefs,env,calls}=setup()
 const tx={effects:[],current:()=>true,warn:assert.fail,selected:new Set()}
 const key='f'.repeat(32)
 await lib.stagePreferences({version:1,minutes:2,items:[
  {key:'../malicious',favorite:true},{key:'__proto__',preferences:{x:99}},
  {key,preferences:{x:200,properties:{script:'javascript:alert(1)'}},local:'not-a-key'},
  {key,preferences:{x:40}}
 ]},tx,{kind:'project'})
 assert.equal(env.localStorage.length,0)
 tx.effects[0].commit()
 assert.equal(env.localStorage.length,1)
 assert.equal(prefs.get(key).x,100)
 assert.deepEqual(clone(prefs.get(key).properties),{})
 assert.deepEqual(calls,[])
 env.privateHost=true
 assert.equal(prefs.stageLibrary({version:1,items:[]}),undefined)
 assert.equal(await lib.exportPreferences(),undefined)
})
test('portable project identifiers survive a changed root without exposing paths, handles or media',async()=>{
 const {env,roots,lib,prefs,record}=setup()
 assert.equal(await lib.exportBackup(),null)
 const old=env.PaperMedia.record=await record()
 prefs.save(old.project.key,{fit:'contain',x:25,volume:45,flipX:true})
 prefs.favorite(old.project.key,true)
 const info=clone(await lib.exportBackup())
 assert.doesNotMatch(JSON.stringify(info),/landscape|山水|Private|original|\.pkg|ref"|blob"|file"|old media/i)
 assert.equal(lib.restorePlan(info).permission,true)
 roots.push({id:'new',handle:project('landscape',{file:'photo.png',title:'山水'},{'photo.png':'actual original'})})
 const stage=await lib.restoreBackup(info)
 assert.equal(stage.ok,true,stage.error)
 assert.equal(await stage.data.blob.text(),'actual original')
 assert.equal(stage.data.project.id,'dir:new/landscape')
 const key=stage.data.project.key
 assert.notEqual(key,old.project.key)
 assert.equal(prefs.get(key).volume,0)
 assert.equal(env.PaperMedia.record,old)
 stage.commit()
 assert.equal(prefs.get(key).volume,45)
 assert.equal(prefs.get(key).fit,'contain')
 assert.equal(prefs.get(key).flipX,true)
 assert.equal(prefs.favorite(key),true)
 stage.undo()
 assert.equal(prefs.read('prefs.'+key),null)
 assert.equal(prefs.favorite(key),false)
})
test('scene preferences are checked against local metadata and the first render stays hidden until commit',async()=>{
 const {roots,lib,prefs,record,player,frames,env}=setup()
 const old=await record('scene')
 prefs.save(old.project.key,{fps:30,properties:{caption:'云',light:.7,link:'https://example.invalid',file:'C:\\secret',hidden:true}})
 const info=clone(await lib.exportBackup(old))
 assert.doesNotMatch(JSON.stringify(info),/secret|example\.invalid/)
 info.preferences.x=999
 Object.assign(info.preferences.properties,{extra:'bad',light:900,script:'javascript:bad()',object:{bad:true}})
 const properties={light:{type:'slider',min:0,max:1},caption:{type:'textinput'},hidden:{type:'bool',hidden:true},
  script:{type:'textinput'},object:{type:'textinput'}}
 roots.push({id:'new',handle:project('landscape',{file:'scene.json',title:'山水',general:{properties}},{'scene.json':'{}'})})
 const first=await lib.restoreBackup(info)
 assert.equal(first.ok,true,first.error)
 assert.equal(first.data.project.live,true)
 assert.equal(first.data.project.ref.root,'new')
 assert.equal(await first.data.blob.text(),'frame')
 assert.equal(frames[0].visible,undefined)
 assert.deepEqual(clone(frames[0].request.properties),{caption:'云',light:1})
 first.cancel()
 assert.equal(frames[0].removed,true)
 assert.equal(prefs.read('prefs.'+first.data.project.key),null)
 const second=await lib.restoreBackup(info)
 second.commit()
 env.PaperMedia.record=second.data
 player.playback(second.data,false,()=>{})
 assert.equal(frames[1].visible,true)
 assert.equal(prefs.get(second.data.project.key).x,100)
 assert.equal(prefs.get(second.data.project.key).fps,30)
 player.shutdown()
})
test('untrusted data cannot navigate, request access, run an unsupported project or substitute a cover',async()=>{
 const {lib,roots,calls,record}=setup()
 const info=clone(await lib.exportBackup(await record()))
 for(const bad of [null,{...info,key:'file:///D:/escape'},{...info,identity:'../private'},{...info,kind:'web'}, {...info,version:2}]){
  assert.equal(lib.restorePlan(bad).permission,false)
  assert.equal((await lib.restoreBackup(bad)).ok,false)
 }
 roots.push({id:'denied',handle:{queryPermission:async()=>'prompt',requestPermission(){calls.push('request')}}})
 assert.equal((await lib.restoreBackup(info)).ok,false)
 roots.push({id:'new',handle:project('landscape',{type:'image',file:'gone.png',title:'山水'},{'preview.png':'cover'})})
 const result=await lib.restoreBackup({...info,route:'../../secret',url:'https://example.invalid'})
 assert.equal(result.ok,false)
 assert.ok(result.error)
 assert.deepEqual(calls,[])
})
test('same titles alone and ambiguous copies are refused, while the original root wins an exact match',async()=>{
 const {roots,lib,record}=setup()
 const info=clone(await lib.exportBackup(await record('image','landscape')))
 const add=(id,name)=>roots.push({id,handle:project(name,{file:'main.png',title:'山水'},{'main.png':id})})
 add('a','different')
 assert.equal((await lib.restoreBackup(info)).ok,false)
 add('b','landscape')
 add('c','landscape')
 assert.equal((await lib.restoreBackup(info)).ok,false)
 add('original','landscape')
 assert.equal((await lib.restoreBackup(info,()=>false)).ok,false)
 const stage=await lib.restoreBackup(info)
 assert.equal(stage.ok,true,stage.error)
 assert.equal(await stage.data.blob.text(),'original')
 stage.cancel()
})
test('macOS import matches a Steam backup by Wallpaper Machine directory ID without trusting imported paths',async()=>{
 const {env,calls,lib,record}=setup('Macintosh')
 const info=clone(await lib.exportBackup(await record('image','431960/12765')))
 const row=(name,dir=0)=>'<script>addRow("'+name+'","ignored",'+dir+',12,"size",0);</script>'
 const root='file:///Users/test/Library/Application%20Support/WallpaperMachine/Library/'
 const inventory=new Map([['file:///Users/',row('test',1)],[root,row('12765',1)],
  [root+'12765/',row('project.json')+'\n'+row('sky.png')],
  [root+'12765/project.json','{"file":"sky.png","title":"Updated"}'],[root+'12765/sky.png','new pixels']])
 env.Platform.api.permissions.contains=async()=>true
 env.fetch=async url=>{
  calls.push(url)
  if(!inventory.has(url))throw Error('missing')
  return new Response(inventory.get(url))
 }
 const stage=await lib.restoreBackup({...info,ref:{route:'private',root:'bad'},url:'file:///Users/other/'})
 assert.equal(stage.ok,true,stage.error)
 assert.equal(stage.data.label,'Updated')
 assert.equal((await lib.exportBackup(stage.data)).workshop,'12765')
 assert.deepEqual(calls,[...inventory.keys()])
})
test('Steam discovery can relocate a renamed Workshop wallpaper and only reads the local copy',async()=>{
 const {env,calls,lib,record}=setup()
 const info=clone(await lib.exportBackup(await record('image','431960/12765')))
 const row=(name,dir=0)=>'<script>addRow("'+name+'","ignored",'+dir+',12,"size",0);</script>'
 const root='file:///D:/SteamLibrary/steamapps/workshop/content/431960/'
 const inventory=new Map([[root,row('12765',1)],[root+'12765/',row('project.json')+'\n'+row('sky.png')],
  [root+'12765/project.json','{"file":"sky.png","title":"Updated"}'],[root+'12765/sky.png','new pixels']])
 env.Platform.api.permissions.contains=async()=>true
 env.fetch=async url=>{
  calls.push(url)
  if(!inventory.has(url))throw Error('missing')
  return new Response(inventory.get(url))
 }
 const stage=await lib.restoreBackup({...info,ref:{route:'private',root:'bad'},url:'https://example.invalid'})
 assert.equal(stage.ok,true,stage.error)
 assert.equal(stage.data.label,'Updated')
 assert.equal(await stage.data.blob.text(),'new pixels')
 assert.ok(calls.every(url=>url.startsWith('file:///')&&!url.includes('private')))
})
test('legacy imports preserve the stopped player, explicit paper backups can replace it',()=>{
 const {env,lib,player,projects}=setup()
 env.Core.adapters=[]
 env.state.wallengine=false
 env.PaperMedia.record={project:{kind:'scene'}}
 const {register}=require('../src/plugin-runtime.js').createPluginRuntime(id=>id==='wallengine',env.Core.adapters)
 Object.assign(env,{icons:{},symbol20:()=>'',registerPlugin:register,ProjectLibrary:lib,ProjectPlayer:player,WallpaperProjects:projects})
 runInNewContext(readFileSync(join(__dirname,'../plugins/wallengine/settings.js'),'utf8'),env)
 for(const [data,expected] of [[undefined,false],[{paperBackup:{version:2}},false],[{paperBackup:{version:1}},true]]){
  const next={wallengine:true}
  env.Core.adapters[0].importConfig(next,data)
  assert.equal(next.wallengine,expected)
 }
})
test('the local video is decoded off-screen, then the same muted decoder is promoted and released',async()=>{
 const {roots,env,lib,prefs,record,frames,player}=setup()
 const original=await record('video')
 prefs.save(original.project.key,{volume:15,speed:1.5,flipY:true})
 const info=clone(await lib.exportBackup(original))
 roots.push({id:'new',handle:project('landscape',{file:'sky.webm',title:'山水'},{'sky.webm':'video'})})
 env.document.createElement=tag=>{
  if(tag==='canvas')return {getContext:()=>({drawImage(){}}),toBlob:done=>done(new Blob(['frame']))}
  assert.equal(tag,'video')
  const el={style:{},setAttribute(){},classList:{add(){el.visible=true}},videoWidth:800,videoHeight:450,
   removeAttribute(){},load(){},remove(){el.removed=true},play(){el.playing=true;return Promise.resolve()},
   pause(){el.playing=false},set src(value){el.url=value;el.onloadeddata()}}
  return el
 }
 const stage=await lib.restoreBackup(info)
 assert.equal(stage.ok,true,stage.error)
 const [el]=frames
 assert.equal(el.muted,true)
 assert.equal(el.visible,undefined)
 assert.equal(stage.data.project.live,true)
 assert.equal(stage.data.project.ref.root,'new')
 assert.equal(stage.data.project.file,undefined)
 assert.equal(await stage.data.blob.text(),'frame')
 stage.commit()
 env.PaperMedia.record=stage.data
 player.playback(stage.data,false,()=>{})
 assert.equal(frames.length,1)
 assert.equal(el.visible,true)
 assert.equal(el.playing,true)
 assert.equal(prefs.get(stage.data.project.key).speed,1.5)
 player.shutdown()
 assert.equal(el.removed,true)
})
test('an interrupted import cannot commit preferences or leave a player behind',async()=>{
 const {roots,env,lib,prefs,record,frames}=setup()
 const info=clone(await lib.exportBackup(await record('scene')))
 roots.push({id:'new',handle:project('landscape',{file:'scene.json',title:'山水'},{'scene.json':'{}'})})
 const before=env.localStorage.getItem('tablay.we.v1.prefs.'+info.key)
 const stage=await lib.restoreBackup(info,()=>!frames.length)
 assert.equal(stage.ok,false)
 assert.equal(frames[0].removed,true)
 assert.equal(prefs.read('prefs.'+info.key),before)
})
test('a conflicting Workshop number cannot be substituted using only a matching name and folder',async()=>{
 const {roots,lib,record}=setup()
 const old=await record()
 old.project.workshop='1234567'
 const info=clone(await lib.exportBackup(old))
 roots.push({id:'new',handle:project('landscape',{file:'photo.png',title:'山水',workshopid:'9876543'},{'photo.png':'wrong'})})
 assert.equal((await lib.restoreBackup(info)).ok,false)
})
test('a preference storage failure is reported and leaves the chosen controls usable until undo',async()=>{
 const {roots,lib,record,prefs,env}=setup()
 const original=await record()
 prefs.save(original.project.key,{x:12})
 const info=clone(await lib.exportBackup(original))
 roots.push({id:'new',handle:project('landscape',{file:'photo.png',title:'山水'},{'photo.png':'image'})})
 const stage=await lib.restoreBackup(info)
 assert.equal(stage.ok,true,stage.error)
 env.PaperMedia.note=()=>{}
 env.localStorage.setItem=()=>{throw Error('quota')}
 assert.ok(stage.commit())
 assert.equal(prefs.get(stage.data.project.key).x,12)
 stage.undo()
 assert.equal(prefs.get(stage.data.project.key).x,50)
})
