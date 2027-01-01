// All remote labels are inserted as text. Authorization is initiated directly
// by a confirmation click, before yielding to the browser or a network task.
function createDavUI({signal,scope}){
 const cancelled=()=>Object.assign(Error('已取消'),{code:'CANCEL'})
 const types={workspace:'网站和布局',libraries:'独立书签库',appearance:'界面外观',search:'搜索',wallpaper:'壁纸',settings:'其他偏好'}
 const names=keys=>[...keys].map(id=>types[id]||'其他设置').join('、')
 const size=n=>n>=1048576?(n/1048576).toFixed(1)+' MB':Math.max(1,Math.ceil(n/1024))+' KB'
 const info=head=>head?new Date(head.updatedAt).toLocaleString()+' · '+size(head.bytes):'暂无备份'
 const intro=text=>'<p class="davIntro">'+esc(text)+'</p>'
 const note=text=>'<small class="davNote">'+esc(text)+'</small>'
 const action=(id,label,primary=false)=>'<button type="button" class="btn '+(primary?'primary':'soft')+'" data-dav="'+id+'">'+label+'</button>'
 const contents=note('网盘可读取同步的网站与布局、桌面副本、独立书签库、搜索设置与偏好、磁贴素材和当前本地壁纸。壁纸引擎项目仅同步匹配信息和偏好。浏览器原件、权限及连接设置留在本机。')
 function ask(title,html,actions='',mount){
  if(signal.aborted)throw cancelled()
  return new Promise((resolve,reject)=>{
   pop(title,'<div class="davSheet"><div class="davBody">'+html+'</div><small id="davError" role="alert"></small>'+
    '<div class="davActions">'+action('cancel','取消')+actions+'</div></div>')
   const owns=pop.owner(),sheet=box.querySelector('.davSheet')
   const events=new AbortController(),opts={signal:events.signal}
   let done=false
   function cancel(){
    if(!done)finish(undefined,cancelled())
   }
   function finish(value,error){
    if(done)return
    done=true;events.abort()
    const password=sheet.querySelector('[type=password]')
    if(password)password.value=''
    // A replacement, handoff or aborted operation has no focus to return.
    if(error?.code==='CANCEL'&&!signal.aborted&&owns()&&sheet.isConnected)
     dlg.dispatchEvent(new Event('davcancel'))
    if(owns()&&dlg.open)dlg.close()
    if(error)reject(error);else resolve(value)
   }
   const fail=(message,field)=>{
    if(!owns()||!dlg.open)return
    $('#davError').textContent=message
    field?.focus()
   }
   const busy=text=>{
    for(const el of sheet.querySelectorAll('input,button,select'))el.disabled=true
    if(text)sheet.querySelector('.primary').textContent=text
   }
   // A different action can replace the shared dialog without closing it.
   // Never keep a password field or a sync lock alive after that handover.
   const replacement=new MutationObserver(()=>{if(!owns()||!box.contains(sheet))cancel()})
   replacement.observe(box,{childList:true})
   events.signal.addEventListener('abort',()=>replacement.disconnect(),{once:true})
   signal.addEventListener('abort',cancel,opts)
   dlg.addEventListener('close',()=>{if(!dlg.open||!owns())cancel()},opts)
   studio.addEventListener('close',cancel,opts)
   sheet.addEventListener('click',event=>{
    const item=event.target.closest('[data-dav]')
    if(!item||item.disabled||item.onclick)return
    if(item.dataset.dav==='cancel')cancel()
    else finish(item.dataset.dav)
   },opts)
   try{mount?.({sheet,finish,fail,busy,opts,cancel})}catch(error){finish(undefined,error)}
  })
 }
 function connect(previous){
  return ask(previous?'重新连接 WebDAV':'连接 WebDAV',
   '<div class="davOverview"><p>先检查 Tablay/ 目录的读写权限，可能创建目录和测试文件。首次同步前可选择上传或恢复。</p>'+
   '<small id="davLimits" role="status"></small></div>'+
   '<label>服务器目录<input class="field" type="url" placeholder="https://example.com/dav/" id="davURL" maxlength="2048" spellcheck="false" autocomplete="off" dir="ltr"></label>'+
   '<label>账号<input class="field" id="davUser" autocomplete="off" maxlength="4096" spellcheck="false"></label>'+
   '<label>应用密码<input class="field" id="davPassword" type="password" maxlength="4096" autocomplete="off"></label>'+
   '<div><label class="davCheck"><input type="checkbox" id="davRemember">在这台设备上记住应用密码</label>'+
   note('使用网盘生成的应用密码。不勾选时仅保留到本次浏览器会话结束。')+'</div>'+
   '<details class="davMore"><summary>连接选项</summary><div class="davOptions"><label>最短请求间隔<select id="davGap" class="field"><option value="1">1 秒</option><option value="2">2 秒</option><option value="3">3 秒</option><option value="5">5 秒</option></select></label>'+
   '<label id="davProtocol">版本管理<select class="field" id="davHistory"><option value="yes">追加历史（推荐）</option><option value="no">写入前校验版本</option></select></label></div>'+
   note('每次只发 1 个请求。各设备需选用相同的版本管理方式，切换方式不会迁移已有历史。')+'</details>'+
   contents,action('connect','连接并检查',true),({sheet,finish,fail,busy,opts})=>{
    const address=$('#davURL'),user=$('#davUser'),password=$('#davPassword'),history=$('#davHistory')
    const remember=$('#davRemember'),gap=$('#davGap')
    address.value=previous?.url||'';user.value=previous?.username||''
    remember.checked=!!previous?.remember
    gap.value=String(previous?.interval||1)
    history.value=previous?.history===false?'no':'yes'
    function limits(){
     $('#davLimits').textContent='间隔至少 '+gap.value+' 秒 · 30 分钟最多 120 次 · '+(history.value==='yes'?'追加历史':'写入前校验版本')
    }
    gap.addEventListener('change',limits,opts)
    history.addEventListener('change',limits,opts)
    limits()
    const more=sheet.querySelector('.davMore')
    more.addEventListener('toggle',()=>{
     if(more.open&&more.isConnected)more.scrollIntoView({block:'nearest'})
    },opts)
    address.addEventListener('input',()=>{password.value=''},opts)
    user.addEventListener('input',()=>{password.value=''},opts)
    const submit=sheet.querySelector('[data-dav=connect]')
    submit.onclick=async()=>{
     try{
      const url=WebDavEngine.normalize(address.value),username=user.value.trim(),secret=password.value
      if(!username||username.includes(':'))return fail('请填写有效的账号。',user)
      if(!secret)return fail('请填写网盘生成的应用密码。',password)
      const profile={url,username,remember:remember.checked,history:history.value==='yes',interval:Number(gap.value)}
      const request=Platform.api.permissions.request(scope(profile))
      busy('等待授权…')
      if(!await request)return finish(undefined,Error('未获得访问该网盘的权限，连接未更改。'))
      finish({profile,secret})
     }catch(error){
      if(submit.disabled)finish(undefined,Error('无法申请此网盘的访问权限。'))
      else fail(error.message,address)
     }
    }
    sheet.addEventListener('keydown',e=>{
     if(e.key==='Enter'&&!e.isComposing&&e.target.matches('input.field')){e.preventDefault();submit.click()}
    },opts)
    if(!previous)address.focus();else password.focus()
   })
 }
 async function settings(p){
  const place=new URL(p.url)
  const selection=await ask('管理 WebDAV',intro(p.username)+note(place.host+place.pathname+'Tablay/')+
   '<label class="davCheck"><input id="davAuto" type="checkbox" '+(p.auto?'checked ':'')+
   (!p.base||!p.writable||p.paused&&!p.auto?'disabled':'')+'>自动同步</label>'+
   note(!p.writable?'当前连接只允许下载。请检查目录写入权限，或重新连接。':!p.base?'首次同步后可开启自动同步。':'只在 Tablay 位于前台且空闲时检查。连续修改会合并，遇到冲突会暂停。')+
   note('每次 1 个请求 · 最短间隔 '+p.interval+' 秒 · '+(p.history?'追加历史':'写入前校验版本')+' · '+(p.remember?'本机已记住密码':'仅本次会话'))+
   (p.entries>=550?note('此目录已有 '+p.entries+' 个版本，请尽快切换到新目录。'):'')+
   (p.paused?intro('同步已暂停。'+p.paused):'')+
   '<div class="davList">'+action('verify','检查云端备份')+action('pull','从云端恢复')+action('previous','恢复云端上一版')+
    action('connect','更换账号或连接设置')+action('disconnect','断开连接')+'</div>',
   action('save','保存',true),({sheet,finish})=>{
    sheet.querySelector('[data-dav=save]').onclick=()=>finish({auto:$('#davAuto').checked})
   })
  if(selection!=='verify')return selection
  return ask('检查云端备份？',intro('将按同步限速下载并核对当前版本的配置和全部附件。')+
   note('可能消耗较多流量，可随时取消。检查不会更改本机内容或云端文件。'),action('verify','开始检查',true))
 }
 function disconnect(){
  return ask('断开连接？',intro('将移除此浏览器中的连接记录和已保存的应用密码，停止自动同步。网盘文件和本机配置都会保留。'),
   action('disconnect','断开连接',true))
 }
 function direction({plan,head,here,writable}){
  const sizeHere=[...here.assets.values()].reduce((n,item)=>n+item.size,0)
  const title=plan==='missing'?'找不到上次的云端版本':!writable?'从云端恢复':head?'选择首次同步方向':'首次同步'
  const prompt=!writable?'当前连接只读，可手动恢复已有备份。':head?'云端已有备份。请选择作为起点的版本。':'此目录还没有 Tablay 备份。上传后，其他设备可从这里恢复。'
  return ask(title,intro(prompt)+
   note('本机 '+size(sizeHere)+(head?'　云端 '+info(head):''))+
   (head?note((writable?'上传会将本机设为云端最新版本。':'')+'从云端恢复时，先预览将替换的本机内容，再确认应用。'):'')+
   contents+note('取消会保留此连接。'+(writable?'首次同步后可在「管理」中开启自动同步。':'')),
   (writable?action('local',head?'上传本机版本':'上传到云端',!head):'')+(head?action('remote','从云端恢复',true):''))
 }
 function conflict({head,conflicts,writable}){
  return ask('两端都有修改',intro(names(conflicts)+'在本机和云端都有修改。请选择这些内容的来源，其他互不冲突的修改会合并。')+
   note('云端 '+info(head))+
   (conflicts.includes('libraries')?note('独立书签库仅补入缺少的原件。已有原件保留本机名称和搜索范围。'):''),
   (writable?action('local','保留本机'):'')+action('remote','保留云端',true))
 }
 function branch(head,previous,writable){
  const list=head.branches.filter(item=>!previous||item.previous)
  if(!list.length)throw Error('这些版本均没有可恢复的上一版。')
  return ask('选择一个云端版本',intro(previous?'选择要回退的版本。':'多台设备同时保存过。请选择要使用的版本，其他版本的文件将保留在网盘。')+
   '<div class="davList">'+list.map(item=>action(item.revision,esc(info(item)+' · '+item.revision.slice(0,6)))).join('')+
   (writable?action('local','改用本机版本'):'')+'</div>')
 }
 function review({preview,changes,previous,merge,forked}){
  return ask(previous?'在此设备恢复上一版':merge?'合并并同步':'确认云端内容',
   (changes?intro('将更新'+names(changes)+'。'):'')+intro(preview.summary)+note(preview.note)+
   (previous?note('仅恢复到本机，自动同步会暂停。'):merge?note(forked?'选择的版本将成为云端最新版本。':'合并后也会更新云端。'):'')+
   preview.choices,action('apply',previous?'恢复到本机':merge?'确认并同步':'应用到本机',true),({sheet,finish,busy})=>{
    for(const input of sheet.querySelectorAll('[data-restore]'))input.onchange=preview.access.sync
    preview.access.sync()
    sheet.querySelector('[data-dav=apply]').onclick=async()=>{
     try{
      const grants=preview.access.request(()=>{})
      busy('正在确认…')
      finish(await grants)
     }catch(error){finish(undefined,error)}
    }
   })
 }
 return {names,connect,settings,disconnect,direction,branch,review,conflict}
}
