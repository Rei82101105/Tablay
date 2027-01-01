const assert=require('node:assert/strict')
const engine=require('../src/webdav-engine.js')
const url='https://store.example/dav/root/'
// In-memory WebDAV endpoint: the client's fetch, headers, bytes, hashes,
// conflict handling, progress and fresh connections are all real.
function server(){
 const files=new Map(),calls=[]
 const quirks={}
 let history=false,exists=false,version=0
 function store(name,bytes){
  const etag='"v'+(++version)+'"'
  files.set(name,{etag,bytes})
  return etag
 }
 function validator(name){
  const file=files.get(name)
  if(!file||quirks.noTag||quirks.noPartTag&&name.endsWith('.bin'))return
  return (quirks.weak?'W/':'')+file.etag
 }
 async function fetch(href,{method,headers,body}){
  assert.ok(href.startsWith(url+'Tablay/'))
  const name=href.slice((url+'Tablay/').length)
  const tag=headers.get('If-Match'),create=headers.get('If-None-Match')
  const call={method,name,tag,create}
  calls.push(call)
  const fail=await quirks.interrupt?.(call)
  const status=code=>new Response(null,{status:code})
  if(fail)return status(fail)
  if(method==='MKCOL'&&!name){
   if(exists)return status(405)
   exists=true
   return status(201)
  }
  if(!exists)return status(404)
  if(method==='MKCOL'&&name==='history/'){
   if(history)return status(405)
   history=true
   return status(201)
  }
  if(method==='PROPFIND'){
   assert.ok(name==='history/'||name==='')
   assert.equal(headers.get('Depth'),'1')
   if(name&&!history)return status(404)
   const names=[name,...[...files.keys()].filter(item=>name?item.startsWith(name):!item.includes('/'))]
   if(!name&&history)names.push('history/')
   const href=item=>'/dav/root/Tablay/'+item
   const metadata=item=>!name&&files.has(item)?
    '<D:getcontentlength>'+files.get(item).bytes.length+'</D:getcontentlength>'+
    (validator(item)?'<D:getetag>'+validator(item)+'</D:getetag>':''):''
   const response=names.map(item=>'<D:response><D:href>'+href(item)+'</D:href>'+
    '<D:propstat><D:prop><D:resourcetype/>'+metadata(item)+'</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>').join('')
   const xml='<?xml version="1.0"?><D:multistatus xmlns:D="DAV:">'+response+'</D:multistatus>'
   return new Response((name?quirks.xml:quirks.partsXml)?.(xml)??xml,{status:207,headers:name?quirks.headers:quirks.partsHeaders})
  }
  const file=files.get(name)
  if(method==='PUT'){
   if(quirks.forbid)return status(403)
   if((create==='*'&&file&&!quirks.ignoreCreate)||(tag&&file?.etag!==tag&&!quirks.ignoreMatch))return status(412)
   store(name,Buffer.from(await body.arrayBuffer()))
   return new Response(null,{status:file?204:201,headers:validator(name)?{ETag:validator(name)}:{}})
  }
  if(method==='HEAD'&&quirks.noHead)return status(405)
  if(method!=='GET'&&method!=='HEAD')return status(405)
  if(!file)return status(404)
  const metadata={'Content-Length':String(file.bytes.length)}
  if(validator(name))metadata.ETag=validator(name)
  return new Response(method==='GET'?file.bytes:null,{headers:metadata})
 }
 return {files,calls,store,quirks,client:options=>engine.connect({url,fetch,...options})}
}
module.exports=server
