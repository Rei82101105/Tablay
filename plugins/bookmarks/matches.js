// Only a local browser grant can turn on this source. The ordinary search
// engine and the desktop walker do not access the bookmarks API.
async function searchBookmarkResults({text,query,eligible,add,paint,hits,blockedUrls,excluded,sameProfile,current}){
  // Search only after a short pause and only with an existing grant.
  await new Promise(resolve=>setTimeout(resolve,130))
  const api=Platform.api
  const valid=()=>current()&&Core.active(state,'bookmarks')
  try{
   if(!valid()||!await api.permissions.contains({permissions:['bookmarks']})||!valid())return
   // The browser searches titles and links but not the whole folder path.
   // A single leaf lookup also allows "folder / child / title". Avoid a
   // wide single-letter query and never enumerate the bookmark tree.
   const {terms,rank}=query,leaf=terms.at(-1)
   const refine=terms.length>1&&leaf.length>=2&&!text.includes('://')
   const matches=await api.bookmarks.search(refine?leaf:text)
   if(!valid())return
   for(const id of JSON.parse(localStorage.getItem(storeKey+'.hiddenBar')||'[]'))excluded.add(id)
   const parents=new Map()
   let count=0,start=performance.now()
   for(const node of matches){
    if(++count%200===0&&performance.now()-start>3){
     await new Promise(resolve=>setTimeout(resolve,0))
     if(!valid())return
     start=performance.now()
    }
    const folder=!node.url&&(!node.type||node.type==='folder')
    if(blockedUrls.has(node.url)||excluded.has(node.id))continue
    if(folder&&hits.some(hit=>hit.kind==='folder'&&sameProfile(hit.folder)&&
     hit.folder.bookmarkId===node.id&&hit.name===node.title))continue
    let score=rank(node.title,node.url)
    const contextual=refine&&!Number.isFinite(score)&&eligible(Core.localQuery.order.path)
    if(!contextual&&!eligible(score))continue
    // Resolve only missing terms, visible folders and hidden ancestors.
    const path=[]
    let parent=node.parentId
    while(parent&&(contextual||folder||excluded.size)&&!excluded.has(parent)){
     if(!parents.has(parent)){
      const [p]=await api.bookmarks.get(parent)
      if(!valid())return
      parents.set(parent,p)
     }
     const ancestor=parents.get(parent)
     if((contextual||folder)&&ancestor.title)path.unshift(ancestor.title)
     parent=ancestor.parentId
    }
    if(excluded.has(parent))continue
    const location=path.join(' / ')
    if(contextual)score=rank(node.title,node.url,location)
    if(eligible(score))add(node.title,node.url,'book',folder?node:null,location,score)
    if(!eligible(0))break
   }
   if(hits.some(hit=>hit.kind==='book')&&valid())paint()
  }catch{/* Permission revoked or bookmark removed mid-query. */}
}
