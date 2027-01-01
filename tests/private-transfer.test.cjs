const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')

test('transferred folders belong entirely to the receiving desktop',()=>{
 // A same-origin iframe has its own Array.prototype. Exercise the actual
 // receive path without exposing a transfer hook on the public interface.
 const source=fs.readFileSync(require.resolve('../plugins/full/private-space.js'),'utf8')
 const sender=vm.createContext({})
 const folder=vm.runInContext(`({name:'外层',items:[
  {name:'内层',items:[{name:'网站',url:'https://example.invalid/',bookmarkId:'source'}]},
  {name:'空',items:[]}
 ]})`,sender)
 let id=0
 const page={items:[]}
 const receiver=vm.createContext({
  icons:{},readDesktop:()=>1,saved:1,current:()=>page,state:{},TARGET_INDEX:{},
  Core:{uid:()=>++id,validate(){}},insert:(dest,item)=>dest.items.push(item),draw:()=>true
 })
 const receive=vm.runInContext(source.replace('return {setup,request,command,submit}','return {receive}')+
  '\nPrivacySpace.receive',receiver)
 assert.equal(receive(folder),true)
 const [copy]=page.items
 const arrays=vm.runInContext('Array.prototype',receiver)
 assert.equal(Object.getPrototypeOf(copy.items),arrays)
 for(const child of copy.items)assert.equal(Object.getPrototypeOf(child.items),arrays)
 const [link]=copy.items[0].items
 assert.equal(Object.getPrototypeOf(link),vm.runInContext('Object.prototype',receiver))
 assert.equal(link.url,'https://example.invalid/')
 assert.equal(link.bookmarkId,undefined)
 assert.equal(folder.items[0].items[0].bookmarkId,'source')
})
