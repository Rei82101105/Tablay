// Only opaque IDs are used as keys. Project files and directory handles stay
// in the existing media store. A bad setting cannot prevent first paint.
const ProjectPrefs=(()=>{
 const prefix='tablay.we.v1.'
 const defaults={fit:'cover',x:50,y:50,flipX:false,flipY:false,speed:1,fps:60,volume:0,pointer:true,react:true,properties:{}}
 const memory=new Map()
 const clamp=(v,min,max,fallback)=>Number.isFinite(v)?Math.min(max,Math.max(min,v)):fallback
 function read(key){
  if(memory.has(key))return memory.get(key)
  if(!privateHost)try{return JSON.parse(localStorage.getItem(prefix+key))}catch{}
 }
 function write(key,value){
  if(!privateHost)try{
   if(value==null)localStorage.removeItem(prefix+key)
   else localStorage.setItem(prefix+key,JSON.stringify(value))
   memory.delete(key)
   return true
  }catch{PaperMedia.note('本机存储空间不足，无法保存壁纸设置。',true)}
  memory.set(key,value)
  return false
 }
 async function identify(item){
  if(item.historyKey)return item.historyKey
  if(!globalThis.crypto?.subtle)return
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(item.id))
  return [...new Uint8Array(digest,0,16)].map(n=>n.toString(16).padStart(2,'0')).join('')
 }
 function normalize(p){
  if(!p)return {...defaults,properties:{}}
  return {
   fit:['cover','contain','fill','none'].includes(p.fit)?p.fit:'cover',
   x:clamp(p.x,0,100,50),y:clamp(p.y,0,100,50),flipX:p.flipX===true,flipY:p.flipY===true,
   speed:clamp(p.speed,.25,3,1),fps:[15,24,30,45,60,90,120].includes(p.fps)?p.fps:60,
   volume:clamp(p.volume,0,100,0),pointer:p.pointer!==false,react:p.react!==false,
   properties:p.properties&&typeof p.properties==='object'?p.properties:{}
  }
 }
 function get(key){return normalize(key&&read('prefs.'+key))}
 function save(key,value){if(key)return write('prefs.'+key,value)}
 function favorite(key,value){
  if(!key)return false
  if(value!==undefined)write('star.'+key,value||null)
  return read('star.'+key)===true
 }
 function verified(item,success){
  if(!item.historyKey)return false
  const key='live.'+item.historyKey
  if(success!==undefined)write(key,success?item.stamp||true:null)
  return item.ready&&['video','scene'].includes(item.kind)&&read(key)===(item.stamp||true)
 }
 // Bounded, data-only condition grammar. Unknown references or syntax keep
 // a field available. A project may reference a control newer than this UI.
 const limit=512
 const scalar=v=>typeof v==='boolean'||Number.isFinite(v)||typeof v==='string'
 const yes=v=>v===true||v===1||v==='1'||v==='true'
 function visible(filter,fields,draft){
  if(!filter||typeof filter!=='string'||filter.length>1024)return true
  const lex=/\s+|&&|\|\||!==?|===?|>=?|<=?|[!()]|"[^"]*"|'[^']*'|-?(?:\d+(?:\.\d*)?|\.\d+)|[\w-]+(?:\.value)?/gy
  const tokens=[]
  while(lex.lastIndex<filter.length){
   const token=lex.exec(filter)?.[0]
   if(!token||tokens.length>128)return true
   if(token.trim())tokens.push(token)
  }
  let i=0
  const eat=word=>tokens[i]===word&&++i
  const truth=v=>!!v&&v!=='false'&&v!=='0'
  function atom(){
   if(eat('!'))return !truth(atom())
   if(eat('(')){
    const value=either()
    if(!eat(')'))throw Error()
    return value
   }
   const token=tokens[i++]
   if(!token)throw Error()
   if(/^["']/.test(token))return token.slice(1,-1)
   if(token==='true'||token==='false')return token==='true'
   if(Number.isFinite(+token))return +token
   if(!token.endsWith('.value'))throw Error()
   const key=token.slice(0,-6)
   if(!Object.hasOwn(fields,key))throw Error()
   const value=Object.hasOwn(draft,key)?draft[key]:fields[key]?.value
   if(!scalar(value))throw Error()
   return value
  }
  function comparison(){
   const a=atom(),op=tokens[i]
   if(!['==','!=','===','!==','<','>','<=','>='].includes(op))return truth(a)
   i++
   const b=atom()
   if(op==='===')return a===b
   if(op==='!==')return a!==b
   if(op==='=='||op==='!='){
    const same=String(a)===String(b)||((typeof a!=='string'||typeof b!=='string')&&Number(a)===Number(b))
    return op==='=='?same:!same
   }
   if(!Number.isFinite(+a)||!Number.isFinite(+b))throw Error()
   return op==='<'?+a<+b:op==='>'?+a>+b:op==='<='?+a<=+b:+a>=+b
  }
  function both(){
   let result=comparison()
   while(eat('&&'))result=comparison()&&result
   return result
  }
  function either(){
   let result=both()
   while(eat('||'))result=both()||result
   return result
  }
  try{const ok=either();return i!==tokens.length||ok}catch{return true}
 }
 const translations=new Map(Object.entries({
  ui_browse_properties_scheme_color:'主题颜色','time of day':'时间段',auto:'自动',automatic:'自动',day:'白天',dawn:'黎明',dusk:'黄昏',night:'夜晚',midnight:'午夜',
  morning:'早晨',noon:'中午',afternoon:'下午',evening:'傍晚',clock:'时钟',time:'时间',date:'日期','24-hour clock':'24 小时制',
  'clock real-time update':'时钟实时更新','time color':'时间颜色','date color':'日期颜色',weather:'天气',rain:'下雨',snow:'下雪',none:'无',hide:'隐藏',off:'关闭',on:'开启',
  'switching time (morning)':'早晨开始时间','switching time (noon)':'午后开始时间','switching time (night)':'夜晚开始时间',
  'switching time (midnight)':'午夜开始时间','audio bar':'音频柱','audio bars':'音频柱','frequency resolution':'频谱分辨率',
  'bar count':'频谱柱数量','show options':'显示更多设置',size:'大小',spacing:'间距',bloom:'泛光',color:'颜色',
  'widget opacity':'组件不透明度',opacity:'不透明度',volume:'音量',speed:'速度',background:'背景',music:'音乐'
 }))
 function caption(text,fallback=''){
  const parts=String(scalar(text)?text:'').slice(0,4096)
   .replace(/<br\b[^>]*>|<\/p>/gi,'\n').replace(/<[^>]*>/g,'')
   .replace(/&(?:nbsp\b;?|#160;)/gi,' ').replace(/&amp;/gi,'&').replace(/&quot;/gi,'"').replace(/&#39;/g,"'")
   .split(/[\n\r]/).map(s=>s.trim().replace(/\s+/g,' ')).filter(Boolean)
  const line=(parts.find(s=>/\p{Script=Han}/u.test(s))||parts[0]||'').slice(0,128)
  const plain=line.replace(/^[^\p{Letter}\p{Number}_]+/u,'').trim().toLowerCase()
  const clean=line.replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu,'').trim()
  return translations.get(plain)||(!line||/^ui_/i.test(line)?fallback:clean||line)
 }
 function match(options,value){
  if(!scalar(value))return
  return options.find(o=>o.value===value)||options.find(o=>String(o.value)===String(value))
 }
 function color(v){
  if(typeof v!=='string'||v.length>128)return
  const parts=v.trim().split(/\s+/)
  if(parts.length===3&&parts.every(n=>Number.isFinite(+n)))return parts.map(n=>clamp(+n,0,1,0)).join(' ')
 }
 function fields(meta){
  const result=[]
  for(const [id,f] of Object.entries(meta?.general?.properties||{})){
   if(result.length>=limit)break
   if(!f||typeof f!=='object'||!id||id in Object.prototype||id==='prototype'||f.hidden===true)continue
   const label=caption(f.text||f.label,id)
   const rank=f.order??f.index
   const order=scalar(rank)&&Number.isFinite(+rank)?+rank:0
   const field={id,label,type:f.type,value:f.value,order,condition:f.condition}
   if(f.type==='text'){
    // Plain headings only. Never render embedded links or remote artwork.
    if(label!==id&&label.length<=32&&/[\p{Letter}\p{Number}]/u.test(label)&&!/<a\b|https?:/i.test(typeof f.text==='string'?f.text:''))result.push(field)
    continue
   }
   if(id.length>128)continue
   if(f.type==='slider'){
    const min=Number(scalar(f.min)?f.min:0),max=Number(scalar(f.max)?f.max:100)
    if(!Number.isFinite(min)||!Number.isFinite(max)||max<=min)continue
    const precision=clamp(scalar(f.precision)?Math.trunc(+f.precision):NaN,0,6,2)
    const increment=scalar(f.step)?Number(f.step):0
    const step=Number.isFinite(increment)&&increment>0?increment:yes(f.fraction)||max-min<1?10**-precision:1
    Object.assign(field,{min,max,step,value:clamp(scalar(f.value)?+f.value:NaN,min,max,min)})
   }else if(f.type==='combo'&&Array.isArray(f.options)){
    field.options=f.options.slice(0,limit).filter(o=>o&&scalar(o.value)).map(o=>({
     value:o.value,label:caption(o.label??o.text,String(o.value))
    }))
    if(!field.options.length)continue
    field.value=(match(field.options,f.value)||field.options[0]).value
   }else if(f.type==='bool')field.value=yes(f.value)
   else if(f.type==='color')field.value=color(f.value)||'0 0 0'
   else if(f.type==='scenetexture'){
    field.value=''
    field.label=label.replace(/\s*→$/,'')
   }
   else if(f.type==='textinput')field.value=scalar(f.value)?String(f.value).slice(0,256):''
   else continue
   result.push(field)
  }
  return result.sort((a,b)=>a.order-b.order)
 }
 function values(meta,p){
  const result={}
  for(const f of fields(meta)){
   const v=p.properties[f.id]
   if(v===undefined)continue
   if(f.type==='slider'&&Number.isFinite(v))result[f.id]=clamp(v,f.min,f.max,f.min)
   if(f.type==='combo'){
    const option=match(f.options,v)
    if(option)result[f.id]=option.value
   }
   if(f.type==='bool'&&[true,false,1,0,'true','false','1','0'].includes(v))result[f.id]=yes(v)
   if(f.type==='textinput'&&typeof v==='string')result[f.id]=v.slice(0,256)
   if(f.type==='color'&&color(v))result[f.id]=color(v)
  }
  return result
 }
 // A backup carries only control values. Recheck them against the actual
 // local project on import, never a schema or file supplied by the backup.
 function portable(raw){
  const p=normalize(raw),properties={}
  const plain=s=>typeof s==='string'&&s.length<=256&&
   !/[\\<>\x00-\x1f]|[a-z][a-z0-9+.-]*:|(?:^|\s)\/|(?:^|\/)\.\.(?:$|\/)/i.test(s)
  let count=0
  for(const id in p.properties){
   if(count>=limit)break
   if(!Object.hasOwn(p.properties,id)||id in Object.prototype||id==='prototype'||!id||id.length>128||!plain(id))continue
   const v=p.properties[id]
   if(typeof v==='boolean'||Number.isFinite(v)||plain(v)){properties[id]=v;count++}
  }
  return {...p,properties}
 }
 // Only saved controls and explicit favorites are portable. Do not copy
 // previously verified playback, recent use, paths, due times or grants.
 const keyOf=k=>typeof k==='string'&&/^[a-f0-9]{32}$/.test(k)
 const interval=v=>[0,1,5,15,30,60].includes(v)
 // Never turn an author value, backup string or filename into a resource
 // URL. User-selected raster images live outside portable preferences.
 function rasterBag(meta,input,strict){
  const out={}
  let bytes=0,count=0
  for(const field of fields(meta)){
   if(field.type!=='scenetexture'||!Object.hasOwn(input,field.id))continue
   const blob=input[field.id]
   if(!(blob instanceof Blob)||!/^image\/(?:png|jpeg|webp|avif|gif|bmp)$/.test(blob.type)||!blob.size||
      blob.size>64*1024*1024||bytes+blob.size>128*1024*1024||count>=8){
    if(strict)throw Error('请选择不超过 64 MB 的图片。每个项目最多 8 张，合计不超过 128 MB。')
    continue
   }
   out[field.id]=blob.slice(0,blob.size,blob.type)
   bytes+=blob.size;count++
  }
  return out
 }
 async function images(key,meta){
  if(!keyOf(key)||privateHost)return {}
  const bag=await paperStorage('get','we-images.'+key)
  return bag?rasterBag(meta,bag,false):{}
 }
 async function saveImages(key,meta,images){
  if(!keyOf(key)||privateHost)throw Error('当前项目无法保存自定义图片。')
  const bag=rasterBag(meta,images,true)
  await paperStorage(Object.keys(bag).length?'put':'delete','we-images.'+key,bag)
 }
 function exportLibrary(exclude){
  if(privateHost)return
  const rows=new Map()
  function take(name){
   const match=/^(prefs|star)\.([a-f0-9]{32})$/.exec(name),key=match?.[2]
   if(!key||key===exclude)return
   const value=read(name),row=rows.get(key)||{key}
   if(match[1]==='star'&&value===true)row.favorite=true
   else if(match[1]==='prefs'&&value&&typeof value==='object'&&!Array.isArray(value))
    row.preferences=portable(value)
   else return
   rows.set(key,row)
  }
  for(let i=0;i<localStorage.length;i++){
   const name=localStorage.key(i)
   if(name?.startsWith(prefix))take(name.slice(prefix.length))
  }
  for(const name of memory.keys())take(name)
  const minutes=read('minutes')
  if(rows.size||interval(minutes))return {version:1,minutes:interval(minutes)?minutes:0,items:[...rows.values()]}
 }
 function stageLibrary(raw){
  if(privateHost||raw?.version!==1||!Array.isArray(raw.items)||raw.items.length>10000)return
  const rows=new Map()
  for(const entry of raw.items){
   if(!keyOf(entry?.key)||rows.has(entry.key))continue
   const row={key:entry.key}
   if(entry.favorite===true)row.favorite=true
   if(entry.preferences&&typeof entry.preferences==='object'&&!Array.isArray(entry.preferences))
    row.preferences=portable(entry.preferences)
   if(!row.favorite&&!row.preferences)continue
   if(keyOf(entry.identity))row.identity=entry.identity
   if(typeof entry.workshop==='string'&&/^[1-9]\d{0,19}$/.test(entry.workshop))row.workshop=entry.workshop
   rows.set(row.key,row)
  }
  const previous=new Map()
  let done=false
  return {rows,
   commit(){
    if(done)return
    done=true
    let ok=true
    function set(key,value){
     previous.set(key,read(key))
     if(!write(key,value))ok=false
    }
    for(const [id,row] of rows){
     const key=keyOf(row.local)?row.local:id
     if(row.preferences)set('prefs.'+key,row.preferences)
     if(row.favorite)set('star.'+key,true)
    }
    if(interval(raw.minutes)){
     set('minutes',raw.minutes)
     set('due',raw.minutes?Date.now()+raw.minutes*60000:null)
    }
    if(!ok)return '壁纸收藏或设置未能全部保存，请检查本机存储空间。'
   },
   undo(){
    let ok=true
    for(const [key,value] of previous)if(!write(key,value))ok=false
    previous.clear()
    if(!ok)throw Error('壁纸设置未能完全撤销。')
   }}
 }
 return {get,save,read,write,identify,favorite,verified,fields,visible,values,images,saveImages,portable,prefix,exportLibrary,stageLibrary}
})()
