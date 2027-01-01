const test=require('node:test')
const assert=require('node:assert/strict')
const C=require('../src/core')
const link=(id,title)=>({id,title,url:'https://fixture.invalid/'+title})
const folder=(id,title,...children)=>({id,title,children})
const tree=(...children)=>folder('0','',folder('1','bar',...children))
const sync=(s,root,owner='local',mode='auto',targets=['tablet'])=>
 C.syncToolbar(s,root,{},owner,mode,targets)
const restored=s=>C.prepareBookmarkRestore(C.validate(JSON.parse(JSON.stringify(s)),{}))
const root=tree(folder('2','hidden-folder',link('3','hidden'),link('4','kept')),link('5','other'))
const items=s=>s.pages[0].items
function move(s){
 const group=items(s)[0],moved=group.items[0]
 // The user previously moved one child out of this source folder.
 const keep=group.items.pop()
 keep.slot=3
 items(s).push(keep)
 C.excludeBookmarkItems(s,new Map([[group.uid,group],[moved.uid,moved]]))
 items(s).shift()
 return keep.uid
}

test('a moved folder retains no source text and does not unpin its former children',()=>{
 const original=structuredClone(root)
 const s=sync(C.initial(),root).state
 const keep=move(s)
 const stamp=JSON.parse(s.siteStamp)
 assert.deepEqual(stamp.excluded,[['local','2'],['local','3']])
 assert.equal(stamp.entries.find(x=>x.id==='4').parent,'1')
 assert.doesNotMatch(s.siteStamp,/hidden-folder|fixture\.invalid\/hidden/)
 const result=sync(restored(s),root)
 assert.deepEqual(result.counts,{added:0,removed:0,updated:0})
 assert.equal(items(result.state).find(x=>x.uid===keep).name,'kept')
 const changed=tree(folder('2','private-title',link('3','private-site'),link('4','renamed'),link('6','new')),link('5','other'))
 const next=sync(result.state,changed)
 assert.deepEqual(next.counts,{added:1,removed:0,updated:1})
 assert.deepEqual(items(next.state).map(x=>x.name),['other','renamed','new'])
 assert.doesNotMatch(JSON.stringify([next.state,next.preview]),/private-title|private-site/)
 assert.deepEqual(root,original)
})

test('same-source exclusions survive empty bars, later restores and explicit source selection',()=>{
 for(const mode of ['manual','auto']){
  const s=sync(C.initial(),root,'local',mode).state
  move(s)
  const empty=sync(s,tree(),'local',mode).state
  assert.deepEqual(items(empty),[])
  const waiting=sync(restored(empty),tree(),'local',mode)
  assert.equal(waiting.waiting,true)
  const fresh=sync(waiting.state,root,'local',mode).state
  assert.deepEqual(items(fresh).map(x=>x.name),['kept','other'])
  C.setSiteSource(fresh,'tablet','local')
  const again=sync(restored(fresh),root,'local',mode).state
  assert.deepEqual(items(again).map(x=>x.name),['kept','other'])
  assert.doesNotMatch(again.siteStamp,/hidden/)
 }
})

test('other copies and profiles are independent, even when they reuse browser IDs',()=>{
 const first=sync(C.initial(),root).state
 const s=sync(first,root,'local','manual',['directory']).state
 const previous=structuredClone(C.siteLibrary(s,'manual'))
 move(s)
 assert.deepEqual(C.siteLibrary(s,'manual'),previous)
 const imported=sync(restored(s),tree(link('3','different')),'another-profile')
 assert.equal(items(imported.state).filter(x=>x.name==='different').length,1)
})

test('legacy copies missing the full source record retain their own shortcut identities',()=>{
 for(const stamp of [undefined,'broken','{"restore":true}',
   '{"profile":"local","bar":"1","page":"home","entries":[]}']){
  const s=sync(C.initial(),root).state
  s.siteStamp=stamp
  move(s)
  const result=sync(restored(s),root)
  assert.doesNotMatch(result.state.siteStamp,/hidden-folder|fixture\.invalid\/hidden/)
  assert.ok(items(result.state).some(x=>x.name==='other'))
 }
})

test('the bounded exclusion list cannot silently drop an earlier protection',()=>{
 const s=sync(C.initial(),root).state
 const record=JSON.parse(s.siteStamp)
 record.excluded=Array.from({length:9999},(_,i)=>['local','seen'+i])
 s.siteStamp=JSON.stringify(record)
 const before=structuredClone(s),node=items(s)[1]
 assert.throws(()=>C.excludeBookmarkItems(s,new Map([[node.uid,node]])),/已满/)
 assert.deepEqual(s,before)
})
