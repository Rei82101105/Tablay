// Local image inputs live only for this opaque-origin frame. The renderer
// requests a short token, never a filename, an author URL or a file handle.
const SceneImages=(()=>{
 const files=new Map(),bound=new Set(),overrides=new Map()
 let fields
 function clear(){
  files.clear();bound.clear();overrides.clear();fields=null
 }
 function init(schema,properties,images){
  clear()
  fields=schema||{}
  for(const [id,field] of Object.entries(fields)){
   if(field?.type!=='scenetexture')continue
   field.value=''
   delete properties[id]
   const blob=images[id]
   if(!(blob instanceof Blob)||files.size>=8||blob.size>64*1024*1024)continue
   const token='tablay-image/'+files.size+'.png'
   files.set(token,blob)
   properties[id]=field.value=token
  }
 }
 function register(slot){
  const key=typeof slot==='string'?slot:slot?.name
  if(typeof key!=='string'||!key||key.startsWith('$')||fields?.[key]?.type!=='scenetexture')return
  bound.add(key)
  return key
 }
 // Instance bindings take precedence over material defaults on each slot.
 function slots(layer,base){
  const local=layer.srcObject?.instance?.usertextures
  const names=Array.isArray(base)?base.slice():[]
  if(Array.isArray(local))for(let i=0;i<local.length;i++)if(local[i])names[i]=local[i]
  for(let i=0;i<names.length;i++){
   const id=register(names[i])
   if(!i&&id&&files.has(fields[id].value))overrides.set(layer,id)
  }
  return names
 }
 function apply(textures,extra){
  for(const id of extra)register(id)
  // The built-in texture and user texture may finish in either order.
  // Commit the chosen input once both have finished uploading.
  for(const [layer,id] of overrides){
   if(textures.has(id)){layer.textureName=id;layer.solid=false}
  }
  overrides.clear()
 }
 return {get:token=>files.get(token),init,slots,apply,clear,keys:()=>[...bound]}
})()
