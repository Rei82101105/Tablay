// Desktop rendering uses only the offline catalog. Browser caches and
// online artwork are supplied by the bookmark plugin, when installed.
const siteIcon=(()=>{
 const bundled=new Map()
 const hostOf=url=>new URL(url).hostname.replace(/^www\./,'')
 function markup(item,defer=false){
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
  const selected=builtin[item.id]
  const known=selected?.icon&&hostOf(selected.url)===hostOf(item.url)
   ?selected:byId[Core.identify(item.url)]||bundled.get(hostOf(item.url))
  if(!privateHost&&markup.decorate)return markup.decorate(item,known,letter,text,defer)
  return known?.icon?img(known):text
 }
 markup.renderer=()=>(parent,item)=>{parent.innerHTML=markup(item)}
 return markup
})()
