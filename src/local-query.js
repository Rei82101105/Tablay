// The desktop walker, independent files and browser results use one ranking.
// It consumes only fields already on this device. Never use a local title,
// path or URL as a completion query or to fetch an icon.
function localQuery(text){
 const order=localQuery.order
 const key=localQuery.decode(localQuery.fold(text)).trim().replace(/\s+/g,' ')
 const split=key.includes('://')?key:key.replace(/[\/\\>›]+/g,' ')
 const words=split.replace(/([\u3400-\u9fff])([a-z0-9])/g,'$1 $2')
  .replace(/([a-z0-9+#])([\u3400-\u9fff])/g,'$1 $2').split(/\s+/)
 const terms=[...new Set(words.filter(Boolean))]
 const explicit=key.includes('://')
 // The rightmost term is usually the specific item in a path search. Check
 // it first to reject unrelated entries before testing their ancestors.
 const checks=terms.slice().reverse()
 function rank(name,url,path,description,indexed,library){
  if(!key)return Infinity
  const title=indexed?.titleKey??localQuery.fold(name)
  if(title===key)return order.exact
  if(title.startsWith(key))return order.prefix
  if(title.includes(key))return order.title
  const link=indexed?.addressKey??localQuery.address(url)
  const from=explicit?0:link.startsWith('https://')?8:link.startsWith('http://')?7:0
  const info=indexed?.infoKey??localQuery.fold(description)
  if(terms.length<2){
   if(link.includes(key,from))return order.address
   return info.includes(key)?order.description:Infinity
  }
  // A folder name alone may find the folder but never all its descendants.
  let direct=false,site=false,extra=false,parent=false,ancestors
  for(const part of checks){
   if(title.includes(part))direct=true
   else if(link.includes(part,from))direct=site=true
   else if(info.includes(part))direct=extra=true
   else{
    ancestors??=indexed?.parentKey??localQuery.fold(path)
    if(!ancestors.includes(part)&&!library?.includes(part))return Infinity
    parent=true
   }
  }
  if(!direct)return Infinity
  if(parent)return extra?order.pathAndDescription:order.path
  if(!extra&&!site)return order.titleWords
  if(link.includes(key,from))return order.address
  if(!extra)return order.addressWords
  return info.includes(key)?order.description:order.descriptionWords
 }
 // Escape source text before adding emphasis. A compatibility glyph can
 // expand during folding, in which case the original offsets are not safe.
 function mark(value,escape){
  const source=localQuery.fold(value)
  if(!key||source.length!==value.length)return escape(value)
  const spans=[]
  for(const word of [key,...terms.slice(0,12)]){
   const start=source.indexOf(word)
   if(start!==-1)spans.push([start,start+word.length])
  }
  spans.sort((a,b)=>a[0]-b[0]||b[1]-a[1])
  let html='',offset=0
  for(const [start,end] of spans)if(start>=offset){
   html+=escape(value.slice(offset,start))+'<b>'+escape(value.slice(start,end))+'</b>'
   offset=end
  }
  return html+escape(value.slice(offset))
 }
 return {rank,terms,key,mark,contextual:score=>score===order.path||score===order.pathAndDescription,
  described:score=>score===order.description||score===order.descriptionWords||score===order.pathAndDescription}
}
localQuery.order=Object.freeze({exact:0,prefix:1,title:2,titleWords:3,address:4,addressWords:5,
 description:6,descriptionWords:7,path:8,pathAndDescription:9})
localQuery.fold=value=>value?String(value).normalize('NFKC').toLowerCase():''
localQuery.decode=link=>{
 if(link.includes('%'))try{return localQuery.fold(decodeURI(link))}catch{}
 return link
}
localQuery.address=url=>localQuery.decode(localQuery.fold(url))
if(typeof module!=='undefined')module.exports=localQuery
else Core.localQuery=localQuery
