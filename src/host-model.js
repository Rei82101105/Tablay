const Core = (() => {
  // UTF-16 code units per serialized desktop/source, including any embedded artwork.
  const layoutLimit=1_500_000
  const {uid,web,template,query,check,uiAccent,nameOK,idOK,target,defaults,suggestionDefaults,validateEngines,wallpapers,defaultWallpaper,
    palettes,legacyWalls,newBrand,marks,backupLimit,canImport,backupText,mergeMinimalLists,timeZone,normalizeWeather}=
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
  const legacySwitches={phoneEnabled:false,directory:false,clock:false,date:false,omni:false,bookmarks:false,wallpaper:false}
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
  // Core supplies the installed desktop policy and widget validators. The
  // site tree and its local storage format stay independent of the host.
  const libraries=(typeof module==='undefined'?createSiteLibraries:require('./site-libraries.js'))({check,knownLayout,backupLimit})
  const {siteSource,siteLibrary,setSiteSource,fileSources,storageRecord,switchLayout,rememberLayout}=libraries
  const readSiteLibraries=(typeof module==='undefined'?createSiteReader:require('./site-reader.js'))({
    check,nameOK,idOK,web,backupLimit,validatePlacements,
    readDesktopStyle:d=>({desktopPosition:positionOf(validateMinimal(d.desktopPosition)),
      desktopStyle:styleOf(validateMinimal(d.desktopStyle))})
  },libraries)
  function enforcePlugins(s){
    for(const key of absentSwitches)s[key]=false
    for(const m of knownPlugins){
      if(installed(s,m.id)&&m.requires.some(key=>!installed(s,key)))s.uninstalled.push(m.id)
      if(!installed(s,m.id)||m.requires.some(key=>!active(s,key)))for(const key of pluginKeys[m.id])s[key]=false
    }
    if((via||!installed(s,'bookmarks'))&&s.siteSources){
      for(const layout of Object.keys(s.siteSources)){
        if(via&&installed(s,'bookmarks')&&s.fileSources?.[siteSource(s,layout)])continue
        setSiteSource(s,layout,'local')
      }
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
  const placementSizes={clock:['timeSize','dateSize'],search:['searchWidth','searchHeight'],brand:['size'],calendar:[],weather:[]}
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
  const placementFlags={clock:['use24','seconds'],calendar:['sundayStart']}
  function validatePlacements(rows,pages,ids=new Set()){
    check(Array.isArray(rows)&&rows.length<=10000)
    const known=new Set(pages.map(p=>p.uid)),result=[]
    for(const row of rows){
      check(row&&idOK(row.uid)&&!ids.has(row.uid)&&idOK(row.page))
      const {uid,type,page,part,x,y}=row
      ids.add(uid)
      check(Number.isInteger(part)&&part>=0&&part<=20000)
      check([x,y].every(n=>Number.isFinite(n)&&n>=0&&n<=100))
      if(type==='music')continue // Ignore retired player copies in older backups.
      check(typeof type==='string'&&Object.hasOwn(placementSizes,type))
      const item={uid,type,page,part,x,y}
      if(type==='search'&&row.engine!==undefined){
        check(defaults.includes(row.engine)||idOK(row.engine)&&row.engine.startsWith('option-'))
        item.engine=row.engine
      }
      if(type==='clock'&&row.timeZone!==undefined){
        item.timeZone=timeZone(row.timeZone)
        check(item.timeZone)
      }
      if(type==='weather'&&row.weather!==undefined){
        item.weather=normalizeWeather(row.weather)
        check(item.weather)
      }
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
      if(known.has(page))result.push(item)
    }
    return result
  }
  // Pins and community layouts own their visibility outside the shared tree.
  const canHideSite=layout=>layout==='tablet'||layout==='directory'
  const tileHidden=(item,layout)=>canHideSite(layout)&&(item?.hidden==='both'||item?.hidden===layout)
  function setTileHidden(item,layout,hide){
    if(!canHideSite(layout))return
    const other=layout==='tablet'?'directory':'tablet'
    if(tileHidden(item,other))item.hidden=hide?'both':other
    else if(hide)item.hidden=layout
    else delete item.hidden
  }
  // Only registered shortcuts can be toggled. Settings is always reachable.
  const menuItems=Object.freeze({
    deskModes:'桌面模式',editMode:'编辑模式',add:'添加',switchMode:'一键切换极简与桌面',
    quickFolder:'新建文件夹',newPage:'新建桌面',setHome:'设为主屏',deletePage:'删除或清空页面',
    tidyDesktop:'自动整理当前桌面',gridMode:'切换桌面风格',
    connectToolbar:'编辑收藏夹栏原件',importToolbar:'导入收藏夹栏',bookmarks:'书签管理',multi:'多选搜索'
  })
  const directoryStyles=Object.freeze({经典横排:'rows',分组平铺:'groups',双栏卡片:'cards',图标平铺:'icons'})
  const iconStyles=Object.freeze({柔和:'soft',磁贴:'glass',原生:'native'})
  const defaultMenu=Object.freeze(['deskModes','editMode','add',...(via?['bookmarks']:[])])
  const initial=()=>enforcePlugins({schemaVersion:1,menuItems:[...defaultMenu],hiddenWidgets:[],brand:newBrand(),tabletBrand:newBrand(),directoryBrand:newBrand(),full:via,...pluginDefaults,...(installTokens?{installTokens}:{}),uninstalled:[],engineOptions:[...defaults],suggestTabs:[...suggestTabs],hiddenTabs:[],...suggestionDefaults,minimal:minimalDefaults(),desktopPosition:desktopDefaults(),desktopStyle:styleOf(minimalDefaults()),motion:true,mode:defaultWallpaper,snapGrid:false,desktopIconsVisible:true,desktopIconSize:'medium',iconSpacing:'balanced',iconStyle:'soft',directoryStyle:'rows',showLabels:true,gridColumns:0,gridRows:0,allowRepeats:true,bookmarkRepeats:true,linkedBar:false,onlineIcons:fullEdition,shade:12,use24:true,seconds:false,large:false,layout:'tablet',
    paperEntrance:'soft',windowsSettings:false,uiAccent:uiAccent(),pinSettings:!via,clockEverywhere:false,searchEverywhere:false,brandEverywhere:false,horizontal:true,dotsLeft:false,enhanceIcons:false,desktopSearch:false,basicSuggestions:true,engine:'browser',page:0,pages:[{uid:uid(),items:[]}],custom:[]})
  function entry(e,slot){return {uid:uid(),name:e.name,id:e.id,url:home(e.id),slot}}
  function folder(g,catalog,slot){
    return {uid:uid(),name:g.name,slot,items:g.ids.map((id,i)=>entry(catalog[id],i))}
  }
  const starterRows={
    '常用网站':['github','bilibili','zhihu','youtube','scholar','xiaohongshu','douban'],
    '文件夹':['coding','papers','shopping'],
    '开发与参考':['mdn','npm','wikipedia'],
    '学术检索':['scholar','arxiv','cnki','wanfang','zenodo','baiduxueshu']
  }
  const starterOrder=Object.keys(starterRows)
  function matchesStarterLinks(row,ids){
    return ids.length===row.length&&row.every((item,i)=>item?.id===ids[i]&&item.url===home(ids[i]))
  }
  function starterTitle(row,index,presets){
    // A generic folder heading is useful on any board. Only the original
    // ordered presets (including their children) identify the starter board.
    if(row.length&&row.every(item=>item?.items)){
      if(index===undefined)return '文件夹'
      const ids=starterRows['文件夹']
      return starterOrder[index]==='文件夹'&&ids.length===row.length&&row.every((item,i)=>{
        const preset=presets?.find(g=>g.id===ids[i])
        return preset&&matchesStarterLinks(item.items,preset.ids)
      })?'文件夹':''
    }
    return starterOrder.find((key,i)=>key!=='文件夹'&&(index===undefined||index===i)&&
      matchesStarterLinks(row,starterRows[key]))||''
  }
  function seed(s,catalog,groups){
    if(s.pages.some(p=>p.items.length))return
    s.pages[0].items=starterRows['常用网站'].map((id,i)=>entry(catalog[id],i))
    for(const id of starterRows['文件夹']){
      s.pages[0].items.push(folder(groups.find(g=>g.id===id),catalog,s.pages[0].items.length))
    }
    for(const id of starterRows['开发与参考']) s.pages[0].items.push(entry(catalog[id],s.pages[0].items.length))
    s.pages.push({uid:uid(),items:starterRows['学术检索'].map((id,i)=>entry(catalog[id],i))})
  }
  function newerConfig(){
    return Object.assign(Error('配置来自较新的版本或包含未知插件，请更新 Tablay 后再试。原数据已保留。'),{code:'NEWER_CONFIG'})
  }
  // Optional modules validate their own fields when present.
  const adapters=[]
  function validate(data,catalog,current,repairs){
    if(Number.isInteger(data?.kernelVersion)&&data.kernelVersion>1)throw newerConfig()
    check(data?.kernelVersion===undefined||data.kernelVersion===1)
    if(Number.isInteger(data?.schemaVersion)&&data.schemaVersion>1)throw newerConfig()
    check(data?.schemaVersion===1)
    // Check the original storage record before filling in defaults. In
    // particular, a kernel save can predate the new installation identity.
    const storedRemoved=removed(data)
    const out=initial(), all=new Set(Object.keys(catalog))
    if(data.pinSettings===undefined)out.pinSettings=false
    // A new Full profile opts in. Loading an old profile without a choice
    // must not silently enable requests to the user's bookmarked domains.
    if(data.onlineIcons===undefined&&data.kernelVersion!==1)out.onlineIcons=false
    // Backups from before layout preferences existed used the grid.
    if(data.snapGrid===undefined&&Array.isArray(data.pages))out.snapGrid=true
    if(data.kernelVersion===1){
      const minimalOnly=data.pages===undefined
      const previous=minimalOnly&&current?current:out
      // Missing completion settings in a legacy Lite backup must be
      // migrated before the current desktop's online defaults can leak in.
      const {suggestSource,suggestRows,fitSuggestions}=data
      data={...previous,...data,suggestSource,suggestRows,fitSuggestions,
        minimal:{...previous.minimal,...data.minimal},full:minimalOnly&&current?current.full:false}
      if(minimalOnly)mergeMinimalLists(data,previous)
    }
    for(const k of ['allowRepeats','bookmarkRepeats','linkedBar','windowsSettings','pinSettings','clockEverywhere','searchEverywhere','brandEverywhere','horizontal','dotsLeft','enhanceIcons','desktopSearch','basicSuggestions','motion','onlineIcons','snapGrid','use24','seconds','large','showLabels']){
      if(data[k]!==undefined){check(typeof data[k]==='boolean');out[k]=data[k]}
    }
    if(data.desktopIconSize!==undefined){
      check(['small','medium','large'].includes(data.desktopIconSize))
      out.desktopIconSize=data.desktopIconSize
    }else if(data.large)out.desktopIconSize='large'
    if(data.desktopIconsVisible!==undefined){
      check(typeof data.desktopIconsVisible==='boolean')
      out.desktopIconsVisible=data.desktopIconsVisible
    }
    out.uiAccent=uiAccent(data.uiAccent)
    if(data.bookmarkRepeats===undefined)out.bookmarkRepeats=out.allowRepeats
    if(data.paperEntrance!==undefined){
      check(['instant','soft','flow'].includes(data.paperEntrance))
      out.paperEntrance=data.paperEntrance
    }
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
      out.hiddenWidgets=[...new Set(keys)].filter(k=>!k.endsWith('.music'))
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
    if(data.tileDesktopPinned!==undefined){
      check(typeof data.tileDesktopPinned==='boolean')
      if(data.tileDesktopPinned)out.tileDesktopPinned=true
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
        check(idOK(key)&&typeof value==='string'&&value.length<=layoutLimit)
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
    Object.assign(out,readSiteLibraries(data,all,repairs))
    if(data.uninstalled!==undefined){
      const ids=data.uninstalled
      check(Array.isArray(ids)&&ids.every(id=>typeof id==='string')&&new Set(ids).size===ids.length)
      if(ids.some(id=>id!=='music'&&!Object.hasOwn(pluginKeys,id)&&!archived.some(meta=>meta.id===id)))throw newerConfig()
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
  return {layoutLimit,adapters,siteSource,siteLibrary,setSiteSource,fileSources,storageRecord,validatePlacements,iconStyles,directoryStyles,menuItems,defaultMenu,canHideSite,tileHidden,setTileHidden,wallpapers,defaultWallpaper,palettes,backupLimit,canImport,backupText,lite:false,via,plugins,pluginKeys,desktops,desktopFor,layouts,canView,affected,installed,removed,active,setEnabled,setInstalled,enforcePlugins,switchLayout,rememberLayout,minimalRanges,minimalDefaults,positionOf,desktopDefaults,clockStyleOf,fontNames,validFamily,hosts,uid,home,identify,web,template,query,initial,entry,folder,seed,starterTitle,validate,migrate}
})()
if(typeof module!=='undefined')module.exports=Core
