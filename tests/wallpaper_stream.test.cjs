'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const {join}=require('node:path')

test('seeks, suffix reads and loops read only the requested ranges until the file is released',async()=>{
 const file=readFileSync(join(__dirname,'../plugins/wallengine/video.js'),'utf8')
 const controller={},worker=new EventTarget()
 worker.controller=controller
 const reads=[]
 const el={pause(){},removeAttribute(){},load(){},remove(){}}
 const ctx={document:{createElement(){return el}},navigator:{serviceWorker:worker},
  Platform:{api:{runtime:{getURL:path=>path}}},crypto,ReadableStream,setTimeout,clearTimeout}
 const video=runInNewContext(file+'\nProjectVideo',ctx)
 const bytes=Buffer.from('abcdefghijklmnopqrstuvwxyz')
 const media=await video.disk({name:'movie.webm',size:bytes.length,async readRange(offset,length){
  reads.push([offset,length])
  return bytes.subarray(offset,offset+length)
 }},()=>true)
 const playable=media.ready()
 assert.equal(reads.length,0)
 el.videoWidth=1280;el.videoHeight=720;el.onloadeddata()
 await playable
 function ask(range,src=controller){
  let response
  const port={postMessage(r){response=r},close(){}}
  worker.dispatchEvent(Object.assign(new Event('message'),{source:src,ports:[port],data:{type:'tablay-video',url:el.src,range}}))
  return response
 }
 assert.equal(ask('bytes=0-1',{}),undefined)
 assert.equal(ask('bytes=27-29').status,416)
 assert.equal(reads.length,0)
 for(const [range,expected] of [['bytes=1-4','bcde'],['bytes=-3','xyz'],['bytes=0-','abcdefghijklmnopqrstuvwxyz']]){
  const result=ask(range)
  assert.equal(result.status,206)
  assert.equal(await new Response(result.stream).text(),expected)
 }
 assert.deepEqual(reads,[[1,4],[23,3],[0,26]])
 media.stop();media.stop()
 assert.equal(ask('bytes=0-1'),undefined)
})
