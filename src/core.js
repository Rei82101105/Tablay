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
  const uid=()=>crypto.randomUUID()
  const home=id=>Object.hasOwn(hosts,id)?'https://'+hosts[id]+'/':''
  const identify=url=>{
    const host=new URL(url).hostname.replace(/^www\./,'')
    return Object.keys(hosts).find(id=>hosts[id].replace(/^www\./,'')===host)
  }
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
    timeSize:[32,152,72],dateSize:[10,36,14],searchWidth:[280,1100,600],searchHeight:[38,80,46]
  }
  const fontNames={system:'系统默认',light:'轻盈',sans:'无衬线',serif:'衬线',mono:'等宽',kai:'楷体',custom:'本机字体'}
  function minimalDefaults(){
    const values=Object.fromEntries(Object.entries(minimalRanges).map(([key,r])=>[key,r[2]]))
    return {...values,timeFont:'system',dateFont:'system',timeFamily:'',dateFamily:''}
  }
  const positionOf=({clockX,clockY,searchX,searchY})=>({clockX,clockY,searchX,searchY})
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
  // Only bundled plugins can be registered. Backups carry IDs, never executable code.
  const pluginKeys=Object.freeze({omni:['omni'],music:['music'],full:['full'],bookmarks:['bookmarks'],clock:['clock','date']})
  const installed=(s,id)=>Object.hasOwn(pluginKeys,id)&&!s.uninstalled?.includes(id)
  const active=(s,id)=>installed(s,id)&&pluginKeys[id].some(key=>s[key])
  function setEnabled(s,id,on){
    if(!installed(s,id))return false
    if(id==='clock'){
      if(!on&&active(s,id))s.clockDisplay=s.clock&&s.date?'both':s.clock?'clock':'date'
      s.clock=on&&s.clockDisplay!=='date'
      s.date=on&&s.clockDisplay!=='clock'
    }else s[id]=on
    return true
  }
  function setInstalled(s,id,on){
    if(!Object.hasOwn(pluginKeys,id)||installed(s,id)===on)return false
    if(on)s.uninstalled=s.uninstalled.filter(key=>key!==id)
    setEnabled(s,id,false)
    if(!on)s.uninstalled.push(id)
    return true
  }
  function enforcePlugins(s){
    for(const id of s.uninstalled)for(const key of pluginKeys[id])s[key]=false
    return s
  }
  const initial=()=>({schemaVersion:1,uninstalled:[],engineOptions:[...defaults],suggestTabs:[...suggestTabs],hiddenTabs:[],suggestSource:'local',suggestRows:6,minimal:minimalDefaults(),desktopPosition:desktopDefaults(),motion:true,mode:'coast',music:false,snapGrid:true,limitWidth:true,iconSpacing:'balanced',gridColumns:0,gridRows:0,onlineIcons:true,shade:12,use24:true,seconds:false,large:false,clock:true,date:true,full:false,layout:'tablet',
    pinSettings:false,horizontal:false,dotsLeft:false,enhanceIcons:false,omni:false,desktopSearch:false,basicSuggestions:true,bookmarks:false,engine:'browser',page:0,pages:[{uid:uid(),items:[]}],custom:[]})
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
  function validate(data,catalog){
    check(data?.schemaVersion===1)
    const out=initial(), ids=new Set(), all=new Set(Object.keys(catalog))
    for(const k of ['pinSettings','horizontal','dotsLeft','enhanceIcons','desktopSearch','basicSuggestions','motion','music','onlineIcons','snapGrid','limitWidth','use24','seconds','large']){
      if(data[k]!==undefined){check(typeof data[k]==='boolean');out[k]=data[k]}
    }
    for(const [key,min,max] of [['gridColumns',4,16],['gridRows',3,10]]){
      const n=data[key]??0
      check(Number.isInteger(n)&&(n===0||n>=min&&n<=max))
      out[key]=n
    }
    if(data.iconSpacing!==undefined){
      check(['compact','balanced','wide'].includes(data.iconSpacing))
      out.iconSpacing=data.iconSpacing
    }
    if(data.shade!==undefined){
      check(Number.isInteger(data.shade)&&data.shade>=0&&data.shade<=70)
      out.shade=data.shade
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
    // Preserve both views of an existing single-layout configuration.
    if(data.desktopPosition!==undefined)out.desktopPosition=positionOf(validateMinimal(data.desktopPosition))
    else if(data.minimal!==undefined)out.desktopPosition=positionOf(out.minimal)
    if(data.initialized===true)out.initialized=true
    for(const k of ['clock','date','full','omni','bookmarks']){
      check(typeof data[k]==='boolean')
      out[k]=data[k]
    }
    for(const [k,values] of Object.entries({mode:['coast','sky','dawn','night'],layout:['directory','tablet']})){
      check(values.includes(data[k]));out[k]=data[k]
    }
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
    check(Array.isArray(data.custom)&&data.custom.length<=1000)
    for(const item of data.custom){
      const e=target(item)
      check(!all.has(e.id));all.add(e.id);out.custom.push(e)
    }
    function member(x,depth){
      check(depth<12&&x&&idOK(x.uid)&&!ids.has(x.uid)&&ids.size<10000)
      check(depth?nameOK(x.name):Array.isArray(x.items)&&(x.name===undefined||nameOK(x.name)))
      ids.add(x.uid)
      const y={uid:x.uid}
      if(x.name!==undefined)y.name=x.name
      if(depth===0&&x.toolbar===true)y.toolbar=true
      if(depth>0&&x.bookmarkId!==undefined){
        check(typeof x.bookmarkId==='string'&&/^[\w-]{1,128}$/.test(x.bookmarkId))
        y.bookmarkId=x.bookmarkId
      }
      if(x.items){
        check(Array.isArray(x.items))
        y.items=x.items.map(t=>member(t,depth+1))
      }else{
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
      if(x.hidden!==undefined){check(['tablet','directory'].includes(x.hidden));y.hidden=x.hidden}
      return y
    }
    check(Array.isArray(data.pages)&&data.pages.length>0&&data.pages.length<=250)
    out.pages=data.pages.map(p=>member(p,0))
    check(Number.isInteger(data.page)&&out.pages[data.page])
    out.page=data.page
    if(data.home&&out.pages.some(p=>p.uid===data.home.uid)){
      // Previous builds saved the element's DOMTokenList as {"0":"2"}.
      let part=data.home.part
      if(typeof part==='object'&&typeof part?.[0]==='string'&&/^\d+$/.test(part[0]))part=Number(part[0])
      check(Number.isInteger(part)&&part>=0&&part<=20000)
      out.home={uid:data.home.uid,part}
    }
    if(data.uninstalled!==undefined){
      const ids=data.uninstalled
      check(Array.isArray(ids)&&ids.every(id=>typeof id==='string'&&Object.hasOwn(pluginKeys,id))&&new Set(ids).size===ids.length)
      out.uninstalled=ids.slice()
    }
    if(data.clockDisplay!==undefined){
      check(['clock','date','both'].includes(data.clockDisplay))
      out.clockDisplay=data.clockDisplay
    }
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
  function importToolbar(source,root,catalog){
    check(installed(source,'bookmarks')&&installed(source,'full'))
    const bar=toolbar(root)
    if(!bar?.children)throw Error('没有找到收藏夹栏。可以在书签管理中选择文件夹。')
    const stats={links:0,folders:0,skipped:0}
    const incoming=bar.children.map(n=>bookmarkItem(n,1,stats)).filter(Boolean)
    if(!incoming.length)throw Error('收藏夹栏里没有可导入的网站或文件夹。')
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
    const known=new Map()
    function index(p){
      for(const x of p.items){
        if(x.bookmarkId)known.set(x.bookmarkId,x)
        if(x.items)index(x)
      }
    }
    if(source.pages.some(p=>p.toolbar))s.pages.forEach(index)
    function append(parent,items){
      const used=new Set(parent.items.map(x=>x.slot))
      let slot=0
      for(const item of items){
        const old=known.get(item.bookmarkId)
        if(old&&!!old.items===!!item.items){
          if(old.items)append(old,item.items)
          continue
        }
        while(used.has(slot))slot++
        const x={...item,slot:slot++}
        parent.items.push(x)
        if(item.items){
          stats.folders++
          x.items=[]
          append(x,item.items)
        }else stats.links++
      }
    }
    append(page,incoming)
    s.initialized=true
    s.page=s.pages.indexOf(page)
    s.layout='tablet'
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
    if(added&&installed(state,'full'))state.full=true
    return {state:validate(state,builtin),added,skipped}
  }
  return {pluginKeys,installed,active,setEnabled,setInstalled,enforcePlugins,toolbar,bookmarkItem,importToolbar,minimalRanges,minimalDefaults,positionOf,desktopDefaults,fontNames,validFamily,hosts,uid,home,identify,web,template,query,plan,execute,initial,entry,folder,seed,validate,migrate}
})()
if(typeof module!=='undefined')module.exports=Core
