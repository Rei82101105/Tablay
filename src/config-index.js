// @ts-check
// The Full host owns the partition schema. Lite only handles the portable
// envelope and passes unfamiliar fields through without activating them.
/** @typedef {import('../kernel/config-records.js').PortableData} PortableData */
/** @typedef {import('../kernel/config-records.js').ConfigIndex} ConfigIndex */
/** @param {typeof import('../kernel/config-records.js')} envelope
 * @param {number} [maxBytes] Maximum combined size of all parts, before a single read. */
function createConfigIndex(envelope,maxBytes=8_000_000){
 const {key,object,canonical,portable,measure}=envelope
 const version=1,limit=256
 const sections={
  appearance:['uiAccent','windowsSettings','motion','paperEntrance','pinSettings'],
  wallpaper:['mode','shade','breezeShade','silverShade','wall','wallPaused','wallBlur','paperBackup','projectPreferences'],
  search:['engine','engineOptions','basicSuggestions','suggestSource','suggestRows','fitSuggestions','suggestTabs','hiddenTabs','custom','omniBackup'],
  workspace:['layout','full','returnLayout','initialized','pages','page','home','placements','widgetPages','otherDesktop',
   'otherDesktopStyle','desktopPosition','desktopStyle','desktopShortcut','directoryStyle','directoryWidth','widgetTargets',
   'snapGrid','gridColumns','gridRows','horizontal','dotsLeft','desktopIconsVisible','desktopIconSize','iconSpacing',
   'tileStartDisabled','tileStartModes','tileDesktopPinned','showLabels','iconStyle','allowRepeats','bookmarkRepeats',
   'siteLibraries','siteSources','fileSources','siteStamp','bookRows','barOnly','linkedBar','useBrowserBookmarks','desktopData'],
  // Imported originals live independently of the editable layout copies.
  libraries:['davBooks'],
  pictures:['tilePictures']
 }
 const routes=new Map(Object.entries(sections).flatMap(([id,fields])=>fields.map(field=>/** @type {const} */([field,id]))))
 // File indexes retain the v1 routing. A sync document always includes
 // its libraries record, including when the list of originals is empty.
 // Provider switches travel with the data that actually needs their hooks.
 const syncRoutes=new Map(routes)
 for(const field of ['bookmarks','onlineIcons','enhanceIcons','phoneEnabled','directory','addontiles'])syncRoutes.set(field,'workspace')
 for(const field of ['wallpaper','wallengine'])syncRoutes.set(field,'wallpaper')
 for(const field of ['omni','desktopSearch'])syncRoutes.set(field,'search')
 const ids=new Set(['settings',...Object.keys(sections)])
 /** @param {string} id */
 const isPage=id=>/^layouts\.(?:0|[1-9]\d{0,2})$/.test(id)
 /** @param {string} id */
 const validId=id=>ids.has(id)||isPage(id)||(/^layout\.[\w-]{1,100}$/.test(id)&&!Object.hasOwn(Object.prototype,id.slice(7)))
 /** @param {PortableData} data */
 function split(data){
  const destinations=Object.hasOwn(data,'davBooks')?syncRoutes:routes
  /** @type {Map<string,PortableData>} */
  const buckets=new Map()
  /** @param {string} id @param {string} name @param {unknown} value */
  function put(id,name,value){
   if(!validId(id))throw Error('无效的配置分区')
   const fields=buckets.get(id)||Object.create(null)
   fields[name]=value
   buckets.set(id,fields)
   if(buckets.size>limit)throw Error('配置分区数量过多')
  }
  for(const [name,value] of Object.entries(data)){
   if(name==='desktopData'){
    if(!object(value))throw Error('桌面分区内容无效')
    // Preserve even an explicitly empty layout map. Each layout/source can
    // be transferred separately, without a copy of the entire bookmark tree.
    put('workspace',name,{})
    // Extremely large source lists share pages. Sort names first so the
    // same libraries imported in another order have the same digests.
    const keys=Object.keys(value).sort()
    const room=limit-ids.size
    const size=keys.length>room?Math.max(32,Math.ceil(keys.length/room)):1
    for(const [i,id] of keys.entries()){
     const layout=value[id]
     if(typeof layout!=='string'||!validId('layout.'+id))throw Error('桌面分区内容无效')
     put(size===1?'layout.'+id:'layouts.'+Math.floor(i/size),id,layout)
    }
   }else put(destinations.get(name)||'settings',name,value)
  }
  return new Map([...buckets.keys()].sort().map(id=>[id,canonical(buckets.get(id))]))
 }
 /** Snapshot only after providers have removed device-specific data.
  * @param {PortableData} data */
 async function snapshot(data){
  // A detached copy also applies the exact same undefined/null conversion
  // as the downloaded JSON before any asynchronous work can interleave.
  return partition(JSON.parse(JSON.stringify(portable(data))))
 }
 /** The backup writer has already detached and normalized its payload.
  * @param {PortableData} payload */
 async function partition(payload){
  const parts=split(payload)
  const index={version,records:await Promise.all([...parts].map(([k,v])=>measure(k,v)))}
  entries(index)
  return {index,parts}
 }
 /** @param {ConfigIndex} index */
 function entries(index){
  if(index?.version!==version||!Array.isArray(index.records)||index.records.length>limit)
   throw Error('不支持的配置索引')
  /** @type {Map<string,string>} */
  const map=new Map()
  let bytes=0
  for(const item of index.records){
   if(!item||typeof item.key!=='string'||!validId(item.key)||map.has(item.key)||
      !Number.isSafeInteger(item.bytes)||item.bytes<2||typeof item.hash!=='string'||!/^[a-f0-9]{64}$/.test(item.hash))
    throw Error('配置索引内容无效')
   bytes+=item.bytes
   if(bytes>maxBytes)throw Error('配置分区总容量超过上限')
   map.set(item.key,item.bytes+'-'+item.hash)
  }
  return map
 }
 /** Read through a caller-owned transport, validate every part first.
  * Returned JSON must still pass normal preview, policy and permissions.
  * @param {ConfigIndex} index @param {(key:string)=>unknown} read */
 async function assemble(index,read){
  const expected=entries(index)
  const destinations=expected.has('libraries')?syncRoutes:routes
  /** @type {PortableData} */
  const data=Object.create(null),layouts=Object.create(null)
  for(const [id,stamp] of expected){
   const raw=await read(id)
   if(typeof raw!=='string')throw Error('配置分区缺失')
   if(raw.length>parseInt(stamp,10))throw Error('配置分区内容已改变')
   const result=await measure(id,raw)
   if(stamp!==result.bytes+'-'+result.hash)throw Error('配置分区内容已改变')
   const fields=JSON.parse(raw)
   if(!object(fields)||!Object.keys(fields).length||canonical(fields)!==raw)throw Error('配置分区格式无效')
   if(id.startsWith('layout.')||isPage(id)){
    if(!isPage(id)&&(Object.keys(fields).length!==1||!Object.hasOwn(fields,id.slice(7))))throw Error('桌面分区内容无效')
    for(const [name,value] of Object.entries(fields)){
     if(!validId('layout.'+name)||typeof value!=='string'||Object.hasOwn(layouts,name))throw Error('桌面分区内容无效')
     layouts[name]=value
    }
   }else for(const [name,value] of Object.entries(fields)){
    if([key,'installTokens','bg'].includes(name)||(destinations.get(name)||'settings')!==id||
       name==='desktopData'&&(!object(value)||Object.keys(value).length))throw Error('配置字段与分区不匹配')
    data[name]=value
   }
  }
  if(Object.keys(layouts).length){
   if(!Object.hasOwn(data,'desktopData'))throw Error('桌面数据缺少对应的网站库')
   data.desktopData=Object.fromEntries(Object.entries(layouts))
  }
  return Object.fromEntries(Object.entries(data))
 }
 /** @param {ConfigIndex} from @param {ConfigIndex} to */
 function diff(from,to){
  const a=entries(from),b=entries(to)
  return {changed:[...b.keys()].filter(k=>a.get(k)!==b.get(k)).sort(),
   deleted:[...a.keys()].filter(k=>!b.has(k)).sort()}
 }
 /** No implicit winner or writes. A removed record needs a known ancestor.
  * A layout references sites and picture IDs, so conflicting changes across
  * that set need a single resolution, not independent last-writer wins.
  * @param {ConfigIndex} base @param {ConfigIndex} local @param {ConfigIndex} remote */
 function plan(base,local,remote){
  const b=entries(base),l=entries(local),r=entries(remote)
  const keys=[...new Set([...b.keys(),...l.keys(),...r.keys()])].sort()
  /** @type {{upload:string[],download:string[],removeLocal:string[],removeRemote:string[],conflicts:string[]}} */
  const result={upload:[],download:[],removeLocal:[],removeRemote:[],conflicts:[]}
  const {upload,download,removeLocal,removeRemote,conflicts}=result
  /** @param {string} k */
  const group=k=>k.startsWith('layout.')||isPage(k)||k==='pictures'?'workspace':k
  for(const id of new Set(keys.map(group))){
   const members=keys.filter(k=>group(k)===id)
   const changes=members.filter(k=>l.get(k)!==r.get(k))
   if(!changes.length)continue
   const left=members.some(k=>l.get(k)!==b.get(k))
   const right=members.some(k=>r.get(k)!==b.get(k))
   if(left&&right){conflicts.push(id);continue}
   for(const k of changes){
    if(left)(l.has(k)?upload:removeRemote).push(k)
    else (r.has(k)?download:removeLocal).push(k)
   }
  }
  return result
 }
 return Object.freeze({snapshot,partition,assemble,diff,plan})
}
if(typeof module!=='undefined')module.exports=createConfigIndex
