const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const source=readFileSync(require.resolve('../plugins/community/tiles/pictures.js'),'utf8')

test('large galleries only restore nearby images and ignore stale reads and observer entries',async()=>{
 const reads=[],revoked=[],observed=new Set()
 let notify
 class IntersectionObserver{
  constructor(fn){notify=fn}
  observe(img){observed.add(img)}
  unobserve(img){observed.delete(img)}
  disconnect(){observed.clear()}
 }
 const board={contains:img=>img.isConnected}
 const surface=runInNewContext(source+'\n;({pictureSurface,TilePictures})',{
  IntersectionObserver,
  URL:{createObjectURL:x=>'blob:'+x,revokeObjectURL:url=>revoked.push(url)},
  make(tag,cls,parent){
   const el={style:{},dataset:{},isConnected:true,parentElement:parent,
    classList:{add(){}},setAttribute(){},removeAttribute(key){delete this[key]}}
   if(tag==='img')parent.image=el
   return el
  }
 })
 surface.TilePictures.read=id=>new Promise((resolve,reject)=>reads.push({id,resolve,reject}))
 const gallery=surface.pictureSurface({board,signal:new AbortController().signal,
  root:{addEventListener(){}},bindPin:(b,g,p)=>{b.entry=p}})
 const pics=Array.from({length:32},(_,i)=>gallery.tile(board,{},{
  card:'imageCard',media:String(i),fit:'cover'
 }).image)
 assert.equal(observed.size,32)
 const see=(...visible)=>notify(pics.map((target,i)=>({target,isIntersecting:visible.includes(i)})))
 see(0,31)
 reads.forEach(job=>job.resolve(job.id))
 await Promise.resolve()
 assert.deepEqual(pics.filter(i=>i.src).map(i=>i.src),['blob:0','blob:31'])
 gallery.release(true)
 assert.deepEqual(revoked,['blob:0','blob:31'])
 const first=reads.length
 see(23)
 assert.equal(reads.length,first)
 gallery.resume()
 assert.deepEqual(reads.slice(first).map(job=>job.id),['23'])
 see(24)
 reads[first].reject(Error('late'))
 reads[first+1].resolve('24')
 await Promise.resolve()
 assert.equal(pics[23].src,undefined)
 assert.equal(pics[24].src,'blob:24')
 see(25)
 reads[first+2].reject(Error('missing'))
 await Promise.resolve()
 assert.ok(!observed.has(pics[25]))
 gallery.release(true)
 gallery.resume()
 gallery.dispose()
 see(0,25)
 assert.equal(reads.length,first+3)
 assert.deepEqual(revoked,['blob:0','blob:31','blob:24'])
 assert.equal(observed.size,0)
})
