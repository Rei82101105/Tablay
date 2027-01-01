const test=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')

function library(copies){
 const reads=[],disposed=[]
 const api=runInNewContext(readFileSync(require.resolve('../plugins/bookmarks/catalog-raster.js'),'utf8')+
  '\ncreateCatalogRasters(2,128)',{
  Blob,Uint8Array,atob,ImageBitmapRenderingContext:class{},
  createImageBitmap(source){
   if(source instanceof Blob)return new Promise(resolve=>reads.push((name,w=8)=>resolve({
    name,width:w,height:8,close:()=>disposed.push(name)
   })))
   const copy={...source,close:()=>disposed.push('copy')}
   if(copies)return new Promise(resolve=>copies.push(()=>resolve(copy)))
   return Promise.resolve(copy)
  }
 })
 const draw=(key,connected=true)=>{
  const target={isConnected:connected,getContext:()=>({transferFromImageBitmap:img=>target.mark=img.name})}
  assert.equal(api.draw(target,'data:image/png;base64,'+btoa(key),()=>assert.fail('unexpected fallback')),true)
  return target
 }
 return {api,reads,disposed,draw}
}
const flush=()=>new Promise(resolve=>setImmediate(resolve))

test('one decode per bundled logo, even with concurrent aliases and disappearing rows',async()=>{
 const {reads,disposed,draw,api}=library()
 const a=draw('a'),b=draw('a'),gone=draw('a',false)
 assert.equal(reads.length,1)
 reads[0]('logo')
 await flush()
 const c=draw('a')
 await flush()
 assert.deepEqual([a.mark,b.mark,c.mark,gone.mark],['logo','logo','logo',undefined])
 assert.equal(reads.length,1)
 api.clear()
 assert.deepEqual(disposed,['logo'])
})

test('catalog memory has both an entry and a pixel bound, preserving recent hits',async()=>{
 const {reads,disposed,draw,api}=library()
 draw('a');draw('b')
 reads[0]('a');reads[1]('b')
 await flush()
 draw('a');draw('c')
 reads[2]('c')
 await flush()
 assert.deepEqual(disposed,['b'])
 draw('large')
 reads[3]('large',16)
 await flush()
 assert.deepEqual(disposed,['b','a','c'])
 api.clear()
 assert.equal(disposed.at(-1),'large')
})

test('standby invalidates a late decode without replacing visible marks or caching user data',async()=>{
 const {reads,draw,api,disposed}=library()
 const first=draw('same')
 api.clear()
 const next=draw('same')
 assert.equal(reads.length,2)
 reads[1]('fresh');reads[0]('old')
 await flush()
 const latest=draw('same')
 await flush()
 assert.deepEqual([first.mark,next.mark,latest.mark],['old','fresh','fresh'])
 assert.equal(reads.length,2)
 assert.deepEqual(disposed,['old'])
 api.clear()
 assert.deepEqual(disposed,['old','fresh'])
 for(const src of ['https://example.org/logo','data:image/svg+xml;base64,QQ==','data:image/gif;base64,QQ==']){
  assert.equal(api.draw({},src,()=>{}),false)
 }
})

test('standby leaves a shared source alive only while aliases are being copied',async()=>{
 const copies=[]
 const {reads,draw,api,disposed}=library(copies)
 const a=draw('a'),b=draw('a')
 reads[0]('shared')
 await flush()
 assert.equal(copies.length,2)
 api.clear()
 copies[0]()
 await flush()
 assert.equal(a.mark,'shared')
 assert.deepEqual(disposed,[])
 b.isConnected=false
 copies[1]()
 await flush()
 assert.deepEqual(disposed,['shared','copy'])
 assert.equal(b.mark,undefined)
})

test('an oversize decode closes once after the last alias, even with no remaining visible rows',async()=>{
 const {reads,draw,api,disposed}=library()
 const a=draw('big'),b=draw('big'),gone=draw('big',false)
 reads[0]('big',32)
 await flush()
 assert.deepEqual([a.mark,b.mark,gone.mark],['big','big',undefined])
 assert.deepEqual(disposed,['big'])
 draw('big',false)
 api.clear()
 reads[1]('gone',32)
 await flush()
 assert.deepEqual(disposed,['big','gone'])
})
