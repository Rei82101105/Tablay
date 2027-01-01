const test=require('node:test')
const assert=require('node:assert/strict')
const {getEventListeners}=require('node:events')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')

const source=['modal','engines'].map(name=>readFileSync(require.resolve('../kernel/'+name+'.js'),'utf8')).join('\n;')
function element(){
 return {children:[],dataset:{},classList:{add(){}},setAttribute(){},focus(){},
  append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items}}
}
function panel(){
 return {isConnected:true,querySelector(){return this.form},
  set innerHTML(html){
   this.firstElementChild=element()
   this.lastElementChild=element()
   this.fields=[element(),element()]
   this.form=html.includes('<form')?{querySelectorAll:()=>this.fields,querySelector:element,lastElementChild:element()}:null
  },
  remove(){this.isConnected=false},
  rename(name){this.fields[0].value=name;this.form.oninput()},
  submit(){this.form.onsubmit(new Event('submit'))}}
}
function fixture(){
 // A native close() clears open synchronously but queues its close event.
 const dlg=Object.assign(new EventTarget(),{open:false,querySelector:element,close(){this.open=false}})
 const close=new EventTarget(),studio={open:false},searchLink=element()
 searchLink.textContent='基础搜索'
 searchLink.hasAttribute=name=>name==='data-draft'&&'draft' in searchLink.dataset
 const box={set innerHTML(html){this.host?.remove();this.host=panel()},replaceChildren(){this.host.remove()}}
 const state={engine:'browser',engineOptions:['one','two'].map(id=>({id,name:id,url:'https://example.invalid/'+id+'?q=%s'}))}
 const counts={saves:0,confirms:0}
 const {Engines,pop}=runInNewContext(source+'\n;({Engines,pop})',{
  dlg,box,studio,state,AbortController,URL,organizing:false,engineButton:element(),builtin:{},BASIC:[],
  $:key=>key==='#close'?close:key==='#quickEngines'?box.host:key.startsWith('#studioNav ')?searchLink:element(),
  document:{createElement:element,createElementNS:element},iconSpec:()=>({}),actionButton(){},
  window:{confirm(){counts.confirms++;return false}},Core:{template:()=>true},
  hidePanel(){},renderEngine(){},save(){counts.saves++;return true},statusText(text){counts.status=text},
  setTimeout:fn=>fn(),UIMotion:{show(){dlg.open=true},afterClose(el,clear){if(!el.open)clear()}}
 })
 const deliver=()=>dlg.dispatchEvent(new Event('close'))
 return {Engines,pop,dlg,box,studio,state,counts,close,deliver,searchLink}
}

test('quick edit can switch targets before the queued close, keep its guards and save the new option',()=>{
 const {Engines,dlg,box,close,state,counts,deliver}=fixture()
 Engines.quick('one')
 dlg.close()
 Engines.quick('two')
 assert.equal(box.host.fields[0].value,'two')
 box.host.rename('renamed')
 deliver()
 assert.equal(Engines.dirty(),true)
 assert.equal(dlg.dispatchEvent(new Event('cancel',{cancelable:true})),false)
 assert.equal(close.dispatchEvent(new Event('click',{cancelable:true})),false)
 assert.equal(counts.confirms,2)
 assert.equal(getEventListeners(close,'click').length,1)
 box.host.submit()
 assert.equal(counts.saves,1)
 assert.equal(state.engineOptions[0].name,'one')
 assert.equal(state.engineOptions[1].name,'renamed')
 deliver()
 assert.equal(getEventListeners(close,'click').length,0)
 assert.equal(getEventListeners(dlg,'cancel').length,0)
})

test('a retired quick editor never guards an unrelated replacement popup',()=>{
 const {Engines,dlg,box,pop,close,counts,deliver}=fixture()
 Engines.quick('one')
 box.host.rename('abandoned')
 dlg.close()
 box.host.submit() // The old controls are still attached during the exit.
 assert.equal(counts.saves,0)
 pop('other','other')
 assert.equal(Engines.dirty(),false)
 assert.equal(close.dispatchEvent(new Event('click',{cancelable:true})),true)
 deliver()
 assert.equal(counts.confirms,0)
 assert.equal(getEventListeners(close,'click').length,0)
})

test('studio takes over before quick close and retains its own draft across settings renders',()=>{
 const {Engines,dlg,studio,counts,state,deliver,searchLink}=fixture()
 Engines.quick('one')
 dlg.close()
 studio.open=true
 const first=panel(),next=panel()
 Engines.settings(first)
 assert.equal(first.form,null)
 first.firstElementChild.children[0].onclick() // Manage
 first.lastElementChild.children[1].children.find(b=>b.title==='编辑two').onclick()
 first.rename('studio')
 assert.equal(searchLink.dataset.draft,'true')
 deliver()
 assert.equal(Engines.dirty(),true)
 first.remove()
 Engines.settings(next)
 assert.equal(next.fields[0].value,'studio')
 next.submit()
 assert.equal(counts.saves,1)
 assert.equal(state.engineOptions[1].name,'studio')
 assert.equal(counts.status,'已保存')
 assert.equal(searchLink.dataset.draft,undefined)
 assert.equal(Engines.dirty(),false)
})
