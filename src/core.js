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
  const initial=()=>({schemaVersion:1,minimal:minimalDefaults(),mode:'coast',music:false,snapGrid:true,shade:12,use24:true,seconds:false,large:false,clock:true,date:true,full:false,layout:'tablet',
    omni:false,bookmarks:false,engine:'browser',page:0,pages:[{uid:uid(),name:'主屏幕',items:[]}],custom:[]})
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
    s.pages.push({uid:uid(),name:'阅读与研究',items:['scholar','arxiv','cnki','wanfang','zenodo','baiduxueshu'].map((id,i)=>entry(catalog[id],i))})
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
    for(const k of ['music','snapGrid','use24','seconds','large']){
      if(data[k]!==undefined){check(typeof data[k]==='boolean');out[k]=data[k]}
    }
    if(data.shade!==undefined){
      check(Number.isInteger(data.shade)&&data.shade>=0&&data.shade<=70)
      out.shade=data.shade
    }
    if(data.minimal!==undefined)out.minimal=validateMinimal(data.minimal)
    if(data.initialized===true)out.initialized=true
    for(const k of ['clock','date','full','omni','bookmarks']){
      check(typeof data[k]==='boolean')
      out[k]=data[k]
    }
    for(const [k,values] of Object.entries({mode:['coast','sky','dawn','night'],layout:['directory','tablet'],engine:['browser','google','bing','baidu','github','bilibili']})){
      check(values.includes(data[k]));out[k]=data[k]
    }
    check(Array.isArray(data.custom)&&data.custom.length<=1000)
    for(const item of data.custom){
      const e=target(item)
      check(!all.has(e.id));all.add(e.id);out.custom.push(e)
    }
    function member(x,depth){
      check(depth<12&&x&&idOK(x.uid)&&!ids.has(x.uid)&&ids.size<10000&&nameOK(x.name))
      ids.add(x.uid)
      const y={uid:x.uid,name:x.name}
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
    return out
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
    if(added)state.full=true
    return {state:validate(state,builtin),added,skipped}
  }
  return {minimalRanges,minimalDefaults,fontNames,validFamily,hosts,uid,home,identify,web,template,query,plan,execute,initial,entry,folder,seed,validate,migrate}
})()
if(typeof module!=='undefined')module.exports=Core
