function attachBookmarkModel(host,base){
  const {uid,web,identify,installed,canView,validate}=host
  const {check,idOK}=base
  // Only the top-level browser toolbar belongs here, never "other" or mobile.
  function toolbar(root){
    const children=root?.children||[]
    return children.find(n=>n.folderType==='bookmarks-bar'&&n.syncing)
      ||children.find(n=>n.folderType==='bookmarks-bar')
      ||children.find(n=>!n.folderType&&(n.id==='toolbar_____'||n.id==='1'))
  }
  function bookmarkItem(node,depth=1,stats={skipped:0}){
    if(depth>=12||(!node.children&&!web(node.url))){stats.skipped++;return null}
    const name=(node.title?.trim()|| (node.children?'未命名文件夹':new URL(node.url).hostname)).slice(0,256)
    const item={uid:uid(),name}
    if(typeof node.id==='string'&&/^[\w-]{1,128}$/.test(node.id))item.bookmarkId=node.id
    if(node.children){
      item.items=[]
      for(const child of node.children){
        const x=bookmarkItem(child,depth+1,stats)
        if(x)item.items.push({...x,slot:item.items.length})
      }
    }else{
      item.url=new URL(node.url).href
      const target=identify(item.url)
      if(target)item.id=target
    }
    return item
  }
  function importToolbar(source,root,catalog,sourceId){
    if(sourceId!==undefined)check(idOK(sourceId))
    check(installed(source,'bookmarks')&&canView(source,source.layout))
    const bar=toolbar(root)
    if(!bar?.children)throw Error('没有找到收藏夹栏。可以在书签管理中选择文件夹。')
    const stats={links:0,folders:0,existing:0,conflicts:0,skipped:0,preview:[]}
    const incoming=bar.children.map(n=>bookmarkItem(n,1,stats)).filter(Boolean)
    if(!incoming.length)throw Error('收藏夹栏里没有可导入的网站或文件夹。'+(stats.skipped?'无效 '+stats.skipped+' 项。':''))
    const s=structuredClone(source)
    let page=s.pages.find(p=>p.toolbar)
    if(!page){
      if(!s.initialized&&s.pages.length===1&&!s.pages[0].items.length)page=s.pages[0]
      else{
        if(s.pages.length>=250)throw Error('桌面数量已达上限，请先腾出一个空位。')
        page={uid:uid(),items:[]}
        s.pages.push(page)
      }
      page.toolbar=true
    }
    // Respect customized names, positions and contents. Import only missing nodes.
    const known=new Map(),hadToolbar=source.pages.some(p=>p.toolbar)
    function index(p){
      for(const x of p.items){
        if(x.bookmarkId&&(x.bookmarkSource||hadToolbar)){
          if(!known.has(x.bookmarkId))known.set(x.bookmarkId,[])
          known.get(x.bookmarkId).push(x)
        }
        if(x.items)index(x)
      }
    }
    s.pages.forEach(index)
    function append(parent,items,matchLegacy=true){
      const used=new Set(parent.items.map(x=>x.slot))
      const urls=new Set(parent.items.filter(x=>x.url).map(x=>new URL(x.url).href))
      let slot=0
      for(const item of items){
        const copies=known.get(item.bookmarkId)||[]
        // An ID is stable only inside its profile. For untagged old backups,
        // adopt a matching item only when its folder was also recognized.
        const matches=x=>!!x.items===!!item.items
        const old=(sourceId&&copies.find(x=>x.bookmarkSource===sourceId&&matches(x)))||
          (matchLegacy&&copies.find(x=>!x.bookmarkSource&&matches(x)&&
            (item.items?(x.bookmarkFolder||x.name)===item.name:x.url===item.url)))
        if(old){
          stats.existing++
          if(sourceId)old.bookmarkSource=sourceId
          if(old.items)append(old,item.items)
          continue
        }
        // Deduplicate only incoming copies in this folder. Keep manual repeats.
        if(item.url&&urls.has(item.url)){stats.existing++;continue}
        if(item.url)urls.add(item.url)
        if(copies.length){
          stats.conflicts++
          if(stats.preview.length<5)stats.preview.push({previous:copies[0],incoming:item})
        }
        while(used.has(slot))slot++
        const x={...item,slot:slot++}
        if(item.bookmarkId&&sourceId)x.bookmarkSource=sourceId
        parent.items.push(x)
        if(item.items){
          if(item.bookmarkId&&!sourceId)x.bookmarkFolder=item.name
          stats.folders++
          x.items=[]
          append(x,item.items,false)
        }else stats.links++
      }
    }
    append(page,incoming)
    s.initialized=true
    s.page=s.pages.indexOf(page)
    s.full=true
    try{validate(s,catalog)}catch{throw Error('书签超过桌面容量或文件夹层数限制。请分批添加。')}
    return {state:s,...stats}
  }
  Object.assign(host,{toolbar,bookmarkItem,importToolbar})
}
if(typeof module!=='undefined')module.exports=attachBookmarkModel
else attachBookmarkModel(Core,TablayBase)
