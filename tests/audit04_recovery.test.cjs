const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const server=require('./webdav_server.cjs')
const engine=require('../src/webdav-engine.js')
const createSync=require('../src/webdav-sync.js')
const Core=require('../src/core.js')
const ConfigEnvelope=require('../kernel/config-records.js')
const snap=require('../src/webdav-snapshot.js')(require('../src/config-index.js')(ConfigEnvelope))
// Supply the same classic-script binding as the extension.
const createResources=vm.runInNewContext(fs.readFileSync(require.resolve('../src/webdav-resources.js'),'utf8')+
 '\ncreateDavResources',{Blob,ConfigEnvelope,TablayBase:require('../kernel/base.js')})

const doc={schemaVersion:1,pages:[],desktopData:{},motion:true,davBooks:[],paperBackup:{kind:'preset',version:1}}
const text=JSON.stringify([{title:'original',url:'https://fixture.invalid/'}])
const body=value=>new Blob([value],{type:'application/json'})
const header=async()=>({id:'book-'+(await ConfigEnvelope.measure('book',text)).hash,
 name:'imported',skipped:0,time:1,layouts:['tiles'],globalSearch:false})

for(const damage of ['missing','wrong tree','reserved layout','unchanged library missing','unchanged library wrong tree']){
 test('no local commit or merged publication with '+damage,async t=>{
  const db=server(),writer=db.client(),reader=db.client()
  const book=await header(),key='book:'+book.id
  const existing=damage!=='reserved layout'
  const baseDoc={...doc,davBooks:existing?[book]:[]}
  const files=new Map(existing?[[key,body(text)]]:[])
  const original=await snap.pack(baseDoc,files)
  const first=await writer.upload({...original,expected:null})
  const profile={writable:true,base:snap.basis(first.revision,original,original)}
  // The wire checksums are valid even for a writer that packed the wrong
  // immutable tree, omitted it altogether or supplied a bad catalog row.
  const remote=damage.startsWith('unchanged')?book:{...book,name:'peer',globalSearch:true}
  const bad=existing?remote:{...remote,layouts:['constructor']}
  const peer={...doc,pages:[{name:'incoming'}]}
  const payload=(info,value)=>snap.pack({...peer,davBooks:[info]},new Map(value?[[key,body(value)]]:[]))
  const bytes=damage.endsWith('wrong tree')?text.replace('original','modified'):damage==='reserved layout'?text:null
  const broken=await writer.upload({...await payload(bad,bytes),expected:first})
  let state={...baseDoc,motion:false},commits=0,grants=0
  const resources=createResources({Core,books:{
   originals:()=>state.davBooks,
   appendOriginals(entries){
    for(const {info,nodes} of entries){
     // BookStore.valid rejects reserved ids in appendOriginals, after the desktop write.
     if(info.layouts.includes('constructor'))throw Error('书签库记录不完整')
     assert.equal(JSON.stringify(nodes),text)
     state.davBooks.push(info)
     files.set(key,body(text))
    }
   }
  },tiles:{validateTypes:()=>new Set()},backup:{paperDescription:d=>d.paperBackup}})
  const local={
   async capture(){return {...await snap.pack(state,files),current:()=>true}},
   async preview(input,here){
    const next=await snap.unpack(input)
    const prepared=await resources.prepare(next,input.assets,here.assets)
    return {access:{silent(){grants++;return {}}},async apply(){
     state={...next,davBooks:state.davBooks}
     commits++
     await prepared.append({effects:[]})
     return {}
    }}
   }
  }
  const sync=createSync({engine,snap,local,ui:{},verifyRetained:resources.verifyRetained})
  const run=async()=>Object.assign(profile,await sync({profile,client:reader,mode:'auto',active:()=>true,progress(){},applied(){}}))
  db.calls.length=0
  const failure=await run().then(()=>false,err=>/书签库/.test(err.message))
  t.diagnostic('failed attempt: local='+commits+', head PUT='+db.calls.filter(c=>c.method==='PUT'&&c.name==='head.json').length)
  assert.ok(failure,'reject invalid library before the restore review')
  assert.equal(commits+grants,0)
  assert.ok(db.calls.every(c=>c.method==='GET'))
  assert.equal(profile.base.revision,first.revision)
  assert.deepEqual(state,{...baseDoc,motion:false})
  if(existing)assert.equal(await files.get(key).text(),text)

  await writer.upload({...await payload(remote,text),expected:broken})
  db.calls.length=0
  await run()
  assert.equal(commits,1)
  assert.equal(grants,1)
  assert.equal(state.pages[0].name,'incoming')
  assert.equal(state.davBooks.length,1)
  assert.equal(state.davBooks[0].globalSearch,!existing)
  assert.equal(await files.get(key).text(),text)
  assert.equal(db.calls.filter(c=>c.method==='PUT'&&c.name==='head.json').length,1)
  db.calls.length=0
  await run()
  assert.deepEqual(db.calls.map(c=>[c.method,c.name]),[['GET','head.json']])
  assert.equal(commits,1)
  const result=await writer.download(await writer.inspect())
  assert.equal((await snap.unpack(result)).motion,false)
  assert.equal(await result.assets.get(key).text(),text)
 })
}

test('explicit recovery checks an existing original even with no local Blob cache',async()=>{
 const book=await header(),key='book:'+book.id
 const resources=createResources({Core,books:{originals:()=>[book]},
  tiles:{validateTypes:()=>new Set()},backup:{paperDescription:d=>d.paperBackup}})
 const prepare=value=>resources.prepare({...doc,davBooks:[book]},new Map([[key,body(value)]]),new Map())
 await assert.rejects(prepare(text.replace('original','modified')),/书签库/)
 assert.equal((await prepare(text)).count,0)
})

for(const kind of ['tile','paper','alias'])test('a retained '+kind+' must be present before publishing a merge',async()=>{
 const db=server(),client=db.client(),peer=db.client()
 const id='a'.repeat(32),picture=new Blob([fs.readFileSync(require.resolve('../assets/48.png'))],{type:'image/png'})
 const tiles=vm.runInNewContext(fs.readFileSync(require.resolve('../plugins/community/tiles/pictures.js'),'utf8')+
  '\nTilePictures.backup.sync',{Blob})
 const backup=vm.runInNewContext(fs.readFileSync(require.resolve('../kernel/backup.js'),'utf8')+
  '\nConfigBackup',{Blob,crypto,TextEncoder})
 const resources=createResources({Core,books:{originals:()=>[]},tiles,backup,media:{imageBlob:b=>b}})
 const layout={groups:[{pins:[{card:'imageCard',media:id}]}]}
 const data=kind!=='paper'?{...doc,desktopData:{tiles:JSON.stringify(layout)}}:
  {...doc,paperBackup:{version:1,kind:'local',digest:await backup.fingerprint(picture)}}
 const files=new Map([[kind!=='paper'?'tile:'+id:'paper:active',picture]])
 const first=await snap.pack(data,files)
 const head=await client.upload({...first,expected:null})
 const alias='b'.repeat(32)
 const localData=kind==='alias'?{...data,desktopData:{tiles:data.desktopData.tiles.replace(id,alias)}}:data
 const localFiles=kind==='alias'?new Map([['tile:'+alias,picture]]):files
 const profile={base:snap.basis(head.revision,await snap.pack(localData,localFiles),first),writable:true}
 const remote={...data,engine:'bing'}
 const broken=await peer.upload({...await snap.pack(remote,new Map()),expected:head})
 let state={...localData,motion:false},writes=0
 const local={
  async capture(){return {...await snap.pack(state,localFiles),current:()=>true}},
  async preview(input,here){
   const next=await snap.unpack(input)
   await resources.prepare(next,input.assets,here.assets)
   return {access:{silent:()=>({})},apply(){writes++;state=next;return {}}}
  }
 }
 const sync=createSync({engine,snap,local,ui:{},verifyRetained:resources.verifyRetained})
 const run=()=>sync({profile,client,active:()=>true,mode:'auto',applied(){},progress(){}})
 db.calls.length=0
 await assert.rejects(run(),/素材|壁纸/)
 assert.equal(writes,0)
 assert.ok(db.calls.every(c=>c.method==='GET'))
 await peer.upload({...await snap.pack(remote,files),expected:broken})
 await run()
 assert.equal(writes,1)
 assert.equal(state.engine,'bing')
 const fresh=await peer.download(await peer.inspect())
 assert.equal(fresh.assets.get([...files.keys()][0]).size,picture.size)
})
