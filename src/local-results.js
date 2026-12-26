// Local matches live only as long as this panel. Never feed their labels or URLs
// into the completion provider, the search input or a favicon request.
async function localResults(col,text,{button,highlight}){
 const key=text.toLowerCase(),hits=[],blockedUrls=new Set(),excluded=new Set()
 const current=()=>col.isConnected&&q.value.trim()===text&&!col.scrollTop&&!col.matches(':focus-within,:active')
 function rank(name,url){
  const title=name.toLowerCase()
  if(title===key)return 0
  if(title.startsWith(key))return 1
  if(title.includes(key))return 2
  const address=key.includes('://')?url:url?.replace(/^https?:\/\//i,'')
  return address?.toLowerCase().includes(key)?3:4
 }
 const eligible=score=>score<4&&(hits.length<3||score<hits[2].score)
 function add(name,url,kind,folder,path,score=rank(name,url)){
  if(!eligible(score))return
  if(!folder){
   if(!Core.web(url))return
   url=new URL(url).href
   const duplicate=hits.findIndex(hit=>hit.url===url)
   if(duplicate>=0){
    if(hits[duplicate].score<=score)return
    hits.splice(duplicate,1)
   }
  }
  hits.push({name,url,kind,folder,path,score})
  hits.sort((a,b)=>a.score-b.score)
  if(hits.length>3)hits.pop()
 }
 const profile=localStorage.getItem(storeKey+'.bookmarkSource')
 const sameProfile=item=>!item.bookmarkSource||item.bookmarkSource===profile
 const layout=state.layout
 if(feature(Core.desktopFor(layout)?.id)&&Core.canView(state,layout)){
  // Yield during large imports. A newer query replaces the list and cancels this walk.
  const stack=state.pages.map(page=>({items:page.items,hidden:false,path:pageName(page)})).reverse()
  let count=0,start=performance.now()
  while(stack.length){
   const parent=stack.pop()
   for(const item of parent.items){
    const hidden=parent.hidden||Core.tileHidden(item,layout)
    if(item.items)stack.push({items:item.items,hidden,path:parent.path+' / '+item.name})
    if(hidden){
     if(item.bookmarkId&&sameProfile(item))excluded.add(item.bookmarkId)
     if(item.url)blockedUrls.add(new URL(item.url).href)
    }else if(item.items)add(item.name,null,'folder',item,parent.path)
    else add(item.name,item.url,'globe')
    if(++count%200===0&&performance.now()-start>3){
     await new Promise(resolve=>setTimeout(resolve,0))
     if(!current())return
     start=performance.now()
    }
   }
  }
 }
 function paint(){
  const rows=document.createDocumentFragment()
  for(const hit of hits){
   const {name,url,kind,folder,path}=hit
   const source=kind==='book'?'书签':Core.desktopFor(layout).name
   const host=url?new URL(url).host:''
   const label=name||host
   const detail=folder?path:host!==label?host:''
   const html=icon(folder?'folder':kind)+'<span>'+highlight(label)+'</span>'+
    (detail?'<small>'+highlight(detail)+'</small>':'')+'<em>'+source+'</em>'
   button(rows,'result localHit',html,()=>{
    hidePanel()
    if(!folder)privateHost?privateHost.visit(url):location.assign(url)
    else if(kind==='book'){
     if(feature('bookmarks')&&Core.active(state,'bookmarks'))openLibrary(false,null,folder.id)
    }
    else locateDesktopFolder(folder,layout)
   }).title=folder?'打开文件夹 · '+[path,name].filter(Boolean).join(' / '):url
  }
  col.querySelectorAll('.localHit').forEach(row=>row.remove())
  col.prepend(rows)
 }
 if(hits.length)paint()
 if(!feature('bookmarks')||!Platform.extension||!Core.active(state,'bookmarks')||!eligible(0))return
 return searchBookmarkResults({col,text,eligible,add,rank,paint,hits,blockedUrls,excluded,sameProfile,current})

}
