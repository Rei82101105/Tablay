'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const {listPlugins,buildProfile}=require('../build.cjs')

function profile(t,ids,browser='edge',installTokens){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tablay-test-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 buildProfile({dir,browser,plugins:ids,installTokens})
 const read=file=>fs.readFileSync(path.join(dir,file),'utf8')
 const files=fs.readdirSync(dir,{recursive:true}).map(f=>f.replaceAll('\\','/'))
 const html=read('index.html')
 for(const [,url] of html.matchAll(/(?:src|href)="([a-z0-9./-]+)"/gi))assert.ok(files.includes(url),'missing '+url)
 return {files,read,html,manifest:JSON.parse(read('manifest.json'))}
}

test('zero plugins yields the independent engine with no plugin permissions or scripts',t=>{
 const {files,manifest,html}=profile(t,[])
 assert.deepEqual(manifest.permissions,['search'])
 for(const field of ['background','optional_permissions','web_accessible_resources','content_scripts'])assert.ok(!manifest[field])
 assert.deepEqual(files.filter(f=>/plugin|omni|phone|grid|desktop|clock|music|bookmark|private|community|directory|startup|wallpaper/i.test(f)),[])
 assert.doesNotMatch(html,/插件|id="(extras|clock|pages|directory|nowPlaying|review|folderLayer|bookmarks)"/)
})

test('every independently installed plugin has only its own payload and permissions',t=>{
 const entries=listPlugins()
 assert.ok(entries.length>=8)
 for(const spec of entries){
  const {files,manifest,read}=profile(t,[spec.id])
  const bundled=JSON.parse(read('plugin-catalog.json')).plugins.map(p=>p.id)
  assert.deepEqual(bundled,[...spec.requires,spec.id],spec.id)
  for(const {id} of entries){
   const present=bundled.includes(id)
   assert.equal(files.some(file=>file.startsWith('plugins/'+id+'/')),present,spec.id+' -> '+id)
  }
  assert.equal(!!manifest.background,bundled.includes('omni')||bundled.includes('wallengine'))
  assert.equal(manifest.permissions.includes('scripting'),bundled.includes('omni'))
  assert.equal(manifest.permissions.includes('storage'),bundled.includes('omni'))
  assert.equal(!!manifest.optional_permissions?.includes('bookmarks'),bundled.includes('bookmarks'))
  assert.equal(manifest.permissions.includes('favicon'),bundled.includes('bookmarks'))
  if(!bundled.includes('omni')){
   assert.ok(!files.includes('omni')&&!manifest.web_accessible_resources)
   assert.ok(!manifest.optional_host_permissions.includes('https://*/*'))
  }
 }
})
test('profile selection rejects unknown or duplicate packages and never treats IDs as paths',t=>{
 for(const ids of [['../omni'],['unknown'],['constructor'],['clock','clock'],[{}],'all',null])
  assert.throws(()=>profile(t,ids))
 assert.throws(()=>profile(t,['full'],'unknown'))
})

test('optional APIs execute only in the owning plugin',t=>{
 const vm=require('node:vm')
 const tables={
  omni:['plan','execute'], bookmarks:['toolbar','bookmarkItem','importToolbar'], full:['placements']
 }
 for(const selected of ['clock',...Object.keys(tables)]){
  const {files,read}=profile(t,[selected])
  const context=vm.createContext({crypto,URL})
  for(const file of ['plugins.js','core.js',...files.filter(f=>f.endsWith('/model.js'))]){
   vm.runInContext(read(file),context,{filename:file})
  }
  const core=vm.runInContext('Core',context)
  for(const [owner,keys] of Object.entries(tables)){
   for(const key of keys)assert.equal(typeof core[key],selected===owner?'function':'undefined',selected+' '+key)
  }
  assert.equal(files.includes('plugins/omni/multi-search.js'),selected==='omni')
  if(files.includes('catalog.js'))assert.ok(!read('catalog.js').includes('omni/sites/'))
 }
})

test('an explicit reinstall supersedes stale local flags without resetting other modules',t=>{
 const vm=require('node:vm')
 function host(installTokens){
  const {read}=profile(t,['clock','bookmarks'],'edge',installTokens)
  const ctx=vm.createContext({crypto,URL,structuredClone})
  return vm.runInContext(read('plugins.js')+'\n'+read('core.js')+'\nCore',ctx)
 }
 const first=host()
 const before=first.initial()
 first.setInstalled(before,'clock',false)
 first.setInstalled(before,'bookmarks',false)
 const stamp={clock:'a'.repeat(32)}
 const next=host(stamp)
 const data=next.validate(before,{})
 const fromCore=next.validate({...before,kernelVersion:1},{})
 assert.deepEqual([...fromCore.uninstalled],['bookmarks'])
 assert.deepEqual([...next.removed(before)],['bookmarks'])
 assert.equal(next.installed(data,'clock'),true)
 assert.equal(next.installed(data,'bookmarks'),false)
 assert.equal(data.clock,false)
 next.setInstalled(data,'clock',false)
 const update=host(stamp)
 assert.equal(update.installed(update.validate(data,{}),'clock'),false)
 const reinstall=host({clock:'b'.repeat(32)})
 assert.equal(reinstall.installed(reinstall.validate(data,{}),'clock'),true)
 assert.equal(reinstall.installed(reinstall.validate(data,{}),'bookmarks'),false)
 for(const bad of [null,[],{omni:stamp.clock},{clock:'<script>'}]){
  assert.throws(()=>host(bad),/无效的本地安装记录/)
 }
})

test('a single clock builds with every other plugin source directory physically absent',t=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tablay-clock-only-'))
 t.after(()=>{
  if(path.dirname(tmp)===path.resolve(os.tmpdir()))fs.rmSync(tmp,{recursive:true,force:true})
 })
 for(const file of ['package.json','build.cjs','community-build.cjs','tools/compose.cjs','tools/styles.cjs',
   'assets/wordmarks','assets/16.png','assets/32.png','assets/48.png','assets/128.png',
   'assets/icon-license.txt','assets/Tablay-Original.svg','kernel','src','plugins/builtins.json','plugins/clock']){
  const dest=path.join(tmp,file)
  fs.mkdirSync(path.dirname(dest),{recursive:true})
  fs.cpSync(path.join(__dirname,'..',file),dest,{recursive:true})
 }
 const portable=require(path.join(tmp,'build.cjs'))
 for(const browser of ['chrome','firefox','edge']){
  const dir=path.join(tmp,browser)
  fs.mkdirSync(dir)
  const manifest=portable.buildProfile({dir,browser,plugins:['clock']})
  assert.deepEqual(manifest.permissions,['search'])
  assert.ok(!manifest.optional_permissions&&!manifest.background)
  assert.deepEqual(fs.readdirSync(path.join(dir,'plugins')),['clock'])
  for(const file of fs.readdirSync(dir,{recursive:true})){
   if(!/\.(js|css|html|json)$/.test(file))continue
   const source=fs.readFileSync(path.join(dir,file),'utf8')
   assert.doesNotMatch(source,/bookmarksInfo|_favicon\/|api\.bookmarks\.|omni\/sites\/|tablay\.icons/,file)
  }
 }
})

test('simple plugins omit the site directory and preserve website references in old layouts',t=>{
 const vm=require('node:vm')
 const all=require('../assets/targets.json')
 const large=all.find(e=>e.id==='mdn')
 for(const ids of [['clock'],['music'],['wallpaper'],['wallengine'],['wallengine','wallpaper'],['clock','music','wallpaper']]){
  const {files,read}=profile(t,ids)
  assert.ok(!files.includes('catalog.js'),ids.join(','))
  const ctx=vm.createContext({crypto,URL,structuredClone})
  const {core,index}=vm.runInContext(['plugins.js','core.js','basic.js'].map(read).join('\n')+'\n;({core:Core,index:TARGET_INDEX})',ctx)
  assert.deepEqual(Object.keys(index).sort(),all.map(e=>e.id).sort())
  const data=core.initial()
  data.pages[0].items.push({uid:core.uid(),name:large.name,url:'https://developer.mozilla.org/',id:large.id})
  assert.equal(core.validate(data,index).pages[0].items[0].id,'mdn')
 }
})

test('a packaged sidebar accepts only the choice made for its own physical install',async t=>{
 const vm=require('node:vm')
 const flag='tablay.omni.sidebar', saved={[flag]:true}
 const local={get:async()=>({...saved}),set:async values=>Object.assign(saved,values)}
 const chrome={storage:{local},permissions:{contains:async()=>true,request:async()=>true}}
 async function bridge(omni){
  const {read}=profile(t,['omni'],'edge',{omni})
  for(const file of ['bridge','worker','gate','content','options'])
   assert.ok(read('omni/'+file+'.js').includes(omni),file)
  const scope={chrome,URL,location:{protocol:'chrome-extension:'},
   document:{currentScript:{src:'chrome-extension://test/omni/bridge.js'}},
   createTablayOmni:async()=>({enable(){},dispose(){}})}
  vm.runInNewContext(read('omni/bridge.js'),scope)
  await scope.TablayOmni.enable(true)
  return scope.TablayOmni
 }
 const first=await bridge('a'.repeat(32))
 assert.equal(await first.sidebar(),false)
 assert.equal(await first.setSidebar(true),true)
 assert.equal(await first.sidebar(),true)
 const update=await bridge('a'.repeat(32))
 assert.equal(await update.sidebar(),true)
 const next=await bridge('b'.repeat(32))
 assert.equal(await next.sidebar(),false)
 await next.setSidebar(true)
 assert.equal(await next.sidebar(),true)
 await next.enable(false)
 assert.equal(saved[flag],false)
})
