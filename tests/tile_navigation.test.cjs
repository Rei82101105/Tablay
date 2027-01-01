const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')

function load(module,expression){
 const src=readFileSync(require.resolve('../plugins/community/tiles/'+module+'.js'),'utf8')
 return runInNewContext("'use strict'\n"+src+'\n;'+expression,{URL})
}
const plain=object=>JSON.parse(JSON.stringify(object))
const site=(uid,name,url='https://example.org/'+uid)=>({uid,name,url})
const labels=groups=>Array.from(groups,([key,rows])=>[key,...Array.from(rows,x=>x.label)])

test('catalog identity drops campaign keys, retains destinations and never edits the launching URL',()=>{
 const address=load('catalog','tileAddress')
 const url='https://www.Example.org/blog/?utm_Source=hey&t=go&fbclid=111&gclid=2#note'
 assert.equal(address(url),'example.org/blog?t=go#note')
 assert.equal(address('http://example.org/blog?t=go#note'),address(url))
 assert.notEqual(address('https://example.org/blog?t=go#next'),address(url))
 assert.notEqual(address('https://example.org/blog?t=no#note'),address(url))
 assert.notEqual(address('https://example.org:8001/blog?t=go#note'),address(url))
 assert.equal(address('https://www.example.org/?utm_id=1&utm_id=2'),'example.org')
})

test('the directory is lazy and refreshes aliases, captions and descriptions only on invalidation',()=>{
 const directory=load('catalog','createTileDirectory')
 const first=site('a','Alpha','https://example.org/?utm_source=alias')
 const second=site('b','别名','http://www.example.org')
 const third={...site('c','Other'),description:'manual'}
 const sites=[first,second,third],names=new Map([['b','Local caption']])
 const before=structuredClone(sites)
 let notes=0
 const index=directory({sites,names,tileName:item=>names.get(item.uid)||item.name,
  autoNote:item=>{notes++;return item===second?'extracted':''}})
 assert.equal(notes,0)
 assert.deepEqual(labels(index.select('')),[['A','Alpha'],['O','Other']])
 assert.equal(notes,2)
 assert.equal(index.select(' 别名 ').get('A')[0].site,first)
 assert.equal(index.select(' LOCAL ').get('A')[0].site,second)
 assert.deepEqual(labels(index.select('extracted')),[['A','Alpha']])
 assert.deepEqual(labels(index.select('MANUAL')),[['O','Other']])
 assert.equal(notes,2)
 names.clear()
 names.set('c','Renamed')
 index.invalidate()
 assert.deepEqual(labels(index.select('local')),[])
 assert.deepEqual(labels(index.select('renamed')),[['O','Renamed']])
 assert.equal(notes,4)
 assert.deepEqual(sites,before)
})

test('catalog preserves pinyin headings, numeric order, accents and other scripts',()=>{
 const directory=load('catalog','createTileDirectory')
 const sites=['指南','Alpha 12','9 Lives','Ωmega','Éclair','Alpha 2','爱好','!Quick'].map((name,i)=>site(String(i),name))
 const index=directory({sites,names:new Map(),autoNote:()=>'',tileName:item=>item.name})
 assert.deepEqual(labels(index.select('')),[
  ['&','!Quick'],['#','9 Lives'],['A','Alpha 2','Alpha 12','爱好'],['E','Éclair'],['Z','指南'],['🌐','Ωmega']
 ])
})

test('pointer, keyboard and rail placement keep the menu reachable and leave space for undo',()=>{
 const fit=load('menus','fitTileMenu')
 const anchor={left:700,right:744,top:414,bottom:454,height:40}
 const options={anchor,width:220,height:244,screen:{width:800,height:480}}
 assert.deepEqual(plain(fit({...options,point:{clientX:775,clientY:440}})),
  {left:555,top:196,x:775,y:440})
 assert.deepEqual(plain(fit({...options,point:{clientX:0,clientY:0}})),
  {left:480,top:170,x:700,y:414})
 assert.equal(fit({...options,batch:true,hover:true}),null)
 assert.deepEqual(plain(fit({...options,batch:true})),{left:576,top:128,x:744,y:434})
 assert.deepEqual(plain(fit({...options,point:{clientX:1,clientY:1}})),{left:4,top:4,x:1,y:1})
 assert.deepEqual(plain(fit({...options,screen:{width:320,height:300},point:{clientX:140,clientY:205}})),
  {left:4,top:4,x:140,y:205})
})

test('flyouts point to the invoking row on both sides and stack without hover traps',()=>{
 const fit=load('menus','fitTileFlyout')
 const parent={left:22,top:60,right:278,bottom:304}
 const options={parent,row:{top:108,height:34},width:156,height:120,screen:{width:720,height:600}}
 assert.deepEqual(plain(fit(options)),{left:275,top:108,x:275,y:125})
 assert.deepEqual(plain(fit({...options,parent:{...parent,left:430,right:686}})),
  {left:277,top:108,x:433,y:125})
 const compact={...options,screen:{width:320,height:600}}
 assert.deepEqual(plain(fit(compact)),{left:22,top:303,x:150,y:125})
 assert.deepEqual(plain(fit({...compact,parent:{...parent,top:310,bottom:554},row:{top:358,height:34}})),
  {left:22,top:191,x:150,y:375})
 const tiny={...options,screen:{width:320,height:314}}
 assert.equal(fit({...tiny,hover:true}),null)
 assert.deepEqual(plain(fit(tiny)),{left:22,top:60,x:150,y:125,cover:true})
})
