const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {runInNewContext}=require('node:vm')
const input=name=>fs.readFileSync(require.resolve('../plugins/community/tiles/'+name),'utf8')
const db=JSON.parse(input('brands.json'))
const mapped=Object.fromEntries(Object.values(db.hosts).map(k=>[k,db.icons[k]]))
const art=runInNewContext(input('art.js')+'\n;TileArt',{URL,tilePalette:()=>({hosts:db.hosts,icons:mapped})})
const pack=value=>JSON.parse(JSON.stringify(value))

test('match explicit domains before guesses without sending or saving a path',()=>{
 assert.equal(Object.keys(db.icons).length,3480)
 for(const [host,id] of Object.entries(db.hosts)){
  assert.equal(art.lookup(host,db).id,id)
  assert.ok(art.clean(art.brand(id,db)))
 }
 for(const url of ['https://www.GitHub.com:443/repo?query=private#link','github.com.','www.github.com']){
  assert.equal(art.host(url),'github.com')
 }
 assert.equal(art.lookup('https://music.youtube.com/',db).id,'youtubemusic')
 for(const [host,id] of Object.entries({'www.kuaishou.com':'kuaishou','threads.com':'threads','claude.ai':'claude',
  'chat.qwen.ai':'qwen','mistral.ai':'mistralai','leetcode.cn':'leetcode','colab.research.google.com':'googlecolab'})){
  assert.equal(art.automatic(host)?.brand,id)
  assert.equal(art.automatic(host+'.unrelated.example'),null)
 }
 assert.equal(art.lookup('abc.github.com',db).id,'github')
 assert.equal(art.lookup('github.com.example.org',db).id,undefined)
 assert.equal(art.lookup('github.example',db).guess,true)
 for(const url of ['javascript:alert(1)','https://a:b@website.net','data:text/html,x','https://foo bar','file:///abc','ftp://github.com/','__proto__','https:///'])assert.equal(art.host(url),'')
})

test('the small desktop palette can redisplay every catalog match after restarting',()=>{
 assert.equal(Object.keys(db.hosts).length,123)
 for(const [slug,entry] of Object.entries(db.icons)){
  const icon=art.clean(pack(art.brand(slug,db)))
  assert.equal(icon.brand,slug)
  assert.equal(art.parts(icon)[0][1],entry[2])
  assert.equal(!!icon.layers,!mapped[slug])
 }
})

test('four workshop samples preserve palette and original contours',()=>{
 for(const [host,key,bg] of [
  ['github.com','github','#162743'],['bilibili.com','bilibili','#E24A7B'],
  ['obsidian.md','obsidian','#7745CA'],['youtube.com','youtube','#EA3525']
 ]){
  const mark=art.resolve({auto:true},host)
  assert.equal(mark.brand,key)
  assert.equal(mark.size,44)
  assert.equal(mark.bg,bg)
  assert.equal(art.parts(mark)[0][1],db.icons[key][2])
  assert.ok(!JSON.stringify(mark).includes(db.icons[key][2]))
 }
})

test('hand edits, original-icon exceptions and opt-in automation survive a round trip',()=>{
 const a=art.brand('github',db)
 assert.equal(art.resolve(undefined,'github.com'),null)
 assert.equal(art.resolve({auto:true},'github.example'),null)
 assert.equal(art.resolve({auto:true,items:{'github.com':false}},'github.com'),null)
 const state=art.parse({auto:true,items:{'one.example':{...a,bg:'#dd9911',size:35},'github.com':false}})
 assert.deepEqual(pack(art.parse(pack(state))),pack(state))
 assert.equal(art.resolve(state,'one.example').size,35)
 assert.equal(art.resolve(state,'one.example').bg,'#dd9911')
 assert.equal(art.resolve(state,'github.com'),null)
 assert.equal(art.resolve(state,'www.youtube.com').brand,'youtube')
 assert.equal(art.parse({auto:false,items:{}}),undefined)
 const paused=art.parse({auto:false,items:{'github.com':false}})
 assert.equal(art.resolve({...paused,auto:true},'github.com'),null)
})

test('no untrusted SVG, URLs, handlers or unsupported data survive config import',()=>{
 const a={size:44,bg:'#112233',box:384,layers:[['#FFFFFF','M1 2L1 1L2 1Z']]}
 assert.deepEqual(pack(art.clean({...a,url:'https://invalid',onload:'...'})),a)
 for(const bad of [{size:1},{bg:'url(https://bad)'},{box:0},{layers:[]},
  {layers:[['#FFFFFF','M0 1Z"/><image href="x']]},{layers:[['currentColor','M1 1Z']]},
  {layers:[['#EEEEEE','M1 1'+'L1 1'.repeat(40000)]]}]){
  assert.equal(art.clean({...a,...bad}),null)
 }
 assert.equal(art.parse({items:{'bad.url/path':a,constructor:a,'x.org':{brand:'toString',bg:'#112233',size:44}}}),undefined)
})

test('inactive profiles and the new-tab launch scripts exclude the large workshop library',()=>{
 const {assemble}=require('../tools/compose.cjs')
 for(const [plugins,present] of [[['tiles'],true],[['directory'],false]]){
  const {files,scripts}=assemble({plugins,version:'1.0.0'})
  assert.equal(files.has('plugins/tiles/workshop.js'),present)
  assert.equal(scripts.some(s=>s.file==='plugins/tiles/workshop.js'),false)
  if(present){
   const source=files.get('plugins/tiles/desktop.js')
   assert.equal(source.includes(db.icons['42'][2]),false)
   assert.ok(files.get('plugins/tiles/workshop.js').includes(db.icons['42'][2]))
  }
 }
})
