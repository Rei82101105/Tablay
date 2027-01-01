// Enhanced search owns the extra tabs, their ranking and their settings.
;(()=>{
 const titles={engines:'常用引擎',groups:'搜索组'}
 const tabVisible=id=>id==='words'?state.basicSuggestions:!state.hiddenTabs.includes(id)
 Suggestions.tabVisible=tabVisible
 Suggestions.refreshOmni=()=>{if(state.omni)Suggestions.refresh()}
 Suggestions.configureTabs({
  titles,
  available(){if(state.omni)return state.suggestTabs.filter(tabVisible)},
  settings:()=>state.omni?settings('omni','preferences'):settings('search'),
  render({tab,word,match,list,foot,button}){
   if(tab==='engines'){
    engines(list,word,button)
    button(foot,'','管理引擎',()=>openOmni('favorites'))
   }else{
    groups(list,word,match,button)
    button(foot,'','管理搜索组',()=>openOmni('groups'))
    button(foot,'','浏览预设',()=>openOmni('presets'))
   }
  }
 })
 function engines(list,word,button){
  for(const e of [{name:'浏览器默认搜索',id:'browser'},...(omniData?.engines||BASIC)]){
   const row=button(list,'result',img(e)+'<span>'+esc(e.name)+'</span>',async()=>{
    if(e.id==='browser')return search('browser')
    const url=Core.query(e.url,word)
    if(!url)return msg('该入口的搜索模板不可用')
    hidePanel()
    if(omniData?.newTab)await Platform.open(url).catch(()=>msg('未能打开标签页'))
    else location.assign(url)
   })
   row.title=e.name
  }
 }
 function groups(list,word,match,button){
  const targets=Object.fromEntries((omniData?.allEngines||[]).map(e=>[e.id,e]))
  const starter=omniData?.starterGroups?.length>0
  if(starter)list.setAttribute('aria-label','推荐搜索组')
  const defaults=['papers','research','coding','shopping','video','translate','datasets','git']
  const ranked=(starter?omniData.starterGroups:omniData?.groups||[]).map(group=>{
   const members=group.ids.map(id=>targets[id]||{id,name:id})
   const haystack=[group.name,...members.map(e=>e.name)].join(' ').toLowerCase()
   const priority=defaults.indexOf(group.id)
   const score=(word.length>=2&&haystack.includes(word.toLowerCase())?20:match?.test(haystack)?10:0)
    +(starter&&priority>=0?defaults.length-priority:0)
   return {group,members,score}
  }).sort((a,b)=>b.score-a.score)
  if(starter)ranked.length=Math.min(ranked.length,8)
  for(const {group,members} of ranked){
   const logos=members.length<=4?members.map(img).join(''):
    members.slice(0,3).map(img).join('')+'<span>+'+(members.length-3)+'</span>'
   const row=button(list,'result groupHit',icon(['book','globe','shopping','code','video','data','image'].includes(group.icon)&&Object.hasOwn(icons,group.icon)?group.icon:'group')+'<span>'+esc(group.name)+'</span><i>'+logos+'</i>',
    ()=>{
     const offset=list.scrollTop
     preview(group.name,members,targets,()=>{
      Suggestions.resume('groups')
      const restored=[...sug.querySelectorAll('.groupHit')].find(b=>b.dataset.group===String(group.id))
      if(!restored)return
      restored.parentElement.scrollTop=offset
      restored.focus({preventScroll:true})
     })
    })
   row.dataset.group=group.id
   const label=(starter?'预设搜索组 · ':'')+group.name
   row.title=label+'\n'+members.map(e=>e.name).join('、')
   row.setAttribute('aria-label',label)
  }
  if(!ranked.length){
   const note=document.createElement('p')
   note.textContent=omniData?'还没有启用的搜索组。':'正在读取搜索组…'
   list.append(note)
  }
 }
 Object.assign(icons,{
  grip:'M9 5h.1M15 5h.1M9 12h.1M15 12h.1M9 19h.1M15 19h.1',
  code:'m7 6-6 6 6 6m10-12 6 6-6 6M14 3l-4 18',
  shopping:'M4 7h16l1 14H3Zm4 2V6a4 4 0 1 1 8 0v3',
  video:'M3 5h18v14H3ZM10 9l5 3-5 3Z',
  data:'M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0'
 })
})()
