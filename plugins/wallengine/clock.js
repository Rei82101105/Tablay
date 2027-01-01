// Read the timing data used by common Wallpaper Engine blend templates.
// Project scripts are inert strings. No evaluator, imports or project callbacks.
const SceneClock=(()=>{
 let props={},tasks=[],timer,visibility,paused=false
 let overrides=[],applied,pending=false
 const raw=v=>v&&typeof v==='object'?v.value:v
 const pick=(bag,key)=>bag&&typeof key==='string'&&Object.hasOwn(bag,key)?raw(bag[key]):undefined
 const num=v=>typeof v==='number'||typeof v==='string'&&/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(v)?Number(v):NaN
 function setting(binding,id){
  const bag=binding.scriptproperties||binding.scriptProperties
  const input=bag&&Object.hasOwn(bag,id)?bag[id]:null
  const key=input?.user?.name??input?.user
  const value=pick(props,key),condition=input?.user?.condition
  if(value!=null&&condition!=null&&typeof raw(input)==='boolean')return String(value)===String(condition)
  return value??raw(input)
 }
 function parameter(binding,id){
  return num(setting(binding,id))
 }
 function rise(t){
  return t<=0?0:t>=1?1:t*t*(3-2*t)
 }
 function period(start,end,width){
  // Fade *into* a keyframe over the interval immediately preceding it.
  // Use a circular clock so the end of a night interval can be tomorrow.
  const span=end>start?end-start:end+24-start
  width=Math.min(width,span,24-span)
  return hour=>{
   if(span===24)return 1
   const t=(hour-start+24)%24
   if(!width)return t<span?1:0
   if(t>=24-width)return rise((t-24+width)/width)
   return 1-rise((t-span+width)/width)
  }
 }
 // An exact time window can also be stored as two comparisons, without
 // the editor's smoothStep preset. Accept only this small, closed form.
 function timeGate(binding,s){
  if(s.length>768)return null
  const body=s.match(/^(?:['"]usestrict['"];?)?(?:export)?functionupdate\(\w{0,32}\)\{(?:(?:const|let|var)([a-zA-Z_]\w{0,31})=(engine\.timeOfDay(?:\*24)?|newDate\(\)\.getHours\(\));)?return([^;{}]+);?\}$/)
  if(!body)return null
  const [condition,yes,no,...more]=body[3].split(/[?:]/)
  const branch=v=>v==='true'?true:v==='false'?false:num(v)
  const high=yes===undefined?true:branch(yes),low=yes===undefined?false:branch(no)
  if(more.length||![high,low].every(v=>v>=0&&v<=1))return null
  const terms=condition.split(/(&&|\|\|)/)
  if(terms.length!==1&&terms.length!==3)return null
  function range(term){
   const m=term.match(/^([\w.()*]+)(>=|>|<=|<)([\w.]+)(\/24)?$/)
   if(!m)return
   const name=body[1]&&m[1]===body[1]?body[2]:m[1]
   const clock=name==='engine.timeOfDay'?h=>h/24:name==='engine.timeOfDay*24'?h=>h:
     name==='newDate().getHours()'?Math.floor:null
   if(!clock)return
   const field=m[3].match(/^(scriptProperties|engine\.userProperties)\.(\w+)$/)
   const raw=field?field[1]==='scriptProperties'?parameter(binding,field[2]):num(pick(props,field[2])):num(m[3])
   const edge=m[4]?raw/24:raw
   if(!(edge>=0&&edge<=(name==='engine.timeOfDay'?1:24)))return
   const op=m[2]
   return h=>op==='<'?clock(h)<edge:op==='<='?clock(h)<=edge:op==='>'?clock(h)>edge:clock(h)>=edge
  }
  const a=range(terms[0]),b=terms.length===3&&range(terms[2])
  if(!a||terms.length===3&&!b)return null
  const active=!b?a:terms[1]==='&&'?h=>a(h)&&b(h):h=>a(h)||b(h)
  return hour=>active(hour)?high:low
 }
 function rule(binding){
  const source=binding?.script
  if(typeof source!=='string'||source.length>65536||!source.includes('timeOfDay')&&!source.includes('getHours('))return null
  const s=source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n\r]*/g,'').replace(/\s+/g,'')
  if(!s.includes('smoothStep('))return timeGate(binding,s)
  if(!s.includes('engine.timeOfDay'))return null
  const constants=new Map()
  for(const m of s.matchAll(/(?:const|let|var)(START_HOUR|END_HOUR|BLEND_DURATION|dayTime|nightTime|blendTime)=(?:scriptProperties\.([\w]+)|([\d.]+))(?:;|,|$)/g)){
   constants.set(m[1],m[2]?parameter(binding,m[2]):num(m[3]))
  }
  const start=constants.get('START_HOUR')??constants.get('dayTime')
  const end=constants.get('END_HOUR')??constants.get('nightTime')
  const width=constants.get('BLEND_DURATION')??constants.get('blendTime')??num(s.match(/-([\d.]+)\)\/24/)?.[1]??'.004')
  if(!(start>=0&&start<24&&end>=0&&end<=24&&width>=0&&width<=24)||start===end)return null
  const inside=period(start,end,width)
  let blend
  if(s.includes('Math.max(')){
   const wrap=s.includes('scriptProperties.time>scriptProperties.timeN')&&end<=parameter(binding,'timeN')
   blend=wrap?period(end,start,width):hour=>1-inside(hour)
  }else if(/\)\*(?:WEMath\.)?smoothStep\(/.test(s))blend=inside
  else return null
  if(s.includes('engine.userProperties.timeofday')){
   const manual=num(pick(props,'timeofday'))
   if(manual===1||manual===2){
    if(s.includes('returnengine.userProperties.timeofday-1'))return ()=>manual-1
    const m=s.match(new RegExp('timeofday===?'+manual+'\\)\\{?return([\\d.]+)'))
    if(m&&Number.isFinite(num(m[1])))return ()=>Number(m[1])
   }
  }
  const mix=s.match(/return(?:WEMath\.)?mix\(([\d.]+),([\d.]+),/)
  if(mix&&Number.isFinite(num(mix[1]))&&Number.isFinite(num(mix[2]))){
   const a=Number(mix[1]),b=Number(mix[2])
   return hour=>a+(b-a)*blend(hour)
  }
  if(s.includes('normalizeColor(')){
   const colors=[...s.matchAll(/normalizeColor\(\{x:([\d.]+),y:([\d.]+),z:([\d.]+)\}/g)]
   if(colors.length!==2)return null
   const [day,night]=colors.map(m=>m.slice(1).map(v=>num(v)/255))
   if(![...day,...night].every(v=>v>=0&&v<=1))return null
   const mode=num(pick(props,'timeofday'))
   if(mode===1||mode===2)return ()=>mode===1?day:night
   // The automatic branch sometimes uses an entirely different palette.
   // Accept only constant channels and literal WEMath.mix endpoints.
   const auto=s.slice(s.lastIndexOf('normalizeColor({'))
   const channels=[...auto.matchAll(/[{,][xyz]:(?:(?:WEMath\.)?mix\(([\d.]+),([\d.]+),|([\d.]+)(?=[,}]))/g)]
   let from=day,to=night
   if(channels.length===3&&auto.includes('mix(')){
    const a=channels.map(m=>num(m[1]??m[3])/255)
    const b=channels.map(m=>num(m[2]??m[3])/255)
    if([...a,...b].every(v=>v>=0&&v<=1)){from=a;to=b}
   }
   return hour=>{
    const weight=1-inside(hour)
    return weight===0?from:weight===1?to:from.map((v,i)=>v+(to[i]-v)*weight)
   }
  }
  return blend
 }
 // Match data from the built-in clock and date presets. Match only their
 // display formats, never evaluate the body of a project function.
 function textRule(binding){
  const source=binding?.script
  if(typeof source!=='string'||source.length>32768||!source.includes('new Date'))return null
  const option=(id,fallback)=>setting(binding,id)??fallback
  const enabled=id=>[true,'true',1,'1'].includes(option(id,false))
  const pad=n=>String(n).padStart(2,'0')
  const delim=fallback=>String(option('delimiter',source.match(/(?:let|const|var)\s+delimiter\s*=\s*['"]([^'"]{0,8})['"]/)?.[1]??fallback)).slice(0,12)
  const compact=source.replace(/\s+/g,'')
  // A showSeconds switch can append seconds to the clock or blank a
  // separate seconds label. Only blank it for a literal text clear.
  const hide=/if\((!?)scriptProperties\.(showCD|showDate|showWeek|showTime|showSeconds|showState)\)\{?(?:value|week|seconds)=['"](?:\\0)?['"](?=[;}])/g
  for(const [,invert,key] of compact.matchAll(hide)){
   if(option(key,null)!=null&&enabled(key)!==!!invert)return ()=>''
  }
  if(source.includes('getHours()')&&source.includes('getMinutes()')){
   const separator=delim(':')
   const twelve=enabled('use12hFormat')||option('use24hFormat',!compact.includes('use24hFormat=false'))===false
   const seconds=source.includes('getSeconds()')&&(enabled('showSeconds')||!source.includes('showSeconds')||compact.includes('showSeconds=true'))
   const ampm=twelve&&source.includes('suffix')&&source.includes('PM')
   return d=>{
    const h=d.getHours()
    return pad(twelve?h%12||12:h)+separator+pad(d.getMinutes())+(seconds?separator+pad(d.getSeconds()):'')+
     (ampm?h<12?' AM':' PM':'')
   }
  }
  if(source.includes('getDay()')){
   const rows=source.match(/new\s+Array\s*\(([^)]{1,500})\)/)?.[1]
   if(rows){
    const labels=[...rows.matchAll(/["']([^"']{1,48})["']/g)].map(m=>m[1])
    if(labels.length===7)return d=>labels[d.getDay()]
   }
   // Some presets publish a short and long localized list in the same
   // binding. Extract literal labels only from the selected format.
   const labels=(type,count)=>{
    const id=type+'Format',mode=String(option(id,'1'))
    for(const [,name,choice,list] of source.matchAll(/if\s*\(\s*scriptProperties\.(dayFormat|monthFormat)\s*={2,3}\s*['"]?(\d{1,2})['"]?\s*\)\s*\{\s*(?:day|months)\s*=\s*\[([^\]]{1,1024})\]/g)){
     if(name!==id||mode!==choice)continue
     const parts=list.split(',').map(v=>v.trim().match(/^(['"])([^'"]{0,48})\1$/)?.[2]?.replace(/\\n/g,'\n'))
     if(parts.length===count&&parts.every(v=>v!==undefined))return parts
    }
   }
   if(enabled('showDay')&&source.includes('dayFormat')){
    const days=labels('day',7)
    if(days)return d=>days[d.getDay()]
    const style=String(option('dayFormat','1'))
    return d=>{
     const word=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][d.getDay()]
     return style==='2'?word.toUpperCase().split('').join(' '):word
    }
   }
   if(option('showDay',null)!=null&&!enabled('showDay')&&source.includes('getFullYear()')&&source.includes('getMonth()')&&source.includes('getDate()')){
    const months=labels('month',12)
    const sep=enabled('useDelimiter')?String(option('addDelimiter','/')).slice(0,12):' '
    if(months)return d=>[d.getDate(),months[d.getMonth()],d.getFullYear()].join(sep)
   }
  }
  if(source.includes('getFullYear()')&&source.includes('getMonth()')&&source.includes('getDate()')&&!source.includes('getDay()')){
   const separator=delim(source.match(/year\s*\+\s*["']([^"']{1,8})["']/)?.[1]??'-')
   return d=>(option('showYear',true)?d.getFullYear()+separator:'')+pad(d.getMonth()+1)+separator+pad(d.getDate())
  }
  if(source.includes('getHours()')){
   const bands=[...source.matchAll(/if\s*\(\s*hours\s*(==|<=|<)\s*(\d{1,2})\s*\)\s*\{?\s*value\s*=\s*['"]([^'"]{1,40})['"](?:\s*\+\s*['"]([^'"]{1,40})['"])?/g)]
   const label=m=>(m[3]+(m[4]||'')).replace(/\\n/g,'\n')
   const end=source.match(/else\s*\{\s*value\s*=\s*["']([^"']{1,40})["']/)?.[1]
   if(bands.length)return d=>{
    const h=d.getHours()
    const match=bands.find(([,op,n])=>op==='=='?h===+n:op==='<'?h<+n:h<=+n)
    return match?label(match):end??''
   }
  }
  if(source.includes('getSeconds()')&&/\(\d\d\)/.test(binding.value))return d=>'('+pad(d.getSeconds())+')'
  return null
 }
 function angleRule(input){
  const s=typeof input?.script==='string'?input.script.replace(/\s/g,''):''
  if(!s.includes('engine.timeOfDay')||s.includes('scriptProperties.use')&&![true,'true',1,'1'].includes(setting(input,'use')))return null
  if(s.includes('engine.timeOfDay*-720'))return hour=>-Math.PI*hour/6
  if(s.includes('engine.timeOfDay*24)%1')&&s.includes('*-360'))return hour=>-2*Math.PI*(hour%1)
  if(s.includes('engine.timeOfDay*1440)%1')&&s.includes('*-360'))return hour=>-2*Math.PI*((hour*60)%1)
  return null
 }
 function handRule(input){
  const s=typeof input?.script==='string'&&input.script.length<65536?input.script.replace(/\s/g,''):''
  const cycle=s.match(/mintime=\(engine\.timeOfDay\.toFixed\(\d+\)(?:\*(24|1440))?\)%1;/)
  const size=s.match(/value\.y=([\d.]+)-mintime\*([\d.]+);/)
  if(!cycle||!size||!s.includes('(mintime-0.25)'))return
  const initial=num(size[1]),slope=num(size[2]),rate=Number(cycle[1]||1)
  if(!(initial>0&&initial<=100&&slope>0&&slope<=initial*4))return
  return hour=>initial-slope*(.25-Math.abs(hour*rate/24%.5-.25))
 }
 function soundGate(layer,field){
  const s=field?.script
  if(!layer.soundprops||typeof s!=='string'||s.length>65536||
     !s.includes('scriptProperties.play')||!s.includes('thisLayer.isPlaying(')||!s.includes('thisLayer.play('))return
  const on=setting(field,'play')
  if(typeof on==='boolean')layer.soundprops.startsilent=!on
 }
 function particles(renderers){
  if(!overrides.length||!pending&&applied===renderers)return
  applied=renderers;pending=false
  for(const entry of overrides){
   const group=renderers.get(entry.id)
   if(!group||entry.current==null)continue
   for(const particle of group){
    if(Array.isArray(entry.current))particle.setColorOverride?.(entry.current)
    else particle.setOverrideValue(entry.key,entry.current)
   }
  }
 }
 function update(date=new Date()){
  const hour=date.getHours()+date.getMinutes()/60+(date.getSeconds()+date.getMilliseconds()/1000)/3600
  let dirty=false
  for(const task of tasks)if(task(hour,date)===true)dirty=true
  if(dirty)visibility?.()
 }
 function pause(value){
  paused=value
  clearInterval(timer);timer=null
  if(!paused&&tasks.length){
   update()
   timer=setInterval(update,250)
  }
 }
 function stop(){
  clearInterval(timer);timer=null;tasks=[];visibility=null
  overrides=[];applied=null;pending=false
 }
 function attach(layers,recompute){
  stop()
  visibility=recompute
  function bind(target,key,field,kind){
   const read=rule(field)
   if(!read)return
   tasks.push(hour=>{
    const value=read(hour)
    const next=kind==='visible'?!!value:Array.isArray(value)&&key==='value'?value.join(' '):value
    if(target[key]===next)return false
    target[key]=next
    return kind==='visible'
   })
  }
  for(const layer of layers){
   const raw=layer.srcObject
   const text=layer.isText&&textRule(raw?.text)
   if(text)tasks.push((hour,date)=>{layer.text=text(date)})
   const rotate=angleRule(raw?.angles)
   const length=rotate&&handRule(raw?.scale)
   if(length)tasks.push(hour=>{
    const y=length(hour)
    if(layer.localScale)layer.localScale[1]=y
    if(layer.scale)layer.scale[1]=y
   })
   if(rotate)tasks.push(hour=>{
    const z=rotate(hour)
    if(layer.localAngles)layer.localAngles[2]=z
    if(layer.angles)layer.angles[2]=z
   })
   soundGate(layer,raw?.volume)
   const volume=rule(raw?.volume)
   if(volume&&layer.soundprops)tasks.push(hour=>{
    const next=volume(hour)
    if(layer.soundprops.volume===next)return
    layer.soundprops.volume=next
    layer.soundCtl?.setVolume?.(next)
   })
   for(const [key,field] of Object.entries(raw?.instanceoverride||{})){
    const read=rule(field)
    if(!read||!['alpha','brightness','size','count','rate','speed','lifetime','colorn'].includes(key))continue
    const entry={key,id:layer.id}
    overrides.push(entry)
    tasks.push(hour=>{
     const next=read(hour)
     if(entry.current!==next){pending=true;entry.current=next}
    })
   }
   bind(layer,'visibleSelf',raw?.visible,'visible')
   bind(layer,'alpha',raw?.alpha)
   bind(layer,'brightness',raw?.brightness)
   if(raw?.color?.script?.includes?.('normalizeColor('))bind(layer,'color',raw.color)
   for(const effect of layer.effects||[]){
    bind(effect,'visible',effect.visibleScript,'visible')
    for(const pass of effect.passes||[]){
     for(const field of Object.values(pass.constantshadervalues||{}))bind(field,'value',field)
    }
   }
  }
  pause(paused)
 }
 return {use(fields){props=fields||{}},rule,setting,attach,update,particles,stop,pause}
})()
