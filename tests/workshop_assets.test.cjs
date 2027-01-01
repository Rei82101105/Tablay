const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {runInNewContext}=require('node:vm')
const read=name=>fs.readFileSync(require.resolve('../plugins/community/tiles/'+name),'utf8')
const db=JSON.parse(read('brands.json'))
const icons=Object.fromEntries(Object.values(db.hosts).map(k=>[k,db.icons[k]]))
const context={URL,db,TextEncoder,TextDecoder,Blob,DecompressionStream,tilePalette:()=>({hosts:db.hosts,icons})}
const {TileArt:art,TileAssets:assets}=runInNewContext(read('art.js')+'\n;'+read('assets.js')+'\n;({TileArt,TileAssets})',context)
const box={box:24,layers:[['#FFFFFF','M1 1 L23 1 L23 23 L1 23 Z']]}
const clean=v=>JSON.parse(JSON.stringify(v))
const manifest=items=>({format:'tablay-tile-assets-v1',items})
const entry={host:'example.org',background:'#035A6B',size:44}

test('all catalog defaults keep a readable white mark, including bright brand backgrounds',()=>{
 for(const key of Object.keys(db.icons)){
  const skin=art.brand(key,db)
  const [r,g,b]=[1,3,5].map(i=>parseInt(skin.bg.slice(i,i+2),16)/255)
   .map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
  assert.ok(1.05/(.05+.2126*r+.7152*g+.0722*b)>=3,key)
  assert.match(art.svg(skin),/<path fill="#FFFFFF"/)
 }
})

test('changing the swatch keeps marks and initials legible without changing stored art',()=>{
 const sources=[art.brand('github'),art.brand('inkscape',db),box,{letter:'甲'}]
 for(const source of sources){
  const skin={...source,bg:'#FFFFFF',size:50}
  const before=JSON.stringify(skin)
  for(const xml of [art.svg(skin),art.svg(skin,true),art.svg(skin,false,true)]){
   assert.doesNotMatch(xml,/<(?:path|text)\b[^>]*fill="(?:#ffffff|white)"/i)
  }
  assert.match(art.svg({...skin,bg:'#162743'}),/<(?:path|text)\b[^>]*fill="(?:#ffffff|white)"/i)
  assert.equal(JSON.stringify(skin),before)
 }
 const multicolor={...box,bg:'#FFFFFF',size:44,layers:[...box.layers,['#0056AD','M1 1 L2 1 L1 3 Z']]}
 assert.match(art.svg(multicolor),/<path fill="#FFFFFF"/)
 assert.match(art.svg(multicolor),/<path fill="#0056AD"/)
})

test('a mixed import reports exclusions and keeps the first usable rule per host',()=>{
 const rows=assets.entries(manifest([
  {...entry,brand:'missing'},
  {...entry,geometry:box},
  {...entry,host:'www.example.org',brand:'github'},
  {...entry,host:'example.net',brand:'inkscape'},
  null
 ]))
 assert.deepEqual(clean(rows).map(x=>x.host),['example.org','example.net'])
 assert.deepEqual(clean(rows[0].skin.layers),box.layers)
 assert.equal(rows[1].skin.brand,'inkscape')
 assert.equal(rows.skipped,3)
})

test('a normalized domain can be saved and looked up again without losing the rule',()=>{
 for(const url of ['https://www.www.example.org:443/a','https://WWW.例子.测试/页面','http://[::1]:8080/']){
  const host=art.host(url)
  assert.ok(host)
  assert.equal(art.host(host),host)
  const saved=art.parse({items:{[host]:art.brand('github')}})
  assert.equal(art.resolve(saved,url).brand,'github')
 }
})

test('original Tile Kit letter placeholders need no image or network',()=>{
 const rows=assets.entries(manifest([{...entry,method:'首字占位',mark:null,brand:null}]))
 assert.equal(rows[0].skin.letter,'E')
 assert.throws(()=>assets.entries(manifest([{...entry,method:'本地图片',mark:null,brand:null}])))
})

test('invalid manifests and incomplete legacy imports offer an actionable correction',async()=>{
 await assert.rejects(assets.manifest(new File(['{"format":"tablay-tile-assets-v1",'],'tiles.json')),/清单/)
 const unbundled={...entry,mark:'marks/001-example.org.svg',brand:null}
 assert.throws(()=>assets.entries(manifest([unbundled])),/完整.*ZIP/)
})

test('oversized batches fail before rendering hundreds of PNGs',async()=>{
 const skin={bg:'#162743',size:44,box:24,layers:[['#FFFFFF','M0 0'+'L8 8'.repeat(19000)+'Z']]}
 const rows=Array.from({length:60},(_,i)=>({host:i+'.example.org',skin}))
 let renders=0
 await assert.rejects(assets.pack(rows,false,()=>{renders++;return true}),/分批导出/)
 assert.equal(renders,0)
})
