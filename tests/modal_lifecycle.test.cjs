const test=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')

function fixture(){
 const dlg=Object.assign(new EventTarget(),{open:false})
 const box={replaceChildren(){this.innerHTML=''}}
 const tasks=[],animations=[]
 const pop=runInNewContext(readFileSync(require.resolve('../kernel/modal.js'),'utf8')+'\npop',{
  dlg,box,hidePanel(){},$:()=>({}),setTimeout:f=>tasks.push(f),
  UIMotion:{show(){dlg.open=true},afterClose(el,clear){if(!el.open)animations.push(clear)}}
 })
 const close=()=>{dlg.open=false;dlg.dispatchEvent(new Event('close'))}
 const flush=()=>tasks.splice(0).forEach(fn=>fn())
 return {dlg,box,close,pop,flush,finish:()=>animations.splice(0).forEach(fn=>fn())}
}

test('the shared popup releases its rows only after close listeners and the exit transition',()=>{
 const {dlg,box,pop,close,flush,finish}=fixture()
 pop('library','rows')
 const owner=pop.owner()
 let onClose
 dlg.addEventListener('close',()=>{onClose=box.innerHTML})
 close()
 assert.equal(onClose,'rows')
 flush()
 assert.equal(box.innerHTML,'rows')
 finish()
 assert.equal(box.innerHTML,'')
 assert.equal(owner(),true)
 pop('copy','other')
 assert.equal(owner(),false)
})

test('a late close event or completed animation never clears a replacement popup',()=>{
 const {dlg,box,pop,close,flush,finish}=fixture()
 pop('one','draft')
 close()
 pop('two','picker')
 flush()
 dlg.dispatchEvent(new Event('close'))
 close()
 flush()
 pop('three','new')
 close()
 finish()
 assert.equal(box.innerHTML,'new')
 flush();finish()
 assert.equal(box.innerHTML,'')
})
