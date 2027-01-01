const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const Core=require('../kernel/base.js')
const source=name=>readFileSync(require.resolve('../plugins/community/tiles/'+name+'.js'),'utf8')
const {normalize,backup}=runInNewContext(source('pictures')+'\n'+source('desktop')+
 '\n;TilePictures',{Core,URL,Blob})
const [a,b,c,d,e]=[...'abcde'].map(x=>x.repeat(32))
const card={card:'imageCard',size:'w',media:a,fit:'cover',fx:50,fy:50}
const plain=v=>JSON.parse(JSON.stringify(v))

test('video and animated pin options persist without accepting active content or arbitrary URLs',()=>{
 const video={...card,kind:'video',poster:b,zoom:195,mirror:true,play:'hover',href:'https://example.org/'}
 assert.deepEqual(plain(normalize({...video,slides:[c],interval:5,loop:'javascript:1',audio:true})),video)
 assert.deepEqual(plain(normalize({...video,poster:a,zoom:900,mirror:'1',play:'auto',href:'file://x'})),
  {...card,kind:'video'})
 const gif={...card,kind:'animated',play:'hover'}
 assert.deepEqual(plain(normalize({...gif,poster:'../../foo',src:'https://example.net/x.gif'})),gif)
 assert.deepEqual(plain(normalize({...card,kind:'external',play:'hover',src:'file:///x',slides:['https://example.org']})),card)
})

test('slides retain order, normalize duration and bound the total size',()=>{
 const pin={...card,slides:[b,c,d],interval:9,mirror:true,zoom:200,play:'hover'}
 assert.deepEqual(plain(normalize({...pin,slides:['bad',null,b,'__proto__',c,d]})),pin)
 const many=normalize({...card,slides:Array.from({length:200},(_,i)=>i.toString(16).padStart(32,'0')),interval:-5})
 assert.equal(many.slides.length,23)
 assert.equal(many.interval,5)
})

test('synchronization traverses all sources, previews, slides and posters once, rewriting only media',()=>{
 const picture={...card,kind:'video',poster:b}
 const group={pins:[picture,{uid:a}],live:{source:'media',media:{...card,media:b,slides:[c,d]}}}
 const value=JSON.stringify({groups:[group, {pins:[],live:{source:'media',media:{...card,media:e}}}]})
 const data={tiles:value,'tiles-auto':value,'tiles-manual':value,['tiles-file-'+a]:value,phone:value}
 const newID='0'.repeat(32)
 const ids=backup.sync.records(data,new Map([[a,d],[b,c],[c,b],[d,a],[e,newID]]))
 assert.deepEqual([...ids],[a,b,c,d,e])
 assert.equal(data.phone,value)
 for(const key of Object.keys(data).filter(k=>k!=='phone')){
  const [g,empty]=JSON.parse(data[key]).groups
  assert.deepEqual(g.pins,[{...picture,media:d,poster:c},{uid:a}])
  assert.deepEqual(g.live.media,{...card,media:c,slides:[b,a]})
  assert.equal(empty.live.media.media,newID)
 }
 assert.throws(()=>backup.sync.records({tiles:'{'}))
 assert.throws(()=>backup.sync.records({tiles:value},new Map([[a,'../bad']])))
})

test('WebDAV checks video, cover and slide roles from bytes before any IDB write',async()=>{
 // Only the header is read in this pass. Actual decoding runs while staging.
 const png=new Blob([Uint8Array.of(137,80,78,71,13,10,26,10)],{type:'image/png'})
 const gif=new Blob(['GIF89a'],{type:'image/gif'})
 const webm=new Blob([Uint8Array.of(26,69,223,163)],{type:'video/webm'})
 const files=new Map([['tile:'+a,webm],['tile:'+b,png],['tile:'+c,gif]])
 const video={...card,kind:'video',poster:b}
 const slides={...card,media:b,slides:[c]}
 const layout=(pin=video,back=slides)=>({
  tiles:JSON.stringify({groups:[{pins:[pin]}]}),
  ['tiles-file-'+d]:JSON.stringify({groups:[{pins:[],live:{source:'media',media:back}}]})
 })
 const check=(data=layout(),assets=files)=>backup.sync.validateTypes(data,assets)
 await check()
 await check(layout(slides,video))
 for(const [id,wrong] of [
  [a,png],[a,png.slice(0,png.size,'video/webm')],[a,webm.slice(0,webm.size,'image/gif')],
  [b,webm],[c,webm],[b,new Blob(['not a photo'],{type:'image/png'})],[c,null]
 ])await assert.rejects(check(layout(),new Map(files).set('tile:'+id,wrong)),/磁贴素材/)
 await assert.rejects(check(layout({...video,poster:a})),/磁贴素材/)
 await assert.rejects(check(layout(video,{...slides,slides:[a]})),/磁贴素材/)
 await assert.rejects(check(layout(video,{...slides,media:'../bad'})),/磁贴素材/)
})
