const Core = (() => {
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
  function uid(){
    if(crypto.randomUUID)return crypto.randomUUID()
    // Some WebViews expose getRandomValues but not randomUUID on local pages.
    return Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')
  }
  const home=id=>Object.hasOwn(hosts,id)?'https://'+hosts[id]+'/':''
  const hostIds=new Map(Object.entries(hosts).map(([id,host])=>[host.replace(/^www\./,''),id]))
  const identify=url=>hostIds.get(new URL(url).hostname.replace(/^www\./,''))
  function web(url) {
    if(typeof url!=='string'||url.length>8192||!/^https?:\/\/[^/\\]/i.test(url)||/[\x00-\x1f]/.test(url))return false
    try{const u=new URL(url);return !u.username&&!u.password&&!!u.hostname}catch{return false}
  }
  function template(url){
    if(!web(url)||!url.includes('%s'))return false
    const u=new URL(url)
    return !u.host.includes('*')&&(u.pathname+u.search+u.hash).includes('%s')
  }
  function query(url,word){
    if(!template(url)||!word.trim())return null
    return url.replaceAll('%s',encodeURIComponent(word.trim()))
  }
  function plan(items,word,catalog,recursive=false){
    const results=[],skipped=[],seen=new Set(),visited=new Set()
    function visit(item){
      if(item.items){
        if(!recursive||visited.has(item)){skipped.push({item,why:'子文件夹'});return}
        visited.add(item)
        item.items.forEach(visit)
        return
      }
      const target=catalog[item.id]
      const url=target&&query(target.url,word)
      const why=item.include===false?'已排除':!url?'仅可打开':seen.has(url)?'重复目标':''
      if(why){skipped.push({item,why});return}
      seen.add(url)
      results.push({item,url,host:new URL(url).host})
    }
    items.forEach(visit)
    return {results,skipped}
  }
  async function execute(entries,open){
    const failures=[]
    for(const entry of entries){
      try{await open(entry.url)}catch{failures.push(entry)}
    }
    return failures
  }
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
  const styleOf=({timeSize,dateSize,timeFont,dateFont,timeFamily,dateFamily,searchWidth,searchHeight})=>
    ({timeSize,dateSize,timeFont,dateFont,timeFamily,dateFamily,searchWidth,searchHeight})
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
  const defaults=['browser','baidu','google','bing','bilibili','github']
  const {plugins:knownPlugins}=typeof module==='undefined'?TablayPlugins:require('./plugins.js')
  const edition=typeof document!=='undefined'&&document.documentElement.dataset.edition
  const lite=edition==='lite',via=edition==='via'
  // Recognize desktop backup keys even for plugins that cannot run on Via.
  const plugins=via?knownPlugins.filter(m=>m.community||['full','directory','clock','bookmarks','wallpaper'].includes(m.id)):knownPlugins
  const byPlugin=new Map(plugins.map(m=>[m.id,m]))
  const desktops=plugins.filter(m=>m.layout)
  const desktopFor=layout=>desktops.find(m=>m.layout===layout)
  const pluginKeys=Object.freeze(Object.fromEntries(knownPlugins.map(m=>[m.id,Object.freeze(Object.keys(m.defaults))])))
  const pluginDefaults=Object.assign({},...knownPlugins.map(m=>m.defaults))
  if(via)pluginDefaults.bookmarks=true
  const installed=(s,id)=>!lite&&byPlugin.has(id)&&!s.uninstalled?.includes(id)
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
    if(lite||!byPlugin.has(id)||typeof on!=='boolean'||installed(s,id)===on)return false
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
    if(!s.initialized||s.otherDesktop||lite)return
    s.otherDesktop=layoutSnapshot(s,treeLayout(s.layout)==='tablet'?'directory':'tablet')
  }
  function switchLayout(s,layout){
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
    for(const m of knownPlugins){
      if(!lite&&installed(s,m.id)&&m.requires.some(key=>!installed(s,key)))s.uninstalled.push(m.id)
      if(!installed(s,m.id)||m.requires.some(key=>!active(s,key)))for(const key of pluginKeys[m.id])s[key]=false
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
    return s
  }
  // ID, display name, base gradient, and three edge colours.
  const wallpapers={
    '浅色':[
      ['ice','冰川','b8d6eb','dce9fb','b3c4e3','a3efe6','ccc4ff','f9ddd8'],
      ['mint','薄荷','bce5db','d9eee1','a9d0c8','a1d5ed','f6ffbf','82d4bb'],
      ['breeze','微光','f6fafc','f5fafc','f4fbfc','f2fbfc','f2fcfa','f5fbf6','f8faf2','fafaee'],
      ['petal','樱粉','efccdc','fce2dc','d6b6cd','feeed6','e5d3fd','ffadba'],
      ['lilac','淡藤','d2c6ed','e6e2f8','b9c0e6','b5e5f5','fbd4ef','cbb8e2'],
      ['silver','青岚','f1f9ff','fbfaf1','ddf6f1','e7eaff']
    ],
    '深色':[
      ['mist','雾蓝','476685','546f9f','393e68','55a5b4','878bd0','bc85a4'],
      ['ink','深海','0c2543','172e51','131732','08758e','365a98','473776'],
      ['pine','松青','183c3e','265250','09282f','376653','608876','0b424e'],
      ['iris','鸢尾','2a254f','48396d','291f4b','484e9a','855d9d','8b416f'],
      ['cocoa','可可','492e31','654344','311f2e','876048','a06461','693751'],
      ['slate','石墨','303844','393d48','181e26','415360','525764','493845']
    ],
    '明亮':[
      ['lagoon','晴空','53c4ff','72e6fb','669dff','38ffe2','a0f5ff','7885ff'],
      ['lime','青柠','adf36c','c5f574','51dfb2','edff68','fff796','41efd8'],
      ['mango','芒果','ffac4b','ffdb60','ff9c51','fff050','ffef99','ff7860'],
      ['coral','珊瑚','ff957a','ffb59f','ff7796','ffd65a','ffa4d9','f966aa'],
      ['berry','莓果','f597e7','ffa7cf','d48df2','ffbdab','f3b1ff','b285ff'],
      ['periwinkle','风铃','909eff','a6c5ff','ad8afa','78e9fe','f4b1ff','a7a0ff']
    ],
    '无壁纸':[['white','纯白','ffffff'],['black','纯黑','000000']]
  }
  const palettes=new Map(Object.entries(wallpapers).flatMap(([group,rows])=>
    rows.map(([id,name,...colors])=>[id,{name,group,colors:colors.map(hex=>'#'+hex)}])))
  const legacyWalls=new Map([['linen','breeze'],['coast','mist'],['sky','ice'],['night','ink'],['dawn','coral']])
  const newBrand=(mode='hidden')=>({mode,x:50,y:20,size:72})
  const marks=['google','bing','baidu','so360','sogou','duckduckgo','yahoo']
  // Only a legacy layout derives its initial widget locations from Home.
  // An empty list is intentional, including after removing the last widget.
  function placements(s){
    if(s.placements!==undefined)return s.placements
    const rows=[],home=s.home||{uid:s.pages[0].uid,part:0}
    function add(type,fields){
      if(s.hiddenWidgets.includes('tablet.'+type))return
      const target=s.widgetPages?.[type]||home
      if(s[type+'Everywhere']||type==='music'){
        for(const page of s.pages){
          rows.push({uid:uid(),type,page:page.uid,part:page.uid===home.uid?home.part:0,...fields})
        }
      }else rows.push({uid:uid(),type,page:target.uid,part:target.part,...fields})
    }
    const {clockX,clockY,searchX,searchY}=s.desktopPosition
    add('clock',{x:clockX,y:clockY})
    add('search',{x:searchX,y:searchY})
    if(s.tabletBrand.mode!=='hidden')add('brand',s.tabletBrand)
    if(active(s,'music'))add('music',{x:15,y:94})
    s.placements=rows
    return rows
  }
  const placementSizes={clock:['timeSize','dateSize'],search:['searchWidth','searchHeight'],brand:['size'],music:[]}
  function validatePlacements(rows,pages,ids){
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
      if(type==='brand'){
        check(marks.includes(row.mode))
        item.mode=row.mode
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
    connectToolbar:'收藏夹栏 · 双向同步',importToolbar:'导入收藏夹栏副本',bookmarks:'书签管理',multi:'多选搜索'
  })
  const directoryStyles=Object.freeze({经典横排:'rows',分组平铺:'groups',双栏卡片:'cards',图标平铺:'icons'})
  const iconStyles=Object.freeze({柔和:'soft',磁贴:'glass',原生:'native'})
  const defaultMenu=Object.freeze(['deskModes','editMode','add',...(via?['bookmarks']:[])])
  const initial=()=>enforcePlugins({schemaVersion:1,menuItems:[...defaultMenu],hiddenWidgets:[],brand:newBrand(),tabletBrand:newBrand(),directoryBrand:newBrand(),full:via,...pluginDefaults,uninstalled:[],engineOptions:[...defaults],suggestTabs:[...suggestTabs],hiddenTabs:[],suggestSource:'local',suggestRows:6,minimal:minimalDefaults(),desktopPosition:desktopDefaults(),desktopStyle:styleOf(minimalDefaults()),motion:true,mode:'mist',snapGrid:true,limitWidth:true,iconSpacing:'balanced',iconStyle:'soft',directoryStyle:'rows',showLabels:true,gridColumns:0,gridRows:0,allowRepeats:true,bookmarkRepeats:true,linkedBar:false,onlineIcons:false,shade:12,use24:true,seconds:false,large:false,layout:'tablet',
    pinSettings:false,clockEverywhere:false,searchEverywhere:false,brandEverywhere:false,horizontal:true,dotsLeft:false,enhanceIcons:false,desktopSearch:false,basicSuggestions:true,engine:'browser',page:0,pages:[{uid:uid(),items:[]}],custom:[]})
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
  function check(value){if(!value)throw Error('文件格式、网址或引用无效，未覆盖本机数据')}
  const nameOK=v=>typeof v==='string'&&v.trim()&&v.length<=256
  const idOK=v=>typeof v==='string'&&/^[\w-]{1,100}$/.test(v)&&!Object.hasOwn(Object.prototype,v)
  function target(e){
    check(e&&nameOK(e.name)&&idOK(e.id)&&template(e.url))
    return {id:e.id,name:e.name,url:e.url}
  }
  // The file budget is in UTF-8 bytes. Do not offer a download we cannot read.
  const backupLimit=8_000_000
  const canImport=n=>Number.isSafeInteger(n)&&n>=0&&n<=backupLimit
  function backupText(data){
    const encoder=new TextEncoder()
    for(const indent of [2,0]){
      const text=JSON.stringify(data,null,indent)
      if(canImport(encoder.encode(text).length))return text
    }
    throw Error('配置超过 8 MB，请减少导入的网站后再导出。')
  }
  function newerConfig(){
    return Object.assign(Error('配置来自较新的版本或包含未知插件，请更新 Tablay 后再试。原数据已保留。'),{code:'NEWER_CONFIG'})
  }
  // Optional modules validate their own fields. Lite does not load their implementations.
  const adapters=[]
  function validate(data,catalog){
    if(Number.isInteger(data?.schemaVersion)&&data.schemaVersion>1)throw newerConfig()
    check(data?.schemaVersion===1)
    const out=initial(), all=new Set(Object.keys(catalog))
    for(const k of ['allowRepeats','bookmarkRepeats','linkedBar','pinSettings','clockEverywhere','searchEverywhere','brandEverywhere','horizontal','dotsLeft','enhanceIcons','desktopSearch','basicSuggestions','motion','music','onlineIcons','snapGrid','limitWidth','use24','seconds','large','showLabels']){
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
    // Before independent styling both modes used the minimal style.
    out.desktopStyle=styleOf(data.desktopStyle===undefined?out.minimal:validateMinimal(data.desktopStyle))
    // Preserve both views of an existing single-layout configuration.
    if(data.desktopPosition!==undefined)out.desktopPosition=positionOf(validateMinimal(data.desktopPosition))
    else if(data.minimal!==undefined)out.desktopPosition=positionOf(out.minimal)
    if(data.initialized===true)out.initialized=true
    if(data.barOnly===true)out.barOnly=true
    for(const k of ['clock','date','full','omni','bookmarks']){
      check(typeof data[k]==='boolean')
      out[k]=data[k]
    }
    for(const key of Object.keys(pluginDefaults)){
      if(data[key]!==undefined){check(typeof data[key]==='boolean');out[key]=data[key]}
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
    if(typeof data.layout==='string'&&!desktopFor(data.layout))throw newerConfig()
    check(palettes.has(out.mode)&&desktopFor(data.layout))
    out.layout=data.layout
    if(data.engineOptions!==undefined){
      const options=data.engineOptions,seen=new Set()
      check(Array.isArray(options)&&options.length<=1000)
      out.engineOptions=options.map(item=>{
        const id=typeof item==='string'?item:item?.id
        check(!seen.has(id));seen.add(id)
        if(typeof item==='string'){check(defaults.includes(id));return id}
        const e=target(item)
        check(id.startsWith('option-'))
        if(item.logoId!==undefined){check(idOK(item.logoId));e.logoId=item.logoId}
        return e
      })
      check(seen.has('browser'))
    }
    check(out.engineOptions.some(item=>(item.id||item)===data.engine))
    out.engine=data.engine
    // Freeze the old automatic choice once. Future engine changes never touch the decoration.
    if(['default','auto'].includes(out.brand.mode)){
      const engine=out.engineOptions.find(e=>(e.id||e)===out.engine)
      const id=engine.logoId||out.engine
      out.brand.mode=id==='googlehk'?'google':marks.includes(id)?id:'hidden'
    }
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
    const currentIds=readLayout(data,out,false)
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
    if(data.uninstalled!==undefined){
      const ids=data.uninstalled
      check(Array.isArray(ids)&&ids.every(id=>typeof id==='string')&&new Set(ids).size===ids.length)
      if(ids.some(id=>!Object.hasOwn(pluginKeys,id)))throw newerConfig()
      out.uninstalled=ids.slice()
      // The former combined view could be removed before the split.
      if(data.phoneEnabled===undefined&&ids.includes('full')&&!ids.includes('directory'))out.uninstalled.push('directory')
    }
    if(data.clockDisplay!==undefined){
      check(['clock','date','both'].includes(data.clockDisplay))
      out.clockDisplay=data.clockDisplay
    }
    for(const adapter of adapters)adapter.restore?.(data,out)
    return enforcePlugins(out)
  }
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
  return {adapters,placements,iconStyles,directoryStyles,menuItems,defaultMenu,tileHidden,setTileHidden,wallpapers,palettes,backupLimit,canImport,backupText,lite,via,plugins,pluginKeys,desktops,desktopFor,layouts,canView,affected,installed,active,setEnabled,setInstalled,enforcePlugins,switchLayout,rememberLayout,toolbar,bookmarkItem,importToolbar,minimalRanges,minimalDefaults,positionOf,desktopDefaults,fontNames,validFamily,hosts,uid,home,identify,web,template,query,plan,execute,initial,entry,folder,seed,validate,migrate}
})()
if(typeof module!=='undefined')module.exports=Core
