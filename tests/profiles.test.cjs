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
 assert.deepEqual(manifest.background,{service_worker:'return-tab.js'})
 for(const field of ['optional_permissions','web_accessible_resources','content_scripts'])assert.ok(!manifest[field])
 assert.deepEqual(files.filter(f=>/plugin|omni|phone|grid|desktop|clock|music|bookmark|private|community|directory|startup|wallpaper/i.test(f)),[])
 assert.doesNotMatch(html,/插件|id="(extras|clock|pages|directory|nowPlaying|review|folderLayer|bookmarks)"/)
})

test('Full launch files preserve exact script and stylesheet order and standalone boundaries',t=>{
 const ids=listPlugins().map(m=>m.id)
 for(const name of ['edge','chrome','firefox']){
  const {read}=profile(t,ids,name)
  const bundle=JSON.parse(read('plugins.js').split('\n')[0].slice('const TablayBundle='.length))
  for(const type of ['scripts','styles']){
   const combined=bundle.launch[type],order=bundle[type].map(e=>e.file)
   assert.deepEqual(combined.flatMap(e=>e.sources||e.file),order)
   assert.ok(combined.length<order.length/4)
   for(const {file,sources} of combined){
    if(sources)assert.equal(read(file),sources.map(read).join(type==='scripts'?'\n;\n':'\n'))
   }
  }
  assert.deepEqual(bundle.launch.scripts.filter(e=>!e.sources).map(e=>e.file),
   ['omni/bridge.js'])
 }
 assert.ok(!profile(t,['clock']).files.some(file=>file.startsWith('launch')))
})

test('Firefox limits WebDAV grants to optional origins and data categories in Full',t=>{
 const ids=listPlugins().map(m=>m.id)
 const full=profile(t,ids,'firefox')
 // The local installer can select all plugins without using Full defaults.
 const custom=profile(t,ids,'firefox',{tiles:'a'.repeat(32)})
 assert.ok(full.files.includes('webdav.js'))
 assert.ok(!custom.files.includes('webdav.js'))
 const extra=['https://*/*','http://localhost/*','http://127.0.0.1/*','http://[::1]/*']
 const weather=['https://api.open-meteo.com/*','https://geocoding-api.open-meteo.com/*']
 for(const host of weather)assert.ok(custom.manifest.optional_host_permissions.includes(host))
 assert.deepEqual(new Set(full.manifest.optional_host_permissions),
  new Set([...custom.manifest.optional_host_permissions.filter(host=>!weather.includes(host)),...extra]))
 for(const origin of extra)assert.ok(!custom.manifest.optional_host_permissions.includes(origin))
 for(const {manifest} of [full,custom]){
  const gecko=manifest.browser_specific_settings.gecko
  assert.equal(gecko.strict_min_version,'140.0')
  assert.deepEqual(gecko.data_collection_permissions.required,['searchTerms'])
  assert.deepEqual(gecko.data_collection_permissions.optional,manifest===full.manifest?
   ['bookmarksInfo','authenticationInfo','websiteContent']:['bookmarksInfo'])
  assert.deepEqual(manifest.host_permissions,['https://api.bing.com/*'])
  assert.deepEqual(manifest.optional_permissions,['bookmarks'])
  assert.deepEqual(manifest.permissions,['search','storage'])
  assert.ok(!manifest.optional_host_permissions.includes('http://*/*'))
 }
})

test('wallpaper projects only use browser sources in every desktop build',t=>{
 for(const name of ['edge','chrome','firefox']){
  const {read,manifest,files}=profile(t,['wallengine'],name)
  assert.ok(![...manifest.permissions,...(manifest.optional_permissions||[])].includes('nativeMessaging'),name)
  assert.equal(manifest.optional_host_permissions.includes('file:///*'),name!=='firefox')
  assert.ok(!files.some(f=>/^(?:plugins\/wallengine\/(?:channel\.html|engine\.js)|.*\.exe)$/.test(f)),name)
  const scripts=files.filter(f=>f.startsWith('plugins/wallengine/')&&f.endsWith('.js')&&!f.includes('/vendor/')).map(read).join('\n')
  assert.doesNotMatch(scripts,/connectNative|sendNativeMessage|nativeMessaging|io\.tablay\.wallpaper|weConnect|weOriginal|weGuide|weCopy|壁纸助手|连接本机|一键安装/)
  assert.match(scripts,/SteamWallpapers/)
  assert.match(scripts,/showDirectoryPicker/)
 }
})

test('desktop scene builds ship the reviewed renderer and isolated local assets',t=>{
 const root='plugins/wallengine/'
 const assets=['webwallgl.global.min.js','webwallgl-license.txt']
 for(const browser of ['edge','chrome','firefox']){
  const {read,manifest,files}=profile(t,['wallengine'],browser)
  assert.deepEqual(files.filter(f=>f.includes('webwallgl')).sort(),assets.map(name=>root+'vendor/'+name).sort())
  for(const name of assets){
   const original=fs.readFileSync(path.join(__dirname,'..',root,'runtime',name),'utf8')
   assert.ok(read(root+'vendor/'+name)===original,browser+' '+name+' changed during packaging')
  }
  assert.ok(!files.some(f=>f.includes('scene-adapter')||f.endsWith('.patch')))
  for(const asset of ['scene.html','scene.js','clip.js','images.js','bank.js','clock.js','motion.js']){
   const name=root+asset,source=read(name)
   assert.ok(source.length&&source===fs.readFileSync(path.join(__dirname,'..',name),'utf8'),name)
  }
  const csp=browser==='firefox'?read(root+'scene.html'):manifest.content_security_policy.sandbox
  assert.match(csp,/default-src 'none'/)
  assert.doesNotMatch(csp,/worker-src|unsafe-eval|allow-same-origin/)
  assert.match(read(root+'vendor/webwallgl-license.txt'),/MIT License/)
 }
})

test('every independently installed plugin has only its own payload and permissions',t=>{
 const entries=listPlugins()
 const requires=new Map(entries.map(m=>[m.id,m.requires]))
 assert.ok(entries.length>=8)
 for(const spec of entries){
  const {files,manifest,read}=profile(t,[spec.id])
  const bundled=JSON.parse(read('plugin-catalog.json')).plugins.map(p=>p.id)
  const expected=new Set([spec.id])
  for(const id of expected)for(const dep of requires.get(id))expected.add(dep)
  assert.equal(bundled.length,expected.size,spec.id)
  assert.deepEqual(new Set(bundled),expected,spec.id)
  for(const id of bundled)for(const dep of requires.get(id))
   assert.ok(bundled.indexOf(dep)<bundled.indexOf(id),dep+' must load before '+id)
  for(const {id} of entries){
   const present=bundled.includes(id)
   assert.equal(files.some(file=>file.startsWith('plugins/'+id+'/')),present,spec.id+' -> '+id)
  }
  assert.deepEqual(manifest.background,{service_worker:bundled.includes('wallengine')?'wallpaper-worker.js':bundled.includes('omni')?'omni/worker.js':'return-tab.js'})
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
  assert.ok(!manifest.optional_permissions)
  assert.deepEqual(manifest.background,browser==='firefox'?{scripts:['return-tab.js']}:{service_worker:'return-tab.js'})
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
 for(const ids of [['clock'],['wallpaper'],['wallengine'],['wallengine','wallpaper'],['clock','wallpaper']]){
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
