const {test}=require('node:test')
const assert=require('node:assert/strict')
const createTransfer=require('../src/config-transfer.js')
const host=require('../src/core.js')
const Lite=require('../kernel/core.js')

function setup(adapters){
 const state=host.initial()
 const Core={...host,adapters}
 const transfer=createTransfer({Core,workspace:true,current:()=>state,modules:[],builtin:{},targetIndex:{},ensureCatalog:async()=>{}})
 return {state,transfer}
}
test('restore preview counts editable copies and nested sites without double-counting alternate layouts',async()=>{
 const {state,transfer}=setup([])
 const key='file-'+'d'.repeat(32)
 const site=uid=>({uid,name:'示例',url:'https://example.test/'+uid})
 state.pages[0].items=[{uid:'folder',name:'资料',items:[site('a'),site('b')]}]
 state.fileSources={[key]:{id:'book',name:'资料',layout:'directory'}}
 state.siteLibraries={[key]:{layout:'directory',pages:[{uid:'page',items:[site('c')]}],page:0}}
 const plan=await transfer.preview(state,123,()=>{})
 assert.match(plan.summary,/3 条网站记录/)
 assert.match(plan.note,/1 份.*副本/)
 assert.match(plan.note,/原始书签库/)
})
test('a provider can declare access at preview, stage after confirmation, finalize after publication',async()=>{
 const calls=[]
 const {state,transfer}=setup([{
  id:'example',
  exportConfig(data){calls.push('export');data.extra='portable'},
  describePaper:item=>item.present?{kind:'test'}:undefined,
  importConfig(next){calls.push('model');next.marker='loaded'},
  previewConfig({next,notes,ask}){
   calls.push('preview')
   assert.equal(next.marker,'loaded')
   notes.push('预览完成')
   ask('custom','test',{})
   return {restore(){calls.push('restore')},after(){calls.push('after')}}
  }
 },{
  exportAssets(data){assert.equal(data.extra,'portable');calls.push('assets')},
  restoreSettings(){calls.push('stage')}
 }])
 const exported=await transfer.exportConfig(state,[])
 assert.deepEqual(calls,['export','assets'])
 assert.equal(state.extra,undefined)
 assert.deepEqual(await transfer.describe({present:true}),{kind:'test'})
 const grants=[]
 const plan=await transfer.preview(exported,100,id=>grants.push(id),{kind:'preset'})
 assert.deepEqual(calls,['export','assets','model','preview'])
 assert.deepEqual(grants,['custom'])
 assert.match(plan.note,/预览完成/)
 assert.equal(state.marker,undefined)
 const tx={next:structuredClone(plan.next),current:()=>true}
 await plan.restore(tx)
 assert.deepEqual(calls.slice(-2),['stage','restore'])
 await plan.after(tx)
 assert.equal(calls.at(-1),'after')
})

test('Lite import cannot trigger host-only requests or replace a website library',async()=>{
 const forbidden=()=>assert.fail('unexpected host capability')
 const {state,transfer}=setup([{previewConfig:forbidden,restoreSettings:forbidden}])
 state.pages[0].items.push({name:'网站',uid:'one',slot:3,url:'https://example.org/'})
 const input={...Lite.initial(),motion:false,siteSources:{tiles:'auto'},omniBackup:{},linkedBar:true}
 const plan=await transfer.preview(input,104,forbidden)
 assert.equal(plan.next.motion,false)
 assert.deepEqual(plan.next.pages,state.pages)
 assert.equal(plan.next.linkedBar,false)
 await plan.restore({next:plan.next,current:()=>true})
})

test('a revoked import cannot start another stage and an absent provider never enables network features',async()=>{
 const calls=[]
 const {state,transfer}=setup([{restoreSettings(){calls.push('a')}},{restoreSettings(){calls.push('b')}}])
 const plan=await transfer.preview({...state,onlineIcons:true,omniBackup:{}},120,()=>assert.fail('unexpected request'))
 assert.equal(plan.next.onlineIcons,false)
 assert.match(plan.note,/未安装 OmniSearch/)
 await plan.restore({next:plan.next,current:()=>!calls.length})
 assert.deepEqual(calls,['a'])
})
