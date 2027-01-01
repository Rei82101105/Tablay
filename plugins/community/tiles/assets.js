// Interoperate with the offline Tile Kit. Archives never touch the filesystem.
// Read the root manifest and, for the original standalone kit, its compact
// trace paths. Never attach, render or navigate to an archive document.
const TileAssets=(()=>{
 const encoder=new TextEncoder()
 const table=Uint32Array.from({length:256},(_,i)=>{
  for(let n=0;n<8;n++)i=i>>>1^(i&1?0xedb88320:0)
  return i
 })
 function crc(bytes){
  let c=-1
  for(const x of bytes)c=c>>>8^table[(c^x)&255]
  return (c^-1)>>>0
 }
 function archive(){
  const local=[],index=[]
  let offset=0,bytes=0,count=0
  function add(name,data){
   const path=encoder.encode(name)
   if(typeof data==='string')data=encoder.encode(data)
   if(offset+data.length>96*1024*1024||count>=1024)throw Error('素材包过大，请分批导出')
   const header=new Uint8Array(30+path.length)
   const view=new DataView(header.buffer)
   view.setUint32(0,0x04034b50,true)
   view.setUint16(4,20,true)
   view.setUint16(6,0x800,true)
   view.setUint16(12,33,true)
   view.setUint32(14,crc(data),true)
   view.setUint32(18,data.length,true)
   view.setUint32(22,data.length,true)
   view.setUint16(26,path.length,true)
   header.set(path,30)
   const entry=new Uint8Array(46+path.length)
   const central=new DataView(entry.buffer)
   central.setUint32(0,0x02014b50,true)
   central.setUint16(4,20,true)
   entry.set(header.subarray(4,30),6)
   central.setUint32(42,offset,true)
   entry.set(path,46)
   local.push(header,data)
   index.push(entry)
   offset+=header.length+data.length
   bytes+=entry.length
   count++
  }
  function blob(){
   const end=new DataView(new ArrayBuffer(22))
   end.setUint32(0,0x06054b50,true)
   end.setUint16(8,count,true)
   end.setUint16(10,count,true)
   end.setUint32(12,bytes,true)
   end.setUint32(16,offset,true)
   return new Blob([...local,...index,end],{type:'application/zip'})
  }
  return {add,blob}
 }
 const manifestLimit=4*1024*1024
 function legacyShape(source){
  // Match only the geometry emitted by Tile Kit 1.0's raster-to-path writer.
  // Unrelated SVG and any unsupported markup must not turn into partial art.
  const begin=/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="1024" height="1024" viewBox="0 0 (384|560) \1"><g fill-rule="evenodd" transform="translate\(0 0\) scale\(1\)">/.exec(source)
  const end='</g></svg>'
  if(!begin||!source.endsWith(end))return
  const paths=/<path fill="(#fff|rgb\((\d{1,3}),(\d{1,3}),(\d{1,3})\))" (?:stroke="\1" stroke-width="0\.45" stroke-linejoin="round" )?d="(M[MLQZ0-9., \-]+Z) *"\/>/y
  const colors=new Map()
  paths.lastIndex=begin[0].length
  while(paths.lastIndex<source.length-end.length){
   const match=paths.exec(source)
   if(!match)return
   let fill='#FFFFFF'
   if(match[1]!=='#fff'){
    const rgb=match.slice(2,5).map(Number)
    if(rgb.some(c=>c>255))return
    fill='#'+rgb.map(c=>c.toString(16).padStart(2,'0')).join('').toUpperCase()
   }
   if(!colors.has(fill))colors.set(fill,[])
   colors.get(fill).push(match[5])
  }
  return {box:Number(begin[1]),layers:Array.from(colors,([fill,paths])=>[fill,paths.join(' ')])}
 }
 function parseManifest(text){
  try{return JSON.parse(text)}
  catch{throw Error('素材清单格式有误，请重新导出 ZIP 或 tiles.json')}
 }
 async function manifest(file,keepReading=()=>true){
  if(!keepReading())return
  const bad=()=>{throw Error('请选用磁贴工坊导出的 ZIP 或 tiles.json')}
  if(file.size>100*1024*1024)throw Error('素材包超过 100 MB，请分批导入')
  if(/\.json$/i.test(file.name)){
   if(file.size>manifestLimit)throw Error('素材清单超过 4 MB，请分批导入')
   const text=await file.text()
   if(keepReading())return parseManifest(text)
   return
  }
  if(file.size<22)bad()
  const tail=new DataView(await file.slice(-65557).arrayBuffer())
  if(!keepReading())return
  let pos=tail.byteLength-22
  while(pos>=0&&(tail.getUint32(pos,true)!==0x06054b50||pos+22+tail.getUint16(pos+20,true)!==tail.byteLength))pos--
  if(pos<0)bad()
  const size=tail.getUint32(pos+12,true),from=tail.getUint32(pos+16,true)
  if(!size||size>1024*1024||from+size>file.size-(tail.byteLength-pos))bad()
  const directory=new DataView(await file.slice(from,from+size).arrayBuffer())
  if(!keepReading())return
  const decode=new TextDecoder('utf-8',{fatal:true}),names=new TextDecoder()
  const files=new Map()
  for(let i=0;i<size;){
   if(i+46>size||directory.getUint32(i,true)!==0x02014b50)bad()
   const n=directory.getUint16(i+28,true)
   const next=i+46+n+directory.getUint16(i+30,true)+directory.getUint16(i+32,true)
   if(next>size)bad()
   // Zip tools can decompose accents. Keep the original bytes for checking
   // the local header, but associate names by their canonical spelling.
   const name=names.decode(new Uint8Array(directory.buffer,i+46,n)).normalize('NFC')
   if(name==='tiles.json'||/^marks\/\d{3,4}-[\p{L}\p{M}\p{N}._-]{1,96}\.svg$/iu.test(name)){
    if(!files.has(name))files.set(name,i)
    else if(name==='tiles.json')bad()
    else files.set(name,null) // Ambiguous mark. Other icons are still usable.
   }
   i=next
  }
  async function read(name,limit){
   const i=files.get(name)
   if(i==null||directory.getUint16(i+8,true)&1)bad()
   const start=directory.getUint32(i+42,true),method=directory.getUint16(i+10,true)
   const packed=directory.getUint32(i+20,true),length=directory.getUint32(i+24,true)
   const n=directory.getUint16(i+28,true)
   if(!length||length>limit||!packed||packed>limit||start+30+n>from||![0,8].includes(method))bad()
   const header=new DataView(await file.slice(start,start+30+n).arrayBuffer())
   if(!keepReading())return
   if(header.getUint32(0,true)!==0x04034b50||header.getUint16(8,true)!==method)bad()
   if(header.getUint16(6,true)&1||header.getUint16(26,true)!==n)bad()
   for(let j=0;j<n;j++)if(header.getUint8(30+j)!==directory.getUint8(i+46+j))bad()
   const offset=start+30+n+header.getUint16(28,true)
   if(offset+packed>from)bad()
   let stream=file.slice(offset,offset+packed).stream()
   if(method===8)stream=stream.pipeThrough(new DecompressionStream('deflate-raw'))
   const reader=stream.getReader(),data=new Uint8Array(length)
   let used=0
   for(;;){
    const {done,value}=await reader.read()
    if(!keepReading()){await reader.cancel();return}
    if(done)break
    if(used+value.length>length){await reader.cancel();bad()}
    data.set(value,used)
    used+=value.length
   }
   if(used!==length||crc(data)!==directory.getUint32(i+16,true))bad()
   return decode.decode(data)
  }
  let text
  try{text=await read('tiles.json',manifestLimit)}
  catch{
   if(!keepReading())return
   throw Error('无法读取素材清单，请确认 ZIP 完整且包含 tiles.json')
  }
  if(!keepReading())return
  const result=parseManifest(text)
  if(result?.format==='tablay-tile-assets-v1'&&Array.isArray(result.items)){
   let remaining=manifestLimit
   for(const item of result.items.slice(0,200)){
    if(item?.geometry||item?.brand||!TileArt.host(item?.host)||typeof item.mark!=='string')continue
    const name=item.mark.normalize('NFC'),index=files.get(name)
    if(index==null||name==='tiles.json')continue
    const length=directory.getUint32(index+24,true)
    if(!length||length>remaining||length>160000)continue
    remaining-=length
    try{
     const source=await read(name,160000)
     if(!keepReading())return
     item.geometry=legacyShape(source)
    }
    catch{} // A broken legacy mark does not invalidate other usable items.
    if(!keepReading())return
   }
  }
  return result
 }
 function entries(data){
  if(data?.format!=='tablay-tile-assets-v1'||!Array.isArray(data.items))throw Error('未找到磁贴素材清单')
  const list=[],seen=new Set()
  for(const item of data.items.slice(0,1000)){
   const host=TileArt.host(item?.host)
   if(!host||seen.has(host))continue
   const brand=typeof item.brand==='string'?TileArt.brand(item.brand,db):null
   const placeholder=!item.mark&&!item.brand&&item.method==='首字占位'
   const {letter,box,layers}=item.geometry||(placeholder?{letter:host[0].toUpperCase()}:{})
   const skin=TileArt.clean({...brand||{letter,box,layers},bg:item.background,size:item.size})
   if(skin){list.push({host,skin});seen.add(host)}
  }
  if(!list.length){
   if(data.items.some(item=>item?.mark&&!item.geometry&&!item.brand))throw Error('缺少可用轮廓，请导入原始的完整 ZIP 素材包')
   throw Error('没有可用的品牌或轮廓数据')
  }
  Object.defineProperty(list,'skipped',{value:data.items.length-list.length})
  return list
 }
 async function png(skin,transparent=false){
  const image=new Image()
  image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(TileArt.svg(skin,false,transparent))
  await image.decode()
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=512
  // Export one bounded, 512 px image at a time. Some Chromium file pages
  // postpone toBlob callbacks for seconds after a preceding download.
  try{
   canvas.getContext('2d',{willReadFrequently:true}).drawImage(image,0,0,512,512)
   const url=canvas.toDataURL('image/png')
   if(!url.startsWith('data:image/png;base64,'))throw Error('未能生成 PNG')
   const raw=atob(url.slice(url.indexOf(',')+1)),bytes=new Uint8Array(raw.length)
   for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i)
   return bytes
  }finally{canvas.width=0}
 }
 async function pack(selection,transparent,progress){
  if(!selection.length||selection.length>200)throw Error('每次可导出 1 至 200 枚磁贴')
  // Check the import budget before the expensive rasterization pass.
  const items=selection.map(({host,skin},i)=>{
   const base=String(i+1).padStart(3,'0')+'-'+host.replace(/[^a-z0-9_.-]/gi,'-').slice(0,96)
   const item={file:base+'.png',host,background:skin.bg,brand:skin.brand||null,size:skin.size,mark:'marks/'+base+'.svg'}
   if(!skin.brand||!Object.hasOwn(db.icons,skin.brand))item.geometry=skin.letter?{letter:skin.letter}:{box:skin.box,layers:skin.layers}
   return item
  })
  const data=encoder.encode(JSON.stringify({format:'tablay-tile-assets-v1',transparent,items},null,2))
  if(data.length>manifestLimit)throw Error('轮廓数据过大，请分批导出')
  const zip=archive()
  let yielded=performance.now()
  for(const [i,{skin}] of selection.entries()){
   if(!progress(i+1,selection.length))return
   const {file,mark}=items[i]
   zip.add(file,await png(skin,transparent))
   zip.add(file.replace(/\.png$/,'.svg'),TileArt.svg(skin,false,transparent))
   zip.add(mark,TileArt.svg(skin,true))
   if(performance.now()-yielded>=12){
    await new Promise(next=>setTimeout(next,0))
    yielded=performance.now()
   }
  }
  zip.add('tiles.json',data)
  return zip.blob()
 }
 function download(file,name){
  const link=document.createElement('a')
  link.href=URL.createObjectURL(file)
  link.download=name
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
 }
 return {manifest,entries,pack,png,download}
})()
