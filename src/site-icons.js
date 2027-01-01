// Desktop rendering uses only the offline catalog. Browser caches and
// online artwork are supplied by the bookmark plugin, when installed.
const siteIcon=(()=>{
 const bundled=new Map()
 const hostOf=url=>new URL(url).hostname.replace(/^www\./,'')
 function knownIcon(item){
  if(!Core.web(item.url))return byId[item.id]
  if(!bundled.size&&groups.length){
   for(const entry of Object.values(builtin)){
    const host=hostOf(entry.url)
    if(entry.icon&&entry.id!=='bewlycat'&&!bundled.has(host))bundled.set(host,entry)
   }
  }
  const selected=builtin[item.id]
  return selected?.icon&&hostOf(selected.url)===hostOf(item.url)
   ?selected:byId[Core.identify(item.url)]||bundled.get(hostOf(item.url))
 }
 // Never start the normal online refinement pipeline from a preview.
 markup.local=async (item,bookId)=>{
  const src=knownIcon(item)?.icon
  if(src?.startsWith('data:image/'))return src
  return privateHost?'':await markup.cachedBitmap?.(item.url,bookId)||''
 }
 markup.initial=item=>item.name?.match(/[\p{L}\p{N}]/u)?.[0]||
  (Core.web(item.url)?hostOf(item.url)[0].toUpperCase():'?')
 function markup(item,defer=false,known=item.items?null:knownIcon(item)){
  if(item.items)return icon('folder')
  const letter=markup.initial(item)
  const text='<span class="siteLetter mini">'+esc(letter)+'</span>'
  if(Core.web(item.url)&&!privateHost&&markup.decorate)return markup.decorate(item,known,letter,text,defer)
  return known?.icon?img(known):text
 }
 markup.renderer=()=>(parent,item)=>{parent.innerHTML=markup(item)}
 markup.known=knownIcon
 return markup
})()
