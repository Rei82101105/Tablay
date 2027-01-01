// @ts-check
/**
 * @typedef {import('./site-libraries.js').SiteCheck} SiteCheck
 * @typedef {import('./site-libraries.js').SiteCatalog} SiteCatalog
 * @typedef {import('./site-libraries.js').SiteDisplay} SiteDisplay
 * @typedef {import('./site-libraries.js').SiteLayout} SiteLayout
 * @typedef {import('./site-libraries.js').SiteNode} SiteNode
 * @typedef {import('./site-libraries.js').SiteFolder} SiteFolder
 * @typedef {import('./site-libraries.js').SiteLibrary} SiteLibrary
 * @typedef {import('./site-libraries.js').LibraryState} LibraryState
 * @typedef {Record<string,unknown>} SiteInput
 * @typedef {Omit<SiteLayout,'layout'> & {page?:number}} SiteTree
 * @typedef {import('./site-libraries.js').SiteFields & {items?:SiteNode[],url?:string,id?:string,include?:boolean,description?:string}} SiteDraft
 * @typedef {{ids:Set<string>,links:Set<string>}} SiteReferences
 * @typedef {{siteVisibility?:boolean}} SiteRepairs
 * @typedef {{catalog:ReadonlySet<string>,decode?:(tuple:unknown[])=>SiteInput,everywhere?:SiteInput,refs?:never,repairs:SiteRepairs}} SiteReadOptions
 * @typedef {(value:unknown)=>value is string} SiteStringTest
 * @typedef {object} SiteReaderPolicy
 * @property {SiteCheck} check
 * @property {SiteStringTest} nameOK
 * @property {SiteStringTest} idOK
 * @property {SiteStringTest} web
 * @property {number} backupLimit
 * @property {(rows:unknown,pages:SiteFolder[],ids:Set<string>)=>unknown[]} validatePlacements
 * @property {(input:SiteInput)=>Omit<SiteDisplay,'layout'>} readDesktopStyle
 */

// Restore into new objects. Neither the caller's current library nor a
// partially decoded backup should become visible if a later source fails.
/** @param {SiteReaderPolicy} policy @param {ReturnType<typeof import('./site-libraries.js')>} libraries */
function createSiteReader(policy,libraries){
  const {nameOK,idOK,web,backupLimit,validatePlacements,readDesktopStyle}=policy
  /** @type {SiteCheck} */
  const check=policy.check
  /** @param {unknown} value @returns {value is SiteInput} */
  const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value)
  const {acceptsLayout,sharedSource,isFileKey,isFileSource,sourceFits,siteSource,siteLibrary,maxBookRows,otherLayout}=libraries

  // Validate the source catalog before using it to interpret compact rows.
  // Two desktops may have independent copies of the same file.
  /** @param {SiteInput} data */
  function readSources(data){
    check(acceptsLayout(data.layout))
    /** @type {SiteCatalog} */
    const out={layout:data.layout}
    if(data.fileSources!==undefined){
      check(object(data.fileSources))
      out.fileSources={}
      const seen=new Set()
      for(const [key,book] of Object.entries(data.fileSources)){
        check(isFileKey(key)&&object(book)&&acceptsLayout(book.layout)&&idOK(book.id)&&nameOK(book.name))
        const source=book.layout+'/'+book.id
        check(!seen.has(source))
        seen.add(source)
        out.fileSources[key]={id:book.id,layout:book.layout,name:book.name}
      }
    }
    if(data.siteSources!==undefined){
      check(object(data.siteSources))
      out.siteSources={}
      for(const [layout,key] of Object.entries(data.siteSources)){
        check(acceptsLayout(layout)&&key!=='local'&&sourceFits(out,layout,key))
        out.siteSources[layout]=key
      }
    }
    return out
  }

  // storageRecord shares a [name,url] table between file copies. The total
  // expansion budget spans the whole record, including inactive libraries.
  /** @param {unknown} rows @param {SiteCatalog['fileSources']} files @returns {SiteReadOptions['decode']} */
  function bookDecoder(rows,files){
    if(rows===undefined)return
    check(files&&Array.isArray(rows)&&rows.length<=maxBookRows)
    for(const row of rows)check(Array.isArray(row)&&row.length===2&&nameOK(row[0])&&web(row[1]))
    const table=/** @type {[string,string][]} */ (rows)
    let expanded=0
    return tuple=>{
      const [uid,index,slot]=tuple
      check(tuple.length===3&&typeof index==='number'&&Number.isSafeInteger(index)&&index>=0&&index<table.length)
      const [name,url]=table[index]
      expanded+=name.length+url.length
      check(expanded<=backupLimit)
      return {uid,name,url,slot:slot??undefined}
    }
  }

  /** @param {SiteInput} x @param {SiteDraft} y @param {number} depth */
  function readGeometry(x,y,depth){
    for(const k of /** @type {const} */ (['capacity','slot']))if(x[k]!==undefined){
      const value=x[k]
      check(typeof value==='number'&&Number.isInteger(value)&&value>=0&&value<=20000)
      y[k]=value
    }
    if(x.anchor!==undefined){
      const a=x.anchor
      check(depth===1&&Array.isArray(a)&&a.length===3&&a.every(Number.isInteger))
      check(a[0]>0&&a[0]<=16&&a[1]>0&&a[1]<=10&&a[2]>=0&&a[2]<=20000*a[0]*a[1])
      y.anchor=a.slice()
    }
    if(x.pos!==undefined){
      check(Array.isArray(x.pos)&&x.pos.length===2&&x.pos.every(v=>Number.isFinite(v)&&v>=0&&v<=1))
      y.pos=x.pos.slice()
      if(depth===1&&x.desktopCell!==undefined){
        const cell=x.desktopCell
        check(Array.isArray(cell)&&cell.length===2&&cell.every(v=>Number.isSafeInteger(v)&&v>=0))
        check(cell[0]<=20000&&cell[1]<=40000)
        y.desktopCell=cell.slice()
        if(x.desktopCols!==undefined){
          check(typeof x.desktopCols==='number'&&Number.isSafeInteger(x.desktopCols)&&x.desktopCols>cell[0]&&x.desktopCols<=20001)
          y.desktopCols=x.desktopCols
        }
      }
      if(depth===1&&x.posHeight!==undefined){
        check(typeof x.posHeight==='number'&&Number.isSafeInteger(x.posHeight)&&x.posHeight>0&&x.posHeight<=5000000)
        y.posHeight=x.posHeight
      }
    }
  }
  /** @param {SiteInput} x @param {SiteDraft} y */
  function readPage(x,y){
    if(x.toolbar===true)y.toolbar=true
    if(x.autoArrange!==undefined){
      check(typeof x.autoArrange==='boolean')
      if(x.autoArrange)y.autoArrange=true
    }
    if(x.freeHeight!==undefined){
      check(typeof x.freeHeight==='number'&&Number.isSafeInteger(x.freeHeight)&&x.freeHeight>0&&x.freeHeight<=5000000)
      y.freeHeight=x.freeHeight
    }
  }
  /** @param {SiteInput} x @param {SiteDraft} y */
  function readBookmark(x,y){
    check(typeof x.bookmarkId==='string'&&/^[\w-]{1,128}$/.test(x.bookmarkId))
    y.bookmarkId=x.bookmarkId
    if(x.bookmarkSource!==undefined){
      check(idOK(x.bookmarkSource))
      y.bookmarkSource=x.bookmarkSource
    }
    if(x.bookmarkFolder!==undefined){
      check(x.items&&nameOK(x.bookmarkFolder))
      y.bookmarkFolder=x.bookmarkFolder
    }
  }
  /** @param {SiteInput} x @param {SiteDraft} y @param {ReadonlySet<string>} catalog */
  function readSite(x,y,catalog){
    check(web(x.url)||(x.url===''&&x.id))
    y.url=x.url
    if(typeof x.description==='string'&&x.description.trim())y.description=x.description.trim().slice(0,256)
    if(x.id){
      check(typeof x.id==='string'&&catalog.has(x.id))
      y.id=x.id
    }
    if(x.include===false)y.include=false
  }
  /** @param {SiteInput} data @param {SiteTree} out @param {Set<string>} ids @param {SiteInput} [everywhere] */
  function readPageTargets(data,out,ids,everywhere){
    const home=data.home
    if(object(home)&&typeof home.uid==='string'&&out.pages.some(p=>p.uid===home.uid)){
      // Previous builds saved the element's DOMTokenList as {"0":"2"}.
      let part=home.part
      const first=Array.isArray(part)?part[0]:object(part)?part['0']:undefined
      if(typeof first==='string'&&/^\d+$/.test(first))part=Number(first)
      check(typeof part==='number'&&Number.isInteger(part)&&part>=0&&part<=20000)
      out.home={uid:home.uid,part}
    }
    if(data.placements!==undefined)out.placements=validatePlacements(data.placements,out.pages,ids)
    if(data.widgetPages!==undefined){
      check(object(data.widgetPages))
      for(const id of ['clock','search','brand']){
        const target=data.widgetPages[id]
        if(target===undefined||everywhere?.[id+'Everywhere'])continue
        check(object(target)&&typeof target.uid==='string'&&typeof target.part==='number'&&Number.isInteger(target.part)&&target.part>=0&&target.part<=20000)
        if(out.pages.some(p=>p.uid===target.uid))(out.widgetPages??={})[id]={uid:target.uid,part:target.part}
      }
    }
  }

  // A snapshot has its own folder structure. Its leaves are IDs and
  // positions only. A deleted link may still be referenced, but a live
  // link can never masquerade as a folder or an existing widget.
  /** @param {SiteInput} data @param {SiteReadOptions|{refs:SiteReferences,catalog?:never,decode?:never,everywhere?:never,repairs:SiteRepairs}} options */
  function readLayout(data,{catalog,decode,refs,everywhere,repairs}){
    /** @type {Set<string>} */
    const ids=new Set()
    /** @type {Set<string>|undefined} */
    const links=!refs&&data.otherDesktop!==undefined?new Set():undefined
    /** @param {unknown} x @param {number} depth @returns {SiteNode} */
    function member(x,depth){
      if(Array.isArray(x)){
        check(depth&&decode&&!refs)
        x=decode(x)
      }
      check(depth<12&&object(x)&&idOK(x.uid)&&!ids.has(x.uid)&&ids.size<10000)
      if(!depth)check(Array.isArray(x.items)&&(x.name===undefined||nameOK(x.name)))
      else if(!refs||x.items)check(nameOK(x.name))
      ids.add(x.uid)
      /** @type {SiteDraft} */
      const y={uid:x.uid}
      if(typeof x.name==='string'&&(!refs||x.items))y.name=x.name
      if(!depth)readPage(x,y)
      else if((!refs||x.items)&&x.bookmarkId!==undefined)readBookmark(x,y)
      if(x.items){
        check(Array.isArray(x.items)&&!refs?.links.has(x.uid))
        if(depth&&x.largeFolder===true)y.largeFolder=true
        y.items=x.items.map(t=>member(t,depth+1))
      }else if(refs){
        check(!refs.ids.has(x.uid)||refs.links.has(x.uid))
      }else{
        readSite(x,y,catalog)
        links?.add(x.uid)
      }
      readGeometry(x,y,depth)
      // The 0.9.0 Start editor wrote "tiles", which never affected pinning.
      // Discard only that marker. All other unknown values remain invalid.
      if((!refs||x.items)&&x.hidden!==undefined){
        if(x.hidden==='tiles')repairs.siteVisibility=true
        else{
          check(x.hidden==='tablet'||x.hidden==='directory'||x.hidden==='both')
          y.hidden=x.hidden
        }
      }
      return y
    }
    check(Array.isArray(data.pages)&&data.pages.length>0&&data.pages.length<=250)
    // member enforces that every root is a folder.
    /** @type {SiteTree} */
    const out={pages:/** @type {SiteFolder[]} */ (data.pages.map(p=>member(p,0)))}
    if(!refs){
      check(typeof data.page==='number'&&Number.isInteger(data.page)&&out.pages[data.page])
      out.page=data.page
    }
    readPageTargets(data,out,ids,everywhere)
    return {tree:out,refs:links?{ids,links}:undefined}
  }

  /** @param {SiteInput} data @param {SiteReadOptions} options @returns {SiteLibrary} */
  function readLibrary(data,options){
    const {tree,refs}=readLayout(data,options)
    check(typeof data.layout==='string'&&tree.page!==undefined)
    /** @type {SiteLibrary} */
    const out={layout:data.layout,...tree,page:tree.page}
    if(data.initialized===true)out.initialized=true
    if(data.barOnly===true)out.barOnly=true
    if(data.siteStamp!==undefined){
      check(typeof data.siteStamp==='string'&&data.siteStamp.length<=backupLimit)
      out.siteStamp=data.siteStamp
    }
    if(data.otherDesktop!==undefined){
      const d=data.otherDesktop
      check(refs&&object(d)&&(d.layout==='directory'||d.layout==='tablet'))
      out.otherDesktop={layout:d.layout,...readDesktopStyle(d),...readLayout(d,{refs,repairs:options.repairs}).tree}
    }
    return out
  }

  /** @param {unknown} data @param {ReadonlySet<string>} catalog @param {SiteRepairs} [repairs] */
  return function readSiteLibraries(data,catalog,repairs={}){
    check(object(data))
    const sources=readSources(data)
    const unpack=bookDecoder(data.bookRows,sources.fileSources)
    const active=siteSource(sources)
    const decode=isFileSource(sources,active)?unpack:undefined
    /** @type {LibraryState} */
    const out=readLibrary(data,{catalog,decode,everywhere:data,repairs})
    Object.assign(out,sources)
    if(data.otherDesktopStyle!==undefined&&!out.otherDesktop){
      const d=data.otherDesktopStyle,layout=otherLayout(out.layout)
      check(object(d)&&d.layout===layout)
      out.otherDesktopStyle={layout,...readDesktopStyle(d)}
    }
    if(data.siteLibraries!==undefined){
      check(object(data.siteLibraries))
      out.siteLibraries={}
      for(const [key,lib] of Object.entries(data.siteLibraries)){
        const file=isFileSource(sources,key)
        check((sharedSource(key)||file)&&key!==active&&object(lib)&&(lib.layout==='directory'||lib.layout==='tablet'))
        out.siteLibraries[key]=readLibrary(lib,{catalog,decode:file?unpack:undefined,repairs})
      }
    }
    for(const key of ['local',...Object.values(out.siteSources||{}),...Object.keys(out.fileSources||{})])check(siteLibrary(out,key))
    return out
  }
}
if(typeof module!=='undefined')module.exports=createSiteReader
