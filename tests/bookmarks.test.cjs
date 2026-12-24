const test=require('node:test')
const assert=require('node:assert/strict')
const C=require('../src/core')
const link=(id,slug)=>({id,title:slug,url:'https://example.org/'+slug})
const folder=(id,title,...children)=>({id,title,children})
const tree=(...items)=>({children:[folder('1','toolbar',...items)]})
const restore=state=>C.validate(JSON.parse(JSON.stringify(state)),{})
const items=result=>result.state.pages[result.state.page].items

test('restoring a toolbar does not hide reused IDs, even without an explicit source',()=>{
 const first=C.importToolbar(C.initial(),tree(link('10','a')),{})
 const second=C.importToolbar(restore(first.state),tree(link('10','b')),{})
 assert.deepEqual(items(second).map(x=>x.url),[link('10','a').url,link('10','b').url])
 assert.equal(second.conflicts,1)
 assert.equal(second.links,1)
})

test('scope IDs to the local profile, keep both folders, count invalid entries and honor edits',()=>{
 const a=tree(folder('2','A',link('3','one')),link('4','two'))
 const b=tree(folder('2','B',link('3','other')),folder('4','C',link('5','other')),{id:'6',url:'file:///tmp'})
 const first=C.importToolbar(C.initial(),a,{},'source-a')
 const [dir,entry]=items(first)
 dir.name='renamed'
 dir.slot=7
 entry.name='custom link'
 entry.url='https://example.org/custom'
 entry.slot=2
 dir.items.push(items(first).pop())
 const before=structuredClone(first.state)
 const second=C.importToolbar(restore(first.state),b,{},'source-b')
 assert.deepEqual(first.state,before)
 assert.deepEqual(items(second).map(x=>x.name),['renamed','B','C'])
 assert.equal(second.links,2)
 assert.equal(second.folders,2)
 assert.equal(second.conflicts,3)
 assert.equal(second.existing,0)
 assert.equal(second.skipped,1)
 assert.deepEqual(items(second)[0],dir)
 const third=C.importToolbar(restore(second.state),b,{},'source-b')
 assert.equal(third.existing,4)
 assert.equal(third.conflicts,0)
 assert.deepEqual(third.state.pages,second.state.pages)
 a.children[0].children[0].children.push(link('7','new'))
 const fourth=C.importToolbar(restore(third.state),a,{},'source-a')
 assert.equal(fourth.existing,3)
 assert.equal(fourth.links,1)
 assert.equal(fourth.conflicts,0)
 assert.deepEqual(items(fourth)[0].items.map(x=>x.name),['one','custom link','new'])
 assert.equal(items(fourth)[0].slot,7)
})

test('legacy toolbar without profile mapping can be adopted without losing conflicts',()=>{
 const original=tree(folder('10','original',link('11','same')),link('12','old'))
 const state=C.importToolbar(C.initial(),original,{}).state
 const imported=tree(folder('10','foreign',link('11','same')),link('12','old'))
 const incoming=C.importToolbar(restore(state),imported,{},'new')
 assert.equal(incoming.existing,1)
 assert.equal(incoming.conflicts,2)
 assert.equal(incoming.folders,1)
 assert.equal(incoming.links,1)
 assert.equal(items(incoming)[1].bookmarkSource,'new')
 assert.equal(C.importToolbar(restore(incoming.state),imported,{},'new').existing,3)
 items(incoming)[1].bookmarkSource=[]
 assert.throws(()=>restore(incoming.state))
})

test('a manual pin does not replace the first toolbar copy',()=>{
 const state=C.initial(),entry=link('21','pinned')
 state.pages[0].items.push(C.bookmarkItem(entry))
 const result=C.importToolbar(state,tree(entry),{},'profile')
 assert.equal(result.links,1)
 assert.equal(result.conflicts,0)
 assert.equal(items(result)[0].bookmarkSource,'profile')
 assert.equal(C.importToolbar(restore(result.state),tree(entry),{},'profile').existing,1)
})

test('icons default to local and preserve saved choices',()=>{
 assert.equal(C.initial().onlineIcons,false)
 for(const onlineIcons of [true,false])assert.equal(restore({...C.initial(),onlineIcons}).onlineIcons,onlineIcons)
 assert.equal(restore({...C.initial(),onlineIcons:undefined}).onlineIcons,false)
 assert.equal(C.initial().enhanceIcons,false)
})

test('toolbar imports deduplicate within folders but keep intentional repeats',()=>{
 const source=tree(link('10','a'),link('11','a'),folder('12','F',link('13','a'),link('14','a')))
 const first=C.importToolbar(C.initial(),source,{},'profile')
 assert.equal(first.links,2)
 assert.equal(first.existing,2)
 const [linkA,dir]=items(first)
 assert.equal(dir.items.length,1)
 items(first).push({uid:C.uid(),name:'再收藏',url:linkA.url,slot:2})
 const next=C.importToolbar(restore(first.state),source,{},'profile')
 assert.equal(next.links,0)
 assert.deepEqual(items(next),items(first))
})
