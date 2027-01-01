const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const Core=require('../kernel/base.js')
const source=name=>readFileSync(require.resolve('../plugins/community/tiles/'+name+'.js'),'utf8')
const {normalize,link,records}=runInNewContext(source('pictures')+'\n'+source('desktop')+
 '\n;TilePictures',{Core,URL})
const media='78333cc827b7412083f2c794ed5a0325'
const plain=o=>JSON.parse(JSON.stringify(o))

test('a picture can never define CSS dimensions, arbitrary URLs or HTML',()=>{
 const p={card:'imageCard',size:'tall',media,fit:'contain',fx:27,fy:86,href:'https://example.org/a'}
 assert.deepEqual(plain(normalize({...p,width:1,height:999,html:'<img>',uid:'test',src:'file:///abc'})),p)
 assert.deepEqual(plain(normalize({...p,fit:'fill',size:'script',fx:-1,fy:102,href:'javascript:alert()'})),
  {card:'imageCard',size:'w',media,fit:'cover',fx:50,fy:50})
 for(const key of ['','file:///a','g'.repeat(32),'__proto__',{},null]){
  assert.equal(normalize({...p,media:key}),null)
 }
})

test('only explicit web links can turn decorative images into shortcuts',()=>{
 assert.equal(link(''), '')
 assert.equal(link(' example.org/a?b=1 '),'https://example.org/a?b=1')
 assert.equal(link('http://localhost:8000/'),'http://localhost:8000/')
 for(const bad of ['file:///tmp','data:text/html,foo','chrome://newtab','javascript:alert(1)',
   'https://me:secret@example.org','https://example.org/\nfoo','not a website','//example.org',{}])
  assert.equal(link(bad),null)
})

test('picture backups ignore unrelated desktops, bad layouts, and unused records',()=>{
 const p={card:'imageCard',media}
 const json=JSON.stringify({groups:[{pins:[p,p,{media:'a'.repeat(32)},null]}]})
 const refs=records({tiles:json,'tiles-auto':json,'tiles-manual':'{',other:json})
 assert.deepEqual([...refs],[media])
 const target={tiles:json}
 records(target,new Map([[media,'b'.repeat(32)]]))
 const pins=JSON.parse(target.tiles).groups[0].pins
 assert.equal(pins[0].media,'b'.repeat(32))
 assert.equal(pins[1].media,'b'.repeat(32))
 assert.equal(pins[2].media,'a'.repeat(32))
})

test('pictures in a file library keep their own references during backup and recovery',()=>{
 const slot='tiles-file-'+'d'.repeat(32)
 const json=JSON.stringify({groups:[{pins:[{card:'imageCard',media}]}]})
 const data={[slot]:json,'tiles-file-invalid':json,['directory-file-'+'e'.repeat(32)]:json}
 assert.deepEqual([...records(data,new Map([[media,'f'.repeat(32)]]))],[media])
 assert.equal(JSON.parse(data[slot]).groups[0].pins[0].media,'f'.repeat(32))
 assert.equal(data['tiles-file-invalid'],json)
 assert.equal(data['directory-file-'+'e'.repeat(32)],json)
})
