'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const Core=require('../src/host-model.js')
const {check,idOK,nameOK,web}=require('../kernel/base.js')
const createSiteLibraries=require('../src/site-libraries.js')
const createSiteReader=require('../src/site-reader.js')

const one='file-'+'a'.repeat(32),two='file-'+'b'.repeat(32)
const link=i=>({uid:'site-'+i,name:'同名站点',url:'https://example.test/'+i,slot:i})
const library=(layout,items)=>({layout,initialized:true,page:0,pages:[{uid:'page',items}]})
const parse=value=>JSON.parse(JSON.stringify(value))
const restore=data=>Core.validate(parse(data),{})

function copies(n){
 const rows=Array.from({length:n},(_,i)=>link(i))
 return Object.assign(Core.initial(),library('tablet',rows),{
  siteSources:{tablet:one,directory:two},
  fileSources:{
   [one]:{id:'same-book',name:'同名收藏',layout:'tablet'},
   [two]:{id:'same-book',name:'同名收藏',layout:'directory'}
  },
  siteLibraries:{
   local:library('tablet',[{uid:'private',name:'私人项目',url:'https://local.test/'}]),
   [two]:library('directory',structuredClone(rows))
  }
 })
}

test('source keys are exact strings and cannot address inherited properties',()=>{
 const s=copies(1)
 for(const key of ['__proto__','constructor','toString',[two]]){
  assert.equal(Core.siteLibrary(s,key),undefined)
  assert.equal(Core.siteSource(s,key),'local')
 }
 assert.throws(()=>Core.switchLayout(Core.initial(),'constructor'))
})

test('a coerced file key cannot be mounted, assigned to another desktop or restored',()=>{
 const s=copies(2),before=structuredClone(s)
 assert.throws(()=>restore({...s,siteSources:{...s.siteSources,directory:[two]}}))
 assert.throws(()=>Core.setSiteSource(s,'directory',[two]))
 assert.throws(()=>Core.setSiteSource(s,'directory',one))
 assert.deepEqual(s,before)
})

test('even an own property with a reserved name cannot be installed as a file source',()=>{
 for(const key of ['constructor','__proto__','toString','file-short']){
  const s=copies(1)
  s.fileSources={...s.fileSources,[key]:{id:'invalid',name:'伪造来源',layout:'tablet'}}
  s.siteLibraries={...s.siteLibraries,[key]:library('tablet',[link(5)])}
  const before=structuredClone(s)
  assert.equal(Core.siteLibrary(s,key),undefined)
  assert.throws(()=>Core.setSiteSource(s,'tablet',key))
  assert.throws(()=>restore(s))
  assert.deepEqual(s,before)
 }
})

test('near-capacity independent copies share compact rows, never identity or edited fields',()=>{
 const s=copies(9999)
 const primary=s.pages[0].items,second=s.siteLibraries[two].pages[0].items
 Object.assign(primary[7],{description:'保留说明',include:false,hidden:'tablet'})
 Object.assign(primary[8],{pos:[.25,.75],posHeight:3820,desktopCell:[3,130],desktopCols:7})
 second[9].name='独立改名'
 const saved=Core.storageRecord(s)
 assert.equal(saved.bookRows.length,10000)
 assert.equal(saved.bookRows.some(row=>row[0]==='私人项目'),false)
 assert.ok(Array.isArray(saved.pages[0].items[0]))
 assert.deepEqual(saved.pages[0].items[7],primary[7])
 assert.deepEqual(saved.pages[0].items[8],primary[8])
 assert.equal(s.bookRows,undefined)
 const roundtrip=restore(saved)
 assert.deepEqual(roundtrip,restore(s))
 assert.equal(JSON.stringify(Core.storageRecord(roundtrip)),JSON.stringify(Core.storageRecord(restore(s))))
 Core.switchLayout(roundtrip,'directory')
 assert.deepEqual(roundtrip.pages[0].items,second)
 roundtrip.pages[0].items[9].name='再次改名'
 Core.switchLayout(roundtrip,'tablet')
 assert.deepEqual(roundtrip.pages[0].items,primary)
 Core.setSiteSource(roundtrip,'tablet','local')
 assert.equal(roundtrip.pages[0].items[0].name,'私人项目')
 assert.throws(()=>restore(copies(10000)))
})

test('compact references are exclusive to file links and cannot resolve across invalid rows',()=>{
 const small=copies(249)
 assert.equal(Core.storageRecord(small),small)
 const saved=Core.storageRecord(copies(250))
 assert.equal(saved.bookRows.length,250)
 for(const change of [
  s=>s.pages[0].items[0][1]=-1,
  s=>s.pages[0].items[0][1]=250,
  s=>s.pages[0].items[0][1]='0',
  s=>s.pages[0].items[0][2]=1.2,
  s=>s.siteLibraries.local.pages[0].items.push(['x',0,2]),
  s=>s.siteLibraries[two].pages[0].items.push(['site-1',0,1]),
  s=>s.bookRows[0][1]='javascript:bad()'
 ]){
  const bad=structuredClone(saved)
  change(bad)
  const copy=structuredClone(bad)
  assert.throws(()=>Core.validate(bad,{}))
  assert.deepEqual(bad,copy)
 }
})

test('legacy home values survive and a second layout can only refer to live site data',()=>{
 const s=Object.assign(Core.initial(),library('tablet',[link(1)]))
 s.home={uid:'page',part:{0:'2'}}
 Core.rememberLayout(s)
 const refs=s.otherDesktop.pages[0].items
 Object.assign(refs[0],{name:'过期名称',url:'https://stale.test',description:'旧说明',bookmarkId:'old'})
 refs.push({uid:'deleted',name:'已删除',url:'https://deleted.test/'})
 const next=restore(s)
 assert.deepEqual(next.home,{uid:'page',part:2})
 assert.deepEqual(next.otherDesktop.pages[0].items,[{uid:'site-1',slot:1},{uid:'deleted'}])
 Core.switchLayout(next,'directory')
 assert.deepEqual(next.pages[0].items,[link(1)])
 refs[0]={uid:'site-1',name:'冒充文件夹',items:[]}
 assert.throws(()=>restore(s))
})

test('custom desktops switch libraries without a host, browser or plugin registry',()=>{
 const knownLayout=layout=>['reading','directory','tablet'].includes(layout)
 const sites=createSiteLibraries({check,knownLayout})
 const s={...library('reading',[link(1)]),siteLibraries:{manual:library('directory',[link(2)])},
  desktopPosition:{clockX:40},desktopStyle:{timeSize:86},siteStamp:'own'}
 sites.rememberLayout(s)
 const ref=s.otherDesktop.pages[0].items[0]
 Object.assign(ref,{name:'old',url:'https://wrong.test/',slot:11,capacity:7})
 sites.switchLayout(s,'directory')
 assert.deepEqual(s.pages[0].items,[{...link(1),slot:11,capacity:7}])
 sites.setSiteSource(s,'directory','manual')
 assert.equal(s.siteStamp,undefined)
 assert.equal(sites.siteLibrary(s,'local').siteStamp,'own')
 assert.equal(sites.siteLibrary(s,'manual'),s)
 assert.deepEqual(s.pages[0].items,[link(2)])
 sites.switchLayout(s,'reading')
 assert.equal(s.siteStamp,'own')
 assert.deepEqual(s.pages[0].items,[{...link(1),capacity:7}])
})

test('one decoding budget spans all libraries and resets on a new read',()=>{
 const knownLayout=layout=>['tablet','directory'].includes(layout)
 const sites=createSiteLibraries({check,knownLayout})
 const row=['同名','https://book.test/']
 const budget=2*(row[0].length+row[1].length)
 const read=createSiteReader({check,nameOK,idOK,web,backupLimit:budget},sites)
 const data=copies(1)
 data.bookRows=[row]
 data.pages[0].items=[['a',0,0]]
 data.siteLibraries[two].pages[0].items=[['a',0,1]]
 data.fileSources[one].path='private-document.html'
 data.fileSources[one].raw='private-bookmark-catalog'
 const before=structuredClone(data)
 const restored=read(data,new Set())
 assert.equal(restored.pages[0].items[0].slot,0)
 assert.equal(restored.siteLibraries[two].pages[0].items[0].slot,1)
 assert.doesNotMatch(JSON.stringify(restored),/private-document|private-bookmark-catalog|bookRows/)
 assert.deepEqual(data,before)
 data.siteLibraries[two].pages[0].items.push(['b',0,2])
 assert.throws(()=>read(data,new Set()))
 assert.deepEqual(read(before,new Set()),restored)
})

test('a dormant layout cannot confuse a link with a page, folder or widget ID',()=>{
 const s=Object.assign(Core.initial(),library('tablet',[link(1),{uid:'folder',name:'目录',items:[]}]))
 s.placements=[{uid:'widget',type:'clock',page:'page',part:0,x:4,y:18}]
 Core.rememberLayout(s)
 for(const uid of ['page','folder','widget']){
  s.otherDesktop.pages=[{uid:'other',items:[{uid}]}]
  assert.throws(()=>restore(s))
 }
 s.otherDesktop.pages=[{uid:'other',items:[{uid:'site-1',name:'冒充文件夹',items:[]}]}]
 assert.throws(()=>restore(s))
})
