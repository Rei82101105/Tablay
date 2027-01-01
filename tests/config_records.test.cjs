const {test}=require('node:test')
const assert=require('node:assert/strict')
const envelope=require('../kernel/config-records.js')
const records=require('../src/config-index.js')(envelope)
const Core=require('../src/core.js')
const Lite=require('../kernel/core.js')

function sample(){
 return {schemaVersion:1,layout:'tiles',windowsSettings:false,uiAccent:{source:'wallpaper'},
  paperBackup:{version:1,kind:'preset'},mode:Core.defaultWallpaper,
  engine:'browser',custom:[],omniBackup:{config:{title:'例子'}},
  pages:[{uid:'p',items:[{uid:'one',name:'示例',url:'https://example.org/'}]}],
  desktopData:{tiles:'{"groups":[]}', 'tiles-copy':'{"names":{"one":"示例"}}'},
  tilePictures:{a:'data:image/png;base64,ABC'},future:{b:2,a:1}}
}
const index=async data=>(await records.snapshot(data)).index

test('portable v1 index is deterministic, byte-accurate and contains no site titles or URLs',async()=>{
 const data=sample()
 const {parts,index:manifest}=await records.snapshot(data)
 assert.equal(manifest.version,1)
 assert.equal(manifest.records.length,parts.size)
 const permuted={...Object.fromEntries(Object.entries(data).reverse()),future:{a:1,b:2}}
 assert.deepEqual(await index(permuted),manifest)
 assert.doesNotMatch(JSON.stringify(manifest),/示例|example\.org|data:image|https:/)
 for(const part of manifest.records){
  assert.match(part.hash,/^[\da-f]{64}$/)
  assert.equal(Buffer.byteLength(parts.get(part.key)),part.bytes)
 }
 assert.deepEqual(await records.assemble(manifest,key=>parts.get(key)),data)
 assert.deepEqual(data,sample())
})

test('a large number of layouts still has a bounded portable index and an incremental edit',async()=>{
 const data=sample()
 for(let i=0;i<4500;i++)data.desktopData['tiles-'+i]='private name '+i
 const {parts,index:base}=await records.snapshot(data)
 assert.ok(base.records.length<=256)
 assert.deepEqual(await records.assemble(base,key=>parts.get(key)),data)
 data.desktopData=Object.fromEntries(Object.entries(data.desktopData).reverse())
 assert.deepEqual(await index(data),base)
 data.desktopData['tiles-103']='changed'
 const next=await index(data)
 assert.equal(records.plan(base,next,base).upload.length,1)
 const conflicting=sample()
 assert.deepEqual(records.plan(base,next,await index(conflicting)).conflicts,['workspace'])
 const text=await envelope.backup(data,JSON.stringify,records.partition)
 assert.equal(await envelope.inspect(JSON.parse(text)),'verified')
 assert.deepEqual(envelope.content(JSON.parse(text)),data)
})

test('detect missing, damaged or misfiled fragments before applying any settings',async()=>{
 const {parts,index}=await records.snapshot(sample())
 const missing=index.records.at(-1).key
 await assert.rejects(records.assemble(index,key=>key===missing?undefined:parts.get(key)))
 await assert.rejects(records.assemble(index,key=>parts.get(key)+' '))
 const duplicate=structuredClone(index)
 duplicate.records.push(duplicate.records[0])
 await assert.rejects(records.assemble(duplicate,key=>parts.get(key)))
 const unsafe=structuredClone(index)
 unsafe.records[0].key='../outside'
 let reads=0
 await assert.rejects(records.assemble(unsafe,()=>{reads++}))
 assert.equal(reads,0)
 const swapped=structuredClone(index)
 const p=swapped.records.find(x=>x.key==='appearance')
 p.key='layout.misfiled'
 await assert.rejects(records.assemble(swapped,k=>parts.get(k==='layout.misfiled'?'appearance':k)))
})

test('layout pages reject duplicates, reserved IDs and invalid values even with matching digests',async()=>{
 const plain=await records.snapshot(sample())
 for(const value of [{tiles:'duplicate'},{constructor:'reserved'},{'a:b':'unsafe'},{missing:22}]){
  const raw=envelope.canonical(value)
  const item=await envelope.measure('layouts.0',raw)
  const withPage={version:1,records:[...plain.index.records,item]}
  await assert.rejects(records.assemble(withPage,k=>k===item.key?raw:plain.parts.get(k)),/桌面/)
 }
})

test('a detached download needs one projection and edits stay within their domain',async()=>{
 const data={...sample(),desktopStyle:{font:21},otherDesktopStyle:{layout:'directory',desktopStyle:{font:72}},
  widgetTargets:['front'],tileStartModes:{minimal:'off'},hiddenTabs:['local'],wallPaused:true}
 const {index:expected}=await records.snapshot(data)
 const file=JSON.parse(await envelope.backup(data,Core.backupText,records.partition))
 assert.deepEqual(file.tablayRecords.records,expected.records)
 for(const [key,group] of Object.entries({desktopStyle:'workspace',otherDesktopStyle:'workspace',widgetTargets:'workspace',
  tileStartModes:'workspace',hiddenTabs:'search',wallPaused:'wallpaper'})){
  const changed={...data}
  delete changed[key]
  assert.deepEqual(records.diff(expected,await index(changed)),{changed:[group],deleted:[]})
 }
})

test('verify the total size before fetching a partition and refuse malformed layout values',async()=>{
 const capped=require('../src/config-index.js')(envelope,48)
 const data=sample(),large=await index(data)
 let calls=0
 await assert.rejects(capped.assemble(large,()=>{calls++}),/容量|上限/)
 assert.equal(calls,0)
 await assert.rejects(capped.snapshot(data),/容量|上限/)
 await assert.rejects(records.snapshot({...data,desktopData:{tiles:{}}}),/桌面/)
 await assert.rejects(records.snapshot({...data,desktopData:[]}),/桌面/)
})

test('a layout edit only changes one record and a removed source is an explicit deletion',async()=>{
 const data=sample(),base=await index(data)
 data.desktopData.tiles='{"groups":[1]}'
 delete data.desktopData['tiles-copy']
 const next=await index(data)
 assert.deepEqual(records.diff(base,next),{changed:['layout.tiles'],deleted:['layout.tiles-copy']})
 assert.deepEqual(records.diff(next,next),{changed:[],deleted:[]})
})

test('three-way preview handles independent work, convergent writes and delete vs edit conflicts',async()=>{
 const data=sample(),base=await index(data)
 const l=structuredClone(data),r=structuredClone(data)
 l.windowsSettings=true
 r.engine='bing'
 const [left,right]=await Promise.all([index(l),index(r)])
 assert.deepEqual(records.plan(base,left,right),{upload:['appearance'],download:['search'],removeLocal:[],removeRemote:[],conflicts:[]})
 assert.deepEqual(records.plan(base,left,left),{upload:[],download:[],removeLocal:[],removeRemote:[],conflicts:[]})
 delete l.desktopData.tiles
 const removed=await index(l)
 assert.deepEqual(records.plan(base,removed,base).removeRemote,['layout.tiles'])
 assert.deepEqual(records.plan(base,base,removed).removeLocal,['layout.tiles'])
 r.desktopData.tiles='changed'
 const conflict=records.plan(base,removed,await index(r))
 assert.deepEqual(conflict.conflicts,['workspace'])
 assert.deepEqual(conflict.removeRemote,[])
 assert.deepEqual(conflict.download,['search'])
 r.desktopData.tiles=data.desktopData.tiles
 r.pages[0].items=[]
 assert.deepEqual(records.plan(base,removed,await index(r)).conflicts,['workspace'])
 assert.throws(()=>records.plan(null,left,right))
 assert.throws(()=>records.plan(base,{...left,version:2},right))
})

test('portable backup stays flat, handles manual edits and leaves old files intact',async()=>{
 const original=sample(),pack=text=>JSON.parse(text)
 const file=pack(await envelope.backup(original,Core.backupText,records.snapshot))
 const basic=pack(await envelope.backup(original,Core.backupText))
 assert.deepEqual(basic.tablayRecords.records,[])
 assert.equal(await envelope.inspect(basic),'verified')
 assert.deepEqual(file.tablayRecords.records,(await index(original)).records)
 const damaged=structuredClone(file)
 damaged.tablayRecords.records.pop()
 assert.equal(await envelope.inspect(damaged),'mismatch')
 assert.equal(await envelope.inspect(file),'verified')
 const changed={...file,mode:'other'}
 assert.equal(await envelope.inspect(changed),'mismatch')
 assert.equal(await envelope.inspect({...file,tablayRecords:{version:99}}),'unsupported')
 assert.equal(await envelope.inspect(original),'legacy')
 assert.deepEqual(envelope.content(file),original)
 assert.deepEqual(envelope.content(changed),{...original,mode:'other'})
 assert.equal(await envelope.inspect(null),'legacy')
 assert.equal(envelope.content(null),null)
 assert.deepEqual(original,sample())
})

test('an optional index never displaces payload at the backup limit or leaks machine-local credentials',async()=>{
 const data={...sample(),installTokens:{a:'secret'},bg:'local-file',tablayRecords:{version:123}}
 const filtered=JSON.parse(await envelope.backup(data,Core.backupText))
 assert.deepEqual(envelope.content(filtered),sample())
 assert.deepEqual(envelope.content(data),sample())
 assert.deepEqual(envelope.content({...sample(),installTokens:{a:'secret'}}),sample())
 assert.equal(filtered.tablayRecords.version,1)
 const exact={schemaVersion:1,filler:''}
 exact.filler='a'.repeat(Core.backupLimit-Buffer.byteLength(JSON.stringify(exact)))
 const text=await envelope.backup(exact,Core.backupText)
 assert.equal(Buffer.byteLength(text),Core.backupLimit)
 assert.deepEqual(JSON.parse(text),exact)
 exact.filler+='x'
 await assert.rejects(envelope.backup(exact,Core.backupText),/超过/)
})

test('passing two Full backups through Lite does not leak the first library into the second',()=>{
 const a={...Core.initial(),siteLibraries:{manual:{pages:[]}},omniBackup:{label:'A'},tilePictures:{private:'image'}}
 const current=Lite.importConfig(a,Lite.initial())
 const basic=Lite.importConfig({...Lite.initial(),engine:'bing'},current)
 assert.deepEqual(Lite.exportConfig(basic).tilePictures,a.tilePictures,'a basic-only backup leaves desktop data alone')
 const b=Lite.exportConfig(Lite.importConfig(Core.initial(),Lite.initial()))
 const result=Lite.exportConfig(Lite.importConfig({...b,installTokens:{fake:'foreign'},tablayRecords:{version:1}},basic))
 for(const key of ['siteLibraries','omniBackup','tilePictures','installTokens','tablayRecords']){
  assert.equal(Object.hasOwn(result,key),false,key)
 }
 assert.deepEqual(result.pages,b.pages)
})
