// File trees have no browser identifiers. Copy only normalized names, web
// links and optional descriptions, even for a file from a browser profile.
function attachFileBooks(host,base){
 const {check,idOK,nameOK}=base
 const {localQuery}=host
 const {web,uid,desktopFor,installed,siteLibrary,setSiteSource,fileSources,validate}=host
 const capacity='超过桌面容量，原桌面已保留。请在「搜索与桌面入口」添加整份书签库，或选择较小的文件夹。'
 const rowLimit=10000,depthLimit=12
 function uniqueBookName(name,names){
  const taken=new Set(names)
  if(!taken.has(name))return name
  for(let i=2;;i++){
   const suffix=' ('+i+')'
   const candidate=name.slice(0,256-suffix.length).replace(/[\ud800-\udbff]$/,'').trimEnd()+suffix
   if(!taken.has(candidate))return candidate
  }
 }
 function indexBook(nodes){
  const rows=[],roots=[],urls=new Set()
  let links=0,folders=0,repeats=0
  function visit(list,parent,path,level){
   check(Array.isArray(list)&&level<=65)
   let depth=0
   // Siblings share a folded path. Keep the searchable strings in the
   // existing index, rather than rebuilding them for each keystroke.
   const parentKey=localQuery.fold(path)
   for(const node of list){
    check(nameOK(node?.title)&&rows.length<150000)
    const row={node,parent,path,i:rows.length,children:[],parentKey,titleKey:localQuery.fold(node.title),
     addressKey:localQuery.address(node.url),infoKey:localQuery.fold(node.description)}
    rows.push(row)
    ;(parent?parent.children:roots).push(row)
    if(node.children){
     folders++
     const before=links
     row.depth=1+visit(node.children,row,path?path+' / '+node.title:node.title,level+1)
     row.links=links-before
    }else{
     check(web(node.url)&&(node.description===undefined||nameOK(node.description)))
     links++
     if(urls.has(node.url))repeats++
     urls.add(node.url)
    }
    depth=Math.max(depth,row.depth||1)
    row.end=rows.length
   }
   return depth
  }
  const depth=visit(nodes,null,'',1)
  // A folder's range includes all descendants. Use those ranges to warn
  // before copying, without projecting or re-indexing a large tree on input.
  function copyTooLarge(visible,ids,keepPaths=false){
   if(rows.length<rowLimit&&depth<depthLimit)return false
   if((ids?ids.size:visible.length)>=rowLimit)return true
   if(!ids&&visible===roots)return true
   const selected=ids||new Set(visible.map(row=>row.i))
   const ancestors=keepPaths?new Set():null
   let count=0
   next:for(const i of selected){
    const row=rows[i]
    for(let p=row.parent;p;p=p.parent)if(selected.has(p.i))continue next
    let levels=row.depth||1
    if(ancestors)for(let p=row.parent;p;p=p.parent){
     ancestors.add(p.i)
     levels++
    }
    count+=row.end-i
    if(count+(ancestors?.size||0)>=rowLimit||levels>=depthLimit)return true
   }
   return false
  }
  function score(row,query,library){
   const {title,url,description}=row.node
   return query.rank(title,url,row.path,description,row,library)
  }
  function find(text,library){
   const query=typeof text==='string'?localQuery(text):text
   if(!query.key)return roots
   // Bounded score bands keep source order stable without sorting the tree.
   const buckets=[]
   for(const row of rows){
    const n=score(row,query,library)
    if(Number.isFinite(n))(buckets[n]??=[]).push(row)
   }
   return [].concat(...buckets.filter(Boolean))
  }
  function select(ids){
   const picked=[]
   for(let i=0;i<rows.length;){
    if(!ids.has(i)){i++;continue}
    picked.push(rows[i].node)
    i=rows[i].end
   }
   return picked
  }
  // A selection spanning unrelated branches can preserve its context.
  // The ID of a parent already covers every descendant in its interval.
  function project(ids){
   function branch(rows){
    const result=[]
    for(const row of rows){
     if(ids.has(row.i))result.push(row.node)
     else if(row.children.length){
      const children=branch(row.children)
      if(children.length)result.push({title:row.node.title,children})
     }
    }
    return result
   }
   return branch(roots)
  }
  let landing=null
  if(roots.length===1&&/^(书签栏|收藏夹?栏|书签工具栏|bookmarks? (bar|toolbar)|favorites bar)$/i.test(roots[0].node.title)){
   let level=roots
   while(level.length===1&&level[0].node.children){
    landing=level[0];level=landing.children
   }
  }
  return {rows,roots,links,folders,repeats,depth,find,score,select,project,copyTooLarge,landing}
 }
 function checkBookSize(state,catalog){
  if(!host.canImport(new TextEncoder().encode(JSON.stringify(state)).byteLength))throw Error(capacity)
  validate(state,catalog)
  return state
 }
 function copyBook(source,book,nodes,layouts,catalog,{duplicates=false}={}){
  check(installed(source,'bookmarks')&&idOK(book?.id)&&nameOK(book.name)&&Array.isArray(layouts)&&layouts.length)
  const targets=[...new Set(layouts)]
  for(const layout of targets)check(installed(source,desktopFor(layout)?.id))
  const index=indexBook(nodes)
  if(!index.links)throw Error('没有可添加的网站。')
  if(index.depth>=depthLimit)throw Error('所选内容超过 11 层，原桌面已保留。请在「搜索与桌面入口」添加整份书签库，或进入子文件夹再选。')
  if(index.rows.length>=rowLimit)throw Error(capacity)
  const state=structuredClone(source),results=[]
  for(const layout of targets){
   const existing=fileSources(state,layout)
   let key=existing.find(b=>b.id===book.id)?.key
   if(!key){
    const name=uniqueBookName(book.name,existing.map(b=>b.name))
    key='file-'+uid().replaceAll('-','')
    ;(state.fileSources??={})[key]={layout,id:book.id,name}
    ;(state.siteLibraries??={})[key]={layout:layout==='directory'?'directory':'tablet',initialized:true,page:0,
     pages:[{uid:uid(),name,items:[]}]}
   }
   const lib=siteLibrary(state,key)
   let count=0
   function countItems(item){count++;item.items?.forEach(countItems)}
   lib.pages.forEach(countItems)
   let added=0,skipped=0
   // Re-sending a branch merges only inside the same folder. The same URL
   // in two different categories is meaningful. Never compact user positions.
   function append(items,children){
    const known=new Set(),folders=new Map(),used=new Set()
    for(const item of items){
     if(item.items&&!folders.has(item.name))folders.set(item.name,item)
     else if(item.url)known.add(item.url)
     if(Number.isInteger(item.slot))used.add(item.slot)
    }
    let slot=0
    function add(item){
     if(++count>rowLimit)throw Error(capacity)
     while(used.has(slot))slot++
     item.slot=slot++
     items.push(item)
    }
    for(const node of children){
     const name=node.title
     if(node.children){
      let folder=duplicates?null:folders.get(name)
      if(!folder){
       folder={uid:uid(),name,items:[]}
       add(folder);folders.set(name,folder)
      }
      append(folder.items,node.children)
     }else{
      const url=new URL(node.url).href
      if(!duplicates&&known.has(url)){skipped++;continue}
      known.add(url)
      const item={uid:uid().replaceAll('-','').slice(-24),name,url}
      if(node.description)item.description=node.description
      const id=host.identify(url)
      if(id&&Object.hasOwn(catalog,id))item.id=id
      add(item);added++
     }
    }
   }
   append(lib.pages[0].items,nodes)
   setSiteSource(state,layout,key)
   results.push({key,layout,added,duplicates:skipped})
  }
  checkBookSize(state,catalog)
  return {state,results,added:results.reduce((n,r)=>n+r.added,0),duplicates:results.reduce((n,r)=>n+r.duplicates,0)}
 }
 function removeFileSource(source,key,catalog){
  check(Object.hasOwn(source.fileSources||{},key))
  const state=structuredClone(source),{layout}=state.fileSources[key]
  if(host.siteSource(state,layout)===key)setSiteSource(state,layout,'local')
  delete state.siteLibraries[key]
  delete state.fileSources[key]
  delete state.desktopData?.[layout+'-'+key]
  return checkBookSize(state,catalog)
 }
 function bookDivider(item){
  return /[─━═—_-]{3,}/u.test(item.name)&&/^https?:\/\/separator\.mayastudios\.com\/index\.php\?t=horz(?:[&#]|$)/i.test(item.url)
 }
 Object.assign(host,{indexBook,copyBook,removeFileSource,uniqueBookName,bookDivider})
}
if(typeof module!=='undefined')module.exports=attachFileBooks
else attachFileBooks(Core,TablayBase)
