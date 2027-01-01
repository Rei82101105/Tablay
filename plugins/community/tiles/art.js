// A tile skin is independent of the bookmark, its uid and the shared favicon.
// Built-in marks need just a key. Only custom paths travel in the layout.
const TileArt=(()=>{
 const color=/^#[0-9a-f]{6}$/i
 const slug=/^[a-z0-9_]{1,100}$/
 const commands=/^[Mm][MmZzVvHhAaCcLlSsQqTte0-9, .+-]+$/
 const has=(obj,k)=>!!obj&&Object.hasOwn(obj,k)
 const get=(obj,k)=>has(obj,k)?obj[k]:undefined
 const record=o=>!!o&&typeof o==='object'&&!Array.isArray(o)
 const between=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b
 let palette
 function common(){return palette??=tilePalette()}
 function host(value){
  if(typeof value!=='string'||!value.trim()||value.length>8192)return ''
  const s=value.trim()
  if(/^(?!https?:)[a-z][\w+.-]*:(?!\d)/i.test(s)||/[\r\n\\]/.test(s))return ''
  try{
   const u=new URL(/^https?:\/\//i.test(s)?s:'https://'+s)
   if(!['http:','https:'].includes(u.protocol)||u.username||u.password)return ''
   const h=u.hostname.toLowerCase().replace(/\.$/,'').replace(/^(?:www\.)+(?=.+\.)/,'')
   return h.length<=253&&(h==='localhost'||h.startsWith('[')||h.includes('.')&&h.split('.').every(x=>/^[a-z0-9_-]{1,63}$/.test(x)))?h:''
  }catch{return ''}
 }
 function lookup(value,db=common()){
  const h=host(value)
  if(!h)return {}
  for(let key=h;key.includes('.');key=key.slice(key.indexOf('.')+1)){
   const id=get(db.hosts,key)
   if(id&&has(db.icons,id))return {host:h,id}
  }
  const label=h.replace(/\.(?:com|co|org|net)\.[a-z]{2}$/,'.tld').split('.').at(-2)?.replaceAll('-','')
  if(label?.length>=3&&has(db.icons,label))return {host:h,id:label,guess:true}
  return {host:h}
 }
 const rgbOf=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16))
 const linear=Array.from({length:256},(_,v)=>{
  const c=v/255
  return c<=.04045?c/12.92:((c+.055)/1.055)**2.4
 })
 const luminance=([r,g,b])=>.2126*linear[r]+.7152*linear[g]+.0722*linear[b]
 function legible(hex){
  const rgb=rgbOf(hex)
  if(luminance(rgb)<=.30)return hex
  if(Math.max(...rgb)-Math.min(...rgb)<26)return '#20314B'
  // Preserve the hue of bright presets and darken just enough for a 3:1 mark.
  let lo=0,hi=1
  const shade=t=>rgb.map(c=>Math.round(c*t))
  for(let i=0;i<10;i++){
   const mid=(lo+hi)/2
   if(luminance(shade(mid))>.30)hi=mid
   else lo=mid
  }
  return '#'+shade(lo).map(c=>c.toString(16).padStart(2,'0')).join('').toUpperCase()
 }
 // Keep the swatch as picked. A white brand mark on a very light tile
 // needs dark ink, and the smaller caption needs more contrast still.
 function ink(bg,text=false){
  const y=luminance(rgbOf(bg))
  if(y<=(text?0.183:0.30))return '#FFFFFF'
  return y<.22?'#000000':'#101820'
 }
 function brand(id,db=common()){
  const item=get(db.icons,id)
  if(!item)return null
  const entry={bg:legible(item[1]),size:44,brand:id}
  if(!has(common().icons,id)){
   entry.box=24
   entry.layers=[['#FFFFFF',item[2]]]
  }
  return entry
 }
 // Never interpret a saved SVG document. Only a bounded list of monochrome
 // paths or the approved palette key is accepted, also for imported profiles.
 function clean(item){
  if(!record(item)||!between(item.size,20,80)||typeof item.bg!=='string'||!color.test(item.bg))return null
  const result={bg:item.bg,size:item.size}
  // This preference belongs to the saved desktop. A missing flag denotes
  // a legacy skin whose intent is inferred when the workshop opens.
  if(typeof item.customBg==='boolean')result.customBg=item.customBg
  if(typeof item.brand==='string'&&slug.test(item.brand)){
   result.brand=item.brand
   if(has(common().icons,item.brand))return result
  }
  if(typeof item.letter==='string'&&/^[\p{L}\p{N}]$/u.test(item.letter))return {...result,letter:item.letter}
  if(!between(item.box,1,1024)||!Array.isArray(item.layers)||!between(item.layers.length,1,16))return null
  let length=0
  result.box=item.box
  result.layers=[]
  for(const pair of item.layers){
   if(!Array.isArray(pair)||pair.length!==2)return null
   const [fill,d]=pair
   if(typeof fill!=='string'||!color.test(fill)||typeof d!=='string'||(length+=d.length)>80000||!commands.test(d))return null
   result.layers.push([fill,d])
  }
  return result
 }
 function parse(value){
  if(!record(value))return
  const auto=value.auto===true,items=Object.create(null)
  if(record(value.items))for(const [key,entry] of Object.entries(value.items)){
   if(!key||host(key)!==key)continue
   if(entry===false&&automatic(key))items[key]=false
   else{
    const skin=clean(entry)
    if(skin)items[key]=skin
   }
  }
  if(auto||Object.keys(items).length)return {auto,items}
 }
 const defaults=new Map()
 function automatic(value){
  const {id,guess}=lookup(value)
  if(!id||guess)return null
  if(!defaults.has(id))defaults.set(id,Object.freeze(brand(id)))
  return defaults.get(id)
 }
 function resolve(art,value){
  if(!art)return null
  const key=host(value)
  if(has(art.items,key))return art.items[key]||null
  return art.auto?automatic(key):null
 }
 function parts(skin){
  if(skin.layers)return skin.layers
  const icon=get(common().icons,skin.brand)
  return icon?[['#FFFFFF',icon[2]]]:[]
 }
 function svg(skin,pure=false,transparent=false){
  const n=skin.box||24,f=pure?1:skin.size/100,pad=+(n*(1-f)/2).toFixed(4)
  let xml='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+n+' '+n+'" width="512" height="512">'
  if(!pure&&!transparent)xml+='<rect width="100%" height="100%" fill="'+skin.bg+'"/>'
  xml+='<g transform="translate('+pad+' '+pad+') scale('+f+')"'+(skin.brand?'':' fill-rule="evenodd"')+'>'
  if(skin.letter)xml+='<text x="50%" y="50%" dominant-baseline="central" text-anchor="middle" fill="'+ink(skin.bg,true)+'" font-family="sans-serif" font-size="'+n+'" font-weight="600">'+skin.letter+'</text>'
  const layers=parts(skin)
  for(const [color,d] of layers){
   const fill=layers.length===1&&color.toUpperCase()==='#FFFFFF'?ink(skin.bg):color
   // Adjacent antialiased fills expose the underlying tile along a shared
   // edge. Spread only multicolor traces by roughly half an export pixel.
   const stroke=layers.length>1?' stroke="'+fill+'" stroke-width="'+(n/512)+'" stroke-linejoin="round"':''
   xml+='<path fill="'+fill+'"'+stroke+' d="'+d+'"/>'
  }
  return xml+'</g></svg>'
 }
 // Different bookmarks may share one large traced icon. A skin is replaced
 // on every edit, allowing old preview URLs to be collected with the draft.
 const marks=new WeakMap(),tiles=new WeakMap()
 function image(skin,pure=false){
  const img=document.createElement('img')
  img.alt=''
  img.draggable=false
  const cache=pure?marks:tiles
  if(!cache.has(skin))cache.set(skin,'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg(skin,pure)))
  img.src=cache.get(skin)
  return img
 }
 function mark(el,item,art,small=false){
  const skin=resolve(art,item.url)
  if(!skin)return false
  el.classList.add('t-art')
  if(!small){
   el.style.setProperty('--art-bg',skin.bg)
   el.style.setProperty('--art-ink',ink(skin.bg,true))
   el.style.setProperty('--art-scale',skin.size/100)
  }
  el.append(image(skin,!small))
  return true
 }
 // Only use an explicit host match from the small bundled palette. Never
 // assign a logo to an unrelated site because its name sounds similar.
 const fallbackMarks=new Map()
 function fallback(value){
  const skin=automatic(value)
  if(!skin)return
  const id=skin.brand
  if(!fallbackMarks.has(id)){
   const path=common().icons[id][2]
   const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="64" height="64">'+
    '<path fill="'+skin.bg+'" d="'+path+'"/></svg>'
   fallbackMarks.set(id,'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg))
  }
  const img=document.createElement('img')
  img.alt='';img.draggable=false
  img.className='mini t-fallback'
  img.src=fallbackMarks.get(id)
  return img
 }
 return {host,lookup,brand,clean,parse,automatic,resolve,parts,svg,image,mark,legible,fallback}
})()
