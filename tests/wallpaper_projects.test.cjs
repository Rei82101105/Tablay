'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const {join}=require('node:path')
const load=(file,name)=>runInNewContext(readFileSync(join(__dirname,'../plugins/wallengine/'+file+'.js'),'utf8')+'\n'+name)
const Projects=load('projects','WallpaperProjects')
const video=load('video','ProjectVideo')
const {range}=video
function file(path,text=''){
 return {name:path.split('/').at(-1),webkitRelativePath:path,size:text.length,lastModified:2400,text:async()=>text}
}
function project(folder,meta,names){
 return [file(folder+'/project.json','\ufeff'+JSON.stringify(meta)),...names.map(name=>file(folder+'/'+name))]
}
test('a selected Steam library scans only the relevant built-in, backup, workshop and user projects',async()=>{
 const steam='SteamLibrary/steamapps/'
 const root=steam+'common/wallpaper_engine/projects/'
 const {items,skipped}=await Projects.files([
  ...project(root+'defaultprojects/ocean',{type:'scene',file:'scene.json'},['Scene.pkg','preview.png']),
  ...project(root+'myprojects/my film',{file:'clips\\film.mp4',preview:'./cover.jpg'},['clips/film.mp4','cover.jpg']),
  ...project(root+'backup/42',{type:'scene',file:'scene.json'},['unusual.pkg']),
  ...project(root+'templates/starter',{type:'scene'},['scene.pkg']),
  ...project(steam+'workshop/content/431960/34',{file:'index.html'},['index.html']),
  ...project(steam+'workshop/content/11/9',{file:'a.mp4'},['a.mp4']),
  ...project(steam+'common/unrelated/42',{file:'a.mp4'},['a.mp4']),
  file(root+'myprojects/bad/project.json','{')
 ])
 assert.equal(skipped,1)
 assert.deepEqual(Array.from(items,p=>[p.kind,p.source,p.ready,p.cover]),[
  ['scene','builtin',true,true],['video','local',true,true],['scene','backup',true,false],['web','workshop',true,false]
 ])
 assert.equal(items[1].file.name,'film.mp4')
})
test('project entries cannot escape a selected directory or masquerade as other media',async()=>{
 const {items,skipped}=await Projects.files([
  ...project('test/a',{file:'../private.mp4',type:'video'},[]),
  ...project('test/b',{file:'F:\\secret.txt',type:'scene'},['scene.pkg']),
  ...project('test/c',{file:'hidden.exe',type:'video'},['hidden.exe']),
  ...project('test/d',{type:'app',file:'test.exe'},['test.exe','preview.gif']),
  ...project('test/e',{type:'picture',file:'cover.webp'},['cover.webp']),
  ...project('test/f',{type:'scene'},['file-a.pkg','file-b.pkg']),
  ...project('test/g',{type:'web',file:'index.htm'},['index.html']),
  file('test/h/project.json','[]')
 ])
 assert.equal(skipped,1)
 assert.deepEqual(Array.from(items,p=>!!p.ready),[false,false,false,true,true,false,true])
 assert.equal(items[3].kind,'application')
 assert.equal(items[4].preview,items[4].file)
 const cancelled=await Projects.files([file('a/project.json','{}')],()=>false)
 assert.equal(cancelled.items.length,0)
})
test('the directory picker reads metadata without eagerly materializing video files',async()=>{
 let opened=0
 const handle=(name,f)=>({name,kind:'file',getFile:f})
 const dir=(name,entries)=>({name,kind:'directory',async *values(){yield*entries}})
 const media=handle('clip.webm',async()=>{opened++;return file('myprojects/ocean/clip.webm')})
 const folder=dir('ocean',[
  handle('project.json',async()=>file('project.json','{"file":"clip.webm","title":"Blue"}')),media
 ])
 const denied=dir('denied',[])
 denied.values=async function*(){throw Error('no access')}
 const sources=await Projects.directory({id:'x',handle:dir('myprojects',[folder,denied])})
 assert.equal(sources.skipped,1)
 assert.equal(sources.items.length,1)
 assert.equal(sources.items[0].title,'Blue')
 assert.equal(opened,0)
 assert.equal((await Projects.fileOf(sources.items[0].file)).name,'clip.webm')
 assert.equal(opened,1)
})
test('only browser video formats can be opened directly, before reading their data',async()=>{
 const names=['clip.MP4','clip.m4v','clip.WebM','clip.avi','clip.mkv','clip.mov','clip.wmv','clip.mpeg','clip.mpg']
 const {items}=await Projects.files(names.flatMap((file,i)=>project('videos/'+i,{type:'video',file},[file,'preview.png'])))
 assert.deepEqual(Array.from(items,item=>video.supported(item)),[true,true,true,false,false,false,false,false,false])
 for(const item of items.slice(3))assert.ok(item.ready&&item.cover)
 const native={kind:'video',native:true,ready:true,mime:''}
 assert.equal(video.supported(native),false)
 assert.equal(video.supported({...native,mime:'video/mp4'}),true)
})
test('bounded native video ranges include seeks beyond 2 GiB and suffixes',()=>{
 const size=2691647613
 const valid=(header,expected)=>assert.deepEqual(Array.from(range(header,size)),expected)
 valid(null,[0,size-1])
 valid('bytes=0-1',[0,1])
 valid('bytes=2450000000-',[2450000000,size-1])
 valid('bytes=42-3900000000',[42,size-1])
 valid('bytes=-64',[size-64,size-1])
 valid('bytes=-5000000000',[0,size-1])
 for(const invalid of ['bytes=-','bytes=-0','bytes=10-1','bytes=1-2,4-6','bytes=2691647613-','test=0-1'])
  assert.equal(range(invalid,size),null)
 assert.equal(range('bytes=0-',0),null)
})
