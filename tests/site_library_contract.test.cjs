'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const Core=require('../src/core.js')

const restore=s=>Core.validate(JSON.parse(JSON.stringify(Core.storageRecord(s))),{})
const style=s=>[s.desktopPosition.searchX,s.desktopStyle.timeSize]
function differentStyles(){
 const s=Core.initial()
 s.initialized=s.bookmarks=true
 s.desktopPosition.searchX=21
 s.desktopStyle.timeSize=66
 Core.rememberLayout(s)
 s.otherDesktop.desktopPosition.searchX=72
 s.otherDesktop.desktopStyle.timeSize=77
 return s
}
function copyBoth(s){
 const book={name:'同一来源',id:'book'}
 const items=[{title:'本地副本',url:'https://example.test/'}]
 return Core.copyBook(s,book,items,['tablet','directory'],{}).state
}

test('file desktops preserve independent positions and typography across reload and return to local',()=>{
 let s=copyBoth(differentStyles())
 assert.equal(s.otherDesktop,undefined)
 assert.deepEqual(style(s),[21,66])
 Core.switchLayout(s,'directory')
 assert.deepEqual(style(s),[72,77])
 s.desktopStyle.timeSize=91
 s.desktopPosition.searchX=80
 s=restore(s)
 Core.switchLayout(s,'tablet')
 assert.deepEqual(style(s),[21,66])
 s.desktopPosition.searchX=30
 s=restore(s)
 Core.setSiteSource(s,'tablet','local')
 assert.deepEqual(style(s),[30,66])
 assert.deepEqual(style(s.otherDesktop),[80,91])
 assert.equal(s.otherDesktopStyle,undefined)
 Core.switchLayout(s,'directory')
 Core.setSiteSource(s,'directory','local')
 assert.deepEqual(style(restore(s)),[80,91])
})

test('old single-layout file records can recover the second desktop from the local snapshot',()=>{
 const old=copyBoth(differentStyles())
 delete old.otherDesktopStyle
 const s=restore(old)
 Core.switchLayout(s,'directory')
 assert.deepEqual(style(s),[72,77])
 Core.switchLayout(s,'tablet')
 assert.deepEqual(style(s),[21,66])
})

test('the spare appearance carries only validated desktop preferences',()=>{
 const s=copyBoth(differentStyles())
 assert.deepEqual(Object.keys(s.otherDesktopStyle).sort(),['desktopPosition','desktopStyle','layout'])
 assert.equal(s.otherDesktopStyle.layout,'directory')
 s.otherDesktopStyle.pages=[{uid:'hidden',items:[]}]
 s.otherDesktopStyle.url='https://wrong.test/'
 const restored=restore(s)
 assert.deepEqual(Object.keys(restored.otherDesktopStyle).sort(),['desktopPosition','desktopStyle','layout'])
 s.otherDesktopStyle.desktopPosition.searchX=105
 assert.throws(()=>restore(s))
})

test('a compact write never publishes a record that exceeds the reader expansion budget',()=>{
 const s=Core.initial(),key='file-'+'a'.repeat(32)
 const url='https://example.test/'+'a'.repeat(7979)
 const items=Array.from({length:1000},(_,i)=>({uid:'s'+i,name:'n'+(i%250),url}))
 s.fileSources={[key]:{id:'book',name:'资料',layout:'directory'}}
 s.siteLibraries={[key]:{layout:'directory',pages:[{uid:'page',items}],page:0}}
 const original=JSON.stringify(Core.initial())
 let latest=original
 const write=()=>{latest=JSON.stringify(Core.storageRecord(s))}
 assert.throws(write,/上限|容量|过大|超出|超过/)
 assert.equal(latest,original)
 assert.equal(items.length,1000)
 assert.equal(s.bookRows,undefined)
 items.pop()
 write()
 assert.equal(Core.validate(JSON.parse(latest),{}).siteLibraries[key].pages[0].items.length,999)
})
