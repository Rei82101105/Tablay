// Locate an uncompressed MP4 in a WE package. Only read the table and box
// headers. Blob.slice keeps even multi-gigabyte clips backed by the file.
const ProjectClip=(()=>{
 const bytes=async(file,pos,n)=>file.readRange?file.readRange(pos,Math.min(n,file.size-pos)):
  new Uint8Array(await file.slice(pos,pos+n).arrayBuffer())
 async function mp4(file,pos,limit,valid){
  const start=pos
  let video=false,metadata=false
  for(let i=0;i<4096&&pos+8<=limit&&valid();i++){
   const header=await bytes(file,pos,Math.min(16,limit-pos))
   const view=new DataView(header.buffer)
   const type=String.fromCharCode(...header.subarray(4,8))
   if(!/^[a-z0-9 ]{4}$/i.test(type)||(!i&&type!=='ftyp'))break
   let size=view.getUint32(0)
   if(size===1){
    if(header.length<16||view.getUint32(8)!==0)break
    size=view.getUint32(12)
    if(size<16)break
   }else if(!size&&type==='mdat')size=limit-pos
   if(size<8||size>limit-pos)break
   if(type==='mdat')video=true
   if(type==='moov')metadata=true
   pos+=size
  }
  if(!video||!metadata||!valid())return null
  if(!file.readRange)return file.slice(start,pos,'video/mp4')
  return {name:'clip.mp4',size:pos-start,readRange(offset,length){
   if(offset<0||offset+length>pos-start)throw Error('所选片段已更改。')
   return file.readRange(start+offset,length)
  }}
 }
 async function find(file,valid=()=>true){
  if(!valid()||file.size<16)return null
  const decoder=new TextDecoder()
  let index=await bytes(file,0,65536),view=new DataView(index.buffer)
  if(view.getUint32(0,true)!==8||!/^PKGV\d{4}$/.test(decoder.decode(index.subarray(4,12))))return null
  const count=view.getUint32(12,true),media=[]
  if(count>100000)return null
  let pos=16
  for(let i=0;i<count;i++){
   if(!valid()||pos>8388608)return null
   if(pos+1036>index.length&&index.length<file.size){
    index=await bytes(file,0,Math.min(file.size,index.length*2))
    view=new DataView(index.buffer)
   }
   if(pos+4>index.length)return null
   const len=view.getUint32(pos,true)
   pos+=4
   if(!len||len>1024||pos+len+8>index.length)return null
   const name=decoder.decode(index.subarray(pos,pos+len))
   pos+=len
   const offset=view.getUint32(pos,true),size=view.getUint32(pos+4,true)
   pos+=8
   if(size>=24&&/\.(tex|mp4|m4v)$/i.test(name))media.push({offset,size})
  }
  let best=null
  for(const {offset,size} of media.sort((a,b)=>b.size-a.size).slice(0,2048)){
   if(!valid()||size<=best?.size)break
   const begin=pos+offset,end=begin+size
   if(end>file.size)continue
   const prefix=await bytes(file,begin,Math.min(size,256))
   for(let j=4;j<=prefix.length-4;j++){
    if(prefix[j]!==102||prefix[j+1]!==116||prefix[j+2]!==121||prefix[j+3]!==112)continue
    const clip=await mp4(file,begin+j-4,end,valid)
    if(clip&&(!best||clip.size>best.size))best=clip
   }
  }
  return valid()?best:null
 }
 return {find}
})()
