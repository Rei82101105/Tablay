const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const path=require('node:path')
const C=require('../src/core')
const {createPluginScope}=require('../src/plugin-runtime.js')
const source=file=>fs.readFileSync(path.resolve(__dirname,'../plugins/bookmarks',file),'utf8')
const link=(id,slug)=>({id,title:slug,url:'https://example.org/'+slug})
const folder=(id,title,...children)=>({id,title,children})
const tree=(...nodes)=>folder('root','',folder('1','bar',...nodes),folder('2','other',link('secret','private')))
const first=tree(folder('3','工作',link('4','a'),link('5','b')),link('6','c'))
const moved=tree(folder('30','工作',link('40','a'),link('41','d')),link('6','new'),link('7','new'))
const restore=s=>C.validate(JSON.parse(JSON.stringify(s)),{})
const sync=(s,root,profile='new')=>C.syncToolbar(s,root,{},profile,'auto',['tablet'])
test('old installs reconnect during ordinary checks even if they never re-import a backup',()=>{
 const original=backup(),saved=structuredClone(original)
 const a=sync(original,first)
 assert.equal(a.restored,true)
 assert.deepEqual(a.counts,{added:0,updated:0,removed:0})
 assert.deepEqual(a.state.pages[0].items.map(x=>x.uid),original.pages[0].items.map(x=>x.uid))
 assert.equal(a.state.pages[0].items[0].items[0].bookmarkSource,'new')
 assert.equal(JSON.parse(a.state.siteStamp).profile,'new')
 assert.deepEqual(original,saved)
 const checked=sync(restore(a.state),first)
 assert.equal(checked.restored,false)
 assert.deepEqual(checked.state,a.state)
 const fresh=tree(folder('13','工作',link('14','a'),link('15','b')),link('16','c'))
 fresh.children[0].id='toolbar_____'
 const barChange=sync(checked.state,fresh)
 assert.equal(barChange.restored,true)
 assert.equal(JSON.parse(barChange.state.siteStamp).bar,'toolbar_____')
 assert.deepEqual(barChange.counts,{added:0,updated:0,removed:0})
 assert.equal(barChange.state.pages[0].items[0].uid,original.pages[0].items[0].uid)
 assert.equal(barChange.state.pages[0].items[0].items[0].bookmarkId,'14')
})
test('changed toolbar with recycled ids reconciles by URL, preserves custom edits and follows the new source',()=>{
 const s=backup(),[work,c]=s.pages[0].items,[a,b]=work.items
 work.name='工作资料'
 a.name='自定义'
 a.slot=25
 c.hidden='tablet'
 const remote=tree(folder('6','项目',{...link('77','a'),title:'线上名称'},link('5','d')),
  {...link('4','c'),title:'新版名称'},link('3','e'))
 const result=sync(s,remote)
 const [folderCopy,shortcut,added]=result.state.pages[0].items
 assert.equal(folderCopy.uid,work.uid)
 assert.equal(folderCopy.name,'工作资料')
 assert.equal(folderCopy.bookmarkId,'6')
 assert.deepEqual(folderCopy.items.map(x=>x.name),['自定义','b','d'])
 assert.equal(folderCopy.items[0].slot,25)
 assert.equal(folderCopy.items[1].uid,b.uid)
 assert.equal(shortcut.uid,c.uid)
 assert.equal(shortcut.name,'新版名称')
 assert.equal(shortcut.hidden,'tablet')
 assert.equal(added.name,'e')
 assert.deepEqual(result.counts,{added:2,updated:1,removed:0})
 assert.deepEqual(sync(restore(result.state),remote).counts,{added:0,updated:0,removed:0})
 const updated=sync(result.state,tree(folder('6','项目',{...link('77','a'),title:'再次改名'})))
 assert.deepEqual(updated.state.pages[0].items[0].items.map(x=>x.name),['再次改名','b'])
 assert.deepEqual(C.siteLibrary(updated.state,'manual'),C.siteLibrary(s,'manual'))
})
test('empty or partially populated new sources never wipe the copy or duplicate late arrivals',()=>{
 const s=backup()
 const waiting=sync(s,tree())
 assert.equal(waiting.waiting,true)
 assert.deepEqual(waiting.state.pages,s.pages)
 const partial=sync(restore(waiting.state),tree(folder('13','工作',link('14','a'))))
 assert.deepEqual(partial.state.pages[0].items.map(x=>x.name),['工作','c'])
 const complete=tree(folder('13','工作',link('14','a'),link('15','b')),link('16','c'))
 const next=sync(restore(partial.state),complete)
 assert.deepEqual(next.counts,{added:0,updated:0,removed:0})
 assert.equal(next.restored,true)
 assert.deepEqual(next.state.pages[0].items[0].items.map(x=>x.uid),s.pages[0].items[0].items.map(x=>x.uid))
 assert.equal(next.state.pages[0].items[1].bookmarkId,'16')
 assert.equal(sync(restore(next.state),complete).restored,false)
})
test('missing or corrupt stamps can recover from tagged desktop items alone',()=>{
 for(const marker of [undefined,'broken','{}']){
  const s=backup()
  if(marker===undefined)delete s.siteStamp
  else s.siteStamp=marker
  const result=sync(s,first)
  assert.equal(result.restored,true)
  assert.deepEqual(result.counts,{added:0,updated:0,removed:0})
  assert.deepEqual(result.state.pages[0].items.map(x=>x.uid),s.pages[0].items.map(x=>x.uid))
  assert.equal(JSON.parse(result.state.siteStamp).entries.length,4)
 }
})
test('a provider can recycle child IDs without changing its local profile or toolbar number',()=>{
 const s=backup()
 const before=s.pages[0].items[0].items.map(x=>x.uid)
 const remote=tree(folder('3','工作',link('5','a'),link('6','b')),link('4','brand-new'))
 const result=sync(s,remote,'old')
 assert.ok(result.restored)
 assert.deepEqual(result.counts,{added:1,updated:0,removed:0})
 assert.deepEqual(result.state.pages[0].items[0].items.map(x=>x.uid),before)
 assert.deepEqual(result.state.pages[0].items.map(x=>x.name),['工作','c','brand-new'])
 assert.deepEqual(sync(restore(result.state),remote,'old').counts,{added:0,updated:0,removed:0})
})
function backup(){
 const s=C.initial()
 s.initialized=s.bookmarks=s.full=true
 s.pages[0].items.push({uid:'own',name:'本地',url:'https://local.test/',slot:4})
 C.rememberLayout(s)
 const auto=C.syncToolbar(s,first,{},'old','auto',['tablet']).state
 C.rememberLayout(auto)
 const both=C.syncToolbar(auto,first,{},'old','manual',['directory']).state
 return restore(both)
}
function browser(root=moved,options={}){
 const calls=[],store=new Map()
 const context={
  Core:C,TARGET_INDEX:{},extensionMode:true,privateHost:false,storeKey:'test',structuredClone,createPluginScope,
  window:{addEventListener(){}},clearTimeout,setTimeout,
  RuntimeProfile:{needs:key=>key==='bar'},installed:()=>true,enabled:()=>true,
  localStorage:{getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)},
  Platform:{api:{
   permissions:{contains:async()=>true,request:()=>assert.fail('permission belongs to the confirmation click')},
   bookmarks:{getTree:async()=>{calls.push('tree');return [root]}}
  }},
  ...options
 }
 const {bookmarks,live}=vm.runInNewContext(source('sources.js')+'\n'+source('live-bar.js')+
  '\n;({bookmarks:BookmarkSources,live:LiveBar})',context)
 return {bookmarks,live,calls,store,context}
}
test('WebDAV restores a manual snapshot without importing unchecked changes from the local browser',async()=>{
 const {bookmarks,calls}=browser(moved)
 const source={...C.initial(),bookmarks:true}
 const s=C.syncToolbar(source,first,{},'old','manual',['tablet']).state
 const manual=C.siteLibrary(s,'manual').pages
 const flags={synchronizing:true}
 assert.equal(bookmarks.restorePlan(s,flags).toolbar,false)
 const result=await bookmarks.restoreConfig(s,true,flags)
 assert.deepEqual(C.siteLibrary(result.state,'manual').pages,manual)
 assert.deepEqual(calls,[])
 const both=backup()
 const two=await bookmarks.restoreConfig(both,true,flags)
 assert.deepEqual(C.siteLibrary(two.state,'manual').pages,C.siteLibrary(both,'manual').pages)
 assert.notDeepEqual(C.siteLibrary(two.state,'auto').pages,C.siteLibrary(both,'auto').pages)
 assert.equal(calls.length,1)
 assert.equal(bookmarks.restorePlan(s).toolbar,true)
})
test('a linked original is displayed only after save, never serialized or written by the import',async()=>{
 const s=C.initial()
 s.layout='directory'
 s.initialized=s.bookmarks=s.full=s.linkedBar=true
 s.pages[0].items=[{uid:'mine',name:'本地网站',url:'https://local.test/',slot:1}]
 const bar=folder('toolbar_____','Firefox',link('ff-node','live'))
 const original=folder('root','',bar)
 const before=structuredClone(original)
 let renders=0
 const {bookmarks,live,context,calls,store}=browser(original,{renderDirectory(){renders++}})
 const writes=[]
 for(const method of ['remove','create','update','move','removeTree'])
  context.Platform.api.bookmarks[method]=()=>writes.push(method)
 const result=await bookmarks.restoreConfig(s,true)
 assert.equal(result.state.linkedBar,true)
 assert.deepEqual(result.state,s)
 assert.equal(live.active(),false)
 assert.equal(result.commit,undefined)
 context.state=result.state
 bookmarks.afterRestore(context.state)
 assert.equal(live.active(),true)
 assert.equal(live.rootFolder().uid,'toolbar_____')
 assert.equal(live.rootFolder().items[0].name,'live')
 bookmarks.afterRestore(context.state)
 assert.equal(renders,1)
 assert.deepEqual(calls,['tree'])
 assert.deepEqual(writes,[])
 assert.equal(store.size,0)
 assert.deepEqual(original,before)
 assert.equal(C.backupText(result.state).includes('ff-node'),false)
 live.leave()
 const denied=await bookmarks.restoreConfig({...s,barOnly:true},false)
 assert.equal(denied.state.linkedBar,false)
 assert.equal(denied.state.barOnly,undefined)
 assert.deepEqual(denied.state.pages,s.pages)
 assert.deepEqual(calls,['tree'])
 const stale=await bookmarks.restoreConfig(s,true)
 bookmarks.afterRestore(stale.state)
 assert.equal(live.active(),false)
})
test('reconnect both copies once across profiles without replacing local websites, names, positions or hidden items',async()=>{
 const s=backup(), [dir,c]=s.pages[0].items
 dir.name='自定义'
 dir.items[0].slot=18
 dir.items[0].hidden='directory'
 dir.items[0].name='重命名'
 dir.items.push(c)
 s.pages[0].items.pop()
 const before=structuredClone(s)
 const {bookmarks,calls,store}=browser()
 assert.equal(bookmarks.restorePlan(s).permission,true)
 assert.equal(bookmarks.restorePlan(s).toolbar,true)
 assert.deepEqual(calls,[])
 const result=await bookmarks.restoreConfig(s,true)
 assert.deepEqual(calls,['tree'])
 assert.deepEqual(s,before)
 assert.equal(store.size,0)
 assert.equal(result.commit(),'')
 const profile=store.get('test.bookmarkSource')
 assert.ok(profile&&profile!=='old')
 let next=restore(result.state)
 assert.deepEqual(next.siteSources,s.siteSources)
 assert.deepEqual(C.siteLibrary(next,'local'),C.siteLibrary(s,'local'))
 const [installed,newLink]=next.pages[0].items
 assert.equal(next.pages[0].items.length,2)
 assert.equal(newLink.name,'new')
 assert.equal(installed.name,'自定义')
 assert.equal(installed.uid,dir.uid)
 assert.deepEqual(installed.items.map(x=>x.name),['重命名','b','c','d'])
 assert.deepEqual(installed.items[0],{...dir.items[0],bookmarkId:'40',bookmarkSource:profile})
 assert.equal(next.otherDesktop.pages[0].items[0].items.at(-1).uid,installed.items.at(-1).uid)
 assert.equal(C.siteLibrary(next,'manual').pages[0].items.length,3)
 assert.equal(JSON.stringify(next).includes('private'),false)
 const again=await bookmarks.restoreConfig(next,true)
 assert.deepEqual(restore(again.state),next)
 assert.deepEqual(C.syncToolbar(next,moved,{},profile,'auto',['tablet']).counts,{added:0,updated:0,removed:0})
 const changed=tree(folder('30','工作',link('41','d')))
 next=C.syncToolbar(next,changed,{},profile,'auto',['tablet']).state
 assert.deepEqual(next.pages[0].items[0].items.map(x=>x.name),['b','c','d'])
 assert.equal(C.siteLibrary(next,'manual').pages[0].items.length,3)
})
test('permission denial, previews and disabled plugins keep copies and skip all browser reads',async()=>{
 for(const options of [{},{extensionMode:false},{privateHost:true},{disabled:true}]){
  const s=backup()
  s.linkedBar=true
  if(options.disabled)s.bookmarks=false
  const {bookmarks,calls,store}=browser(moved,options)
  const permitted=!Object.keys(options).length
  assert.equal(bookmarks.restorePlan(s).permission,permitted)
  const result=await bookmarks.restoreConfig(s,!permitted)
  assert.deepEqual(calls,[])
  assert.equal(store.size,0)
  assert.deepEqual(result.state.pages,s.pages)
  assert.deepEqual(result.state.siteSources,s.siteSources)
  assert.ok(result.notice)
  if(permitted)assert.equal(result.state.linkedBar,false)
  const retry=C.syncToolbar(restore(result.state),moved,{},'local','auto',['tablet'])
  assert.equal(retry.counts.removed,0)
  assert.equal(retry.state.pages[0].items.length,3)
 }
})
test('the first automatic check after a denied import does not replace the undo action',async()=>{
 let run
 const notices=[]
 const {bookmarks,context,calls}=browser(moved,{
  document:{addEventListener(){},hidden:false,querySelector(){return null}},
  studio:{open:false,addEventListener(){}},ready:true,saved:'version',requestedFull:undefined,
  drag:false,organizing:false,choosing:false,opened:null,dlg:{open:false},
  setTimeout(fn){run=fn},msg:text=>notices.push(text)
 })
 context.Platform.api.permissions.contains=async()=>false
 const result=await bookmarks.restoreConfig(backup(),false)
 context.state=result.state
 bookmarks.observe()
 bookmarks.afterRestore(context.state)
 await run()
 assert.deepEqual(calls,[])
 assert.deepEqual(notices,[])
})
test('bookmark search alone requests access without reading the browser tree',async()=>{
 const s=C.initial()
 s.bookmarks=true
 const {bookmarks,calls}=browser()
 assert.equal(bookmarks.restorePlan(s).permission,true)
 assert.equal(bookmarks.restorePlan(s).toolbar,false)
 assert.equal((await bookmarks.restoreConfig(s,true)).state.linkedBar,false)
 assert.deepEqual(calls,[])
 C.setInstalled(s,'bookmarks',false)
 assert.equal(bookmarks.restorePlan(s).permission,false)
})
test('an invalid or forged source record cannot delete, reassign, or update local websites',async()=>{
 for(const invalid of [true,false]){
  const s=backup()
  const local={uid:'ownCopy',name:'只在本地',url:'https://local.test/',slot:14}
  s.pages[0].items.push(local)
  const record=JSON.parse(s.siteStamp)
  record.entries.push({uid:local.uid,id:'42',name:'盗用',parent:record.bar,url:local.url})
  s.siteStamp=invalid?'broken':JSON.stringify(record)
  const {bookmarks,store}=browser(tree({id:'42',title:'改名',url:local.url},link('77','x')))
  store.set('test.bookmarkSource','old')
  const result=await bookmarks.restoreConfig(restore(s),true)
  assert.equal(result.commit,undefined)
  assert.equal(result.state.pages[0].items.filter(x=>x.url===local.url).length,1)
  const next=C.syncToolbar(restore(result.state),tree(),{},'old','auto',['tablet']).state
  assert.deepEqual(next.pages[0].items.find(x=>x.uid===local.uid),local)
  assert.equal(next.pages[0].items[0].name,'工作')
  assert.equal(next.pages[0].items.some(x=>x.name==='x'),false)
 }
})
test('a partial or invalid browser tree cannot invalidate the restored configuration',async()=>{
 for(const root of [{},tree(link('3','a'),link('3','b')),tree({id:'3'})]){
  const s=backup()
  const {bookmarks,store}=browser(root)
  const result=await bookmarks.restoreConfig(s,true)
  assert.deepEqual(restore(result.state).pages,s.pages)
  assert.ok(result.notice)
  assert.equal(store.size,0)
  assert.equal(result.commit,undefined)
 }
})
test('one-time setup never overwrites a profile concurrently created in another tab',async()=>{
 const {bookmarks,store}=browser()
 const result=await bookmarks.restoreConfig(backup(),true)
 store.set('test.bookmarkSource','otherTab')
 assert.match(result.commit(),/变化/)
 assert.equal(store.get('test.bookmarkSource'),'otherTab')
})
test('empty incoming bar keeps all saved items, then newly added items sync independently',async()=>{
 const s=backup()
 const {bookmarks,store}=browser(tree())
 const result=await bookmarks.restoreConfig(s,true)
 result.commit()
 const profile=store.get('test.bookmarkSource')
 assert.deepEqual(result.state.pages,s.pages)
 const next=C.syncToolbar(result.state,tree(link('6','new')),{},profile,'auto',['tablet']).state
 assert.deepEqual(next.pages[0].items.map(x=>x.name),['工作','c','new'])
 assert.deepEqual(C.siteLibrary(next,'manual').pages,C.siteLibrary(s,'manual').pages)
 const waiting=C.syncToolbar(restore(result.state),tree(),{},profile,'auto',['tablet'])
 assert.equal(waiting.restored,false)
 const delayed=C.syncToolbar(waiting.state,first,{},profile,'auto',['tablet'])
 assert.equal(delayed.restored,true)
 assert.deepEqual(delayed.counts,{added:0,updated:0,removed:0})
 assert.deepEqual(delayed.state.pages[0].items.map(x=>x.uid),s.pages[0].items.map(x=>x.uid))
 assert.equal(JSON.parse(delayed.state.siteStamp).profile,profile)
})
test('deduplication is scoped to a source folder and respects existing intentional repeats',async()=>{
 const old=tree(link('4','aa'),link('5','aa'),folder('6','组',link('7','aa')))
 const fresh=tree(link('44','aa'),link('55','aa'),folder('66','组',link('77','aa')),folder('8','其他',link('9','aa')))
 const s=C.syncToolbar({...C.initial(),bookmarks:true},old,{},'a','auto',['tablet']).state
 const {bookmarks}=browser(fresh)
 const result=await bookmarks.restoreConfig(s,true)
 assert.deepEqual(result.state.pages[0].items.map(x=>x.name),['aa','aa','组','其他'])
 assert.equal(result.state.pages[0].items[0].uid,s.pages[0].items[0].uid)
 assert.equal(result.state.pages[0].items[1].uid,s.pages[0].items[1].uid)
 assert.equal(result.state.pages[0].items[2].items.length,1)
 assert.equal(result.state.pages[0].items[3].items.length,1)
})
test('same-profile matching retains the right identity for reordered duplicates and respects a local unpin',async()=>{
 const root=tree(link('4','a'),link('5','a'),link('6','c'))
 const s=C.syncToolbar({...C.initial(),bookmarks:true},root,{},'a','auto',['tablet']).state
 C.rememberLayout(s)
 s.pages[0].items.pop()
 s.pages[0].items.reverse()
 const {bookmarks,store}=browser(root)
 store.set('test.bookmarkSource','a')
 const restored=await bookmarks.restoreConfig(s,true)
 assert.deepEqual(restored.state.pages,s.pages)
 const result=C.syncToolbar(restored.state,tree(link('5','a'),link('6','c')),{},'a','auto',['tablet'])
 assert.deepEqual(result.state.pages[0].items,[s.pages[0].items[0]])
})
test('a plain legacy toolbar copy remains local and never triggers a browser read on its own',async()=>{
 const s=C.importToolbar({...C.initial(),bookmarks:true},first,{},'legacy').state
 const {bookmarks,calls}=browser()
 assert.equal(bookmarks.restorePlan(s).toolbar,false)
 const result=await bookmarks.restoreConfig(s,true)
 assert.deepEqual(result.state,s)
 assert.deepEqual(calls,[])
})
test('Firefox icon permission remains separate from browser bookmark access',async()=>{
 const calls=[]
 const Platform={api:{permissions:{request:async value=>{calls.push(value);return true}}}}
 vm.runInNewContext(source('access.js'),{Platform,location:{protocol:'moz-extension:'}})
 assert.deepEqual(JSON.parse(JSON.stringify(Platform.iconAccess)),{data_collection:['bookmarksInfo']})
 assert.equal(calls.length,0)
 assert.equal(await Platform.allowIcons(),true)
 assert.equal(calls[0],Platform.iconAccess)
})

// Firefox uses the same bookmarksInfo permission for two independent
// destinations. Model shared permissions and localStorage across new tabs.
function firefoxIcons(initial=[]){
 const granted=new Set(initial),store=new Map(),tabs=[]
 const webdav=['authenticationInfo','bookmarksInfo','websiteContent']
 function update(on,values){
  const changes=values.filter(key=>granted.has(key)!==on)
  for(const key of changes)on?granted.add(key):granted.delete(key)
  if(changes.length)for(const t of tabs)t[on?'added':'removed']?.({data_collection:changes})
 }
 async function open(onlineIcons=true){
  const t={state:{onlineIcons}}
  tabs.push(t)
  const permissions={
   getAll:async()=>({data_collection:[...granted]}),
   contains:async scope=>scope.data_collection.every(key=>granted.has(key)),
   request:async scope=>{update(true,scope.data_collection);return true},
   onAdded:{addListener(fn){t.added=fn}},
   onRemoved:{addListener(fn){t.removed=fn}}
  }
  const Platform=t.Platform={api:{permissions},extension:true}
  const localStorage={
   getItem:key=>store.get(key)??null,
   setItem(key,value){
    if(store.get(key)===value)return
    store.set(key,value)
    for(const other of tabs)if(t!==other)other.storage?.({key,newValue:value,storageArea:localStorage})
   }
  }
  const context={Platform,localStorage,state:t.state,location:{protocol:'moz-extension:'},studio:{open:false},
   window:{addEventListener(type,fn){if(type==='storage')t.storage=fn}},
   Core:C,privateHost:false,paint(){},draw(){},bookmarkPage(){},
   BookmarkSources:{restorePlan:()=>({permission:true,toolbar:false})},
   registerPlugin(id,{configuration}){t.config=configuration}}
  vm.runInNewContext(source('access.js')+'\n;'+source('settings.js'),context)
  await Platform.observeIcons()
  t.access=vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../kernel/backup.js'),'utf8')+
   '\n;ConfigBackup.permissions',{Platform,esc:s=>s})
  return t
 }
 return {open,connect:()=>update(true,webdav),revoke:()=>update(false,['bookmarksInfo'])}
}

test('granting WebDAV alone cannot allow outbound icon requests in current, other or future Firefox tabs',async()=>{
 const ff=firefoxIcons()
 const a=await ff.open(),b=await ff.open()
 ff.connect()
 for(const t of [a,b,await ff.open()])assert.equal(t.Platform.icons.allowed,false)
 const data={onlineIcons:true}
 await a.config.exportConfig(data,[],a.state)
 assert.equal(data.onlineIcons,false)
 assert.equal(await a.Platform.allowIcons(),true)
 for(const t of [a,b,await ff.open()])assert.equal(t.Platform.icons.allowed,true)
 ff.revoke()
 ff.connect()
 for(const t of [a,b,await ff.open()])assert.equal(t.Platform.icons.allowed,false)
})

test('an older explicit Firefox choice survives upgrade but a combined WebDAV grant is not proof',async()=>{
 const ff=firefoxIcons(['bookmarksInfo'])
 for(const t of await Promise.all([ff.open(),ff.open()]))assert.equal(t.Platform.icons.allowed,true)
 ff.connect()
 assert.equal((await ff.open()).Platform.icons.allowed,true)
 const combined=firefoxIcons(['bookmarksInfo','authenticationInfo','websiteContent'])
 assert.equal((await combined.open()).Platform.icons.allowed,false)
 const disabled=firefoxIcons(['bookmarksInfo'])
 assert.equal((await disabled.open(false)).Platform.icons.allowed,false)
})

test('declining Firefox icon access does not authorize another tab when DAV connects',async()=>{
 const ff=firefoxIcons(),a=await ff.open()
 a.Platform.api.permissions.request=async()=>false
 assert.equal(await a.Platform.allowIcons(),false)
 ff.connect()
 assert.equal(a.Platform.icons.allowed,false)
 assert.equal((await ff.open()).Platform.icons.allowed,false)
})

test('Chrome and Edge icon handling does not read Firefox approvals or request extra permissions',async()=>{
 const Platform={api:{}}
 vm.runInNewContext(source('access.js'),{Platform,location:{protocol:'chrome-extension:'}})
 await Platform.observeIcons()
 assert.equal(Platform.icons.allowed,true)
 assert.equal(await Platform.allowIcons(),true)
})

test('Firefox imports require explicit icon consent, defer it until commit and undo it locally',async()=>{
 const ff=firefoxIcons(),a=await ff.open(),b=await ff.open()
 ff.connect()
 async function restore(onlineIcons,manual=false){
  const access=a.access(),next={...C.initial(),bookmarks:true,onlineIcons}
  const plan=a.config.previewConfig({source:a.state,next,data:{useBrowserBookmarks:false},notes:[],ask:access.add})
  const grants=manual?{allowed:new Set(['icons']),selected:new Set(['icons'])}:await access.silent()
  const tx={...grants,next,effects:[],warn:assert.fail}
  await plan.restore(tx)
  return tx
 }
 assert.equal((await restore(true)).next.onlineIcons,false)
 const tx=await restore(true,true)
 assert.equal(tx.next.onlineIcons,true)
 assert.equal(a.Platform.icons.allowed,false)
 assert.equal(b.Platform.icons.allowed,false)
 for(const effect of tx.effects)effect.commit()
 assert.equal(a.Platform.icons.allowed,true)
 assert.equal(b.Platform.icons.allowed,true)
 assert.equal((await restore(false)).next.onlineIcons,true)
 for(const effect of tx.effects)effect.undo()
 for(const t of [a,b,await ff.open()])assert.equal(t.Platform.icons.allowed,false)
 const stale=await restore(true,true)
 ff.revoke()
 ff.connect()
 for(const effect of stale.effects)effect.commit()
 for(const t of [a,b,await ff.open()])assert.equal(t.Platform.icons.allowed,false)
})
