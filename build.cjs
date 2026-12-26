'use strict'
// Zero-selection builds intentionally do not even import the plugin host.
const fs = require('node:fs')
const path = require('node:path')
const {version} = require('./package.json')
const browsers = ['edge','chrome','firefox']

function listPlugins(){
 return require('./tools/compose.cjs').listPlugins()
}
function buildProfile({dir,browser,plugins,lite=false,example=false,installTokens,store=false}){
 if(!browsers.includes(browser))throw Error('不支持此浏览器')
 if(!Array.isArray(plugins)||new Set(plugins).size!==plugins.length||
    plugins.some(id=>typeof id!=='string'||!/^[a-z][a-z0-9-]{0,47}$/.test(id)))throw Error('插件列表无效')
 if(!path.isAbsolute(dir)||!fs.lstatSync(dir).isDirectory()||fs.readdirSync(dir).length)
  throw Error('构建目标必须是空目录')
 if(installTokens!==undefined&&(
    !installTokens||typeof installTokens!=='object'||Array.isArray(installTokens)||
    Object.entries(installTokens).some(([id,key])=>!plugins.includes(id)||typeof key!=='string'||!/^[a-f0-9]{32}$/.test(key))))
  throw Error('无效的本地安装记录')
 if(store&&(browser==='firefox'||!plugins.length||lite||example||installTokens))
  throw Error('商店版仅支持完整的 Edge 或 Chrome 构建')
 if(!plugins.length)return require('./kernel/build.cjs')({dir,browser,version,lite})
 if(lite)throw Error('极简内核不支持附加插件')
 return require('./tools/compose.cjs').build({dir,browser,version,plugins,example,installTokens,store})
}

// Only replace a generated output, never an arbitrary path or the managed install.
// Build into a sibling first so retired JS, styles and permissions cannot linger.
function publish(browser,edition){
 if(edition==='--store'){
  if(browser==='firefox')return
  const plugins=listPlugins().map(m=>m.id)
  require('./kernel/output.cjs').publish(__dirname,['store',browser],
   dir=>buildProfile({dir,browser,plugins,store:true}))
  console.log(browser,version,'Store Full')
  return
 }
 if(edition==='--full'){
  const result=require('./tools/plugin-manager.cjs').publishDistribution({root:__dirname,browser,buildProfile,listPlugins})
  console.log(browser,version,result.mode==='in-place'?'自选 '+(result.plugins.join(', ')||'极简内核'):'Full')
  return
 }
 const lite=edition==='--lite',example=edition==='--example'
 const plugins=lite?[]:require('./tools/compose.cjs').listPlugins(example).map(m=>m.id)
 const backup=require('./kernel/output.cjs').publish(__dirname,[lite?'lite':'example',browser],
  dir=>buildProfile({dir,browser,plugins,lite,example}),dir=>{
   const meta=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'))
   return meta.name===(lite?'Tablay Lite':'Tablay')&&meta.chrome_url_overrides?.newtab==='index.html'&&
    fs.readFileSync(path.join(dir,'index.html'),'utf8').includes('<title>Tablay')
  })
 if(backup)console.log('旧版目录已完整备份到 '+backup)
 console.log(browser,version,lite?'Lite':'Example')
}
module.exports={buildProfile,listPlugins}
if(require.main===module){
 const mode=process.argv[2]
 if(mode&&!['--lite','--full','--example','--store'].includes(mode))throw Error('Unknown edition')
 for(const edition of mode?[mode]:['--lite','--full'])for(const browser of browsers)publish(browser,edition)
}
