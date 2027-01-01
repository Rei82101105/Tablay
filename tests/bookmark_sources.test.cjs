const test=require('node:test')
const assert=require('node:assert/strict')
const C=require('../src/core')
const link=(id,name)=>({id,title:name,url:'https://example.org/'+id})
const dir=(id,title,...children)=>({id,title,children})
const tree=(...items)=>dir('0','',dir('1','收藏夹栏',...items),dir('2','其他',link('99','Never')))
const first=tree(dir('3','目录',link('4','A'),link('5','B')),link('6','C'))
const changed=tree(dir('3','改名',link('4','Alpha'),link('7','D')),link('6','C'),dir('8','新目录',link('9','E')))
const restore=s=>C.validate(JSON.parse(JSON.stringify(s)),{})
function start(){
 const s=C.initial()
 s.bookmarks=true
 s.initialized=true
 s.pages[0].items=[{uid:'local',name:'本地',url:'https://example.com/',slot:5}]
 C.rememberLayout(s)
 return s
}
const sync=(s,root,mode='auto',targets=['tablet','directory'])=>C.syncToolbar(s,root,{},'my-profile',mode,targets)
const names=s=>s.pages.flatMap(p=>p.items.map(i=>i.name))
test('descriptions belong to individual website copies and survive sync and config round trips',()=>{
 let s=sync(start(),first).state
 const site=s.pages[0].items[0].items[0]
 site.description='  项目文档与发布记录  '
 const original=JSON.stringify(changed)
 s=restore(sync(restore(s),changed).state)
 const after=s.pages[0].items[0].items[0]
 assert.equal(after.name,'Alpha')
 assert.equal(after.description,'项目文档与发布记录')
 assert.equal(JSON.stringify(changed),original)
 assert.ok(!s.siteStamp.includes('项目文档'))
 assert.ok(!JSON.stringify(s.otherDesktop).includes('项目文档'))
 after.description='   '
 assert.ok(!('description' in restore(s).pages[0].items[0].items[0]))
})
test('a large import previews removals, old titles and changed destinations before new sites',()=>{
 const s=sync(start(),first).state
 const many=Array.from({length:19},(_,i)=>link(String(100+i),'new '+i))
 const result=sync(s,tree(...many,dir('3','目录',{...link('4','A2'),url:'https://another.example/'},link('5','B'))))
 assert.deepEqual(result.counts,{added:19,updated:1,removed:1})
 const [removed,changed]=result.preview
 assert.equal(removed.kind,'removed')
 assert.equal(removed.name,'C')
 assert.equal(changed.kind,'updated')
 assert.equal(changed.before,'A')
 assert.equal(changed.name,'A2')
 assert.equal(changed.previousUrl,'https://example.org/4')
 assert.equal(changed.url,'https://another.example/')
 assert.equal(result.preview.length,21)
 assert.equal(result.preview.at(-1).name,'new 18')
 assert.deepEqual(names(s),['目录','C'])
})
test('selectable shared sources do not overwrite the existing desktop or one another',()=>{
 const original=start()
 const s=sync(original,first,'auto',['tablet']).state
 assert.deepEqual(names(original),['本地'])
 assert.deepEqual(names(s),['目录','C'])
 assert.equal(C.siteSource(s,'directory'),'local')
 C.switchLayout(s,'directory')
 assert.deepEqual(names(s),['本地'])
 const next=sync(s,changed,'manual',['directory']).state
 assert.deepEqual(names(next),['改名','C','新目录'])
 const reopened=restore(next)
 C.switchLayout(reopened,'tablet')
 assert.deepEqual(names(reopened),['目录','C'])
 C.setSiteSource(reopened,'tablet','local')
 assert.deepEqual(names(reopened),['本地'])
 assert.equal(reopened.pages[0].items[0].slot,5)
 C.switchLayout(reopened,'directory')
 assert.deepEqual(names(reopened),['改名','C','新目录'])
 C.setSiteSource(reopened,'directory','local')
 assert.deepEqual(names(restore(reopened)),['本地'])
})
test('delta preview changes only browser-owned items and preserves layout and local edits',()=>{
 const s=restore(sync(start(),first).state)
 const [folder,c]=s.pages[0].items
 const uid=folder.items[0].uid
 folder.items[0].slot=13
 folder.items[0].hidden='tablet'
 c.name='自定义名称'
 folder.items.push({uid:'own',name:'本地补充',url:'https://local.test/',slot:20})
 C.switchLayout(s,'directory')
 s.pages[0].items.reverse()
 const before=structuredClone(s)
 const result=sync(s,changed)
 assert.deepEqual(s,before)
 assert.deepEqual(result.counts,{added:3,updated:2,removed:1})
 const updated=restore(result.state)
 assert.deepEqual(names(updated),['自定义名称','改名','新目录'])
 C.switchLayout(updated,'tablet')
 assert.deepEqual(names(updated),['改名','自定义名称','新目录'])
 const list=updated.pages[0].items[0].items
 assert.deepEqual(list.map(x=>x.name),['Alpha','本地补充','D'])
 assert.equal(list[0].uid,uid)
 assert.equal(list[0].slot,13)
 assert.equal(list[0].hidden,'tablet')
 assert.deepEqual(sync(updated,changed).counts,{added:0,updated:0,removed:0})
 const removed=sync(updated,tree()).state
 assert.deepEqual(removed.pages[0].items[0].items.map(x=>x.name),['本地补充'])
 assert.equal(removed.pages[0].items[0].bookmarkId,undefined)
 assert.throws(()=>sync(updated,{children:[]}))
 const relink=C.syncToolbar(updated,changed,{},'different','auto',['tablet'])
 assert.equal(relink.restored,true)
 assert.deepEqual(relink.counts,{added:0,updated:0,removed:0})
 assert.equal(JSON.parse(relink.state.siteStamp).profile,'different')
 assert.equal(relink.state.pages[0].items[0].items[0].slot,13)
 assert.throws(()=>sync(updated,changed,'auto',[]))
})
test('manual refresh of an inactive library leaves the current desktop untouched',()=>{
 const s=sync(start(),first,'manual',['directory']).state
 assert.deepEqual(names(s),['本地'])
 const edited=sync(restore(s),changed,'manual',['directory']).state
 assert.deepEqual(names(edited),['本地'])
 C.switchLayout(edited,'directory')
 assert.deepEqual(names(edited),['改名','C','新目录'])
 assert.throws(()=>sync(edited,tree(link('3','X'),link('3','Y'))))
 assert.throws(()=>restore({...edited,siteSources:{tablet:'invalid'}}))
})
test('removing bookmarks returns every desktop to its own local sites without data loss',()=>{
 const s=sync(start(),first).state
 assert.ok(C.setInstalled(s,'bookmarks',false))
 assert.equal(C.siteSource(s,'tablet'),'local')
 assert.equal(C.siteSource(s,'directory'),'local')
 assert.deepEqual(names(s),['本地'])
 assert.deepEqual(names(C.siteLibrary(s,'auto')),['目录','C'])
 assert.deepEqual(names(restore(s)),['本地'])
})
test('skip Firefox separators and unsupported protocols but reject truncated and duplicate input',()=>{
 const firstPass=sync(start(),tree({id:'sep',type:'separator'},link('3','A'),{id:'js',url:'javascript:void(0)'}))
 assert.equal(firstPass.skipped,2)
 assert.deepEqual(names(firstPass.state),['A'])
 assert.throws(()=>sync(firstPass.state,tree({id:'3',title:'broken'})))
 const bad=structuredClone(firstPass.state)
 const stamp=JSON.parse(bad.siteStamp)
 stamp.entries.push({...stamp.entries[0],id:'4'})
 bad.siteStamp=JSON.stringify(stamp)
 const repaired=sync(bad,first)
 assert.equal(repaired.restored,true)
 assert.equal(repaired.counts.removed,0)
 assert.equal(repaired.state.pages[0].items[0].name,'A')
 assert.deepEqual(sync(repaired.state,first).counts,{added:0,updated:0,removed:0})
 assert.deepEqual(names(bad),['A'])
})
test('updating just the web address keeps the site ID, slot and locally edited title',()=>{
 const s=sync(start(),tree(link('3','A'))).state
 const ref=s.pages[0].items[0]
 ref.name='我的链接'
 ref.slot=28
 const changed=tree({...link('3','A'),url:'https://changed.example/path'})
 const result=sync(s,changed)
 assert.deepEqual(result.counts,{added:0,updated:1,removed:0})
 const next=restore(result.state).pages[0].items[0]
 assert.equal(next.uid,ref.uid)
 assert.equal(next.slot,28)
 assert.equal(next.name,'我的链接')
 assert.equal(next.url,'https://changed.example/path')
})
