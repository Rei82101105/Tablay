'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const {join}=require('node:path')
const read=name=>readFileSync(join(__dirname,'../plugins/wallengine/'+name+'.js'),'utf8')
const row=(name,dir=false,bytes=0)=>'<script>addRow('+[JSON.stringify(name),'"ignored"',+dir,bytes,'"size"',1234,'"time"'].join(',')+');</script>\n'
const config='{"type":"video","file":"blue #1.mp4","title":"Blue"}'
const library='F:/My Games/SteamLibrary/steamapps/workshop/content/431960/'
function setup(userAgent='Windows NT 10.0 Edg/123.0'){
 const calls=[],values=new Map(),data=new Map()
 let granted=false,details=true
 const permissions={
  contains:async p=>granted&&p.origins[0]==='file:///*',
  request:async()=>granted=true,remove:async()=>{granted=false;return true}
 }
 const env={console,crypto,TextEncoder,TextDecoder,File,Blob,URL,AbortController,AbortSignal,setTimeout,clearTimeout,
  privateHost:false,Core:{via:false},navigator:{userAgent},
  localStorage:{getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)},
  Platform:{extension:true,firefox:false,api:{extension:{isAllowedFileSchemeAccess:async()=>details},runtime:{id:'test'},permissions}},
  fetch:async(url,opts={})=>{
   assert.match(url,userAgent.includes('Macintosh')?/^file:\/\/\/Users\//:/^file:\/\/\/[A-Z]:\//i)
   const path=decodeURIComponent(url.slice(8))
   calls.push(path)
   if(!data.has(path))throw Error('Missing')
   const str=data.get(path)
   const range=opts.headers?.Range?.match(/bytes=(\d+)-(\d+)/)
   return new Response(range?str.slice(+range[1],+range[2]+1):str)
  }}
 const [steam,projects]=runInNewContext(read('projects')+'\n'+read('discovery')+'\n;[SteamWallpapers,WallpaperProjects]',env)
 return {calls,data,steam,projects,values,env,block:()=>details=false}
}
function fill(data){
 data.set('C:/Program Files (x86)/Steam/steamapps/libraryfolders.vdf',
  '"libraryfolders"\n{\n"0"\n{\n"path"  "F:\\\\My Games\\\\SteamLibrary"\n}\n'+
  '"path" "f:/my games/steamlibrary"\n"path" "\\\\\\\\server\\\\share"\n"path" "F:/one/../Secret"\n}')
 data.set(library,row('123',true)+row('..',true)+row('a\\b',true)+row('CON',true)+row('https://a',true)+'<script>alert(1)</script>')
 data.set(library+'123/',row('project.json',false,config.length)+row('blue #1.mp4',false,9))
 data.set(library+'123/project.json',config)
 data.set(library+'123/blue #1.mp4','testvideo')
}
test('no file requests until both local permissions are present, revocation stops restore',async()=>{
 const {steam,calls,block,data}=setup()
 fill(data)
 assert.equal(await steam.access(),'prompt')
 assert.equal((await steam.scan()).items.length,0)
 await steam.request()
 block()
 assert.equal(await steam.access(),'details')
 assert.equal((await steam.scan()).items.length,0)
 assert.equal(calls.length,0)
})
test('follow Steam library links, limit reads, never store full paths, stream only the selected range',async()=>{
 const {steam,projects,calls,values,data}=setup()
 fill(data)
 await steam.request()
 const result=await steam.scan()
 assert.equal(result.items.length,1)
 const [item]=result.items
 assert.equal(item.title,'Blue')
 assert.equal(item.source,'workshop')
 assert.equal(item.stamp,'1234000')
 assert.equal(calls.filter(x=>x===library).length,1)
 assert.ok(!calls.some(x=>/Secret|server|\/CON\/|\.mp4|\/\.\.|ignored/i.test(x)))
 assert.ok(!JSON.stringify([...values]).includes('My Games'))
 assert.ok(!item.id.includes('My Games'))
 const ref={root:item.root,route:item.route}
 calls.length=0
 const found=await projects.restore(ref)
 assert.equal(found.id,item.id)
 assert.ok(calls.length<10)
 assert.equal(new TextDecoder().decode(await found.file.readRange(2,3)),'stv')
 await steam.remove()
 calls.length=0
 await assert.rejects(()=>projects.restore(ref))
 await assert.rejects(()=>found.file.readRange(0,3))
 await assert.rejects(()=>found.file.getFile())
 await steam.request()
 await assert.rejects(()=>found.file.readRange(0,3))
 assert.equal(calls.length,0)
 const fresh=await projects.restore(ref)
 assert.equal(new TextDecoder().decode(await fresh.file.readRange(0,4)),'test')
})
test('a Steam library without a VDF and non-ASCII folder names remain discoverable',async()=>{
 const {data,steam}=setup()
 const root='D:/SteamLibrary/steamapps/common/wallpaper_engine/projects/'
 data.set(root,row('defaultprojects',true)+row('templates',true))
 data.set(root+'defaultprojects/',row('风景',true))
 data.set(root+'defaultprojects/风景/',row('project.json',false,20)+row('scene.pkg',false,66))
 data.set(root+'defaultprojects/风景/project.json','{"type":"scene"}')
 await steam.request()
 const r=await steam.scan()
 assert.equal(r.items.length,1)
 assert.equal(r.items[0].source,'builtin')
 assert.equal(r.items[0].title,'风景')
})
test('no Steam install probes each known location at most once and respects cancellation',async()=>{
 const {steam,calls}=setup()
 await steam.request()
 const result=await steam.scan()
 assert.equal(result.items.length,0)
 assert.equal(calls.length,new Set(calls).size)
 assert.ok(calls.length<320,calls.length+' unexpected file probes')
 assert.ok(calls.every(x=>/\/(?:libraryfolders\.vdf|workshop\/content\/431960\/|common\/wallpaper_engine\/projects\/)$/.test(x)))
 calls.length=0
 await steam.scan(()=>calls.length<3)
 assert.ok(calls.length<=8)
})
test('a renamed or moved library self-heals and a new installation does not rescan other drives',async()=>{
 const {steam,calls,data}=setup()
 fill(data)
 await steam.request()
 assert.equal((await steam.scan()).items.length,1)
 assert.ok(calls.length<48)
 const old='C:/Program Files (x86)/Steam/steamapps/libraryfolders.vdf'
 data.set('H:/Games/Steam/steamapps/libraryfolders.vdf',data.get(old))
 data.delete(old)
 calls.length=0
 assert.equal((await steam.scan()).items.length,1)
 calls.length=0
 assert.equal((await steam.scan()).items.length,1)
 assert.ok(calls.length<10)
})
test('legacy configuration is consulted when the primary Steam configuration is absent',async()=>{
 const {steam,data}=setup()
 fill(data)
 const old='C:/Program Files (x86)/Steam/steamapps/libraryfolders.vdf'
 data.set('D:/Steam/config/libraryfolders.vdf',data.get(old))
 data.delete(old)
 await steam.request()
 assert.equal((await steam.scan()).items.length,1)
})
const mac='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/148.0.0.0'
test('macOS discovers only the default Wallpaper Machine library and restores a single project by its opaque root',async()=>{
 const {steam,projects,data,calls,values}=setup(mac)
 const root='Users/林 #1/Library/Application Support/WallpaperMachine/Library/'
 data.set('Users/',row('Shared',true)+row('Guest',true)+row('.hidden',true)+row('林 #1',true)+row('../bad',true))
 data.set(root,row('12345',true)+row('starter-aurora',true)+row('.starter-installed')+row('unfinished',true))
 data.set(root+'12345/',row('project.json',false,config.length)+row('blue #1.mp4',false,9))
 data.set(root+'12345/project.json',config)
 data.set(root+'12345/blue #1.mp4','testvideo')
 data.set(root+'starter-aurora/',row('project.json')+row('scene.pkg',false,128)+row('preview.gif'))
 data.set(root+'starter-aurora/project.json','{"type":"Scene","file":"scene.json"}')
 data.set(root+'unfinished/',row('nested',true))
 assert.equal(await steam.access(),'prompt')
 assert.equal((await steam.scan()).items.length,0)
 assert.deepEqual(calls,[])
 await steam.request()
 const {items,skipped}=await steam.scan()
 assert.equal(skipped,0)
 assert.equal(items.length,2)
 const video=items.find(i=>i.kind==='video'),scene=items.find(i=>i.kind==='scene')
 assert.equal(video.workshop,'12345')
 assert.equal(scene.workshop,undefined)
 assert.equal(scene.entry,'scene.pkg')
 assert.ok(scene.cover&&scene.ready&&video.ready)
 assert.deepEqual(calls.sort(),['Users/',root,...['12345/','12345/project.json','starter-aurora/',
  'starter-aurora/project.json','unfinished/'].map(x=>root+x)].sort())
 const ref={root:video.root,route:video.route}
 assert.doesNotMatch(JSON.stringify([ref,...values]),/林|Users|Application Support/)
 calls.length=0
 const restored=await projects.restore(ref)
 assert.equal(restored.id,video.id)
 assert.deepEqual(calls,['Users/',root,root+'12345/',root+'12345/project.json'])
 assert.equal(new TextDecoder().decode(await restored.file.readRange(2,3)),'stv')
 await assert.rejects(projects.restore({...ref,route:'Library/unfinished/nested'}))
 assert.ok(!calls.some(x=>x.includes('nested')))
 await steam.remove()
 calls.length=0
 await assert.rejects(restored.file.getFile())
 await assert.rejects(projects.restore(ref))
 assert.deepEqual(calls,[])
})
test('macOS does not guess between home directories, probe Windows drives or leave the permission gate',async()=>{
 const {steam,data,calls,env,block}=setup(mac)
 await steam.request()
 for(const listing of ['',row('Shared',true)+row('..',true),row('one',true)+row('two',true)]){
  data.set('Users/',listing)
  assert.equal((await steam.scan(()=>true,true)).items.length,0)
  assert.deepEqual(calls.splice(0),['Users/'])
 }
 env.Platform.firefox=true
 assert.equal(await steam.access(),'unsupported')
 env.Platform.firefox=false
 block()
 assert.equal(await steam.access(),'details')
 await steam.scan()
 assert.deepEqual(calls,[])
})
