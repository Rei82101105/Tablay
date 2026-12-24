// Keep icons out of backups. A local catalog hit needs neither network nor permissions.
const siteIcon=(()=>{
 const bundled=new Map()
 const hostOf=url=>new URL(url).hostname.replace(/^www\./,'')
 const chromium=location.protocol==='chrome-extension:'
 function cached(url){
  const path=new URL(Platform.api.runtime.getURL('/_favicon/'))
  path.searchParams.set('pageUrl',url)
  path.searchParams.set('size','64')
  return path.href
 }
 function original(url){
  const u=new URL(url)
  if(u.protocol!=='https:'||u.port||!u.hostname.includes('.')||/\.(?:local|lan|internal|localhost|\d+)$/i.test(u.hostname))return ''
  return u.origin+'/favicon.ico'
 }
 // Chromium can return its default page icon with HTTP 200 for a cache miss.
 let placeholder
 function fingerprint(image){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=16
  canvas.getContext('2d').drawImage(image,0,0,16,16)
  return canvas.toDataURL()
 }
 async function missing(image){
  if(!placeholder){
   const sample=new Image()
   sample.src=cached('https://tablay-no-icon.invalid/')
   placeholder=sample.decode().then(()=>fingerprint(sample)).catch(()=>null)
  }
  const generic=await placeholder
  try{return generic&&fingerprint(image)===generic}catch{return false}
 }
 function fallback(el){
  const bundledIcon=builtin[el.dataset.builtin]?.icon
  if(bundledIcon){
   delete el.dataset.builtin
   el.src=bundledIcon
   return
  }
  const url=el.dataset.origin
  if(url&&navigator.onLine&&state.onlineIcons&&Platform.icons.allowed){
   delete el.dataset.origin
   el.src=url
  }else{
   const letter=document.createElement('span')
   letter.className='siteLetter mini'
   letter.textContent=el.dataset.letter
   el.replaceWith(letter)
  }
 }
 document.addEventListener('error',e=>{
  if(e.target.matches?.('img[data-letter]'))fallback(e.target)
 },true)
 document.addEventListener('load',async e=>{
  const el=e.target
  if(!el.matches?.('img[data-letter]')||!el.src.startsWith('chrome-extension:'))return
  if(await missing(el)&&el.isConnected)fallback(el)
 },true)
 return item=>{
  if(item.items)return icon('folder')
  const letter=Array.from(item.name||'?')[0]
  const text='<span class="siteLetter mini">'+esc(letter)+'</span>'
  if(!Core.web(item.url))return byId[item.id]?.icon?img(byId[item.id]):text
  if(!bundled.size&&groups.length){
   for(const entry of Object.values(builtin)){
    const host=hostOf(entry.url)
    if(entry.icon&&entry.id!=='bewlycat'&&!bundled.has(host))bundled.set(host,entry)
   }
  }
  // Some search endpoints share a host with an unrelated integration (e.g. BewlyCat).
  const known=byId[Core.identify(item.url)]||bundled.get(hostOf(item.url))
  if(known&&(!chromium||!item.bookmarkId))return img(known)
  const remote=!known&&Platform.extension&&item.bookmarkId&&state.onlineIcons&&Platform.icons.allowed&&navigator.onLine?original(item.url):''
  const src=chromium?cached(item.url):remote
  if(!src)return text
  return '<img class="mini" draggable="false" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-letter="'+esc(letter)+'"'+
   (known?' data-builtin="'+esc(known.id)+'"':'')+
   (chromium&&remote?' data-origin="'+esc(remote)+'"':'')+' src="'+esc(src)+'">'
 }
})()
