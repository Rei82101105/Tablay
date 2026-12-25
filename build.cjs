const fs = require('node:fs')
const path = require('node:path')
process.chdir(__dirname)
const { version } = require('./package.json')
const entries = require('./assets/targets.json')
const groups = require('./assets/groups.json')
const core = require('./src/core.js')
// Fail packaging if a registered plugin has no matching, callable settings entry.
const studioSource = fs.readFileSync('plugins/wallpaper/wallpaper.js','utf8')+'\n'+fs.readdirSync('src').filter(name=>name.endsWith('.js')).map(name=>fs.readFileSync('src/'+name,'utf8')).join('\n')
const bindings = studioSource.match(/const moduleHandlers=\{([\s\S]*?)\n\}/)?.[1] || ''
const editors = [...bindings.matchAll(/(\w+)\s*:\s*\{\s*settings\s*:\s*(\w+)/g)]
if (editors.length !== core.plugins.length) throw Error('Plugin settings count mismatch')
for (const {id} of core.plugins) {
  const editor = editors.find(([,key]) => key === id)?.[2]
  if (!editor || !new RegExp('function\\s+' + editor + '\\s*\\(').test(studioSource)) throw Error('Missing plugin settings: '+id)
}
for (const plugin of core.desktops) {
  const row=bindings.split('\n').find(line=>line.trim().startsWith(plugin.id+':'))
  if (!row?.includes('render:')) throw Error('Missing desktop renderer: '+plugin.id)
}
const liteFiles = new Set(['paper-media.js','paper-media.css','index.html','core.js','land.js','style.css','studio.css','minimal.css','suggestions.css',
  'platform.js','common.js','engines.js','studio.js','widgets.js','brand.js','minimal.js','menu.js','suggestions.js','app.js'])
const edition = process.argv[2]
const example=edition==='--example'
const community=require('./community-build.cjs')(example)
if(edition && !['--lite','--full','--example'].includes(edition))throw Error('Unknown edition')
const {Script}=require('node:vm')
for(const name of fs.readdirSync('src')){
  if(name.endsWith('.js'))new Script(fs.readFileSync('src/'+name,'utf8'),{filename:name})
}
function liteHtml(html){
 return html.replace('<html lang="zh-CN">','<html lang="zh-CN" data-edition="lite">')
  .replace('<title>Tablay','<title>Tablay Lite').replace('Tablay <span>','Tablay Lite <span>')
  .replace(/<script src="([^"]+)"><\/script>|<link rel="stylesheet" href="([^"]+)">/g,
   (tag,js,css)=>['basic.js','plugins.js'].includes(js)||liteFiles.has(js||css)?tag:'')
}
const catalog = Object.fromEntries(entries.map(e => [e.id, e]))
if (Object.keys(catalog).length !== entries.length || entries.some(e => !core.template(e.url) || !e.icon.startsWith('data:image/'))) throw Error('Invalid target')
for (const group of groups) if (group.ids.some(id => !catalog[id])) throw Error(group.id)
for (const id of Object.keys(core.hosts)) if (!catalog[id]) throw Error('Missing '+id)
const targetIndex = Object.fromEntries(entries.map(e => [e.id, 1]))
// Reuse the packaged raster files. Keep SVGs inline, and do not decode
// hundreds of base64 payloads every time a desktop opens.
const metadata = require('./plugins/omni/metadata.json')
const compact = entries.map(entry=>{
  const file=metadata[entry.id]?.logoFile
  return file?{...entry,icon:'omni/sites/'+file}:entry
})
const basic = entries.filter(e => ['google','bing','baidu','bilibili','github'].includes(e.id))
for (const browser of ['edge','chrome','firefox']) {
 for(const lite of [false,true]){
  if(edition && (edition==='--lite')!==lite)continue
  const dir = path.join('dist',lite?'lite':example?'example':'',browser)
  fs.mkdirSync(dir,{recursive:true})
  const write = (file, data) => fs.writeFileSync(path.join(dir,file), data)
  const manifest = {
    manifest_version:3, name:'Tablay', version,
    description:'自定义新标签页。用图标打开网站，用文件夹搜索多个站点。',
    permissions:browser==='firefox'?['search']:['search','favicon'], optional_permissions:['bookmarks'],
    chrome_url_overrides:{newtab:'index.html'}, icons:{16:'16.png',32:'32.png',48:'48.png',128:'128.png'}
  }
  if (browser === 'firefox') {
    manifest.optional_host_permissions=['https://api.bing.com/*','https://suggestqueries.google.com/*','https://suggestion.baidu.com/*']
    manifest.browser_specific_settings={gecko:{
      id:'tablay@rei82101105.github.io', strict_min_version:'140.0',
      data_collection_permissions:{required:['searchTerms'],optional:['bookmarksInfo']}
    }}
  }
  if(lite){
    manifest.name='Tablay Lite'
    manifest.description='极简新标签页，支持自定义搜索、壁纸和搜索引擎标志。'
    manifest.permissions=['search']
    delete manifest.optional_permissions
    manifest.optional_host_permissions=['https://api.bing.com/*','https://suggestqueries.google.com/*','https://suggestion.baidu.com/*']
    if(browser==='firefox'){
      manifest.browser_specific_settings.gecko.id='tablay-lite@rei82101105.github.io'
      manifest.browser_specific_settings.gecko.data_collection_permissions.optional=[]
    }
    // IDs and defaults are needed to round-trip full backups, never load plugin code in Lite.
    const compat=community.plugins.map(({id,layout,requires,defaults})=>({id,layout,requires,defaults}))
    write('plugins.js','const TablayPlugins='+JSON.stringify({plugins:compat}))
  }else{
    require('./omni-build.cjs')(dir,manifest,browser)
    write('plugin-catalog.json',JSON.stringify({apiVersion:1,version,plugins:community.plugins},null,2))
  }
  if(!lite){
    const source='plugins/wallpaper/'
    for(const asset of ['wallpaper.js','wallpaper.css'])write(asset,fs.readFileSync(source+asset))
    if(!manifest.optional_host_permissions.includes('https://*/*')){
      manifest.optional_host_permissions.push(...require('./'+source+'origins.json'))
    }
  }
  write('manifest.json', JSON.stringify(manifest,null,2))
  for(const name of [...Object.values(manifest.icons),'Tablay-Original.svg','icon-license.txt']) write(name,fs.readFileSync('assets/'+name))
  for(const name of fs.readdirSync('assets/wordmarks')){
    if(/^[a-z0-9]+\.(svg|png|txt)$/.test(name))write('wordmark-'+name,fs.readFileSync('assets/wordmarks/'+name))
  }
  for(const name of lite?liteFiles:fs.readdirSync('src')){
    let data=fs.readFileSync('src/'+name)
    if(name==='private-space.js'){
      // Sibling file: documents need not share an origin. An inline frame
      // inherits the local preview origin without enabling file access.
      const shell=fs.readFileSync('src/index.html','utf8')
      data='const previewShell='+JSON.stringify(shell)+'\n'+data
    }
    write(name,lite&&name==='index.html'?liteHtml(String(data)):data)
  }
  if(!lite){
    write('plugins.js','const CommunityManifests='+JSON.stringify(community.manifests)+'\n'+fs.readFileSync('src/plugins.js','utf8'))
    write('community.js',community.code)
  }
  write('basic.js','const BASIC = '+JSON.stringify(basic)+'\nconst TARGET_INDEX = '+JSON.stringify(targetIndex))
  if(!lite)write('catalog.js','loadCatalog('+JSON.stringify(compact)+','+JSON.stringify(groups)+')')
  console.log(browser,version,lite?'Lite':'Full')
 }
}
