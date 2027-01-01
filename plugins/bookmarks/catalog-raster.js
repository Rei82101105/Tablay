// Many different sites in a virtualized list can use the same packaged
// logo. Share decoded pixels, never a link, its DOM or a user-provided URL.
// Keep the image path for vectors, animation and unsupported formats.
function createCatalogRasters(limit=160,pixelBudget=512*1024){
 /** @typedef {{decode:Promise<ImageBitmap>,readers:number}} RasterJob */
 /** @type {Map<string, {bitmap:ImageBitmap,job:RasterJob}>} */
 const bitmaps=new Map()
 /** @type {Map<string, RasterJob>} */
 const loading=new Map()
 let pixels=0
 function clear(){
  loading.clear()
  for(const {bitmap,job} of bitmaps.values())if(!job.readers)bitmap.close()
  bitmaps.clear()
  pixels=0
 }
 /** @param {string} src @param {ImageBitmap} bitmap @param {RasterJob} job */
 function retain(src,bitmap,job){
  const area=bitmap.width*bitmap.height
  if(area>pixelBudget)return
  for(const [key,old] of bitmaps){
   if(bitmaps.size<limit&&pixels+area<=pixelBudget)break
   pixels-=old.bitmap.width*old.bitmap.height
   bitmaps.delete(key)
   if(!old.job.readers)old.bitmap.close()
  }
  pixels+=area
  bitmaps.set(src,{bitmap,job})
 }
 /** @param {string} src @param {string} header */
 function read(src,header){
  const hit=bitmaps.get(src)
  if(hit){
   bitmaps.delete(src)
   bitmaps.set(src,hit)
   return hit.job
  }
  const pending=loading.get(src)
  if(pending)return pending
  const data=src.slice(header.length)
  const bytes='fromBase64' in Uint8Array&&typeof Uint8Array.fromBase64==='function'
   ?Uint8Array.fromBase64(data):Uint8Array.from(atob(data),char=>char.charCodeAt(0))
  const blob=new Blob([bytes],{type:header.slice(5,header.indexOf(';'))})
  const job={decode:createImageBitmap(blob),readers:0}
  loading.set(src,job)
  job.decode.then(bitmap=>{
   if(loading.get(src)!==job)return
   loading.delete(src)
   retain(src,bitmap,job)
  },()=>{if(loading.get(src)===job)loading.delete(src)})
  return job
 }
 /** @param {HTMLCanvasElement} el @param {string} src @param {string} header */
 async function paint(el,src,header){
  const job=read(src,header)
  job.readers++
  let source,image
  try{
   source=await job.decode
   if(!el.isConnected)return
   // Each alias consumes its own handle. Keep the source until the last
   // pending copy finishes, even across standby or a budget eviction.
   image=await createImageBitmap(source)
  }finally{
   job.readers--
   if(!job.readers&&source&&bitmaps.get(src)?.job!==job)source.close()
  }
  if(!el.isConnected){image.close();return}
  el.width=image.width
  el.height=image.height
  try{
   const context=el.getContext('bitmaprenderer')
   if(!context)throw Error('No bitmap renderer')
   context.transferFromImageBitmap(image)
  }catch(error){
   image.close()
   throw error
  }
 }
 /** @param {HTMLCanvasElement} el @param {string} src @param {()=>void} fallback */
 function draw(el,src,fallback){
  if(typeof createImageBitmap!=='function'||typeof ImageBitmapRenderingContext==='undefined')return false
  const header=src.match(/^data:image\/(?:png|jpeg|x-icon);base64,/)
  if(!header)return false
  paint(el,src,header[0]).catch(fallback)
  return true
 }
 return {draw,clear}
}
