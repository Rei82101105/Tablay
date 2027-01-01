const test=require('node:test')
const assert=require('node:assert/strict')
const C=require('../src/core')
const folder=(title,...children)=>({title,children})
const link=(title,url='https://book.test/'+title)=>({title,url})
const lib={id:'books2026',name:'外部资料'}
const tree=[folder('文档',link('一'),folder('参考',link('二'))),link('三')]
const restore=s=>C.validate(JSON.parse(JSON.stringify(s)),{})
function base(){
 const s=C.initial()
 s.bookmarks=true;s.initialized=true
 s.pages[0].items=[{uid:'personal',name:'我的书签',url:'https://mine.test',slot:13}]
 C.rememberLayout(s)
 return s
}
const copy=(s,layouts=['directory'],nodes=tree,book=lib,options={})=>
 C.copyBook(s,book,nodes,layouts,{},options)
const links=s=>s.pages.flatMap(function walk(n){return n.items?n.items.flatMap(walk):[n.url]})
test('a file description stays with the website through copy, compaction and restore',()=>{
 const info='用于阅读文档'
 const nodes=[{title:'项目',url:'https://book.test/a',description:info},
   ...Array.from({length:250},(_,i)=>link('site'+i))]
 const {state:s}=copy(base(),['tablet'],nodes)
 const key=C.siteSource(s,'tablet')
 const config=C.storageRecord(s)
 assert.equal(config.bookRows.length,250)
 const library=C.siteLibrary(restore(config),key)
 const entry=library.pages[0].items[0]
 assert.equal(entry.description,info)
 assert.equal(entry.name,'项目')
 entry.description='定制说明'
 assert.equal(nodes[0].description,info)
})
test('a manual copy targets only the chosen desktop and roundtrips the original and file source',()=>{
 const original=base(),before=structuredClone(original)
 original.linkedBar=true
 const {state:s,added}=copy(original)
 assert.equal(added,3)
 assert.deepEqual(original,{...before,linkedBar:true})
 assert.equal(C.siteSource(s),'local')
 assert.equal(s.linkedBar,false)
 assert.deepEqual(links(s),['https://mine.test'])
 const reopened=restore(s)
 const key=C.siteSource(reopened,'directory')
 assert.equal(C.fileSources(reopened,'directory')[0].key,key)
 assert.equal(C.fileSources(reopened,'tablet').length,0)
 C.switchLayout(reopened,'directory')
 assert.deepEqual(links(reopened),['一','二','三'].map(x=>new URL(link(x).url).href))
 assert.equal(reopened.pages[0].items[0].items[1].name,'参考')
 assert.equal(reopened.pages[0].name,lib.name)
 assert(!JSON.stringify(reopened.pages).includes('bookmarkId'))
 C.setSiteSource(reopened,'directory','local')
 assert.deepEqual(links(restore(reopened)),['https://mine.test'])
 C.setSiteSource(reopened,'directory',key)
 assert.equal(links(restore(reopened)).length,3)
})
test('editable copies of the same file do not cross desktop or synchronization boundaries',()=>{
 const s=copy(base(),['tablet','directory']).state
 const keys=['tablet','directory'].map(x=>C.siteSource(s,x))
 assert.equal(new Set(keys).size,2)
 s.pages[0].items[0].items[0].name='本地改名'
 C.switchLayout(s,'directory')
 assert.equal(s.pages[0].items[0].items[0].name,'一')
 assert.throws(()=>C.setSiteSource(s,'directory',keys[0]))
 const browser=folder('root',{id:'1',title:'bar',children:[{...link('Chrome'),id:'5'}]})
 const t=C.syncToolbar(restore(s),browser,{},'test-profile','auto',['directory']).state
 C.switchLayout(t,'directory')
 assert.deepEqual(links(t),['https://book.test/Chrome'])
 C.switchLayout(t,'tablet')
 assert.equal(t.pages[0].items[0].items[0].name,'本地改名')
 const r=C.removeFileSource(t,keys[1],{})
 assert.equal(C.siteSource(r,'directory'),'auto')
 assert.equal(C.fileSources(r,'directory').length,0)
 assert.equal(C.siteSource(r,'tablet'),keys[0])
 const v=C.removeFileSource(r,keys[0],{})
 assert.deepEqual(links(restore(v)),['https://mine.test'])
 assert.throws(()=>C.removeFileSource(s,'local',{}))
 assert.throws(()=>C.removeFileSource(s,'manual',{}))
})
test('repeated sends retain edits, positions, paths and prior files, and count duplicates explicitly',()=>{
 const s=copy(base(),['tablet']).state
 s.pages[0].items[0].items[0].slot=35
 const result=copy(s,['tablet'],[...tree,link('四'),link('四')])
 assert.equal(result.added,1)
 assert.equal(result.duplicates,4)
 assert.equal(links(result.state).length,4)
 assert.equal(result.state.pages[0].items[0].items[0].slot,35)
 const t=copy(result.state,['tablet'],[link('其他')],{...lib,id:'otherBook'}).state
 assert.equal(C.fileSources(t,'tablet').length,2)
 assert.equal(links(t).length,1)
 assert.deepEqual(links(C.siteLibrary(t,C.siteSource(s))),links(result.state))
 const repeat=copy(t,['tablet'],[link('其他')],{...lib,id:'otherBook'},{duplicates:true})
 assert.equal(links(restore(repeat.state)).length,2)
})
test('oversize, malformed input and uninstalled destinations cannot partially change a desktop',()=>{
 const s=base()
 C.setInstalled(s,'directory',false)
 const before=structuredClone(s)
 for(const targets of [[],['tablet','directory'],['madeup'],['bookmarks']])assert.throws(()=>copy(s,targets))
 assert.throws(()=>copy(s,['tablet'],[link('x','javascript:bad()')]))
 let deep=link('end')
 for(let i=0;i<12;i++)deep=folder('level',deep)
 assert.throws(()=>copy(s,['tablet'],[deep]),/层/)
 assert.throws(()=>copy(s,['tablet'],Array.from({length:10000},(_,i)=>link('b'+i))),/容量/)
 assert.deepEqual(s,before)
 const t=copy(s,['tablet']).state
 const key=C.siteSource(t)
 assert.throws(()=>restore({...t,siteSources:{directory:key}}))
 assert.throws(()=>restore({...t,fileSources:{}}))
 assert.throws(()=>restore({...t,fileSources:{[key]:{layout:'tablet',name:'bad',id:'__proto__'}}}))
})
test('folder-aware search and explicit selection avoid copying a parent and its descendants twice',()=>{
 const index=C.indexBook(tree)
 assert.equal(index.links,3)
 assert.equal(index.folders,2)
 assert.deepEqual(index.find('参考 二').map(x=>x.node.title),['二'])
 assert.deepEqual(index.find('BOOK.test').map(x=>x.node.title),['一','二','三'])
 assert.deepEqual(index.select(new Set([0,2,3,4])),tree)
 assert.deepEqual(index.select(new Set([3])),[tree[0].children[1].children[0]])
 assert.equal(index.rows[3].path,'文档 / 参考')
})
test('a browser export can be opened at its first useful level without removing ancestors',()=>{
 const nodes=[folder('收藏栏',folder('组',folder('开发工具',...tree)))]
 const index=C.indexBook(nodes)
 const initial=index.landing
 assert.equal(initial.node.title,'开发工具')
 assert.equal(initial.parent.node.title,'组')
 assert.equal(index.roots[0].node,nodes[0])
 assert.equal(C.indexBook([folder('我选的分组',...tree)]).landing,null)
 assert.equal(C.indexBook([folder('文档组',...Array.from({length:80},(_,i)=>link('文档'+i)))]).landing,null)
 const batch=index.project(new Set([0,3,4,5,6]))
 assert.deepEqual(batch,nodes)
 const partial=index.project(new Set([4,6]))
 assert.deepEqual(partial,[folder('收藏栏',folder('组',folder('开发工具',folder('文档',tree[0].children[0],tree[0].children[1]))))])
})
test('copy warnings count nested rows once, relative to the current selection',()=>{
 const index=C.indexBook([folder('全部',...Array.from({length:9999},(_,n)=>link('资料'+n)))])
 assert.equal(index.copyTooLarge(index.roots),true)
 assert.equal(index.copyTooLarge(index.roots[0].children),false)
 assert.equal(index.copyTooLarge(index.roots,new Set([1,2])),false)
 assert.equal(index.copyTooLarge([],new Set([0])),true)
 const together=C.indexBook([folder('文档',...Array.from({length:9998},(_,n)=>link('资料'+n))),link('补充')])
 assert.equal(together.copyTooLarge([together.rows[1],together.rows[0]]),false)
 assert.equal(together.copyTooLarge([],new Set([0,1,9999])),true)
 const children=new Set(together.rows.slice(1).map(row=>row.i))
 assert.equal(together.copyTooLarge([],children),false)
 assert.equal(together.copyTooLarge([],children,true),true)
 let deep=link('网站')
 for(let i=0;i<11;i++)deep=folder('层'+i,deep)
 const nested=C.indexBook([deep])
 assert.equal(nested.copyTooLarge(nested.roots),true)
 assert.equal(nested.copyTooLarge(nested.roots[0].children),false)
 assert.equal(nested.copyTooLarge([],new Set([11])),false)
 assert.equal(nested.copyTooLarge([],new Set([11]),true),true)
})
test('large editable copies share storage only, not identity, positions or edits',()=>{
 const batch=Array.from({length:1550},(_,n)=>link('资料站 '+n,'https://example.org/very/long/site/path/'+n))
 const s=copy(base(),['tablet','directory'],[folder('个人分类',...batch)]).state
 const first=s.pages[0].items[0].items[0]
 first.name='独立改名'
 first.pos=[.1,.5]
 first.hidden='tablet'
 C.rememberLayout(s)
 assert(!s.otherDesktop)
 const raw=JSON.stringify(s)
 const saved=JSON.stringify(C.storageRecord(s))
 assert(saved.length<raw.length*.77)
 assert.equal(JSON.stringify(s),raw)
 const t=restore(JSON.parse(saved))
 assert.deepEqual(t.pages,s.pages)
 C.switchLayout(t,'directory')
 assert.equal(t.pages[0].items[0].items[0].name,'资料站 0')
 assert.notEqual(t.pages[0].items[0].items[0].uid,first.uid)
 assert(!t.otherDesktop)
 C.setSiteSource(t,'directory','local')
 assert.deepEqual(links(restore(C.storageRecord(t))),['https://mine.test'])
 const bad=JSON.parse(saved)
 bad.bookRows[0][1]='javascript:alert(1)'
 assert.throws(()=>restore(bad))
 const damaged=JSON.parse(saved)
 damaged.bookRows=[]
 assert.throws(()=>restore(damaged))
})
test('different collections with the same display name keep recognizable, independent sources',()=>{
 const a=copy(base(),['tablet']).state
 const b=copy(a,['tablet','directory'],[link('另一份')],{...lib,id:'second'}).state
 const names=s=>C.fileSources(s,'tablet').map(x=>x.name)
 assert.deepEqual(names(restore(b)),['外部资料','外部资料 (2)'])
 assert.equal(C.fileSources(b,'directory')[0].name,'外部资料')
 assert.equal(b.pages[0].name,'外部资料 (2)')
 const third=copy(b,['tablet'],[link('资料')],{...lib,id:'third'}).state
 assert.equal(names(restore(third))[2],'外部资料 (3)')
 const long='文'.repeat(256)
 assert.equal(C.uniqueBookName(long,[long]),'文'.repeat(252)+' (2)')
})
