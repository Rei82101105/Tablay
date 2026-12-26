// Only a local browser grant can turn on this source. The ordinary search
// engine and the desktop walker do not access the bookmarks API.
async function searchBookmarkResults({col,text,eligible,add,rank,paint,hits,blockedUrls,excluded,sameProfile,current}){
  // Search only after a short pause and only with an existing grant.
  await new Promise(resolve=>setTimeout(resolve,130))
  const api=Platform.api
  const valid=()=>current()&&Core.active(state,'bookmarks')
  try{
   if(!valid()||!await api.permissions.contains({permissions:['bookmarks']})||!valid())return
   const matches=await api.bookmarks.search(text)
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
    const score=rank(node.title,node.url)
    if(!eligible(score))continue
    // Resolve only matching folder paths, or ancestors needed to exclude hidden rows.
    const path=[]
    let parent=node.parentId
    while(parent&&(folder||excluded.size)&&!excluded.has(parent)){
     if(!parents.has(parent)){
      const [p]=await api.bookmarks.get(parent)
      if(!valid())return
      parents.set(parent,p)
     }
     const ancestor=parents.get(parent)
     if(folder&&ancestor.title)path.unshift(ancestor.title)
     parent=ancestor.parentId
    }
    if(excluded.has(parent))continue
    add(node.title,node.url,'book',folder?node:null,path.join(' / '),score)
    if(!eligible(0))break
   }
   if(hits.some(hit=>hit.kind==='book')&&valid())paint()
  }catch{/* Permission revoked or bookmark removed mid-query. */}
}
