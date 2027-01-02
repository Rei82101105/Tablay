'use strict'
// The optional host is never imported by the standalone kernel. Each asset is
// named explicitly: adding a file under src/ or restoring a backup cannot ship it.
const fs=require('node:fs')
const path=require('node:path')
const {Script}=require('node:vm')
const {registry}=require('../src/plugins.js')
const profileFeatures=require('../src/profile-features.js')
const {template}=require('../kernel/base.js')
const root=path.dirname(__dirname)
const read=file=>fs.readFileSync(path.join(root,file),'utf8')
function catalog(example){
 const builtins=require('../plugins/builtins.json')
 const local=require('../community-build.cjs')(example)
 const ids=[...builtins,...local.ids]
 if(ids.some(id=>typeof id!=='string'||!/^[a-z][a-z0-9-]{0,47}$/.test(id))||new Set(ids).size!==ids.length)
  throw Error('插件目录清单无效')
 function select(request){
  const chosen=new Map()
  function add(id){
   if(chosen.has(id))return
   if(!ids.includes(id))throw Error('未知插件 '+id)
   const spec=local.ids.includes(id)?local.manifest(id):JSON.parse(read('plugins/'+id+'/manifest.json'))
   if(spec.id!==id||!Array.isArray(spec.requires))throw Error('无效的插件清单 '+id)
   chosen.set(id,spec)
   spec.requires.forEach(add)
  }
  request.forEach(add)
  return registry(ids.filter(id=>chosen.has(id)).map(id=>chosen.get(id)))
 }
 return {ids,select,local}
}
const listPlugins=(example=false)=>{
 const available=catalog(example)
 return available.select(available.ids)
}

// Full normally loads every installed module. Merge consecutive classic
// scripts without changing execution order or evaluating strings at runtime.
// The Omni bridge resolves its own relative URLs.
function launchFiles(scripts,styles){
 const blocks=[]
 let sources=[]
 function flush(){
  if(!sources.length)return
  blocks.push({file:'launch-'+blocks.length+'.js',sources})
  sources=[]
 }
 for(const {file} of scripts){
  if(file==='omni/bridge.js'){
   flush()
   blocks.push({file})
  }else sources.push(file)
 }
 flush()
 return {scripts:blocks,styles:[{file:'launch.css',sources:styles.map(entry=>entry.file)}]}
}

function assemble({plugins:request,version,example=false,via=false,installTokens,store=false}){
 const {ids,select,local}=catalog(example)
 const selected=select(request)
 // Only the standard desktop distribution carries the Full preset. Custom
 // builds supply installation tokens, even when every plugin was selected.
 const fullEdition=!via&&!example&&!installTokens&&selected.length===ids.length
 if(store&&!fullEdition)throw Error('商店版须包含全部插件')
 const plugins=fullEdition?registry(selected.map(m=>({...m,defaults:
  Object.fromEntries(Object.keys(m.defaults).map(k=>[k,true]))}))):selected
 const has=id=>plugins.some(m=>m.id===id)
 const needs=profileFeatures(plugins,has,via)
 // Legacy saves can mention previously shipped layouts. Keep only their IDs.
 const archived=ids.filter(id=>!has(id)).map(id=>local.ids.includes(id)?{id,layout:id}:{id})
 const files=new Map(),scripts=[],styles=[]
 const append=(list,file,when,source)=>{
  if(!needs(when))return
  if(source!==null){
   const code=typeof source==='function'?source():read(source||'src/'+file)
   if(files.has(file))throw Error('Duplicate resource: '+file)
   if(file.endsWith('.js'))new Script(code,{filename:file})
   files.set(file,code)
  }
  list.push(when?{file,when}:{file})
 }
 const js=(file,when,source)=>append(scripts,file,when,source)
 const css=(file,when,source)=>append(styles,file,when,source)
 const own=(id,file,src)=>js('plugins/'+id+'/'+file,id,src||'plugins/'+id+'/'+file)
 const styleFiles=require('./styles.cjs')
 function style(name){
  // Combine the shared sheets in cascade order. A plugin still owns its
  // entire conditional sheet, so the installer can omit it independently.
  const sheets=styleFiles[name]
  css(name,null,()=>sheets.filter(s=>!s.when).map(s=>read(s.file)).join('\n'))
  let index=0
  for(const {file,when} of sheets){
   if(!when||!needs(when))continue
   css('styles/'+when+'-'+name.split('.')[0]+'-'+(index++)+'.css',when,file)
  }
 }
 style('style.css')
 style('studio.css')
 css('installation.css')
 css('paper-media.css',null,'kernel/paper-media.css')
 css('plugins/wallpaper/wallpaper.css','wallpaper','plugins/wallpaper/wallpaper.css')
 css('plugins/wallengine/library.css','wallengine','plugins/wallengine/library.css')
 css('plugins/bookmarks/settings.css','bookmarks','plugins/bookmarks/settings.css')
 css('plugins/bookmarks/file-ui.css','bookmarks','plugins/bookmarks/file-ui.css')
 style('minimal.css')
 style('suggestions.css')
 css('batch.css','full','plugins/full/batch.css')
 css('widget-editor.css')
 if(has('full')||has('tiles'))css('weather-widget.css','desktops')
 css('plugins/clock/widget.css','clock','plugins/clock/widget.css')
 for(const name of ['private','phone-edit','widget-picker','phone-wallpaper'])
  css('plugins/full/'+name+'.css','full','plugins/full/'+name+'.css')
 if(via)for(const name of ['directory','folders','bookmarks'])css('mobile-'+name+'.css',name,'via/'+name+'.css')

 // Lightweight profiles can still validate archived website references without
 // shipping the website templates, their artwork or any search group presets.
 const basic=require('../kernel/build.cjs').basicEngines()
 const idsForRestore=require('../src/site-ids.json')
 const index=Object.fromEntries(idsForRestore.map(id=>[id,1]))
 let catalogSource=''
 if(needs('catalog')){
  const targets=require('../assets/targets.json'),groups=require('../assets/groups.json')
  if(Object.keys(index).length!==targets.length||new Set(targets.map(e=>e.id)).size!==targets.length||
    targets.some(e=>!Object.hasOwn(index,e.id)||!template(e.url)||!e.icon.startsWith('data:image/'))||
    groups.some(g=>g.ids.some(id=>!Object.hasOwn(index,id))))throw Error('Invalid offline catalog or stale src/site-ids.json')
  catalogSource='loadCatalog('+JSON.stringify(targets)+','+JSON.stringify(groups)+')'
  if(!via)files.set('catalog.js',catalogSource)
 }
 let basicSource='const BASIC='+JSON.stringify(basic)+'\nconst TARGET_INDEX='+JSON.stringify(index)
 if(via){
  const marks={}
  for(const file of fs.readdirSync(path.join(root,'assets/wordmarks'))){
   if(/^[a-z0-9]+\.(svg|png)$/.test(file))marks[file.split('.')[0]]=imageData('wordmarks/'+file)
  }
  basicSource+='\nconst ViaWordmarks='+JSON.stringify(marks)
 }
 js('basic.js',null,()=>basicSource)
 js('i18n-en.js',null,'kernel/i18n-en.js')
 js('i18n.js',null,'kernel/i18n.js')
 js('platform.js')
 own('bookmarks','access.js')
 js('common.js',null,()=>require('../kernel/build.cjs').commonSource(['config-storage.js','config-index.js','common.js'].map(name=>read('src/'+name)).join('\n;\n'))+(via?'\n'+catalogSource:''))
 js('plugin-settings.js',null,()=>read('src/plugin-runtime.js')+'\n;\n'+read('src/plugin-settings.js'))
 for(const id of ['full','bookmarks','omni'])own(id,'model.js')
 js('local-query.js','workspace')
 own('bookmarks','file-model.js')
 own('bookmarks','file-formats.js')
 own('bookmarks','file-store.js')
 if(!via)own('bookmarks','sync-model.js')
 own('omni','multi-search.js')
 own('full','grid.js')
 own('full','arrange.js')
 js('desktop.js','workspace',()=>read('src/desktop-geometry.js')+'\n;\n'+read('src/desktop.js'))
 own('full','phone.js')
 if(has('full')||has('tiles'))js('weather-widget.js','desktops')
 js('desktop-actions.js','workspace')
 js('desk-context.js','workspace')
 js('desktop-shortcut.js','desktops')
 own('full','free-tools.js')
 js('batch.js','full','plugins/full/batch.js')
 own('full','windows.js')
 js('site-icons.js','workspace')
 own('bookmarks','icon-library.js')
 own('bookmarks','catalog-raster.js')
 own('bookmarks','icon-handoff.js')
 own('bookmarks','icon-cache.js')
 if(!via)own('bookmarks','icon-panel.js')
 own('bookmarks','file-ui.js')
 own('bookmarks','library.js',via?'via/library.js':'plugins/bookmarks/library.js')
 if(!via)own('bookmarks','sources.js')
 if(!via)js('omni/bridge.js','omni',null)
 js('engines.js',null,'kernel/engines.js')
 own('omni','engines.js')
 own('bookmarks','editor.js',via?'via/bookmarks.js':'plugins/bookmarks/editor.js')
 js('paper-media.js',null,()=>read('kernel/paper-media.js')+'\n'+read('src/paper-media.js'))
 own('wallpaper','wallpaper.js')
 for(const name of ['projects','discovery','clip','video','preferences','signal','playback','browser','editor','library'])own('wallengine',name+'.js')
 js('hidden-settings.js','workspace')
 js('desktop-host.js','community')
 js('live-bar.js','bar','plugins/bookmarks/live-bar.js')
 own('directory','directory.js')
 for(const m of plugins){
  if(!m.community)own(m.id,'settings.js')
  else {
   own(m.id,'desktop.js',()=>local.renderer(m.id,via))
   if(m.id==='tiles'){
    own(m.id,'start.js','plugins/community/tiles/start.js')
    if(!via){
     files.set('plugins/tiles/workshop.js',"(()=>{\n"+local.workshop()+"\ndocument.currentScript?.connectTiles?.(tileWorkshop)\n})()")
     files.set('plugins/tiles/editors.js',"(()=>{\n'use strict'\n"+local.editors()+"\ndocument.currentScript?.connectTiles?.(tileEditors)\n})()")
     const tiles='plugins/community/tiles/'
     files.set('plugins/tiles/descriptions.js',"(()=>{\n'use strict'\nconst sheet="+JSON.stringify(read(tiles+'descriptions.css'))+
       '\n'+read(tiles+'description-source.js')+'\n'+read(tiles+'descriptions.js')+
       '\ndocument.currentScript?.connectTiles?.(openDescriptions)\n})()')
     files.set('plugins/tiles/tile-licenses.txt',local.licenses())
    }
   }
  }
 }
 js('lifecycle.js')
 js('controls.js',null,'kernel/controls.js')
 if(fullEdition){
  js('webdav-boot.js',null,()=>read('src/webdav-rate.js')+'\n;\n'+read('src/webdav-boot.js'))
  const dav=['webdav-transport.js','webdav-history.js','webdav-pack.js','webdav-engine.js','webdav-snapshot.js','webdav-vault.js','webdav-resources.js','webdav-local.js','webdav-sync.js','webdav-ui.js','webdav-main.js']
  files.set('webdav.js',"(()=>{\n'use strict'\n"+dav.map(f=>read('src/'+f)).join('\n;\n')+'\n;document.currentScript?.connectDav?.(createWebDavService)\n})()')
  files.set('webdav.css',read('src/webdav.css'))
 }
 js('studio.js',null,()=>read('src/config-transfer.js')+'\n;\n'+read('src/studio.js'))
 js('widgets.js')
 own('clock','widget.js')
 own('full','calendar.js')
 own('full','weather.js')
 js('brand.js')
 js('minimal.js')
 js('widget-editor.js')
 js('menu.js')
 js('completion.js',null,'kernel/completion.js')
 own('bookmarks','matches.js')
 js('local-results.js','workspace')
 js('suggestions.js',null,()=>read('kernel/suggestions.js')+'\n'+read('src/suggestions.js'))
 own('omni','suggestions.js')
 for(const name of ['desktop-widgets','phone-edit','widget-picker','phone-wallpaper','private-store','private-gesture','private-space'])
  own('full',name+'.js')
 if(via)js('mobile.js',null,'via/mobile.js')
 js('app.js')

 const bundle={plugins,archived,scripts,styles,installTokens,fullEdition}
 if(fullEdition)bundle.launch=launchFiles(scripts,styles)
 if(store)bundle.storeEdition=true
 const head=['plugins.js','core.js','land.js','boot.js']
 files.set('plugins.js','const TablayBundle='+JSON.stringify(bundle)+'\n'+read('src/plugins.js'))
 files.set('core.js',['kernel/base.js','src/site-libraries.js','src/site-reader.js','src/host-model.js'].map(file=>read(file)).join('\n'))
 files.set('land.js',read('kernel/land.js'))
 files.set('boot.js',read('src/profile-features.js')+'\n'+read('src/boot.js'))
 const html=read('src/index.html').replace('{{version}}',version).split('\n').filter(line=>{
  const condition=line.match(/ data-component="([^"]+)"/)?.[1]
  return needs(condition)
 }).join('\n')
 return {files,head,scripts,styles,html,plugins,has,launch:bundle.launch}
}

function imageData(file){
 const mime=file.endsWith('.svg')?'svg+xml':'png'
 return 'data:image/'+mime+';base64,'+fs.readFileSync(path.join(root,'assets',file)).toString('base64')
}

function build(options){
 const {dir,browser,version}=options
 const {files,head,html,has,plugins,launch}=assemble(options)
 const write=(file,data)=>{
  const to=path.join(dir,file)
  fs.mkdirSync(path.dirname(to),{recursive:true})
  fs.writeFileSync(to,data)
 }
 const manifest={
  manifest_version:3,name:'Tablay',version,
  description:'自定义新标签页，支持本地安装与移除插件。新安装时默认将输入的关键词发给 Bing 获取联想，可改为本地联想。',
  permissions:['search'],
  host_permissions:['https://api.bing.com/*'],
  optional_host_permissions:['https://suggestqueries.google.com/*','https://suggestion.baidu.com/*'],
  chrome_url_overrides:{newtab:'index.html'},
  icons:{16:'16.png',32:'32.png',48:'48.png',128:'128.png'}
 }
 if(has('bookmarks')){
  manifest.optional_permissions=['bookmarks']
  if(browser!=='firefox')manifest.permissions.push('favicon')
 }
 if(browser==='firefox')manifest.browser_specific_settings={gecko:{
  id:'tablay@rei82101105.github.io',strict_min_version:'140.0',
  data_collection_permissions:{required:['searchTerms'],optional:files.has('webdav.js')?['bookmarksInfo','authenticationInfo','websiteContent']:has('bookmarks')?['bookmarksInfo']:[]}
 }}
 if(has('omni'))require('../omni-build.cjs')(dir,manifest,browser,options.installTokens?.omni)
 if(has('wallengine')){
  const assets=require('./scene-adapter.cjs').sceneAssets()
  for(const [name,data] of Object.entries(assets))write('plugins/wallengine/vendor/'+name,data)
  for(const asset of ['scene.html','scene.js','clip.js','images.js','bank.js','clock.js','motion.js']){
   const file='plugins/wallengine/'+asset
   write(file,fs.readFileSync(path.join(root,file)))
  }
  if(browser==='chrome'||browser==='edge'){
   manifest.optional_host_permissions.push('file:///*')
   manifest.sandbox={pages:['plugins/wallengine/scene.html']}
   manifest.content_security_policy={...manifest.content_security_policy,
    sandbox:"sandbox allow-scripts; default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src data: blob:; media-src blob: data:; font-src blob: data:; connect-src blob: data:; base-uri 'none'; form-action 'none'"}
   const first=manifest.background?.service_worker
   const code=(first?'importScripts('+JSON.stringify(first)+')\n':'')+read('plugins/wallengine/stream-worker.js')
   const worker='wallpaper-worker.js'
   new Script(code,{filename:worker})
   write(worker,code)
   manifest.background={service_worker:worker}
  }
 }
 if(has('wallpaper')&&!manifest.optional_host_permissions.includes('https://*/*'))
  manifest.optional_host_permissions=[...new Set([...manifest.optional_host_permissions,...require('../plugins/wallpaper/origins.json')])]
 // Firefox has no OmniSearch sidebar host declarations. WebDAV asks for
 // just the selected origin at connection time. HTTP is for local tests.
 if(browser==='firefox'&&files.has('webdav.js'))
  manifest.optional_host_permissions.push('https://*/*','http://localhost/*','http://127.0.0.1/*','http://[::1]/*')
 // Custom builds can lack the broad optional origin used by Full. Keep
 // weather opt-in, with exactly its two hosts in that case.
 if(files.has('weather-widget.js')&&!manifest.optional_host_permissions.includes('https://*/*'))
  manifest.optional_host_permissions.push('https://api.open-meteo.com/*','https://geocoding-api.open-meteo.com/*')
 require('../kernel/build.cjs').addReturnShortcut(dir,manifest,browser)
 write('plugin-catalog.json',JSON.stringify({apiVersion:1,version,plugins},null,2))
 write('manifest.json',JSON.stringify(manifest,null,2))
 for(const file of [...Object.values(manifest.icons),'Tablay-Original.svg','icon-license.txt'])
  write(file,fs.readFileSync(path.join(root,'assets',file)))
 for(const file of fs.readdirSync(path.join(root,'assets/wordmarks'))){
  if(/^[a-z0-9]+\.(svg|png|txt)$/.test(file))
   write('wordmark-'+file,fs.readFileSync(path.join(root,'assets/wordmarks',file)))
 }
 head.unshift('recovery.js')
 files.set('recovery.js',read('kernel/recovery.js'))
 files.set('boot.js',files.get('boot.js')+'\n'+read('src/load-styles.js'))
 files.set('startup.js',read('src/startup.js'))
 const tag=src=>'<script src="'+src+'"></script>'
 const shell=html.replace('{{head}}',head.map(tag).join('\n')).replace('{{scripts}}',tag('startup.js'))
 write('index.html',shell)
 const privateFile='plugins/full/private-space.js'
 if(files.has(privateFile))files.set(privateFile,'const previewShell='+JSON.stringify(shell)+'\n'+files.get(privateFile))
 if(launch){
  for(const {file,sources} of [...launch.scripts,...launch.styles]){
   if(!sources)continue
   if(files.has(file)||sources.some(src=>!files.has(src)))throw Error('Invalid launch assets: '+file)
   files.set(file,sources.map(src=>files.get(src)).join(file.endsWith('.js')?'\n;\n':'\n'))
  }
 }
 for(const [file,source] of files){
  if(file.endsWith('.js'))new Script(source,{filename:file})
  write(file,source)
 }
 return manifest
}
module.exports={listPlugins,assemble,build,imageData}
