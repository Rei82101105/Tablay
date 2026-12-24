const fs = require('node:fs')
const path = require('node:path')
process.chdir(__dirname)
const { version } = require('./package.json')
const entries = require('./assets/targets.json')
const groups = require('./assets/groups.json')
const core = require('./src/core.js')
// Fail packaging if a registered plugin has no matching, callable settings entry.
const studioSource = fs.readFileSync('src/studio.js','utf8')
const bindings = studioSource.match(/const moduleHandlers=\{([\s\S]*?)\n\}/)?.[1] || ''
const editors = [...bindings.matchAll(/(\w+)\s*:\s*\{\s*settings\s*:\s*(\w+)/g)]
if (editors.length !== core.plugins.length) throw Error('Plugin settings count mismatch')
for (const {id} of core.plugins) {
  const editor = editors.find(([,key]) => key === id)?.[2]
  if (!editor || !new RegExp('function\\s+' + editor + '\\s*\\(').test(studioSource)) throw Error('Missing plugin settings: '+id)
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
  const dir = path.join('dist',browser)
  fs.mkdirSync(dir,{recursive:true})
  const write = (file, data) => fs.writeFileSync(path.join(dir,file), data)
  const manifest = {
    manifest_version:3, name:'Tablay', version,
    description:'自定义新标签页。用图标打开网站，用文件夹搜索多个站点。',
    permissions:browser==='firefox'?['search']:['search','favicon'], optional_permissions:['bookmarks'],
    chrome_url_overrides:{newtab:'index.html'}, icons:{128:'128.png'}
  }
  if (browser === 'firefox') {
    manifest.optional_host_permissions=['https://api.bing.com/*','https://suggestqueries.google.com/*','https://suggestion.baidu.com/*']
    manifest.browser_specific_settings={gecko:{
      id:'tablay@rei82101105.github.io', strict_min_version:'140.0',
      data_collection_permissions:{required:['searchTerms'],optional:['bookmarksInfo']}
    }}
  }
  require('./omni-build.cjs')(dir,manifest,browser)
  write('manifest.json', JSON.stringify(manifest,null,2))
  for(const name of ['128.png','icon-license.txt']) write(name,fs.readFileSync('assets/'+name))
  for(const name of fs.readdirSync('src')) write(name,fs.readFileSync('src/'+name))
  write('basic.js','const BASIC = '+JSON.stringify(basic)+'\nconst TARGET_INDEX = '+JSON.stringify(targetIndex))
  write('catalog.js','loadCatalog('+JSON.stringify(compact)+','+JSON.stringify(groups)+')')
  console.log(browser,version,entries.length,'targets,',groups.length,'folder templates')
}
