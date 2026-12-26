'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const {join}=require('node:path')
const load=(file,name)=>runInNewContext(readFileSync(join(__dirname,'../plugins/wallengine/'+file+'.js'),'utf8')+'\n'+name,{File,Blob,TextDecoder})
const Projects=load('projects','WallpaperProjects')
function file(path,text=''){
 const f=new File([text],path.split('/').at(-1))
 Object.defineProperty(f,'webkitRelativePath',{value:path})
 return f
}
test('a loose project can read its own assets only, and never runs another type of project',async()=>{
 const {items:[loose,packed,web]}=await Projects.files([
  file('projects/home/project.json','{"file":"custom.json","type":"scene","general":{"properties":{"level":{"value":3}}}}'),
  file('projects/home/custom.json','{}'),file('projects/home/materials/blue.tex','blue'),
  file('projects/home/run.js','not for the renderer'),file('projects/home/data.txt','private'),
  file('projects/two/project.json','{"file":"scene.json","type":"scene"}'),file('projects/two/x.pkg'),
  file('projects/site/project.json','{"type":"web","file":"index.html"}'),file('projects/site/index.html')
 ])
 assert.equal(loose.entry,'custom.json')
 assert.equal(loose.meta.general.properties.level.value,3)
 assert.equal(await (await loose.asset('materials\\blue.tex')).text(),'blue')
 for(const entry of ['../two/x.pkg','C:/private.tex','/blue.tex','run.js','data.txt','http://host/p.png','./../private.png'])
  assert.equal(await loose.asset(entry),null)
 assert.equal(packed.entry,'x.pkg')
 assert.equal(packed.meta.file,'x.pkg')
 assert.equal(web.asset,undefined)
})
test('restoring one selected project skips all unrelated directories and rejects invalid routes',async()=>{
 let reads=0
 const dir=(name,items)=>({name,kind:'directory',async *values(){reads++;yield*items},getDirectoryHandle:async s=>items.find(i=>i.name===s)})
 const handle=(name,f)=>({name,kind:'file',getFile:async()=>f})
 const project=dir('123',[handle('project.json',file('project.json','{"file":"clip.webm"}')),handle('clip.webm',file('clip.webm'))])
 const root=dir('431960',[project,dir('other',[])])
 const record={id:'r',handle:root}
 const item=await Projects.resolve(record,'431960/123')
 assert.equal(item.id,'dir:r/431960/123')
 assert.equal(item.route,'431960/123')
 assert.equal(reads,1)
 for(const path of ['431960/../123','else/123','431960/./123','431960//123'])
  await assert.rejects(Projects.resolve(record,path))
 assert.equal(reads,1)
})
function uint(n,big=false){const b=Buffer.alloc(4);if(big)b.writeUInt32BE(n);else b.writeUInt32LE(n);return b}
function pkg(name,bytes,offset=0){
 return new Blob([uint(8),'PKGV0001',uint(1),uint(name.length),name,uint(offset),uint(bytes.length),bytes])
}
test('scene clip extraction reads bounded MP4 boxes, removes texture headers and stops at the last box',async()=>{
 const clip=load('clip','ProjectClip')
 const box=name=>Buffer.concat([uint(16,true),Buffer.from(name),Buffer.alloc(8)])
 const body=Buffer.concat([box('ftyp'),box('moov'),box('mdat')])
 const tex=Buffer.concat([Buffer.from('TEXV0005'),body,Buffer.from('trailing tex bytes')])
 const movie=await clip.find(pkg('materials/main.tex',tex))
 assert.equal(movie.type,'video/mp4')
 assert.deepEqual(Buffer.from(await movie.arrayBuffer()),body)
 for(const invalid of [pkg('x.exe',tex),pkg('x.tex',tex,777),pkg('x.tex',tex.subarray(0,50)),new Blob(['PKGV0001']),new Blob([uint(8),'PKGV0001',uint(9999999)])])
  assert.equal(await clip.find(invalid),null)
 assert.equal(await clip.find(pkg('x.mp4',body),()=>false),null)
})
