const test=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const source=file=>readFileSync(require.resolve('../'+file),'utf8')
const {settingMatches,...paths}=runInNewContext(source('kernel/controls.js')+
 '\n;({settingMatches,appearancePaths,basicSearchPaths,backupPaths})',{Core:{palettes:new Map()},I18n:{text:value=>value}})
const targets=(rows,word,meta={})=>Array.from(settingMatches(word,meta.name||'',rows,meta.keywords),hit=>hit[1])

test('only a browser with the OmniSearch sidebar offers its settings shortcut',()=>{
 const manifest=require('../plugins/omni/manifest.json')
 for(const protocol of ['chrome-extension:','moz-extension:','file:']){
  let rows
  const bridge='(()=>{'+source('plugins/omni/bridge.js')+'\n})();\n'
  runInNewContext(bridge+source('plugins/omni/settings.js'),{
   URL,location:{protocol},document:{currentScript:{src:protocol+'//example/omni/bridge.js'}},
   supportsSidebar:protocol!=='moz-extension:',Core:{via:false},window:{addEventListener(){}},
   privateHost:false,registerPlugin(id,entry){rows=entry.paths}
  })
  for(const word of ['网页侧栏','侧栏'])
   assert.deepEqual(targets(rows,word,manifest),protocol==='chrome-extension:'?['#omniSidebar']:[])
  assert.ok(targets(rows,'搜索组').includes('nav [data-page="groups"]'))
 }
})

test('online gallery points to a button in extensions and the search field in Via',()=>{
 for(const extension of [true,false]){
  const gallery=runInNewContext(source('plugins/wallpaper/wallpaper.js')+'\n;Wallpaper',{
   Platform:{extension},PaperMedia:{currentHTML:()=>''}
  })
  const html=gallery.settingsHTML()
  assert.deepEqual(targets(gallery.paths,'在线图库'),[extension?'#wallLib':'#wallTerm'])
  assert.match(html,extension?/<button id="wallLib"/:/<input id="wallTerm"/)
  assert.deepEqual(targets(gallery.paths,'必应每日壁纸'),extension?['#wallBing']:[])
 }
})

test('Via Core offers video import in the HTML page but not the image-only user script',()=>{
 const field={textContent:'',addEventListener(){},before(){},setAttribute(){},parentElement:{insertAdjacentHTML(){}}}
 const noop=()=>{}
 // Platform.setup runs after the settings script in the standalone bundle.
 const script=['via/kernel-platform.js','kernel/paper-media.js','kernel/studio.js'].map(source).join('\n;\n')
 for(const protocol of ['file:','about:']){
  const rows=runInNewContext(script+'\n;Platform.setup();controlPaths',{
   ...paths,I18n:{text:value=>value},location:{protocol},ViaWordmarks:{},TablayBase:{},Engines:{dirty:noop},
   AbortController,reducedMotion:field,PageStandby:{watch:noop},devicePixelRatio:1,
   document:{createElement:()=>field,addEventListener:noop},window:field,
   $:selector=>selector==='#cornerSettings'?null:field,icon:noop,matchMedia:()=>field,
   bindPreferenceRows:noop,bindSettingStatus:noop,bindSettingFinder:noop
  })
  assert.deepEqual(targets(rows.home,'mp4'),protocol==='file:'?['#wallPick']:[])
  assert.deepEqual(targets(rows.home,'视频取色'),protocol==='file:'?['#accentMode']:[])
  if(protocol==='about:')assert.deepEqual(targets(rows.home,'视频'),[])
  assert.deepEqual(targets(rows.home,protocol==='file:'?'图片与视频':'本地图片'),['#wallPick'])
  assert.deepEqual(targets(rows.search,'联想词来源'),[])
 }
})
