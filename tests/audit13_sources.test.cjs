const {test}=require('node:test')
const assert=require('node:assert/strict')
const {runInNewContext}=require('node:vm')
const {readFileSync}=require('node:fs')
const C=require('../src/core')
const folder=(id,title,...children)=>({id,title,children})
const bar=(...children)=>folder('0','',folder('1','bar',...children))
const link=(id,title,path='')=>({id,title,url:'https://fixture.invalid/'+path})
const sync=(source,root,profile='old',mode='auto',targets=['tablet'])=>
 C.syncToolbar(source,root,{},profile,mode,targets)
const restore=s=>C.validate(JSON.parse(JSON.stringify(s)),{})
const initial=()=>({...C.initial(),bookmarks:true,initialized:true})
const unchanged={added:0,updated:0,removed:0}
const names=s=>s.pages[0].items.map(x=>x.name)

test('an incoming rename cannot claim a later same-URL sibling or a locally unpinned slot',()=>{
 for(const mode of ['auto','manual']){
  const check=(s,t,p)=>sync(s,t,p,mode)
  const s=check(initial(),bar(link('3','A'),link('4','B'))).state
  const [a,b]=s.pages[0].items
  a.slot=23
  b.description='for B'
  b.name='custom B'
  const next=bar(link('3','C'),link('4','A'))
  const first=check(restore(s),next,'new')
  assert.deepEqual(first.counts,unchanged)
  const [kept,edited]=first.state.pages[0].items
  assert.deepEqual([kept.name,kept.uid,kept.slot,kept.bookmarkId],['A',a.uid,23,'4'])
  assert.deepEqual([edited.name,edited.description,edited.bookmarkId],['custom B','for B','3'])
  const repeated=check(restore(first.state),next,'new')
  assert.deepEqual(repeated.counts,unchanged)
  assert.equal(repeated.metadataChanged,false)
  assert.equal(repeated.restored,false)
  const deleted=check(repeated.state,bar(link('3','C')),'new')
  assert.deepEqual(deleted.state.pages[0].items,[edited])
  s.pages[0].items.shift()
  const unpinned=check(restore(s),bar(link('3','A'),link('4','B')),'new')
  assert.deepEqual(names(unpinned.state),['custom B'])
  assert.equal(unpinned.state.pages[0].items[0].bookmarkId,'4')
 }
})

test('a reconnect adds new named siblings once without taking a local shortcut',()=>{
 const s=sync(initial(),bar(link('7','old','old'))).state
 const local={uid:'local',slot:17,name:'local',url:link('0','','local').url}
 s.pages[0].items.push(local)
 const next=bar(link('7','A'),link('8','B'),link('9','B'),link('10','other','local'))
 const first=sync(s,next,'new')
 assert.deepEqual(first.counts,{...unchanged,added:2})
 assert.deepEqual(names(first.state),['old','local','A','B'])
 const second=sync(restore(first.state),next,'new')
 assert.deepEqual(second.counts,unchanged)
 assert.equal(second.metadataChanged,false)
 assert.deepEqual(sync(second.state,bar(),'new').state.pages[0].items,[s.pages[0].items[0],local])
})

test('multiple new copies of a stable URL do not cancel ordinary additions and removals',()=>{
 const a=link('3','A')
 const s=sync(initial(),bar(a,link('9','X','x'))).state
 const next=bar(a,link('4','B'),link('5','C'))
 const first=sync(s,next)
 assert.equal(first.restored,false)
 assert.deepEqual(first.counts,{added:2,updated:0,removed:1})
 assert.deepEqual(names(first.state),['A','B','C'])
 assert.deepEqual(sync(restore(first.state),next).counts,unchanged)
})

test('same-named folders keep the correct children when their order and profile change',()=>{
 const a=folder('3','F',link('4','child','a'))
 const b=folder('5','F',link('6','child','b'))
 const s=sync(initial(),bar(a,b)).state
 const [left,right]=s.pages[0].items
 left.slot=12
 right.slot=22
 const next=sync(s,bar(b,a),'new')
 assert.deepEqual(next.counts,unchanged)
 assert.deepEqual(next.state.pages[0].items.map(x=>x.bookmarkId),['3','5'])
 const edited=sync(restore(next.state),bar(folder('5','F',...b.children,link('7','new','c'))),'new')
 assert.deepEqual(edited.counts,{added:1,updated:0,removed:2})
 const [remaining]=edited.state.pages[0].items
 assert.equal(edited.state.pages[0].items.length,1)
 assert.deepEqual([remaining.uid,remaining.slot,remaining.items.map(x=>x.name)],[right.uid,22,['child','new']])
})

test('an earlier empty folder does not take the only matching child away from its sibling',()=>{
 const full=folder('3','F',link('4','A'))
 const s=sync(initial(),bar(full)).state
 const next=sync(s,bar(folder('7','F'),full),'new')
 assert.deepEqual(next.counts,{...unchanged,added:1})
 assert.deepEqual(next.state.pages[0].items.map(x=>x.bookmarkId),['3','7'])
 const after=sync(next.state,bar(full),'new')
 assert.equal(after.state.pages[0].items.length,1)
 assert.equal(after.state.pages[0].items[0].uid,s.pages[0].items[0].uid)
})

test('matching a move already made locally does not add another same-URL shortcut',()=>{
 const a=link('4','A'),b=link('5','B')
 const s=sync(initial(),bar(folder('3','F',a),b)).state
 const items=s.pages[0].items
 const moved=items[0].items.pop()
 moved.slot=12
 items.push(moved)
 for(const order of [[a,b],[b,a]]){
  const next=sync(s,bar(folder('3','F'),...order),'new')
  assert.deepEqual(next.counts,unchanged)
  assert.equal(next.matched,3)
  assert.deepEqual(names(next.state),['F','B','A'])
  assert.equal(next.state.pages[0].items[2].slot,12)
  const deleted=sync(next.state,bar(folder('3','F'),b),'new')
  assert.deepEqual(names(deleted.state),['F','B'])
 }
})

test('file, denied and cloud restore keep manual consent separate and preserve true conflicts',async()=>{
 const records=require('../kernel/config-records.js')
 const snapshot=require('../src/webdav-snapshot.js')(require('../src/config-index.js')(records))
 const root=bar(link('3','A'),link('4','B'),folder('5','group',folder('6','nested',link('7','A'))))
 const local=initial()
 local.pages[0].items.push({uid:'mine',slot:7,name:'mine',url:'https://local.invalid/'})
 const a=sync(local,root).state
 const both=sync(a,root,'old','manual',['directory']).state
 const fresh=bar(link('3','B'),link('4','A'),root.children[0].children[2],link('8','new','new'))
 const original=structuredClone(fresh)
 let reads=0
 const api={bookmarks:{getTree:async()=>{reads++;return [fresh]}}}
 const code=readFileSync(require.resolve('../plugins/bookmarks/sources.js'),'utf8')
 const sources=runInNewContext(code+'\nBookmarkSources',{Core:C,Platform:{api},TARGET_INDEX:{},
  extensionMode:true,privateHost:false,storeKey:'test',localStorage:{getItem:()=>'new'}})
 const pack=s=>snapshot.pack({...s,schemaVersion:1,davBooks:[],paperBackup:{kind:'preset',version:1}},new Map())
 const remote=await pack(both)
 const backup=restore(await snapshot.unpack(remote))
 const denied=await sources.restoreConfig(backup,false)
 assert.equal(reads,0)
 assert.match(denied.notice,/未获书签权限/)
 for(const key of ['auto','manual','local'])assert.deepEqual(C.siteLibrary(denied.state,key).pages,C.siteLibrary(backup,key).pages)
 const cloud=await sources.restoreConfig(restore(denied.state),true,{synchronizing:true})
 assert.equal(reads,1)
 assert.deepEqual(names(cloud.state),['A','B','group','new'])
 assert.deepEqual(C.siteLibrary(cloud.state,'manual').pages,C.siteLibrary(backup,'manual').pages)
 const baseline=await pack(cloud.state)
 const basis=snapshot.basis('first',baseline,remote)
 const noop=snapshot.resolve(basis,await pack(restore(cloud.state)),remote)
 assert.deepEqual([noop.ours.size,noop.theirs.size,noop.conflicts.length],[0,0,0])
 const edit=structuredClone(cloud.state)
 edit.pages[0].items[0].name='mine A'
 const other=structuredClone(backup)
 other.pages[0].items[0].name='their A'
 const ours=await pack(edit),theirs=await pack(other)
 assert.deepEqual(snapshot.resolve(basis,ours,theirs).conflicts,['workspace'])
 assert.equal(names(await snapshot.unpack(ours))[0],'mine A')
 assert.equal(names(await snapshot.unpack(theirs))[0],'their A')
 const file=await sources.restoreConfig(restore(denied.state),true)
 assert.equal(reads,2)
 const manual=sync(cloud.state,fresh,'new','manual',['directory'])
 assert.deepEqual(manual.counts,{...unchanged,added:1})
 assert.deepEqual(names(C.siteLibrary(manual.state,'manual')),names(C.siteLibrary(file.state,'manual')))
 assert.deepEqual(sync(restore(manual.state),fresh,'new','manual',['directory']).preview,[])
 assert.deepEqual(C.siteLibrary(file.state,'local').pages,local.pages)
 assert.deepEqual(fresh,original)
})

test('revoking access cancels a pending read, reports once and resumes only the automatic copy',async()=>{
 const {createPluginScope}=require('../src/plugin-runtime')
 const event=()=>{
  const listeners=new Set()
  return {addListener:fn=>listeners.add(fn),removeListener:fn=>listeners.delete(fn),
   fire(){for(const fn of [...listeners])fn({permissions:['bookmarks']})}}
 }
 const root=bar(link('3','A'))
 const auto=sync(initial(),root).state
 const state=sync(auto,root,'old','manual',['directory']).state
 let granted=true,run,release,reads=0,writes=0
 const pending=new Promise(resolve=>{release=resolve})
 const permissions={contains:async()=>granted,onAdded:event(),onRemoved:event()}
 const bookmarks={getTree:()=>++reads===1?pending:[bar(link('3','renamed'),link('4','new','new'))]}
 const notices=[]
 const context={Core:C,Platform:{api:{permissions,bookmarks}},state,TARGET_INDEX:{},createPluginScope,
  window:{addEventListener(){}},document:{addEventListener(){},querySelector:()=>null},
  studio:{open:false,addEventListener(){}},dlg:{open:false},installed:()=>true,ready:true,saved:'v',
  extensionMode:true,privateHost:false,requestedFull:undefined,drag:false,organizing:false,choosing:false,opened:null,
  setTimeout:fn=>{run=fn},clearTimeout(){},msg:note=>notices.push(note),localBookmarkSource:()=>'old',
  readDesktop:()=>'v',draw(){writes++;return true}}
 const code=readFileSync(require.resolve('../plugins/bookmarks/sources.js'),'utf8')
 const sources=runInNewContext(code+'\nBookmarkSources',context)
 sources.observe()
 const started=run()
 await new Promise(setImmediate)
 assert.equal(reads,1)
 granted=false
 permissions.onRemoved.fire()
 release([bar()])
 await started
 await run()
 await run()
 assert.deepEqual([reads,writes,notices.length],[1,0,1])
 assert.match(notices[0],/重新授权/)
 assert.equal(context.state,state)
 granted=true
 permissions.onAdded.fire()
 await run()
 await run()
 assert.deepEqual([reads,writes,notices.length],[3,1,1])
 assert.deepEqual(names(context.state),['renamed','new'])
 assert.deepEqual(names(C.siteLibrary(context.state,'manual')),['A'])
})
