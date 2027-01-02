const Core = (() => {
  const base = typeof module === 'undefined' ? TablayBase : require('./base.js')
  const {check, defaults, validateEngines, marks, newBrand, palettes, legacyWalls} = base
  const lite = typeof document !== 'undefined' && document.documentElement.dataset.edition === 'lite'
  const hosts = new Map([
    ['github.com','github'], ['baidu.com','baidu'], ['google.com','google'], ['bing.com','bing'],
    ['bilibili.com','bilibili'], ['search.bilibili.com','bilibili']
  ])
  const identify = url => hosts.get(new URL(url).hostname.replace(/^www\./,''))
  const minimalRanges = {
    searchX:[0,100,50], searchY:[0,100,32], searchWidth:[280,2048,600], searchHeight:[38,100,46]
  }
  const minimalDefaults = () => Object.fromEntries(Object.entries(minimalRanges).map(([k,r]) => [k,r[2]]))

  function initial(){
    return {
      schemaVersion:1, kernelVersion:1, full:false, minimal:minimalDefaults(), brand:newBrand(),
      menuItems:['editMode'], hiddenWidgets:[], motion:true, paperEntrance:'soft', windowsSettings:false, pinSettings:lite, uiAccent:base.uiAccent(),
      language:'system',
      engineOptions:[...defaults], engine:'browser', basicSuggestions:true,
      ...base.suggestionDefaults, mode:base.defaultWallpaper, shade:12
    }
  }

  // Carry unknown JSON through restores without exposing it to rendering or input handlers.
  // A WeakMap keeps the envelope attached to its owner even during import preview and undo.
  const envelopes = new WeakMap()
  const unknown = (raw,known) => Object.fromEntries(
    Object.entries(raw).filter(([key]) => !Object.hasOwn(known,key))
  )
  function validate(data){
    if((Number.isInteger(data?.schemaVersion) && data.schemaVersion > 1) ||
       (Number.isInteger(data?.kernelVersion) && data.kernelVersion > 1))
      throw Object.assign(Error('配置来自较新的版本，请更新 Tablay 后再试。原数据已保留。'), {code:'NEWER_CONFIG'})
    check(data?.schemaVersion === 1 && (data.kernelVersion === undefined || data.kernelVersion === 1))
    const out = initial()
    if(data.pinSettings===undefined)out.pinSettings=false
    out.uiAccent=base.uiAccent(data.uiAccent)
    const extra = unknown(data,out)
    for(const key of ['bg','wall','wallBlur','wallPaused','paperBackup','tablayRecords','breezeShade','silverShade']) delete extra[key]
    const number = (n,min,max) => check(Number.isInteger(n) && n >= min && n <= max)
    for(const key of ['pinSettings','windowsSettings','motion','basicSuggestions','full']){
      if(data[key] === undefined) continue
      check(typeof data[key] === 'boolean')
      if(key !== 'full') out[key] = data[key]
    }
    if(data.language !== undefined){
      check(['system','zh','en'].includes(data.language))
      out.language = data.language
    }
    for(const key of ['menuItems','hiddenWidgets']){
      if(data[key] === undefined) continue
      const values = data[key]
      check(Array.isArray(values) && values.length <= 512 && values.every(id => typeof id === 'string' && id.length <= 100))
      out[key] = [...new Set(values)]
    }
    if(data.minimal !== undefined){
      const value = data.minimal
      check(value && typeof value === 'object' && !Array.isArray(value))
      for(const [key,[min,max]] of Object.entries(minimalRanges)){
        if(value[key] === undefined) continue
        number(value[key],min,max)
        out.minimal[key] = value[key]
      }
      extra.minimal = unknown(value,out.minimal)
    }
    if(data.brand !== undefined){
      const {mode,x,y,size} = data.brand || {}
      check(['hidden','default','auto',...marks].includes(mode))
      number(x,0,100)
      number(y,0,100)
      number(size,24,200)
      out.brand = {mode,x,y,size}
      extra.brand = unknown(data.brand,out.brand)
    }
    validateEngines(data,out,extra)
    const options = new Map()
    for(const [i,item] of out.engineOptions.entries()){
      if(typeof item !== 'string') options.set(item.id,unknown(data.engineOptions[i],item))
    }
    out.mode = legacyWalls.get(data.mode) ?? data.mode
    check(palettes.has(out.mode))
    if(data.paperEntrance!==undefined){
      check(['instant','soft','flow'].includes(data.paperEntrance))
      out.paperEntrance=data.paperEntrance
    }
    for(const key of ['shade','breezeShade','silverShade','wallBlur']){
      if(data[key] === undefined) continue
      number(data[key],0,key === 'wallBlur' ? 40 : 70)
      out[key] = data[key]
    }
    base.restoreMedia(data,out)
    if(!out.wall && typeof data.bg === 'string' && /^data:image\/(?:jpeg|png|webp|avif|gif|bmp);base64,[\w+/=]+$/.test(data.bg)){
      out.bg = data.bg
    }
    envelopes.set(out,{extra,options})
    return out
  }

  function serialize(state){
    const {extra,options} = envelopes.get(state) || {}
    return {
      ...extra,...state, full:false,
      minimal:{...extra?.minimal,...state.minimal},
      brand:{...extra?.brand,...state.brand},
      engineOptions:state.engineOptions.map(item =>
        typeof item === 'string' ? item : {...options?.get(item.id),...item})
    }
  }
  function exportConfig(state){
    const data = serialize(state)
    delete data.installTokens
    base.exportMedia(data)
    return data
  }
  function importConfig(data,current){
    const next = validate(data)
    delete envelopes.get(next).extra.installTokens
    // A Full backup can have passed through Lite, in which case it has both
    // kernelVersion and pages. Never mix its library with a previous one.
    if(data.kernelVersion === 1 && data.pages === undefined){
      // A fresh backup only describes controls available here. Keep any local
      // settings it cannot express, without interpreting their contents.
      const local = envelopes.get(current)?.extra
      const incoming = envelopes.get(next)
      if(local){
        const extra = {...local,...incoming.extra}
        for(const key of ['minimal','brand']) extra[key] = {...local[key],...incoming.extra[key]}
        incoming.extra = extra
      }
      base.mergeMinimalLists(next,current)
    }
    base.importMedia(next,current)
    return next
  }
  return {...base,lite,identify,minimalRanges,minimalDefaults,
    initial,validate,serialize,exportConfig,importConfig}
})()
if(typeof module !== 'undefined') module.exports = Core
