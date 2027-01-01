// Keep playback controls live. Author bindings may be resolved at load time,
// so apply them in one explicit transaction instead of restarting on input.
const ProjectEditor=(()=>{
 function rgb(text){
  const parts=String(text).trim().split(/\s+/)
  return '#'+[0,1,2].map(i=>Math.round(Math.min(1,Math.max(0,+parts[i]||0))*255).toString(16).padStart(2,'0')).join('')
 }
 function audioStatus(panel=document.querySelector('#weAudio')){
  if(!panel)return
  const {connected,pending,audible,available,error,paused}=ProjectSignal.info()
  const share=panel.querySelector('button'),note=panel.querySelector('p')
  share.textContent=pending?'正在连接…':connected?'停止共享':'共享音频'
  share.disabled=pending||paused&&!connected
  share.hidden=!available
  note.textContent=error||(connected?'正在用共享声音驱动壁纸，画面轨道已关闭。':
   paused?'继续播放壁纸后即可共享音频。':
   !available?'浏览器不支持共享音频。':
   panel.dataset.bank==='true'&&audible?'检测到其他标签页正在发声。共享音频可跟随实际节奏。':
   '选择标签页或整个屏幕，勾选共享音频。只在本页分析声音，画面轨道会立即关闭。')
 }
 window.addEventListener('tablay-wallpaper-audio',()=>audioStatus())
 const sessions=new WeakMap()
 function release(root){
  sessions.get(root)?.cancel()
  sessions.delete(root)
 }
 window.addEventListener('storage',event=>{
  if(event.key!==null&&!event.key.startsWith(ProjectPrefs.prefix+'prefs.'))return
  const session=sessions.get(document.getElementById('weEditor'))
  if(session&&(event.key===null||event.key===ProjectPrefs.prefix+'prefs.'+session.key))session.sync()
 })
 function build(root,item,record,choose){
  release(root)
  const key=item.historyKey
  const p=ProjectPrefs.get(key)
  const video=record.video||record.project.clip||record.project.live&&item.kind==='video'
  const scene=record.project.live&&!video&&ProjectPlayer.sceneItem(key)
  if(scene)item=scene
  let fields=scene?ProjectPrefs.fields(item.meta):[]
  fields=fields.filter(f=>f.type!=='scenetexture'||item.imageKeys?.includes(f.id))
  const images={...item.images}
  const values=ProjectPrefs.values(item.meta,p)
  const draft={...values}
  let updateFields=()=>{}
  const track=fields.find(f=>f.id===item.trackKey&&f.type==='combo')
  if(track)fields=fields.filter(f=>f!==track)
  if(item.bank){
   const labels={dancefrequency:'舞蹈变化频率',extramoves:'额外舞步',beatflip:'随节拍翻转',flipinterval:'翻转间隔',visualhighlight:'频谱高光',visualsize:'频谱宽度',visualsensitivity:'频谱灵敏度',musicvolume:'音乐音量',clickresponse:'点击响应',snapsound:'响指音效',snapvolume:'响指音量',visualizer:'音乐可视化',visualcolor:'频谱颜色',visualopacity:'频谱不透明度',visualposition:'频谱位置',visualamplitude:'频谱振幅',background:'背景',customimage:'自定义背景',idlevoice:'空闲时点击播放语音',idlevolume:'语音音量',djbooth:'打碟台'}
   fields=fields.filter(f=>Object.hasOwn(labels,f.id))
   const options={standard:'标准',more:'频繁',auto:'自动',one:'每拍',two:'每两拍',four:'每四拍',custom:'自定义',off:'关闭',bars:'频谱条',heartbeat:'心跳',wave:'波形',comic:'漫画',bar:'酒吧',gallery:'画廊'}
   for(const f of fields){
    f.label=labels[f.id]
    if(f.options)f.options=f.options.map(o=>({...o,label:Object.hasOwn(options,o.value)?options[o.value]:o.label}))
   }
   const bg=fields.find(f=>f.id==='background'&&f.type==='combo')
   if(bg)bg.options=bg.options.filter(o=>['comic','bar','gallery'].includes(o.value)||
    o.value==='custom'&&fields.some(f=>f.id==='customimage')).map(o=>o.value==='custom'?{...o,label:'自定义图片'}:o)
   fields=fields.filter(f=>f!==bg||bg?.options.length>1)
  }
  const make=(type,text='')=>{
   const node=document.createElement(type)
   node.textContent=text
   return node
  }
  let grid=make('div')
  grid.className='surface weFields'
  // Keep edits to other controls made in another tab while this panel was open.
  function commit(patch){
   const current=ProjectPrefs.get(key)
   if(patch.properties)patch.properties={...current.properties,...patch.properties}
   Object.assign(p,patch)
   ProjectPrefs.save(key,{...current,...patch})
   ProjectPlayback.refresh()
  }
  function row(label,input,container=grid){
   const line=make('label')
   line.className='prefRow'
   const title=make('span')
   title.append(make('b',label))
   if(container===grid&&label==='鼠标互动')title.append(make('small',item.bank?'点击桌面空白处切换角色动作。':item.draggable?'按住 Alt 拖动壁纸中的可移动组件。':'移动鼠标时，支持视差的图层会跟随移动。'))
   input.setAttribute('aria-label',label)
   line.append(title,input)
   container.append(line)
   return line
  }
  function select(label,options,value,set,container){
   const input=make('select')
   options.forEach(([v,text],i)=>{
    const option=new Option(String(text).slice(0,100),String(i))
    input.add(option)
    if(v===value)input.selectedIndex=i
   })
   input.onchange=()=>set(options[input.selectedIndex][0])
   row(label,input,container)
  }
  function toggle(label,value,set,container){
   const input=make('input')
   input.type='checkbox';input.setAttribute('role','switch');input.checked=value
   input.onchange=()=>set(input.checked)
   row(label,input,container)
  }
  function slider(label,value,min,max,step,unit,set,container){
   const input=make('input'),amount=make('output')
   input.type='range';input.min=min;input.max=max;input.step=step;input.value=value
   const update=()=>{amount.value=input.value+unit;paintRange(input)}
   input.oninput=()=>{update();set(input.valueAsNumber)}
   row(label,input,container).append(amount)
   update()
   return {input,update}
  }
  const edit=name=>value=>commit({[name]:value})
  // Range gestures preview in memory. Keyboard and programmatic inputs
  // still take effect immediately, even when no change event follows.
  const ranges=new Map()
  let previewing
  function sync(){
   const current=ProjectPrefs.get(key)
   for(const [name,control] of ranges){
    if(control.input.hasAttribute('data-dragging'))continue
    control.input.value=p[name]=current[name]
    control.update()
   }
  }
  // A return to the starting position produces no change event. Another
  // tab may have changed that very setting (including muting the player).
  function cancel(){
   if(!previewing)return
   previewing=null
   ProjectPlayback.refresh()
   sync()
  }
  sessions.set(root,{key,sync,cancel})
  function liveSlider(label,name,min,max,step,unit){
   const save=edit(name)
   const control=slider(label,p[name],min,max,step,unit,value=>{
    if(control.input.hasAttribute('data-dragging')){
     previewing=name
     ProjectPlayback.preview(key,name,value)
    }else if(previewing===name)cancel()
    else if(value!==p[name])save(value)
   })
   ranges.set(name,control)
   const {input}=control
   input.onchange=()=>{
    if(previewing===name)previewing=null
    if(input.valueAsNumber!==p[name])save(input.valueAsNumber)
   }
   input.onpointercancel=input.onlostpointercapture=()=>{
    if(previewing===name&&!input.hasAttribute('data-dragging'))cancel()
   }
   return control
  }
  let volume
  if(track){
   const list=track.options.filter(o=>item.tracks.includes(o.value)||/^(?:off|none|0|false|)$/i.test(o.value))
   select('场景音乐',list.map(o=>[o.value,item.tracks.includes(o.value)?o.label??o.text??o.value:'关闭']),values[track.id]??track.value,v=>{
    const patch={properties:{[track.id]:v}}
    draft[track.id]=v
    updateFields()
    if(!p.volume&&item.tracks.includes(v)){
     volume.input.value=patch.volume=30
     volume.update()
    }
    commit(patch)
   })
  }
  if(video||scene)volume=liveSlider('原声音量','volume',0,100,1,'%')
  if(video)liveSlider('播放速度','speed',.25,3,.05,'×')
  if(scene){
   select('帧率上限',[15,24,30,45,60,90,120].map(v=>[v,v+' FPS']),p.fps,edit('fps'))
   toggle('鼠标互动',p.pointer,edit('pointer'))
   if(item.bank||item.meta?.general?.supportsaudioprocessing){
    const line=make('div'),caption=make('div'),note=make('p'),share=make('button')
    line.id='weAudio';line.className='prefRow';line.dataset.bank=String(!!item.bank)
    share.id='weShare'
    note.setAttribute('aria-live','polite')
    caption.append(make('b','共享声音与频谱'),note)
    line.append(caption,share)
    share.onclick=()=>ProjectSignal.info().connected?ProjectSignal.disconnect():ProjectSignal.connect()
    if(item.bank){
     toggle('音乐响应',p.react,v=>{line.hidden=!v;edit('react')(v)})
     grid.lastElementChild.querySelector('span').append(make('small','跟随场景音乐或其他标签页的发声状态切换动作。'))
     line.hidden=!p.react
    }
    audioStatus(line)
    grid.append(line)
   }
  }
  const playback=grid
  grid=make('div')
  grid.className='surface weFields'
  select('画面尺寸',[['cover','填充'],['contain','适应'],['fill','拉伸'],['none','原始尺寸']],p.fit,edit('fit'))
  toggle('水平翻转',p.flipX,edit('flipX'))
  toggle('垂直翻转',p.flipY,edit('flipY'))
  liveSlider('水平位置','x',0,100,1,'%')
  liveSlider('垂直位置','y',0,100,1,'%')
  const footer=make('div'),reset=make('button','恢复默认')
  footer.className='sectionTitle weFoot'
  reset.onclick=async()=>{
   const clearImages=Object.keys(item.images||{}).length>0
   if(clearImages){
    reset.disabled=true
    try{await ProjectPrefs.saveImages(key,item.meta,{})}
    catch{reset.disabled=false;PaperMedia.note('无法清除自定义图片，请重试。',true);return}
    if(!reset.isConnected)return
    item.images={}
   }
   ProjectPrefs.save(key,null)
   ProjectPlayback.refresh()
   if(clearImages||Object.keys(values).length)choose(item)
   build(root,item,record,choose)
  }
  footer.append(make('span',video||scene?'播放设置':'画面设置'),reset)
  root.replaceChildren(footer)
  function section(id,label,content){
   const panel=make('section'),heading=make('div',label)
   panel.id=id
   heading.className='sectionTitle'
   panel.append(heading,content)
   root.append(panel)
   return panel
  }
  if(video||scene){
   root.append(playback)
   section('wePicture','画面设置',grid)
  }else root.append(grid)
  const controls=fields.filter(f=>f.type!=='text')
  if(controls.length){
   const extra=make('div'),apply=make('button','应用场景设置')
   extra.className='surface weFields'
   apply.disabled=true
   const rows=[],search=make('input'),empty=make('p','没有匹配的可用选项')
   empty.className='weNoField';empty.hidden=true;empty.setAttribute('role','status')
   search.id='weFieldSearch';search.type='search';search.maxLength=80
   search.placeholder='搜索作者设置';search.setAttribute('aria-label',search.placeholder)
   search.autocomplete='off'
   search.oninput=()=>updateFields()
   search.onkeydown=e=>{
    if(e.key==='Escape'&&search.value&&!e.isComposing){
     e.preventDefault();e.stopPropagation();search.value='';updateFields()
    }
   }
   const changedImages=()=>fields.some(f=>f.type==='scenetexture'&&images[f.id]!==item.images?.[f.id])
   let loading=0,saving=false
   function check(){
    reset.disabled=saving||!!loading
    apply.disabled=reset.disabled||!changedImages()&&!fields.some(f=>Object.hasOwn(draft,f.id)&&draft[f.id]!== (values[f.id]??f.value))
   }
   function texture(field){
    const id=field.id,line=make('div'),title=make('span'),tools=make('div')
    const input=make('input'),chooseImage=make('button'),remove=make('button','清除')
    const preview=make('canvas')
    preview.width=96;preview.height=60;preview.hidden=true
    line.className='prefRow'
    tools.className='weTexture'
    title.append(make('b',field.label),make('small','图片仅保存在本机。'))
    input.type='file';input.hidden=true;input.accept='image/png,image/jpeg,image/webp,image/avif,image/gif,image/bmp'
    chooseImage.className='soft'
    remove.setAttribute('aria-label','清除'+field.label)
    chooseImage.onclick=()=>input.click()
    remove.onclick=()=>{delete images[id];update();check()}
    function update(){
     const blob=images[id]
     chooseImage.textContent=blob?'更换图片':'选择图片'
     chooseImage.setAttribute('aria-label',field.label+' · '+chooseImage.textContent)
     remove.hidden=!blob;preview.hidden=true
     if(blob)createImageBitmap(blob,{resizeWidth:96,resizeHeight:60}).then(bitmap=>{
      if(images[id]===blob){
       preview.getContext('2d').drawImage(bitmap,0,0)
       preview.hidden=false
      }
      bitmap.close()
     }).catch(()=>{})
    }
    input.onchange=async()=>{
     const file=input.files?.[0]
     if(!file)return
     input.value=''
     chooseImage.disabled=remove.disabled=true
     loading++;check()
     try{
      if(file.size>64*1024*1024)throw Error('请选择不超过 64 MB 的图片。')
      images[id]=await PaperMedia.still(file)
      update()
     }catch(err){PaperMedia.note(err.message,true)}
     finally{loading--;chooseImage.disabled=remove.disabled=false;check()}
    }
    tools.append(input,preview,chooseImage,remove)
    line.append(title,tools);extra.append(line);update()
   }
   updateFields=()=>{
    const query=search.value.trim().toLowerCase()
    let visible=0
    for(const {line,field,index} of rows){
     const hidden=!!query&&!index.includes(query)||!ProjectPrefs.visible(field.condition,item.meta.general.properties,draft)
     if(line.hidden!==hidden)line.hidden=hidden
     if(!hidden)visible++
    }
    empty.hidden=visible>0
    for(const title of extra.querySelectorAll('.weGroup')){
     let next=title.nextElementSibling
     while(next?.hidden&&!next.classList.contains('weGroup'))next=next.nextElementSibling
     title.hidden=!next||next.classList.contains('weGroup')
    }
   }
   let heading=''
   for(const f of fields){
    const v=values[f.id]??f.value
    const set=value=>{
     draft[f.id]=value
     check()
     updateFields()
    }
    if(f.type==='text'){
     heading=f.label
     const group=make('div',heading)
     group.className='weGroup'
     extra.append(group)
     continue
    }else if(f.type==='slider')slider(f.label,v,f.min,f.max,f.step,f.id==='flipinterval'?' ms':'',set,extra)
    else if(f.type==='bool')toggle(f.label,v===true||v==='true'||v===1,set,extra)
    else if(f.type==='scenetexture')texture(f)
    else if(f.type==='combo')select(f.label,f.options.map(o=>[o.value,o.label??o.text??o.value]),v,set,extra)
    else{
     const input=make('input')
     const color=f.type==='color'
     input.type=color?'color':'text';input.maxLength=256
     input.value=color?rgb(v):String(v??'').slice(0,256)
     input.oninput=()=>set(color?input.value.slice(1).match(/../g).map(s=>+(parseInt(s,16)/255).toFixed(5)).join(' '):input.value)
     row(f.label,input,extra)
    }
    const index=[heading,f.label,f.id,...(f.options||[]).map(o=>o.label)].join(' ').toLowerCase()
    rows.push({line:extra.lastElementChild,field:f,index})
   }
   updateFields()
   apply.onclick=async()=>{
    if(changedImages()){
     saving=true;extra.inert=true;check()
     try{await ProjectPrefs.saveImages(key,item.meta,images)}
     catch(err){
      PaperMedia.note(err.name==='Error'?err.message:'无法保存自定义图片，请检查本机存储空间。',true)
      return
     }finally{saving=false;extra.inert=false;check()}
     if(!apply.isConnected)return
    }
    ProjectPrefs.save(key,{...ProjectPrefs.get(key),properties:draft})
    choose(item)
   }
   const author=section('weAuthor','作者设置',extra)
   const actions=make('div')
   actions.className='weApply'
   if(controls.length>=12)actions.append(search)
   actions.append(apply)
   author.firstElementChild.append(actions)
   author.append(empty)
  }
 }
 return {build,release}
})()
