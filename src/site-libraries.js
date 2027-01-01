// @ts-check
/**
 * A leaf in the active library carries the website. A projected leaf in
 * the paired layout has just its ID and geometry. Folders always have items.
 * @typedef {{slot?:number,capacity?:number,anchor?:number[],pos?:number[],
 *   posHeight?:number,desktopCell?:number[],desktopCols?:number}} SiteGeometry
 * @typedef {SiteGeometry & {uid:string,name?:string,toolbar?:boolean,largeFolder?:boolean,
 *   autoArrange?:boolean,freeHeight?:number,bookmarkId?:string,bookmarkSource?:string,
 *   bookmarkFolder?:string,hidden?:'tablet'|'directory'|'both'}} SiteFields
 * @typedef {SiteFields & {items?:never,url?:string,id?:string,description?:string,include?:boolean}} SiteLeaf
 * @typedef {SiteFields & {items:SiteNode[]}} SiteFolder
 * @typedef {SiteFolder|SiteLeaf} SiteNode
 * @typedef {{uid:string,part:number}} SiteTarget
 * @typedef {{layout:string,desktopPosition?:Record<string,number>,desktopStyle?:Record<string,string|number>}} SiteDisplay
 * @typedef {SiteDisplay & {pages:SiteFolder[],home?:SiteTarget,placements?:unknown[],
 *   widgetPages?:Record<string,SiteTarget>}} SiteLayout
 * @typedef {SiteLayout & {page:number,initialized?:boolean,siteStamp?:string,barOnly?:boolean,otherDesktop?:SiteLayout}} SiteLibrary
 * @typedef {{id:string,name:string,layout:string}} SiteFile
 * @typedef {{layout:string,fileSources?:Record<string,SiteFile>,siteSources?:Record<string,string>}} SiteCatalog
 * @typedef {SiteCatalog & SiteLibrary & {siteLibraries?:Record<string,SiteLibrary>,
 *   linkedBar?:boolean,otherDesktopStyle?:SiteDisplay}} LibraryState
 *
 * Local records alone can compress links as [uid, row, slot].
 * @typedef {SiteFields & {items:(PackedFolder|SiteLeaf|[string,number,number|null])[]}} PackedFolder
 * @typedef {Omit<SiteLibrary,'pages'> & {pages:PackedFolder[]}} PackedLibrary
 * @typedef {PackedLibrary & SiteCatalog & {bookRows:[string,string][],siteLibraries:Record<string,PackedLibrary>}} PackedState
 * @typedef {(value:unknown)=>asserts value} SiteCheck
 */

// Each source owns exactly one tree of site data and an optional layout
// snapshot. The mounted library lives on the root for existing desktop APIs.
// No browser APIs, persistence or plugin registry are needed to switch it.
/** @param {{check:SiteCheck,knownLayout:(layout:string)=>unknown,backupLimit:number}} policy */
function createSiteLibraries(policy){
  const {knownLayout,backupLimit}=policy
  /** @type {SiteCheck} */
  const check=policy.check
  const maxBookRows=150000
  /** @type {(keyof SiteLibrary)[]} */
  const libraryKeys=['pages','page','home','placements','widgetPages','otherDesktop','initialized','siteStamp','barOnly']
  /** @param {unknown} layout @returns {layout is string} */
  const acceptsLayout=layout=>typeof layout==='string'&&!Object.hasOwn(Object.prototype,layout)&&!!knownLayout(layout)
  /** @param {unknown} key @returns {key is 'local'|'auto'|'manual'} */
  const sharedSource=key=>key==='local'||key==='auto'||key==='manual'
  /** @param {unknown} key @returns {key is string} */
  const isFileKey=key=>typeof key==='string'&&/^file-[a-f0-9]{32}$/.test(key)
  /** @param {SiteCatalog} s @param {unknown} key @returns {key is string} */
  const isFileSource=(s,key)=>!!s.fileSources&&isFileKey(key)&&Object.hasOwn(s.fileSources,key)
  /** @param {SiteCatalog} s @param {string} layout @param {unknown} key @returns {key is string} */
  const sourceFits=(s,layout,key)=>sharedSource(key)||isFileSource(s,key)&&s.fileSources?.[key]?.layout===layout

  // A file copy belongs to a single desktop. Only the editable tree travels
  // in a backup. The original document stays in the local catalog.
  /** @param {SiteCatalog} s @param {string} layout */
  function fileSources(s,layout){
    return Object.entries(s.fileSources||{}).filter(([,book])=>book.layout===layout)
      .map(([key,book])=>({...book,key}))
  }
  /** @param {SiteCatalog} s @param {string} [layout] */
  function siteSource(s,layout=s.layout){
    const choices=s.siteSources
    return choices&&typeof layout==='string'&&Object.hasOwn(choices,layout)?choices[layout]:'local'
  }
  /** @param {LibraryState} s @param {unknown} key @returns {SiteLibrary|undefined} */
  function siteLibrary(s,key){
    if(!sharedSource(key)&&!isFileSource(s,key))return
    if(siteSource(s)===key)return s
    if(s.siteLibraries&&Object.hasOwn(s.siteLibraries,key))return s.siteLibraries[key]
  }

  // Keep both localStorage generations usable after copying thousands of
  // links. Only plain file links can use the compact form. Desktop-specific
  // fields and edited entries stay intact and backups remain ordinary JSON.
  /** @param {LibraryState} s @returns {LibraryState|PackedState} */
  function storageRecord(s){
    if(!s.fileSources)return s
    /** @type {[string,string][]} */
    const bookRows=[]
    /** @type {Map<string,number>} */
    const index=new Map()
    let expanded=0
    /** @param {SiteFolder} folder @returns {PackedFolder} */
    function packFolder(folder){
      return {...folder,items:folder.items.map(pack)}
    }
    /** @param {SiteNode} x @returns {PackedFolder|SiteLeaf|[string,number,number|null]} */
    function pack(x){
      if(x.items)return packFolder(x)
      if(!x.url||!x.name||Object.keys(x).some(k=>k!=='uid'&&k!=='name'&&k!=='url'&&k!=='slot'))return x
      expanded+=x.name.length+x.url.length
      const key=x.url+'\n'+x.name
      let row=index.get(key)
      if(row===undefined){
        row=bookRows.length
        index.set(key,row)
        bookRows.push([x.name,x.url])
      }
      return [x.uid,row,x.slot??null]
    }
    /** @type {PackedState} */
    const record={...s,bookRows,siteLibraries:{...s.siteLibraries}}
    const current=siteSource(s)
    for(const key of Object.keys(s.fileSources)){
      const lib=siteLibrary(s,key)
      check(lib)
      const pages=lib.pages.map(packFolder)
      if(current===key)record.pages=pages
      else record.siteLibraries[key]={...lib,pages}
    }
    if(bookRows.length<250)return s
    // Shared rows may fit in storage but expand beyond the reader's limit.
    // Fail before publishing so both previously saved generations survive.
    if(bookRows.length>maxBookRows||expanded>backupLimit)
      throw new RangeError('书签副本展开后超过保存上限，请减少副本数量。原数据已保留。')
    return record
  }

  // Only the active tree owns websites. The other layout keeps folder structure
  // and geometry, with site IDs instead of copies of names, URLs or search data.
  /** @param {string} layout */
  const treeLayout=layout=>layout==='directory'?'directory':'tablet'
  /** @param {string} layout */
  const otherLayout=layout=>treeLayout(layout)==='tablet'?'directory':'tablet'
  /** @type {(keyof SiteGeometry)[]} */
  const geometry=['slot','anchor','pos','posHeight','desktopCell','desktopCols']
  /** @param {string} key @returns {key is keyof SiteGeometry} */
  const geometryKey=key=>key==='capacity'||/** @type {string[]} */ (geometry).includes(key)
  /** @template {keyof SiteGeometry} K @param {SiteGeometry} to @param {SiteGeometry} from @param {K} key */
  function copyGeometry(to,from,key){
    if(from[key]!==undefined)to[key]=from[key]
  }
  /** @param {LibraryState} s @param {string} layout @returns {SiteLayout} */
  function layoutSnapshot(s,layout){
    /** @param {SiteFolder} folder @returns {SiteFolder} */
    function projectFolder(folder){
      return {...folder,items:folder.items.map(project)}
    }
    /** @param {SiteNode} item @returns {SiteNode} */
    function project(item){
      if(item.items)return projectFolder(item)
      /** @type {SiteLeaf} */
      const ref={uid:item.uid}
      for(const key of geometry)copyGeometry(ref,item,key)
      return ref
    }
    const {home,desktopPosition,desktopStyle,placements,widgetPages}=s
    return structuredClone({layout,pages:s.pages.map(projectFolder),home,desktopPosition,desktopStyle,
      ...(layout==='tablet'?{placements,widgetPages}:{})})
  }
  /** @param {LibraryState} s @param {string} [source] */
  function rememberLayout(s,source=siteSource(s)){
    if(!s.initialized||s.otherDesktop||isFileSource(s,source))return
    s.otherDesktop=layoutSnapshot(s,otherLayout(s.layout))
    if(s.otherDesktopStyle?.layout===s.otherDesktop.layout){
      const {desktopPosition,desktopStyle}=s.otherDesktopStyle
      Object.assign(s.otherDesktop,{desktopPosition,desktopStyle})
      delete s.otherDesktopStyle
    }
  }

  // Resolve a snapshot against the current links by ID. Stale references
  // disappear. An old display name or URL can never override a live edit.
  /** @param {SiteFolder[]} current @param {SiteLayout} next @param {string} to */
  function materialize(current,next,to){
    /** @type {Map<string,SiteLeaf>} */
    const sites=new Map()
    /** @type {Map<string,string>} */
    const parents=new Map()
    /** @param {SiteFolder} parent */
    function collect(parent){
      for(const child of parent.items){
        if(child.items)collect(child)
        else{
          const {slot,anchor,pos,posHeight,desktopCell,desktopCols,...site}=child
          sites.set(site.uid,site)
          parents.set(site.uid,parent.uid)
        }
      }
    }
    current.forEach(collect)
    /** @type {Map<string,SiteNode[]>} */
    const containers=new Map()
    /** @param {SiteFolder} folder @returns {SiteFolder} */
    function restore(folder){
      check(!sites.has(folder.uid))
      /** @type {SiteNode[]} */
      const items=[]
      containers.set(folder.uid,items)
      for(const ref of folder.items){
        if(ref.items)items.push(restore(ref))
        else{
          // Preserve the stored field order, including legacy capacity.
          const site=sites.get(ref.uid)
          if(!site)continue
          for(const key of Object.keys(ref))if(geometryKey(key))copyGeometry(site,ref,key)
          items.push(site)
          sites.delete(ref.uid)
        }
      }
      return {...folder,items}
    }
    const pages=next.pages.map(restore)
    // Newly imported toolbars retain their folders. Never import a moved
    // website twice or recreate a deleted site from a stale layout reference.
    for(const page of current)if(page.toolbar&&!containers.has(page.uid)&&pages.length<250){
      /** @param {SiteFolder} folder @returns {SiteFolder} */
      function incoming(folder){
        const items=[]
        for(const child of folder.items){
          if(child.items){
            if(containers.has(child.uid))continue
            const group=incoming(child)
            if(group.items.length)items.push({...group,slot:items.length})
          }else{
            const site=sites.get(child.uid)
            if(!site)continue
            items.push({...site,slot:items.length})
            sites.delete(child.uid)
          }
        }
        return {...folder,items}
      }
      const added=incoming(page)
      if(added.items.length)pages.push(added)
    }
    const home=Math.max(0,pages.findIndex(p=>p.uid===next.home?.uid))
    /** @type {Map<SiteNode[],{used:Set<number|undefined>,next:number}>} */
    const slots=new Map()
    for(const [id,site] of sites){
      const items=containers.get(parents.get(id)??'')||pages[home].items
      if(to==='tablet'){
        let cursor=slots.get(items)
        if(!cursor)slots.set(items,cursor={used:new Set(items.map(x=>x.slot)),next:0})
        while(cursor.used.has(cursor.next))cursor.next++
        site.slot=cursor.next++
      }
      items.push(site)
    }
    return {pages,page:home}
  }

  /** @template {keyof SiteLibrary} K @param {Partial<SiteLibrary>} to @param {Partial<SiteLibrary>} from @param {K} key */
  function replaceField(to,from,key){
    if(from[key]!==undefined)to[key]=from[key]
    else delete to[key]
  }

  /** @param {LibraryState} s @param {string} layout @param {string} key */
  function switchTree(s,layout,key){
    const from=treeLayout(s.layout),to=treeLayout(layout)
    rememberLayout(s,key)
    const next=s.otherDesktop
    if(from!==to&&next?.layout===to){
      const previous=layoutSnapshot(s,from)
      Object.assign(s,materialize(s.pages,next,to))
      const fields=/** @type {const} */ (['home','desktopPosition','desktopStyle','placements','widgetPages'])
      for(const field of fields)replaceField(s,next,field)
      s.otherDesktop=previous
    }else if(from!==to&&s.otherDesktopStyle?.layout===to){
      // An uninitialized local library has no page snapshot yet.
      const {desktopPosition,desktopStyle}=s.otherDesktopStyle
      s.otherDesktopStyle={layout:from,desktopPosition:s.desktopPosition,desktopStyle:s.desktopStyle}
      Object.assign(s,{desktopPosition,desktopStyle})
    }
    s.layout=layout
  }

  // Move ownership instead of copying a whole library. The clock and search
  // preferences follow each desktop, independently of the selected source.
  /** @param {LibraryState} s @param {string} from @param {string} to */
  function exchangeLibrary(s,from,to){
    if(from===to)return
    const stores=s.siteLibraries
    check(sourceFits(s,s.layout,from)&&stores&&Object.hasOwn(stores,to)&&!Object.hasOwn(stores,from))
    const next=stores[to]
    const previous=stores[from]={layout:treeLayout(s.layout),pages:s.pages,page:s.page}
    /** @type {Map<string,Omit<SiteDisplay,'layout'>>} */
    const preferences=new Map()
    // An old file copy can still recover the second preference from local.
    // Neither the file nor this fallback may take ownership of its sites.
    const legacy=!s.otherDesktop&&!s.otherDesktopStyle?stores.local?.otherDesktop:undefined
    for(const desk of [legacy,s.otherDesktopStyle,s.otherDesktop,s])if(desk?.desktopPosition&&desk.desktopStyle)preferences.set(treeLayout(desk.layout),
      {desktopPosition:desk.desktopPosition,desktopStyle:desk.desktopStyle})
    for(const key of libraryKeys){
      replaceField(previous,s,key)
      replaceField(s,next,key)
    }
    delete stores[to]
    s.layout=next.layout
    for(const desk of [s,s.otherDesktop])if(desk)Object.assign(desk,preferences.get(desk.layout))
    // A per-desktop file source has no second tree. Carry only the other
    // desktop's appearance until it can live on a normal snapshot again.
    const layout=otherLayout(s.layout),other=preferences.get(layout)
    if(!s.otherDesktop&&other)s.otherDesktopStyle=structuredClone({layout,...other})
    else delete s.otherDesktopStyle
  }
  /** @param {LibraryState} s @param {string} layout @param {string} key */
  function checkSource(s,layout,key){
    check(acceptsLayout(layout)&&sourceFits(s,layout,key)&&siteLibrary(s,key))
  }
  /** @param {LibraryState} s @param {string} layout @param {string} key */
  function mount(s,layout,key){
    exchangeLibrary(s,siteSource(s),key)
    switchTree(s,layout,key)
  }
  /** @param {LibraryState} s @param {string} layout @param {string} key */
  function setSiteSource(s,layout,key){
    checkSource(s,layout,key)
    if(layout===s.layout&&siteSource(s)!==key)mount(s,layout,key)
    if(key==='local')delete s.siteSources?.[layout]
    else (s.siteSources??={})[layout]=key
    if(layout==='directory'&&key!=='local')s.linkedBar=false
  }
  /** @param {LibraryState} s @param {string} layout */
  function switchLayout(s,layout){
    const key=siteSource(s,layout)
    checkSource(s,layout,key)
    mount(s,layout,key)
  }
  return {siteSource,siteLibrary,setSiteSource,fileSources,storageRecord,switchLayout,rememberLayout,
    acceptsLayout,sharedSource,isFileKey,isFileSource,sourceFits,maxBookRows,otherLayout}
}
if(typeof module!=='undefined')module.exports=createSiteLibraries
