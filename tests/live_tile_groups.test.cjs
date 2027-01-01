const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')

function load(expression){
 const files=['art','layout','widgets','model','live-groups']
 const source=files.map(name=>readFileSync(require.resolve('../plugins/community/tiles/'+name+'.js'),'utf8'))
 return runInNewContext("'use strict'\n"+source.join('\n;\n')+'\n;'+expression,{URL})
}
const plain=value=>JSON.parse(JSON.stringify(value))
const link=uid=>({uid,name:uid,url:'https://example.org/'+uid})
const tree=[{items:['a','b'].map(link)}]
const restore=live=>load('restoreTileModel')({tree,data:JSON.stringify({timeCard:'off',searchCard:'off',
 groups:[{name:'One',pins:[{uid:'a',size:'m'}],live},{name:'Two',pins:[{uid:'b',size:'m'}]}]})})
test('live groups are opt-in and only safe settings survive local or WebDAV restores',()=>{
 const {model}=restore({source:'wallpaper',effect:'flip',order:'sequence',idle:45,hold:15,loop:true,unknown:'not a setting'})
 assert.deepEqual(plain(model.groups[0].live),{source:'wallpaper',effect:'flip',order:'sequence',idle:45,hold:15,loop:true})
 assert.equal(Object.hasOwn(model.groups[1],'live'),false)
 const next=load('restoreTileModel')({tree,data:JSON.stringify(model)})
 assert.equal(next.changed,false)
 for(const invalid of [null,false,[],'always',{source:'url'},{source:'media'},{source:'media',media:{url:'https://example.org'}}]){
  assert.equal(Object.hasOwn(restore(invalid).model.groups[0],'live'),false)
 }
 const raw={source:'wallpaper',effect:'constructor',order:'odd',loop:'yes',idle:0,hold:1e30,media:{card:'imageCard'}}
 const result=restore(raw)
 assert.deepEqual(plain(result.model.groups[0].live),{source:'wallpaper',effect:'cube',order:'wave',idle:30,hold:10,loop:false})
})
test('a collaborative image is decorative and never changes where sites open',()=>{
 const normalize=load('normalizeLiveGroup')
 const raw={source:'media',media:{card:'imageCard',media:'file-id',href:'https://example.org',play:'hover',mirror:true}}
 const next=normalize(raw,x=>({...x}))
 assert.deepEqual(plain(next.media),{card:'imageCard',media:'file-id',mirror:true})
 assert.equal(raw.media.play,'hover')
 assert.equal(normalize(raw,()=>null),undefined)
 assert.equal(normalize(raw),undefined)
})
test('a wave follows actual coordinates and limits total delay on large groups',()=>{
 const delay=load('tileWaveDelays')
 const cells=[{x:0,y:0},{x:0,y:80},{x:80,y:0},{x:80,y:80}]
 assert.deepEqual(plain(delay(cells,'together')),[0,0,0,0])
 const wave=delay(cells,'wave')
 assert.equal(wave[0],0)
 assert.equal(wave[1],wave[2])
 assert.ok(wave[1]>0&&wave[3]>wave[1])
 const sequence=delay(cells,'sequence')
 assert.ok(sequence[0]<sequence[2]&&sequence[2]<sequence[1]&&sequence[1]<sequence[3])
 const large=Array.from({length:1500},(_,y)=>({x:0,y}))
 assert.ok(Math.max(...delay(large,'sequence'))<=900)
 assert.deepEqual(plain(delay([cells[0]],'wave')),[0])
})
