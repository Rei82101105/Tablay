// Local matches live only as long as this panel. Never feed their labels or URLs
// into the completion provider, the search input or a favicon request.
async function localResults(col,text,{button,fit,whenStill,active=()=>!sug.hidden}){
 const query=Core.localQuery(text),{rank}=query
 const hits=[],blockedUrls=new Set(),excluded=new Set()
 const current=()=>col.isConnected&&active()&&!document.hidden&&q.value.trim()===text&&!col.scrollTop&&!col.matches(':focus-within')
 const eligible=score=>Number.isFinite(score)&&(hits.length<3||score<hits[2].score)
 function add(name,url,kind,folder,path,score,description){
  score??=rank(name,url,path,description)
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
  hits.push({name,url,kind,folder,path,score,description})
  hits.sort((a,b)=>a.score-b.score)
  if(hits.length>3)hits.pop()
 }
 const profile=localStorage.getItem(storeKey+'.bookmarkSource')
 const sameProfile=item=>!item.bookmarkSource||item.bookmarkSource===profile
 const layout=state.layout
 const fromFile=!!state.fileSources?.[Core.siteSource(state)]
 if(feature(Core.desktopFor(layout)?.id)&&Core.canView(state,layout)&&(!fromFile||state.full)){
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
    else add(item.name,item.url,'globe',null,parent.path,undefined,item.description)
    if(++count%200===0&&performance.now()-start>3){
     await new Promise(resolve=>setTimeout(resolve,0))
     if(!current())return
     start=performance.now()
    }
   }
  }
 }
 function paint(){whenStill(col,'local',renderHits)}
 function renderHits(){
  const rows=document.createDocumentFragment()
  for(const hit of hits){
   const {name,url,kind,folder,path,description}=hit
   const source=kind==='fileBook'?'书签库':kind==='book'?'书签':Core.desktopFor(layout).name
   const host=url?new URL(url).host:''
   const label=name||host
   const context=query.contextual(hit.score),note=query.described(hit.score)?description:''
   const detail=note||(folder||context||kind==='fileBook'?path:host!==label?host:'')
   const mark=value=>query.mark(value,esc)
   const html=icon(folder?'folder':kind==='fileBook'?'book':kind)+'<span>'+mark(label)+'</span>'+
    (detail?'<small>'+mark(detail)+'</small>':'')+'<em>'+source+'</em>'
   button(rows,'result localHit',html,()=>{
    hidePanel()
    if(!folder)privateHost?privateHost.visit(url):location.assign(url)
    else if(kind==='fileBook'){
     if(feature('bookmarks'))BookmarkFiles.show(null,{layout,id:folder.id,focusIndex:folder.index})
    }else if(kind==='book'){
     if(feature('bookmarks')&&Core.active(state,'bookmarks'))openLibrary(false,null,folder.id)
    }
    else locateDesktopFolder(folder,layout)
   }).title=folder?'打开文件夹 · '+[path,name].filter(Boolean).join(' / '):
    [context&&path,note,url].filter(Boolean).join('\n')
  }
  col.querySelectorAll('.localHit').forEach(row=>row.remove())
  col.prepend(rows)
  if(active()&&col.isConnected)fit()
 }
 if(hits.length)paint()
 if(!feature('bookmarks')||!eligible(0))return
 await BookmarkFiles.search({layout,query,current,eligible,add,blockedUrls,paint})
 if(!current()||!Platform.extension||!Core.active(state,'bookmarks')||fromFile&&state.full||!eligible(0))return
 return searchBookmarkResults({text,query,eligible,add,paint,hits,blockedUrls,excluded,sameProfile,current})

}
