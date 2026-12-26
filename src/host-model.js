const Core = (() => {
  const {uid,web,template,query,check,nameOK,idOK,target,defaults,validateEngines,wallpapers,defaultWallpaper,
    palettes,legacyWalls,newBrand,marks,backupLimit,canImport,backupText,mergeMinimalLists}=
    typeof module==='undefined'?TablayBase:require('../kernel/base.js')
  // A search endpoint is not necessarily a site's home. Only map explicit hosts.
  const hosts = {
    github:'github.com',stackoverflow:'stackoverflow.com',juejin:'juejin.cn',mdn:'developer.mozilla.org',
    npm:'www.npmjs.com',google:'www.google.com',bing:'www.bing.com',baidu:'www.baidu.com',
    zhihu:'www.zhihu.com',xiaohongshu:'www.xiaohongshu.com',douban:'www.douban.com',
    bilibili:'www.bilibili.com',youtube:'www.youtube.com',taobao:'www.taobao.com',jd:'www.jd.com',
    tmall:'www.tmall.com',scholar:'scholar.google.com',arxiv:'arxiv.org',cnki:'www.cnki.net',
    wanfang:'www.wanfangdata.com.cn',cqvip:'www.cqvip.com',baiduxueshu:'xueshu.baidu.com',
    wikipedia:'zh.wikipedia.org',pinterest:'www.pinterest.com',steam:'store.steampowered.com',
    spotify:'open.spotify.com',zenodo:'zenodo.org'
  }
  const home=id=>Object.hasOwn(hosts,id)?'https://'+hosts[id]+'/':''
  const hostIds=new Map(Object.entries(hosts).map(([id,host])=>[host.replace(/^www\./,''),id]))
  const identify=url=>hostIds.get(new URL(url).hostname.replace(/^www\./,''))
  // Both positions are the centre of a widget as a percentage of the viewport.
  const minimalRanges={
    clockX:[0,100,50],clockY:[0,100,22],searchX:[0,100,50],searchY:[0,100,32],
    timeSize:[32,240,72],dateSize:[10,56,14],searchWidth:[280,2048,600],searchHeight:[38,100,46]
  }
  const fontNames={system:'系统默认',light:'轻盈',sans:'无衬线',serif:'衬线',mono:'等宽',kai:'楷体',custom:'本机字体'}
  function minimalDefaults(){
    const values=Object.fromEntries(Object.entries(minimalRanges).map(([key,r])=>[key,r[2]]))
    return {...values,timeFont:'system',dateFont:'system',timeFamily:'',dateFamily:''}
  }
  const positionOf=({clockX,clockY,searchX,searchY})=>({clockX,clockY,searchX,searchY})
  const clockStyleOf=({timeSize,dateSize,timeFont,dateFont,timeFamily,dateFamily})=>
    ({timeSize,dateSize,timeFont,dateFont,timeFamily,dateFamily})
  const styleOf=style=>({...clockStyleOf(style),searchWidth:style.searchWidth,searchHeight:style.searchHeight})
  const desktopDefaults=()=>({clockX:50,clockY:14,searchX:50,searchY:24})
  const validFamily=name=>typeof name==='string'&&/^[\p{L}\p{N}\p{M} _.-]{0,80}$/u.test(name)
  function validateMinimal(data){
    check(data&&typeof data==='object'&&!Array.isArray(data))
    const out=minimalDefaults()
    for(const [key,[min,max]] of Object.entries(minimalRanges)){
      if(data[key]===undefined)continue
      check(Number.isInteger(data[key])&&data[key]>=min&&data[key]<=max)
      out[key]=data[key]
    }
    for(const part of ['time','date']){
      const font=part+'Font',family=part+'Family'
      if(data[font]!==undefined){
        check(typeof data[font]==='string'&&Object.hasOwn(fontNames,data[font]))
        out[font]=data[font]
      }
      if(data[family]!==undefined){
        check(validFamily(data[family]))
        out[family]=data[family]
      }
    }
    return out
  }
  const suggestTabs=['words','engines','groups']
  const {plugins:knownPlugins}=typeof module==='undefined'?TablayPlugins:require('./plugins.js')
  const edition=typeof document!=='undefined'&&document.documentElement.dataset.edition
  const via=edition==='via'
  const fullEdition=typeof TablayBundle!=='undefined'&&TablayBundle.fullEdition===true
  const plugins=knownPlugins
  const byPlugin=new Map(plugins.map(m=>[m.id,m]))
  const desktops=plugins.filter(m=>m.layout)
  const desktopFor=layout=>desktops.find(m=>m.layout===layout)
  const pluginKeys=Object.freeze(Object.fromEntries(knownPlugins.map(m=>[m.id,Object.freeze(Object.keys(m.defaults))])))
  // Older saves store switches on the root. Missing code must never be
  // enabled by those switches. Only shipped modules participate in dispatch.
  const legacySwitches={phoneEnabled:false,directory:false,clock:false,date:false,omni:false,bookmarks:false,music:false,wallpaper:false}
  const pluginDefaults=Object.assign({},legacySwitches,...knownPlugins.map(m=>m.defaults))
  const absentSwitches=Object.keys(legacySwitches).filter(key=>!Object.values(pluginKeys).some(keys=>keys.includes(key)))
  const archived=typeof TablayBundle==='undefined'?[]:TablayBundle.archived
  const knownLayout=id=>desktopFor(id)||archived.some(meta=>meta.layout===id)||id==='tablet'||id==='directory'
  if(via&&byPlugin.has('bookmarks'))pluginDefaults.bookmarks=true
  // An explicit reinstall on disk supersedes a removal from an earlier copy.
  // An ordinary update keeps this identity, so local choices stay intact.
  const installTokens=typeof TablayBundle==='undefined'?undefined:TablayBundle.installTokens
  function removed(data){
    const ids=Array.isArray(data?.uninstalled)?[...data.uninstalled]:[]
    if(data?.phoneEnabled===undefined&&ids.includes('full')&&!ids.includes('directory'))ids.push('directory')
    return ids.filter(id=>typeof id==='string'&&Object.hasOwn(pluginKeys,id)&&(!installTokens?.[id]||installTokens[id]===data.installTokens?.[id]))
  }
  const installed=(s,id)=>byPlugin.has(id)&&!s.uninstalled?.includes(id)
  const active=(s,id)=>installed(s,id)&&pluginKeys[id].some(key=>s[key])&&byPlugin.get(id).requires.every(key=>active(s,key))
  const layouts=s=>desktops.filter(m=>active(s,m.id))
  const canView=(s,layout)=>active(s,desktopFor(layout)?.id)
  function depends(id,on){
    return byPlugin.get(id)?.requires.some(dep=>dep===on||depends(dep,on))
  }
  function affected(s,id){
    return plugins.filter(m=>installed(s,m.id)&&depends(m.id,id))
  }
  function writeSwitch(s,id,on){
    if(id==='clock'){
      if(!on&&(s.clock||s.date))s.clockDisplay=s.clock&&s.date?'both':s.clock?'clock':'date'
      s.clock=on&&s.clockDisplay!=='date'
      s.date=on&&s.clockDisplay!=='clock'
    }else for(const key of pluginKeys[id])s[key]=on
  }
  function setEnabled(s,id,on){
    if(!installed(s,id)||typeof on!=='boolean')return false
    if(on){
      if(!byPlugin.get(id).requires.every(key=>installed(s,key)))return false
      for(const key of byPlugin.get(id).requires)if(!active(s,key))setEnabled(s,key,true)
    }
    writeSwitch(s,id,on)
    enforcePlugins(s)
    return true
  }
  function setInstalled(s,id,on){
    if(!byPlugin.has(id)||typeof on!=='boolean'||installed(s,id)===on)return false
    if(on){
      for(const key of byPlugin.get(id).requires)setInstalled(s,key,true)
      s.uninstalled=s.uninstalled.filter(key=>key!==id)
      writeSwitch(s,id,false)
    }else{
      for(const m of [...affected(s,id).reverse(),byPlugin.get(id)]){
        writeSwitch(s,m.id,false)
        s.uninstalled.push(m.id)
      }
    }
    enforcePlugins(s)
    return true
  }
  // Only the active tree owns websites. The other layout keeps folder structure
  // and geometry, with site IDs instead of copies of names, URLs or search data.
  const treeLayout=layout=>layout==='directory'?'directory':'tablet'
  function layoutSnapshot(s,layout){
    function project(item){
      if(item.items)return {...item,items:item.items.map(project)}
      const ref={uid:item.uid}
      for(const key of ['slot','anchor','pos'])if(item[key]!==undefined)ref[key]=item[key]
      return ref
    }
    const {home,desktopPosition,desktopStyle,placements,widgetPages}=s
    return structuredClone({layout,pages:s.pages.map(project),home,desktopPosition,desktopStyle,
      ...(layout==='tablet'?{placements,widgetPages}:{})})
  }
  function rememberLayout(s){
    if(!s.initialized||s.otherDesktop)return
    s.otherDesktop=layoutSnapshot(s,treeLayout(s.layout)==='tablet'?'directory':'tablet')
  }
  // Each source owns its sites and both layout snapshots. Only the active
  // one is mounted at the root so normal desktop edits still use one tree.
  const sourceNames=['local','auto','manual']
  const siteSource=(s,layout=s.layout)=>s.siteSources?.[layout]||'local'
  const libraryKeys=['pages','page','home','placements','widgetPages','otherDesktop','initialized','siteStamp','barOnly']
  function siteLibrary(s,key){
    return siteSource(s)===key?s:s.siteLibraries?.[key]
  }
  function exchangeLibrary(s,from,to){
    if(from===to)return
    const stores=s.siteLibraries??={}
    const next=stores[to]
    check(next&&!stores[from])
    const previous=stores[from]={layout:treeLayout(s.layout)}
    const preferences=new Map()
    for(const desk of [s,s.otherDesktop])if(desk)preferences.set(treeLayout(desk.layout),
      {desktopPosition:desk.desktopPosition,desktopStyle:desk.desktopStyle})
    for(const key of libraryKeys){
      if(s[key]!==undefined)previous[key]=s[key]
      if(next[key]!==undefined)s[key]=next[key]
      else delete s[key]
    }
    delete stores[to]
    s.layout=next.layout
    for(const desk of [s,s.otherDesktop])if(desk)Object.assign(desk,preferences.get(desk.layout))
  }
  function setSiteSource(s,layout,key){
    check(knownLayout(layout)&&sourceNames.includes(key)&&siteLibrary(s,key))
    const current=siteSource(s)
    if(layout===s.layout&&current!==key){
      exchangeLibrary(s,current,key)
      switchTree(s,layout)
    }
    if(key==='local')delete s.siteSources?.[layout]
    else (s.siteSources??={})[layout]=key
    if(layout==='directory'&&key!=='local')s.linkedBar=false
  }
  function switchLayout(s,layout){
    exchangeLibrary(s,siteSource(s),siteSource(s,layout))
    switchTree(s,layout)
  }
  function switchTree(s,layout){
    const from=treeLayout(s.layout),to=treeLayout(layout)
    rememberLayout(s)
    const next=s.otherDesktop
    if(from!==to&&next?.layout===to){
      const previous=layoutSnapshot(s,from)
      const sites=new Map(),parents=new Map()
      function collect(parent){
        for(const child of parent.items){
          if(child.items)collect(child)
          else{
            const {slot,anchor,pos,...site}=child
            sites.set(site.uid,site)
            parents.set(site.uid,parent.uid)
          }
        }
      }
      s.pages.forEach(collect)
      const containers=new Map()
      function restore(folder){
        check(!sites.has(folder.uid))
        const items=[]
        containers.set(folder.uid,items)
        for(const ref of folder.items){
          if(ref.items)items.push(restore(ref))
          else if(sites.has(ref.uid)){
            items.push({...sites.get(ref.uid),...ref})
            sites.delete(ref.uid)
          }
        }
        return {...folder,items}
      }
      const pages=next.pages.map(restore)
      // Newly imported toolbars retain their folders. Never import a moved
      // website twice or recreate a deleted site from a stale layout reference.
      for(const page of s.pages)if(page.toolbar&&!containers.has(page.uid)&&pages.length<250){
        function incoming(folder){
          const items=[]
          for(const child of folder.items){
            if(child.items){
              if(containers.has(child.uid))continue
              const group=incoming(child)
              if(group.items.length)items.push({...group,slot:items.length})
            }else if(sites.has(child.uid)){
              items.push({...sites.get(child.uid),slot:items.length})
              sites.delete(child.uid)
            }
          }
          return {...folder,items}
        }
        const added=incoming(page)
        if(added.items.length)pages.push(added)
      }
      const home=Math.max(0,pages.findIndex(p=>p.uid===next.home?.uid))
      const slots=new Map()
      for(const [id,site] of sites){
        const items=containers.get(parents.get(id))||pages[home].items
        if(to==='tablet'){
          if(!slots.has(items))slots.set(items,{used:new Set(items.map(x=>x.slot)),next:0})
          const cursor=slots.get(items)
          while(cursor.used.has(cursor.next))cursor.next++
          site.slot=cursor.next++
        }
        items.push(site)
      }
      s.pages=pages
      s.page=home
      for(const key of ['home','desktopPosition','desktopStyle','placements','widgetPages']){
        if(next[key]!==undefined)s[key]=next[key]
        else delete s[key]
      }
      s.otherDesktop=previous
    }
    s.layout=layout
  }
  function enforcePlugins(s){
    for(const key of absentSwitches)s[key]=false
    for(const m of knownPlugins){
      if(installed(s,m.id)&&m.requires.some(key=>!installed(s,key)))s.uninstalled.push(m.id)
      if(!installed(s,m.id)||m.requires.some(key=>!active(s,key)))for(const key of pluginKeys[m.id])s[key]=false
    }
    if((via||!installed(s,'bookmarks'))&&s.siteSources){
      for(const layout of Object.keys(s.siteSources))setSiteSource(s,layout,'local')
    }
    if(via){
      s.suggestSource='local'
      s.desktopSearch=s.linkedBar=s.onlineIcons=false
      delete s.barOnly
    }
    if(!canView(s,s.layout)){
      s.full=false
      switchLayout(s,layouts(s)[0]?.layout||'tablet')
    }
    if(s.returnLayout&&(!s.full||s.layout===s.returnLayout||!canView(s,s.returnLayout)))delete s.returnLayout
    return s
  }
  const placementSizes={clock:['timeSize','dateSize'],search:['searchWidth','searchHeight'],brand:['size'],music:[],calendar:[]}
  // A desktop can be temporarily unavailable or absent from this edition.
  // Validate its ID here and resolve plugin availability only on use.
  function validateWidgetTargets(data,type){
    check(data&&typeof data==='object'&&!Array.isArray(data))
    if(type)check(type==='brand'||type==='clock')
    const result={}
    for(const [key,value] of Object.entries(data)){
      const [layout,widget]=type?['tablet',key]:key.split('.')
      check(type||(['minimal','directory'].includes(layout)&&key===layout+'.'+widget))
      check(widget==='clock'?type!=='brand':type!=='clock'&&marks.includes(widget))
      check(value===false||idOK(value)&&/^[a-z][a-z0-9-]*$/.test(value)&&value!==layout)
      result[key]=value
    }
    return result
  }
  const placementFlags={clock:['use24','seconds'],calendar:['sundayStart'],music:['compact']}
  function validatePlacements(rows,pages,ids=new Set()){
    check(Array.isArray(rows)&&rows.length<=10000)
    const known=new Set(pages.map(p=>p.uid)),result=[]
    for(const row of rows){
      check(row&&idOK(row.uid)&&!ids.has(row.uid)&&idOK(row.page))
      const {uid,type,page,part,x,y}=row
      ids.add(uid)
      check(Number.isInteger(part)&&part>=0&&part<=20000)
      check([x,y].every(n=>Number.isFinite(n)&&n>=0&&n<=100))
      check(typeof type==='string'&&Object.hasOwn(placementSizes,type))
      const item={uid,type,page,part,x,y}
      if(row.widgetTargets!==undefined)item.widgetTargets=validateWidgetTargets(row.widgetTargets,type)
      if(type==='brand'){
        check(marks.includes(row.mode))
        item.mode=row.mode
      }else if(type==='calendar'){
        check(row.mode==='week'||row.mode==='month')
        item.mode=row.mode
      }
      if(type==='clock'&&row.clockDisplay!==undefined){
        check(['both','clock','date'].includes(row.clockDisplay))
        item.clockDisplay=row.clockDisplay
      }
      for(const key of placementFlags[type]||[]){
        if(row[key]===undefined)continue
        check(typeof row[key]==='boolean')
        item[key]=row[key]
      }
      for(const key of placementSizes[type]){
        if(row[key]===undefined)continue
        const [min,max]=key==='size'?[24,200]:minimalRanges[key]
        check(Number.isInteger(row[key])&&row[key]>=min&&row[key]<=max)
        item[key]=row[key]
      }
      // Never re-home a widget whose desktop was deleted.
      if(known.has(page)&&!(via&&type==='music'))result.push(item)
    }
    return result
  }
  const tileHidden=(item,layout)=>item?.hidden==='both'||item?.hidden===layout
  function setTileHidden(item,layout,hide){
    const other=layout==='tablet'?'directory':'tablet'
    if(tileHidden(item,other))item.hidden=hide?'both':other
    else if(hide)item.hidden=layout
    else delete item.hidden
  }
  // Only registered shortcuts can be toggled. Settings is always reachable.
  const menuItems=Object.freeze({
    deskModes:'桌面模式',editMode:'编辑模式',add:'添加',switchMode:'一键切换极简与桌面',
    quickFolder:'新建文件夹',newPage:'新建桌面',setHome:'设为主屏',deletePage:'删除或清空页面',
    tidyDesktop:'自动整理当前桌面',gridMode:'切换图标排列',
    connectToolbar:'编辑收藏夹栏原件',importToolbar:'导入收藏夹栏',bookmarks:'书签管理',multi:'多选搜索'
  })
  const directoryStyles=Object.freeze({经典横排:'rows',分组平铺:'groups',双栏卡片:'cards',图标平铺:'icons'})
  const iconStyles=Object.freeze({柔和:'soft',磁贴:'glass',原生:'native'})
  const defaultMenu=Object.freeze(['deskModes','editMode','add',...(via?['bookmarks']:[])])
  const initial=()=>enforcePlugins({schemaVersion:1,menuItems:[...defaultMenu],hiddenWidgets:[],brand:newBrand(),tabletBrand:newBrand(),directoryBrand:newBrand(),full:via,...pluginDefaults,...(installTokens?{installTokens}:{}),uninstalled:[],engineOptions:[...defaults],suggestTabs:[...suggestTabs],hiddenTabs:[],suggestSource:'local',suggestRows:6,minimal:minimalDefaults(),desktopPosition:desktopDefaults(),desktopStyle:styleOf(minimalDefaults()),motion:true,mode:defaultWallpaper,snapGrid:true,limitWidth:true,iconSpacing:'balanced',iconStyle:'soft',directoryStyle:'rows',showLabels:true,gridColumns:0,gridRows:0,allowRepeats:true,bookmarkRepeats:true,linkedBar:false,onlineIcons:fullEdition,shade:12,use24:true,seconds:false,large:false,layout:'tablet',
    windowsSettings:false,pinSettings:false,clockEverywhere:false,searchEverywhere:false,brandEverywhere:false,horizontal:true,dotsLeft:false,enhanceIcons:false,desktopSearch:false,basicSuggestions:true,engine:'browser',page:0,pages:[{uid:uid(),items:[]}],custom:[]})
  function entry(e,slot){return {uid:uid(),name:e.name,id:e.id,url:home(e.id),slot}}
  function folder(g,catalog,slot){
    return {uid:uid(),name:g.name,slot,items:g.ids.map((id,i)=>entry(catalog[id],i))}
  }
  function seed(s,catalog,groups){
    if(s.pages.some(p=>p.items.length))return
    const first=['github','bilibili','zhihu','youtube','scholar','xiaohongshu','douban']
    s.pages[0].items=first.map((id,i)=>entry(catalog[id],i))
    for(const id of ['coding','papers','shopping']){
      s.pages[0].items.push(folder(groups.find(g=>g.id===id),catalog,s.pages[0].items.length))
    }
    for(const id of ['mdn','npm','wikipedia']) s.pages[0].items.push(entry(catalog[id],s.pages[0].items.length))
    s.pages.push({uid:uid(),items:['scholar','arxiv','cnki','wanfang','zenodo','baiduxueshu'].map((id,i)=>entry(catalog[id],i))})
  }
  function newerConfig(){
    return Object.assign(Error('配置来自较新的版本或包含未知插件，请更新 Tablay 后再试。原数据已保留。'),{code:'NEWER_CONFIG'})
  }
  // Optional modules validate their own fields when present.
  const adapters=[]
  function validate(data,catalog,current){
    if(Number.isInteger(data?.kernelVersion)&&data.kernelVersion>1)throw newerConfig()
    check(data?.kernelVersion===undefined||data.kernelVersion===1)
    if(Number.isInteger(data?.schemaVersion)&&data.schemaVersion>1)throw newerConfig()
    check(data?.schemaVersion===1)
    // Check the original storage record before filling in defaults. In
    // particular, a kernel save can predate the new installation identity.
    const storedRemoved=removed(data)
    const out=initial(), all=new Set(Object.keys(catalog))
    // A new Full profile opts in. Loading an old profile without a choice
    // must not silently enable requests to the user's bookmarked domains.
    if(data.onlineIcons===undefined&&data.kernelVersion!==1)out.onlineIcons=false
    if(data.kernelVersion===1){
      const minimalOnly=data.pages===undefined
      const previous=minimalOnly&&current?current:out
      data={...previous,...data,minimal:{...previous.minimal,...data.minimal},full:false}
      if(minimalOnly)mergeMinimalLists(data,previous)
    }
    for(const k of ['allowRepeats','bookmarkRepeats','linkedBar','windowsSettings','pinSettings','clockEverywhere','searchEverywhere','brandEverywhere','horizontal','dotsLeft','enhanceIcons','desktopSearch','basicSuggestions','motion','music','onlineIcons','snapGrid','limitWidth','use24','seconds','large','showLabels']){
      if(data[k]!==undefined){check(typeof data[k]==='boolean');out[k]=data[k]}
    }
    if(data.bookmarkRepeats===undefined)out.bookmarkRepeats=out.allowRepeats
    for(const [key,min,max] of [['gridColumns',4,16],['gridRows',3,10]]){
      const n=data[key]??0
      check(Number.isInteger(n)&&(n===0||n>=min&&n<=max))
      out[key]=n
    }
    if(data.iconStyle!==undefined){
      check(Object.values(iconStyles).includes(data.iconStyle))
      out.iconStyle=data.iconStyle
    }
    if(data.iconSpacing!==undefined){
      check(['compact','balanced','wide'].includes(data.iconSpacing))
      out.iconSpacing=data.iconSpacing
    }
    for(const k of ['shade','breezeShade','silverShade']){
      if(data[k]===undefined)continue
      check(Number.isInteger(data[k])&&data[k]>=0&&data[k]<=70)
      out[k]=data[k]
    }
    if(data.menuItems!==undefined){
      const keys=data.menuItems
      check(Array.isArray(keys)&&keys.length<=Object.keys(menuItems).length&&keys.every(k=>typeof k==='string'&&Object.hasOwn(menuItems,k)))
      out.menuItems=[...new Set(keys)]
      if(via)out.menuItems=out.menuItems.filter(k=>!['multi','importToolbar','connectToolbar'].includes(k))
    }
    if(data.hiddenWidgets!==undefined){
      const keys=data.hiddenWidgets
      check(Array.isArray(keys)&&keys.length<=512&&keys.every(k=>typeof k==='string'&&/^[a-z][a-z0-9-]{0,47}\.[a-z][a-z0-9-]{0,47}$/.test(k)))
      out.hiddenWidgets=[...new Set(keys)]
    }
    for(const key of ['brand','tabletBrand','directoryBrand']){
      if(data[key]===undefined)continue
      const {mode,x,y,size}=data[key]||{}
      check(['hidden',...marks].includes(mode)||key==='brand'&&['default','auto'].includes(mode))
      check([x,y,size].every(Number.isInteger)&&x>=0&&x<=100&&y>=0&&y<=100&&size>=24&&size<=200)
      out[key]={mode,x,y,size}
    }
    if(data.directoryStyle!==undefined){
      check(Object.values(directoryStyles).includes(data.directoryStyle))
      out.directoryStyle=data.directoryStyle
    }
    if(data.directoryWidth!==undefined){
      check(Number.isInteger(data.directoryWidth)&&data.directoryWidth>=320&&data.directoryWidth<=32768)
      out.directoryWidth=data.directoryWidth
    }
    for(const key of ['suggestTabs','hiddenTabs']){
      const ids=data[key]
      if(ids===undefined)continue
      check(Array.isArray(ids)&&ids.length===new Set(ids).size&&ids.every(id=>suggestTabs.includes(id)))
      if(key==='suggestTabs')check(ids.length===suggestTabs.length)
      out[key]=ids.slice()
    }
    if(data.suggestSource!==undefined){
      check(['local','bing','google','baidu'].includes(data.suggestSource))
      out.suggestSource=data.suggestSource
    }
    if(data.suggestRows!==undefined){
      check([4,6,8].includes(data.suggestRows))
      out.suggestRows=data.suggestRows
    }
    if(data.minimal!==undefined)out.minimal=validateMinimal(data.minimal)
    // Linked typography overlays local styles. Positions and per-widget options stay local.
    if(data.sharedClockStyle!==undefined)out.sharedClockStyle=clockStyleOf(validateMinimal(data.sharedClockStyle))
    // Before independent styling both modes used the minimal style.
    out.desktopStyle=styleOf(data.desktopStyle===undefined?out.minimal:validateMinimal(data.desktopStyle))
    // Preserve both views of an existing single-layout configuration.
    if(data.desktopPosition!==undefined)out.desktopPosition=positionOf(validateMinimal(data.desktopPosition))
    else if(data.minimal!==undefined)out.desktopPosition=positionOf(out.minimal)
    for(const k of ['clock','date','full','omni','bookmarks']){
      check(typeof data[k]==='boolean')
      out[k]=data[k]
    }
    for(const key of Object.keys(pluginDefaults)){
      if(data[key]!==undefined){check(typeof data[key]==='boolean');out[key]=data[key]}
    }
    if(data.widgetTargets!==undefined)out.widgetTargets=validateWidgetTargets(data.widgetTargets)
    if(data.desktopShortcut!==undefined){
      const {from,to,keys,returnToPrevious}=data.desktopShortcut||{}
      check(idOK(from)&&idOK(to)&&from!==to)
      check(Array.isArray(keys)&&keys.length<=5&&keys.every(idOK)&&new Set(keys).size===keys.length)
      const main=keys.filter(k=>!['Control','Alt','Shift','Meta'].includes(k))
      check(main.length===1||main.length===0&&keys.length!==1)
      out.desktopShortcut={from,to,keys:keys.slice()}
      if(returnToPrevious!==undefined){
        check(typeof returnToPrevious==='boolean')
        out.desktopShortcut.returnToPrevious=returnToPrevious
      }
    }
    if(data.tileStartDisabled!==undefined){
      check(typeof data.tileStartDisabled==='boolean')
      if(data.tileStartDisabled)out.tileStartDisabled=true
    }
    if(data.tileStartModes!==undefined){
      const modes=data.tileStartModes
      check(modes&&typeof modes==='object'&&!Array.isArray(modes))
      out.tileStartModes={}
      // Keep preferences for inactive/optional desktops across backup imports.
      for(const [layout,mode] of Object.entries(modes)){
        check(idOK(layout)&&/^[a-z][a-z0-9-]*$/.test(layout)&&['show','edge','fade','hide','off'].includes(mode))
        out.tileStartModes[layout]=mode
      }
    }
    if(data.desktopData!==undefined){
      check(data.desktopData&&typeof data.desktopData==='object'&&!Array.isArray(data.desktopData))
      out.desktopData={}
      for(const [key,value] of Object.entries(data.desktopData)){
        check(idOK(key)&&typeof value==='string'&&value.length<=1500000)
        out.desktopData[key]=value
      }
    }
    out.mode=legacyWalls.get(data.mode)??data.mode
    if(typeof data.layout==='string'&&!knownLayout(data.layout))throw newerConfig()
    check(palettes.has(out.mode)&&knownLayout(data.layout))
    out.layout=data.layout
    if(idOK(data.returnLayout))out.returnLayout=data.returnLayout
    validateEngines(data,out)
    check(Array.isArray(data.custom)&&data.custom.length<=1000)
    for(const item of data.custom){
      const e=target(item)
      check(!all.has(e.id));all.add(e.id);out.custom.push(e)
    }
    function readLayout(data,out,refs){
      const ids=new Set()
      function member(x,depth){
        check(depth<12&&x&&idOK(x.uid)&&!ids.has(x.uid)&&ids.size<10000)
        if(!depth)check(Array.isArray(x.items)&&(x.name===undefined||nameOK(x.name)))
        else if(!refs||x.items)check(nameOK(x.name))
        ids.add(x.uid)
        const y={uid:x.uid}
        if(x.name!==undefined&&(!refs||x.items))y.name=x.name
        if(depth===0&&x.toolbar===true)y.toolbar=true
        if(depth>0&&(!refs||x.items)&&x.bookmarkId!==undefined){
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
        if(x.items){
          check(Array.isArray(x.items))
          if(depth&&x.largeFolder===true)y.largeFolder=true
          y.items=x.items.map(t=>member(t,depth+1))
        }else if(!refs){
          check(depth>0&&(web(x.url)||(x.url===''&&x.id))&&(!x.id||all.has(x.id)))
          y.url=x.url
          if(x.id)y.id=x.id
          if(x.include===false)y.include=false
        }
        for(const k of ['capacity','slot'])if(x[k]!==undefined){
          check(Number.isInteger(x[k])&&x[k]>=0&&x[k]<=20000);y[k]=x[k]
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
        }
        if((!refs||x.items)&&x.hidden!==undefined){check(['tablet','directory','both'].includes(x.hidden));y.hidden=x.hidden}
        return y
      }
      check(Array.isArray(data.pages)&&data.pages.length>0&&data.pages.length<=250)
      out.pages=data.pages.map(p=>member(p,0))
      if(!refs){
        check(Number.isInteger(data.page)&&out.pages[data.page])
        out.page=data.page
      }
      if(data.home&&out.pages.some(p=>p.uid===data.home.uid)){
        // Previous builds saved the element's DOMTokenList as {"0":"2"}.
        let part=data.home.part
        if(typeof part==='object'&&typeof part?.[0]==='string'&&/^\d+$/.test(part[0]))part=Number(part[0])
        check(Number.isInteger(part)&&part>=0&&part<=20000)
        out.home={uid:data.home.uid,part}
      }
      if(data.placements!==undefined)out.placements=validatePlacements(data.placements,out.pages,ids)
      if(data.widgetPages!==undefined){
        check(data.widgetPages&&typeof data.widgetPages==='object'&&!Array.isArray(data.widgetPages))
        for(const id of ['clock','search','brand']){
          const target=data.widgetPages[id]
          if(target===undefined||out[id+'Everywhere'])continue
          check(target&&typeof target.uid==='string'&&Number.isInteger(target.part)&&target.part>=0&&target.part<=20000)
          if(out.pages.some(p=>p.uid===target.uid))(out.widgetPages??={})[id]={uid:target.uid,part:target.part}
        }
      }
      return ids
    }
    function readLibrary(data,out){
      const currentIds=readLayout(data,out,false)
      if(data.initialized===true)out.initialized=true
      if(data.barOnly===true)out.barOnly=true
      if(data.siteStamp!==undefined){
        check(typeof data.siteStamp==='string'&&data.siteStamp.length<=backupLimit)
        out.siteStamp=data.siteStamp
      }
      if(data.otherDesktop!==undefined){
        const d=data.otherDesktop
        check(d&&['directory','tablet'].includes(d.layout))
        const saved={layout:d.layout,desktopPosition:positionOf(validateMinimal(d.desktopPosition)),
          desktopStyle:styleOf(validateMinimal(d.desktopStyle))}
        readLayout(d,saved,true)
        // A layout may refer to removed sites but must never turn a site into a folder.
        const links=new Set()
        function mark(node){if(node.items)node.items.forEach(mark);else links.add(node.uid)}
        out.pages.forEach(mark)
        function checkFolder(node){
          if(node.items){check(!links.has(node.uid));node.items.forEach(checkFolder)}
          else check(!currentIds.has(node.uid)||links.has(node.uid))
        }
        saved.pages.forEach(checkFolder)
        out.otherDesktop=saved
      }
    }
    readLibrary(data,out)
    if(data.siteSources!==undefined){
      check(data.siteSources&&typeof data.siteSources==='object'&&!Array.isArray(data.siteSources))
      out.siteSources={}
      for(const [layout,key] of Object.entries(data.siteSources)){
        check(knownLayout(layout)&&['manual','auto'].includes(key))
        out.siteSources[layout]=key
      }
    }
    if(data.siteLibraries!==undefined){
      check(data.siteLibraries&&typeof data.siteLibraries==='object'&&!Array.isArray(data.siteLibraries))
      out.siteLibraries={}
      for(const [key,lib] of Object.entries(data.siteLibraries)){
        check(sourceNames.includes(key)&&key!==siteSource(out)&&['directory','tablet'].includes(lib?.layout))
        const next=out.siteLibraries[key]={layout:lib.layout}
        readLibrary(lib,next)
      }
    }
    for(const key of ['local',...Object.values(out.siteSources||{})])check(siteLibrary(out,key))
    if(data.uninstalled!==undefined){
      const ids=data.uninstalled
      check(Array.isArray(ids)&&ids.every(id=>typeof id==='string')&&new Set(ids).size===ids.length)
      if(ids.some(id=>!Object.hasOwn(pluginKeys,id)&&!archived.some(meta=>meta.id===id)))throw newerConfig()
      out.uninstalled=storedRemoved
    }
    if(data.clockDisplay!==undefined){
      check(['clock','date','both'].includes(data.clockDisplay))
      out.clockDisplay=data.clockDisplay
    }
    for(const adapter of adapters)adapter.restore?.(data,out)
    return enforcePlugins(out)
  }
  function migrate(input,source,builtin){
    check(/^4(\.\d+)*$/.test(input?.version)&&['groups','config'].includes(input.type??'config'))
    check(Array.isArray(input.groups)&&Array.isArray(input.engines))
    const state=structuredClone(source), catalog=Object.assign(Object.create(null),builtin)
    for(const e of state.custom)catalog[e.id]=e
    const skipped=[]
    for(const raw of input.engines){
      const e=target(raw)
      if(catalog[e.id]){check(catalog[e.id].url===e.url);continue}
      state.custom.push(e);catalog[e.id]=e
    }
    const folders=state.pages.flatMap(p=>p.items).filter(x=>x.items)
    let added=0
    for(const g of input.groups){
      check(g&&nameOK(g.name)&&Array.isArray(g.ids)&&g.ids.every(idOK))
      const ids=Array.from(new Set(g.ids.filter(id=>catalog[id])))
      if(!ids.length||folders.some(f=>f.name===g.name)){skipped.push(g.name);continue}
      for(const id of g.ids)if(!catalog[id])skipped.push(id)
      const p=state.pages[state.page]
      const slot=Math.max(-1,...p.items.map(t=>t.slot??-1))+1
      const f=folder({name:g.name,ids},catalog,slot)
      folders.push(f);p.items.push(f);added++
    }
    if(added&&canView(state,state.layout))state.full=true
    return {state:validate(state,builtin),added,skipped}
  }
  return {adapters,siteSource,siteLibrary,setSiteSource,validatePlacements,iconStyles,directoryStyles,menuItems,defaultMenu,tileHidden,setTileHidden,wallpapers,defaultWallpaper,palettes,backupLimit,canImport,backupText,lite:false,via,plugins,pluginKeys,desktops,desktopFor,layouts,canView,affected,installed,removed,active,setEnabled,setInstalled,enforcePlugins,switchLayout,rememberLayout,minimalRanges,minimalDefaults,positionOf,desktopDefaults,clockStyleOf,fontNames,validFamily,hosts,uid,home,identify,web,template,query,initial,entry,folder,seed,validate,migrate}
})()
if(typeof module!=='undefined')module.exports=Core
