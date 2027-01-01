// Only the selected place travels with a layout. Consent, forecast results and
// in-flight requests belong to this browser, never to the portable preference.
const WeatherWidget=(()=>{
 const normalize=TablayBase.normalizeWeather
 const api='https://api.open-meteo.com',geo='https://geocoding-api.open-meteo.com'
 const localKey='tablay.weather.allowed.v1'
 const cities=[
  ['北京',39.904,116.407],['上海',31.23,121.474],['广州',23.129,113.264],['深圳',22.543,114.058],
  ['杭州',30.274,120.155],['成都',30.573,104.067],['武汉',30.593,114.306],['南京',32.06,118.797],
  ['重庆',29.563,106.552],['西安',34.342,108.94],['天津',39.084,117.201],['长沙',28.228,112.939],
  ['香港',22.319,114.169],['台北',25.034,121.565],['东京',35.676,139.65],['新加坡',1.352,103.82],
  ['伦敦',51.507,-.128],['纽约',40.713,-74.006],['巴黎',48.857,2.352],['悉尼',-33.869,151.209]
 ].map(([name,lat,lon])=>({name,lat,lon}))
 const key=p=>p.lat+','+p.lon
 const scope=host=>({origins:[host+'/*']})
 function allowed(){
  try{
   const a=JSON.parse(localStorage.getItem(localKey))
   if(Array.isArray(a))return a.filter(x=>typeof x==='string').slice(-128)
  }catch{}
  return []
 }
 function localOnly(){
  return typeof privateHost!=='undefined'&&privateHost||Platform.api?.extension?.inIncognitoContext
 }
 async function access(host,ask=false){
  if(localOnly())return false
  const p=Platform.api?.permissions
  if(!p)return !Platform.api?.runtime?.id
  try{return await (ask?p.request(scope(host)):p.contains(scope(host)))}catch{return false}
 }
 async function query(host,path,params,signal){
  const url=new URL(path,host)
  url.search=new URLSearchParams(params)
  const res=await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'})
  if(!res.ok)throw Error('天气服务暂不可用')
  return res.json()
 }
 const cache=new Map(),pending=new Map()
 const knownCodes=new Set([0,1,2,3,45,48,51,53,55,56,57,61,63,65,66,67,71,73,75,77,80,81,82,85,86,95,96,99])
 function timely(time){
  if(time===undefined)return true
  // The forecast query uses the provider's UTC default.
  if(typeof time!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?Z?$/.test(time))return false
  const stamp=Date.parse(time.replace(/Z?$/,'Z'))
  const age=Date.now()-stamp
  return age>=-15*60000&&age<=180*60000&&new Date(stamp).toISOString().slice(0,16)===time.slice(0,16)
 }
 function describe(code){
  if(code===0)return '晴'
  if(code<=2)return '多云'
  if(code===3)return '阴'
  if(code<=48)return '雾'
  if(code<=57)return '毛毛雨'
  if(code<=67)return '雨'
  if(code<=77)return '雪'
  if(code<=82)return '阵雨'
  if(code<=86)return '阵雪'
  return '雷雨'
 }
 function remember(id,text,minutes){
  if(cache.size>=64)cache.delete(cache.keys().next().value)
  cache.set(id,{text,expires:Date.now()+minutes*60000})
  return text
 }
 async function forecast(place,current){
  const id=key(place)
  if(!allowed().includes(id)||!await access(api)||!current()||!allowed().includes(id))return '点击授权'
  if(cache.get(id)?.expires>Date.now())return cache.get(id).text
  if(pending.has(id))return pending.get(id)
  if(document.hidden)return '等待更新'
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),8000)
  const task=query(api,'/v1/forecast',{latitude:place.lat,longitude:place.lon,current:'temperature_2m,weather_code'},controller.signal)
   .then(({current})=>{
    const t=current?.temperature_2m,c=current?.weather_code
    if(!Number.isFinite(t)||Math.abs(t)>120||!knownCodes.has(c)||!timely(current.time))throw Error()
    return remember(id,Math.round(t)+'° · '+describe(c),20)
   }).catch(()=>remember(id,'暂时无法更新',2)).finally(()=>{clearTimeout(timeout);pending.delete(id)})
  pending.set(id,task)
  return task
 }
 // Only visible, connected instances subscribe. A single observer and wake-up
 // timer cover both desktops, including virtualized rows that leave and return.
 const visible=new Set()
 let observer,timer
 function update(el){
  const p=el.place,request=el.request={}
  const current=()=>visible.has(el)&&el.place===p&&el.request===request&&!document.hidden
  forecast(p,current).then(text=>{
   if(current()&&el.lastChild.textContent!==text)el.lastChild.textContent=text
  })
 }
 function tick(){
  clearTimeout(timer)
  if(document.hidden||!visible.size)return
  visible.forEach(update)
  timer=setTimeout(tick,120000)
 }
 function watch(){
  if(observer)return
  observer=new IntersectionObserver(entries=>{
   for(const {target,intersectionRect:r} of entries){
    if(target.isConnected&&r.width&&r.height){
     const first=!visible.size
     visible.add(target)
     if(first)tick()
     else if(!document.hidden)update(target)
    }else visible.delete(target)
   }
   if(!visible.size)clearTimeout(timer)
  })
  document.addEventListener('visibilitychange',tick)
  window.addEventListener('online',()=>{cache.clear();tick()})
  window.addEventListener('storage',e=>{if(e.key===localKey)tick()})
  Platform.api?.permissions?.onRemoved?.addListener(tick)
  customElements.define('tablay-weather',class extends HTMLElement{
   connectedCallback(){if(this.place)observer.observe(this)}
   disconnectedCallback(){
    observer.unobserve(this)
    visible.delete(this)
    if(!visible.size)clearTimeout(timer)
   }
  })
 }
 function node(parent,tag,text,cls){
  const el=document.createElement(tag)
  if(cls)el.className=cls
  if(text)el.textContent=text
  parent.append(el)
  return el
 }
 function render(el,value,{preview=false}={}){
  const place=normalize(value)
  const live=place&&!preview&&!localOnly()
  if(live)watch()
  const box=document.createElement(live?'tablay-weather':'span')
  if(live)box.place=place
  node(box,'span',place?.name||'天气','weatherCity')
  node(box,'span',!place?'选择城市':preview?'当地天气':live?'正在更新':'已暂停联网','weatherNow')
  el.classList.add('weatherContent')
  el.replaceChildren(box)
  return ()=>box.remove()
 }
 function edit(anchor,value,commit){
  const dialog=node(document.body,'dialog','','uiSheet weatherDialog')
  dialog.setAttribute('aria-label','天气地点')
  dialog.onkeydown=e=>e.stopPropagation()
  node(dialog,'h2','天气地点')
  const field=node(dialog,'input')
  field.type='search'
  field.maxLength=48
  field.placeholder='输入城市，或选下方常用地点'
  field.setAttribute('aria-label','城市名称')
  const list=node(dialog,'div','','weatherCities')
  const status=node(dialog,'small')
  status.setAttribute('role','status')
  let pick=normalize(value),revision=0,request
  const details=node(dialog,'details')
  node(details,'summary','手动填写经纬度')
  const coords=node(details,'div','','weatherCoords')
  function coordinate(label,limit){
   const input=node(coords,'input')
   input.type='number'
   input.step='any'
   input.min=-limit
   input.max=limit
   input.placeholder=label
   input.setAttribute('aria-label',label)
   input.oninput=()=>{cancel();pick=null;status.textContent='';for(const b of list.children)b.removeAttribute('aria-pressed')}
   return input
  }
  const lat=coordinate('纬度',90),lon=coordinate('经度',180)
  const info=node(dialog,'p','联网查找会发送城市名，启用后按所选坐标更新天气。')
  const link=node(info,'a',' Open-Meteo · GeoNames')
  link.href='https://open-meteo.com/'
  link.target='_blank'
  link.rel='noopener noreferrer'
  const actions=node(dialog,'div','','weatherActions')
  const lookup=node(actions,'button','联网查找')
  const close=node(actions,'button','取消')
  const save=node(actions,'button','启用天气','weatherSave')
  if(localOnly()){
   lookup.disabled=save.disabled=true
   info.textContent='隐私窗口中不联网获取天气。'
  }
  function cancel(){revision++;request?.abort()}
  function choose(place){
   cancel()
   pick=place
   field.value=place.name
   lat.value=place.lat
   lon.value=place.lon
   status.textContent=place.name+' · '+place.lat+'°, '+place.lon+'°'
   for(const b of list.children)b.setAttribute('aria-pressed',String(b.dataset.coords===key(place)))
  }
  function show(rows){
   list.replaceChildren()
   for(const place of rows){
    const b=node(list,'button',place.label||place.name)
    b.dataset.coords=key(place)
    b.onclick=()=>choose(place)
   }
  }
  show(cities)
  if(pick)choose(pick)
  field.oninput=()=>{
   cancel()
   const q=field.value.trim()
   const rows=cities.filter(p=>p.name.includes(q))
   show(rows)
   status.textContent=rows.length?'':'可联网查找，或填入经纬度'
   pick=rows.find(p=>p.name===q)
   lat.value=lon.value=''
   if(pick)choose(pick)
  }
  lookup.onclick=async()=>{
   const name=field.value.trim()
   if(!name){field.focus();return}
   cancel()
   const id=revision
   status.textContent='正在查找…'
   try{
    if(!await access(geo,true))throw Error()
    if(id!==revision)return
    request=new AbortController()
    const abort=request
    const timeout=setTimeout(()=>abort.abort(),8000)
    const data=await query(geo,'/v1/search',{name,count:10,language:'zh'},abort.signal).finally(()=>clearTimeout(timeout))
    if(id!==revision)return
    const region=value=>typeof value==='string'?value.trim().slice(0,36):''
    const rows=(data.results||[]).slice(0,10).flatMap(r=>{
     const p=normalize({name:r.name,lat:r.latitude,lon:r.longitude})
     return p?[{...p,label:[p.name,region(r.admin1),region(r.country)].filter(Boolean).join(' · ')}]:[]
    })
    show(rows)
    status.textContent=rows.length?'请选择一个地点':'没有找到匹配地点'
   }catch{if(id===revision)status.textContent='查找失败，请检查网络和站点授权'}
  }
  save.onclick=async()=>{
   const next=normalize(pick||{name:field.value,lat:lat.valueAsNumber,lon:lon.valueAsNumber})
   if(!next){status.textContent='请选择城市，或填写名称和有效经纬度';return}
   cancel()
   const id=revision
   save.disabled=true
   try{
    const ok=await access(api,true)
    if(id!==revision||!dialog.open)return
    if(!ok){status.textContent='需要允许访问天气服务才能更新';return}
    if(!anchor.isConnected){dialog.close();return}
    const raw=localStorage.getItem(localKey),coords=key(next)
    const grants=JSON.stringify([...allowed().filter(x=>x!==coords),coords].slice(-128))
    localStorage.setItem(localKey,grants)
    let saved=false
    try{
     saved=commit(next)!==false
    }finally{
     if(!saved&&localStorage.getItem(localKey)===grants){
      if(raw==null)localStorage.removeItem(localKey)
      else localStorage.setItem(localKey,raw)
     }
    }
    if(!saved){status.textContent='保存失败，请重试';return}
    tick()
    dialog.close()
   }catch{status.textContent='无法保存天气地点'}
   finally{save.disabled=false}
  }
  close.onclick=()=>dialog.close()
  dialog.onclose=()=>{
   cancel()
   UIMotion.afterClose(dialog,()=>dialog.remove())
   if(anchor.isConnected)anchor.focus({preventScroll:true})
  }
  UIMotion.show(dialog,anchor)
  field.focus()
  field.select()
 }
 return {normalize,edit,render}
})()
