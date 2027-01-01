const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const {assemble}=require('../tools/compose.cjs')

test('tile editors and their sheets are local on-demand modules, inline only for Via',()=>{
 const path='plugins/tiles/editors.js'
 for(const via of [false,true]){
  const {files,scripts}=assemble({plugins:['tiles'],version:'1.0.0',via})
  const board=files.get('plugins/tiles/desktop.js')
  assert.ok(board.includes('function createTileMediaDeck'))
  assert.ok(board.includes('function paintLiveTiles'))
  assert.equal(files.has(path),!via)
  assert.equal(scripts.some(s=>s.file===path),false)
  for(const text of ['function pictureEditor','function openLiveEditor','.t-picture-editor::backdrop','.t-live-preview::backdrop']){
   assert.equal(board.includes(text),via,text)
   if(!via)assert.ok(files.get(path).includes(text),text)
  }
  if(!via){
   let factory
   runInNewContext(files.get(path),{document:{currentScript:{connectTiles(fn){factory=fn}}}})
   const tools=factory()
   assert.equal(typeof tools.picture,'function')
   assert.equal(typeof tools.group,'function')
  }
 }
 const {files}=assemble({plugins:['directory'],version:'1.0.0'})
 assert.equal(files.has(path),false)
})

test('a delayed local module retries after failure and ignores stale requests',async()=>{
 const pending=[],opened=[],sheets=[],errors=[]
 const root={isConnected:true,querySelector:()=>sheets.length?{}:null}
 let revision=1
 const scope={
  document:{createElement:()=>({remove(){}}),head:{append:node=>pending.push(node)}},
  make(tag){const node={};if(tag==='style')sheets.push(node);return node},render(){},
  button(){return {}},TilePictures:{},pictureSizes:{},openTileVideo(){},styleTileFrame(){},UIMotion:{show:dlg=>errors.push(dlg)},
  liveTileGeometry(){},tileWallpaperWindows(){},paintLiveTiles(){},normalizeLiveGroup(){},liveEffects:{},liveOrders:{}
 }
 const code=readFileSync(require.resolve('../plugins/community/tiles/settings.js'),'utf8')
 const open=runInNewContext(code+'\n;openTileEditor',scope)
 const options={root,signal:{aborted:false},current:()=>revision}
 const failed=open('picture',options)
 pending.shift().onerror()
 await failed
 assert.equal(errors.length,1)
 const a=open('group',options)
 const b=open('picture',options)
 assert.equal(pending.length,1)
 revision++
 pending[0].connectTiles(()=>({sheet:'style',picture:()=>opened.push('picture'),group:()=>opened.push('group')}))
 pending[0].onload()
 await Promise.all([a,b])
 assert.deepEqual(opened,[])
 await open('group',options)
 await open('picture',options)
 assert.deepEqual(opened,['group','picture'])
 assert.equal(pending.length,1)
 assert.equal(sheets.length,1)
 assert.equal(sheets[0].textContent,'style')
})
