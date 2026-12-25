// Single document for Android WebView. No extension APIs, injected scripts or network bootstrap.
const fs=require('node:fs')
const path=require('node:path')
const {Script}=require('node:vm')
const root=__dirname
const read=file=>fs.readFileSync(path.join(root,file),'utf8')
const version=require('./package.json').version
const entries=require('./assets/targets.json')
const groups=require('./assets/groups.json')
const basic=entries.filter(e=>['google','bing','baidu','bilibili','github'].includes(e.id))
const ids=Object.fromEntries(entries.map(e=>[e.id,1]))
if(Object.keys(ids).length!==entries.length||entries.some(e=>!e.icon.startsWith('data:image/'))||
   groups.some(g=>g.ids.some(id=>!ids[id])))throw Error('Invalid offline catalog')
function asset(file){
 const mime=file.endsWith('.svg')?'svg+xml':'png'
 return 'data:image/'+mime+';base64,'+fs.readFileSync(path.join(root,'assets',file)).toString('base64')
}
const marks={}
for(const file of fs.readdirSync(path.join(root,'assets/wordmarks'))){
 if(/^[a-z0-9]+\.(svg|png)$/.test(file))marks[file.split('.')[0]]=asset('wordmarks/'+file)
}
const community=require('./community-build.cjs')(false,['tiles'])
const omit=new Set(['music.css','omni/bridge.js','live-bar.js'])
const viaFiles={'library.js':'via/library.js','bookmark-settings.js':'via/bookmarks.js'}
function inline(name){
 if(omit.has(name))return ''
 if(name==='wallpaper.css')return '<style>'+read('plugins/wallpaper/'+name)+'</style>'
 if(name==='wallpaper.js')return '<script>'+read('plugins/wallpaper/'+name)+'</script>'
 if(name.endsWith('.css'))return '<style>'+read(name.startsWith('via/')?name:'src/'+name)+'</style>'
 let code
 if(name==='community.js')code=community.code
 else if(name==='plugins.js')code='const CommunityManifests='+JSON.stringify(community.manifests)+'\n'+read('src/plugins.js')
 else if(name==='basic.js'){
  code='const BASIC='+JSON.stringify(basic)+'\nconst TARGET_INDEX='+JSON.stringify(ids)+
    '\nconst ViaWordmarks='+JSON.stringify(marks)
 }else{
  code=read(viaFiles[name]||'src/'+name)
  if(name==='app.js')code=read('via/mobile.js')+'\n'+code
  if(name==='common.js')code+='\nloadCatalog('+JSON.stringify(entries)+','+JSON.stringify(groups)+')'
 }
 new Script(code,{filename:name})
 return '<script>'+code.replace(/<\/script/gi,'<\\/script')+'\n</script>'
}
const html=read('src/index.html')
 .replace('<html lang="zh-CN">','<html lang="zh-CN" data-edition="via">')
 .replace(/<button id="cornerSettings"[^>]*><\/button>/,'')
 .replace('<body>',()=>inline('via/mobile.css')+'<body>')
 .replace(/<title>[^<]*<\/title>/,'<title>Tablay · Via</title><meta name="referrer" content="no-referrer">')
 .replace('href="Tablay-Original.svg"','href="'+asset('Tablay-Original.svg')+'"')
 .replace(/<script src="([^"]+)"><\/script>|<link rel="stylesheet" href="([^"]+)">/g,
    (_,js,css)=>inline(js||css))
if(!html.includes('data-edition="via"')||/<script src=|<link rel="stylesheet"/.test(html)||
   !html.includes('Tablay <span>'+version+'</span>'))throw Error('Check the Via template and version')
const out=path.join(root,'dist','via')
fs.mkdirSync(out,{recursive:true})
// Recreate an isolated copy only on unlock. Reuse the two bundled scripts and
// styles, never serialize the live desktop, user content or password dialog.
const combined=html.replace(/<\/script>\s*<script>/g,'\n;\n')
let part=0
const frameShell=combined.replace(/<(script|style)>([\s\S]*?)<\/\1>/g,()=>'<@'+part+++'@>')
let index=0
const standalone=combined.replace(/<(script|style)>/g,(_,tag)=>{
 const id=index++
 return '<'+tag+' data-bundle="'+id+'">'+(id===0?'const viaFrameShell='+JSON.stringify(frameShell)+';\n':'')
})
fs.writeFileSync(path.join(out,'Tablay.html'),standalone)
for(const [from,to] of [['assets/icon-license.txt','icon-license.txt'],['assets/wordmarks/sources.txt','wordmark-sources.txt'],['via/README.md','README.md']]){
 fs.copyFileSync(path.join(root,from),path.join(out,to))
}
console.log('Tablay Via',version,'· dist/via/Tablay.html ·',Buffer.byteLength(html),'bytes')

// Keep scripts in their shared lexical scope, including the private storage adapter.
const scripts=[]
const shell=html.replace(/<script>([\s\S]*?)<\/script>/g,(_,code)=>{
 scripts.push(code)
 return ''
})
if(!scripts.length||/<script\b/i.test(shell))throw Error('Unexpected Via script markup')
const userscript=read('via/userscript.template.js')
 .replace('__VERSION__',version)
 .replace('__SHELL__',()=>JSON.stringify(shell))
 .replace('__APP__',()=>scripts.join('\n;\n'))
new Script(userscript,{filename:'Tablay.user.js'})
fs.writeFileSync(path.join(out,'Tablay.user.js'),userscript)
console.log('Via userscript · dist/via/Tablay.user.js ·',Buffer.byteLength(userscript),'bytes')
