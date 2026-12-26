// Browser and Node share these validators. They have no storage, DOM or build dependencies.
const TablayBase = (() => {
  function uid(){
    if(crypto.randomUUID)return crypto.randomUUID()
    // Some WebViews expose getRandomValues but not randomUUID on local pages.
    return Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')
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
  function check(value){if(!value)throw Error('文件格式、网址或引用无效，未覆盖本机数据')}
  const nameOK=v=>typeof v==='string'&&v.trim()&&v.length<=256
  const idOK=v=>typeof v==='string'&&/^[\w-]{1,100}$/.test(v)&&!Object.hasOwn(Object.prototype,v)
  function target(e){
    check(e&&nameOK(e.name)&&idOK(e.id)&&template(e.url))
    return {id:e.id,name:e.name,url:e.url}
  }
  const defaults=['browser','baidu','google','bing','bilibili','github']
  function validateEngines(data,out){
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
  }

  // ID, display name, base gradient, and three edge colours.
  const wallpapers={
    '浅色':[
      ['silver','青岚','f1f9ff','fbfaf1','ddf6f1','e7eaff'],
      ['ice','冰川','b8d6eb','dce9fb','b3c4e3','a3efe6','ccc4ff','f9ddd8'],
      ['mint','薄荷','bce5db','d9eee1','a9d0c8','a1d5ed','f6ffbf','82d4bb'],
      ['breeze','微光','f6fafc','f5fafc','f4fbfc','f2fbfc','f2fcfa','f5fbf6','f8faf2','fafaee'],
      ['petal','樱粉','efccdc','fce2dc','d6b6cd','feeed6','e5d3fd','ffadba'],
      ['lilac','淡藤','d2c6ed','e6e2f8','b9c0e6','b5e5f5','fbd4ef','cbb8e2']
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
  const defaultWallpaper='silver'
  const palettes=new Map(Object.entries(wallpapers).flatMap(([group,rows])=>
    rows.map(([id,name,...colors])=>[id,{name,group,colors:colors.map(hex=>'#'+hex)}])))
  const legacyWalls=new Map([['linen','breeze'],['coast','mist'],['sky','ice'],['night','ink'],['dawn','coral']])
  const newBrand=(mode='hidden')=>({mode,x:50,y:20,size:72})
  const marks=['google','bing','baidu','so360','sogou','duckduckgo','yahoo']

  // The file budget is in UTF-8 bytes. Do not offer a download we cannot read.
  const backupLimit=8_000_000
  const canImport=n=>Number.isSafeInteger(n)&&n>=0&&n<=backupLimit
  function backupText(data){
    const encoder=new TextEncoder()
    for(const indent of [2,0]){
      const text=JSON.stringify(data,null,indent)
      if(canImport(encoder.encode(text).length))return text
    }
    throw Error('配置超过 8 MB，请精简后再导出。')
  }
  const scenes = {tide:'潮汐', dusk:'晚霞', aurora:'极光'}
  const scene = id => typeof id === 'string' && Object.hasOwn(scenes,id)
  const localFile = id => typeof id === 'string' && /^(?:[a-f0-9]{32}|[a-f0-9]{36}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.test(id)
  function restoreMedia(data,out,allowFiles=true){
    if(Number.isInteger(data.wallBlur) && data.wallBlur >= 0 && data.wallBlur <= 40) out.wallBlur = data.wallBlur
    if(scene(data.wall) || (allowFiles && localFile(data.wall))){
      out.wall = data.wall
      if(data.wallPaused === true) out.wallPaused = true
    }
  }
  function exportMedia(data){
    delete data.bg
    if(!scene(data.wall)){
      delete data.wall
      delete data.wallPaused
    }
  }
  // A minimal-only save can edit these controls but has no opinion about
  // other entries. Preserve their order and the user's existing exclusions.
  function mergeMinimalLists(next,current){
    for(const [key,owned] of [
      ['menuItems',['editMode']], ['hiddenWidgets',['minimal.search','minimal.brand']]
    ]){
      const values=next[key]
      if(!Array.isArray(values))continue
      check(values.length<=512)
      if(!values.every(id=>owned.includes(id)))continue
      const kept=current[key].filter(id=>!owned.includes(id)||values.includes(id))
      const merged=[...new Set([...kept,...values])]
      check(merged.length<=512)
      next[key]=merged
    }
  }
  function importMedia(next,current){
    // A portable backup cannot grant access to a file stored in this profile.
    exportMedia(next)
    if(localFile(current.wall)){
      next.wall = current.wall
      next.wallPaused = !!current.wallPaused
    }else if(current.bg && !next.wall) next.bg = current.bg
  }
  return {uid,web,template,query,check,nameOK,idOK,target,defaults,validateEngines,
    scenes,scene,restoreMedia,exportMedia,importMedia,mergeMinimalLists,
    wallpapers,defaultWallpaper,palettes,legacyWalls,newBrand,marks,backupLimit,canImport,backupText}
})()
if(typeof module!=='undefined')module.exports=TablayBase
