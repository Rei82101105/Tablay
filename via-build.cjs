'use strict'
// Offline Android WebView bundle. Standalone HTML and user scripts use the
// exact same selected inputs and load order as the desktop extension.
const fs=require('node:fs')
const path=require('node:path')
const {Script}=require('node:vm')
const {version}=require('./package.json')
const supported=['full','directory','clock','bookmarks','wallpaper','wallengine','tiles']
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8')
const separator='\n;\n'
function inline(code){
 return '<script>'+code.replace(/<\/script/gi,'<\\/script')+'\n</script>'
}

// Classic scripts normally share declarations without a bundler. In the
// single-file form the reviewed optional pieces need conditional blocks.
// Hoist shared mutable bindings, and publish block-local functions explicitly
// so strict user-script wrappers behave just like classic HTML scripts.
function guarded({file,when},code){
 if(!when)return code
 let body=code
 const render=file.endsWith('/desktop.js')
 const names=render?[]:[...code.matchAll(/^(?:async )?function (\w+)\(/gm)].map(m=>m[1])
 if(!render)body=body.replace(/^(const|let) /gm,'var ')
 const exported=names.join(',')
 return (exported?'let '+exported+'\n':'')+
  'if(RuntimeProfile.needs('+JSON.stringify(when)+')){\n'+
  (exported?'let bindings\n{\n':'')+body+
  (exported?'\nbindings={'+exported+'}\n}\n;({'+exported+'}=bindings)':'')+'\n}'
}

function selectedPage(plugins){
 const {assemble,imageData}=require('./tools/compose.cjs')
 const {files,head,scripts,styles,html,has}=assemble({plugins,version,via:true})
 if(has('omni'))throw Error('该插件不支持 Via')
 const css=styles.map(({file,when})=>{
  const add='document.head.appendChild(document.createElement("style")).textContent='+JSON.stringify(files.get(file))
  return when?'if(RuntimeProfile.needs('+JSON.stringify(when)+'))'+add:add
 })
 const header=[...head.map(file=>files.get(file)),...css].join(separator)
 const app=['RuntimeProfile.prepare()',...scripts.map(entry=>guarded(entry,files.get(entry.file)))].join(separator)
 const shell=html.replace('<html lang="zh-CN">','<html lang="zh-CN" data-edition="via">')
  .replace(/<button id="cornerSettings"[^>]*><\/button>/,'')
  .replace(/<title>[^<]*<\/title>/,'<title>Tablay · Via</title><meta name="referrer" content="no-referrer">')
  .replace('href="Tablay-Original.svg"','href="'+imageData('Tablay-Original.svg')+'"')
 if(/<script\b|<link rel="stylesheet"/.test(shell))throw Error('Unexpected Via template resource')
 return {shell,header,app}
}

function buildVia({dir,plugins=supported}){
 if(!Array.isArray(plugins)||plugins.some(key=>!supported.includes(key))||
    new Set(plugins).size!==plugins.length)throw Error('Via 插件选择无效')
 const {shell,header,app}=plugins.length?selectedPage(plugins):require('./via/kernel.cjs')(version)
 const frame=shell.replace('{{head}}','<@0@>').replace('{{scripts}}','<@1@>')
 const prelude=plugins.length?'const viaFrameShell='+JSON.stringify(frame)+separator:''
 const standalone=shell
  .replace('{{head}}',()=>inline(prelude+header).replace('<script>','<script data-bundle="0">'))
  .replace('{{scripts}}',()=>inline(app).replace('<script>','<script data-bundle="1">'))
 const userscript=read('via/userscript.template.js')
  .replace('__VERSION__',version)
  .replace('__SHELL__',()=>JSON.stringify(shell.replace('{{head}}','').replace('{{scripts}}','')))
  .replace('__APP__',()=>header+separator+app)
 new Script(userscript,{filename:'Tablay.user.js'})
 fs.mkdirSync(dir,{recursive:true})
 if(plugins.includes('tiles'))fs.writeFileSync(path.join(dir,'tile-licenses.txt'),require('./community-build.cjs')().licenses())
 fs.writeFileSync(path.join(dir,'Tablay.html'),standalone)
 fs.writeFileSync(path.join(dir,'Tablay.user.js'),userscript)
 for(const [from,to] of [['assets/icon-license.txt','icon-license.txt'],['assets/wordmarks/sources.txt','wordmark-sources.txt'],[plugins.length?'via/README.md':'via/kernel-readme.md','README.md']]){
  fs.copyFileSync(path.join(__dirname,from),path.join(dir,to))
 }
}
module.exports={buildVia,supported}
if(require.main===module){
 const plugins=process.argv.slice(2)
 const core=plugins.length===1&&plugins[0]==='--core'
 const name=core?'via-core':plugins.length?'via-selected':'via'
 const backup=require('./kernel/output.cjs').publish(__dirname,[name],
  dir=>buildVia({dir,plugins:core?[]:plugins.length?plugins:supported}),
  dir=>fs.existsSync(path.join(dir,'Tablay.user.js'))&&fs.readFileSync(path.join(dir,'Tablay.html'),'utf8').includes('<title>Tablay'))
 if(backup)console.log('旧版目录已完整备份到 '+backup)
 console.log('Tablay Via',version,'·',path.join(__dirname,'dist',name))
}
