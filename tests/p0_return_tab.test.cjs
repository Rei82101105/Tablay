const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const source=readFileSync(require.resolve('../kernel/return-tab.js'),'utf8')
const command='return-to-tablay'
const tab=(id,index,windowId=1,active=false,incognito=false)=>({id,index,windowId,active,incognito})
const active=()=>tab(1,3,1,true)

function fixture(tabs,homeIds,{firefox=false,closed=[],noContexts=false}={}){
 const home=(firefox?'moz':'chrome')+'-extension://example/index.html'
 const calls=[],queries=[]
 const contexts=homeIds.map(tabId=>({tabId,documentUrl:home+'#start',frameId:0,contextType:'TAB'}))
 const views=homeIds.map(id=>{
  const view={location:{href:home},browser:{tabs:{async getCurrent(){return {id}}}}}
  view.top=view
  return view
 })
 let handler
 const api={
  commands:{onCommand:{addListener(fn){handler=fn}}},
  runtime:{getURL:name=>home.replace('index.html',name),getContexts:firefox?undefined:async options=>{
   queries.push(options.contextTypes.join(','))
   if(noContexts)throw Error('No contexts')
   return contexts
  }},
  extension:{getViews({type}){queries.push(type);return views}},
  tabs:{
   async query(options){
    if(options.lastFocusedWindow&&options.active)return tabs.filter(t=>t.active&&t.windowId===1)
    queries.push(options.windowType)
    return tabs
   },
   async update(id,options){
    calls.push(['activate',id,options.active])
    if(closed.includes(id))throw Error('Tab closed')
   },
   async create(options){
    calls.push(['create',{...options}])
    const created=tab(90,10,options.windowId,true,tabs[0].incognito)
    for(const t of tabs)if(t.windowId===created.windowId)t.active=false
    tabs.push(created)
    return created
   }
  },
  windows:{async update(id,options){calls.push(['focus',id,options.focused])}}
 }
 runInNewContext(source,firefox?{browser:api}:{chrome:api})
 return {calls,queries,contexts,views,home,handler,press:()=>handler(command,tabs[0])}
}

test('ignore unrelated commands and keep an already active Tablay page',async()=>{
 const s=fixture([active(),tab(3,0)],[3,1])
 await s.handler('other')
 assert.deepEqual(s.queries,[])
 await s.press()
 assert.deepEqual(s.calls,[])
})

test('current window and live left-to-right position take precedence over context order',async()=>{
 const s=fixture([active(),tab(4,0,2),tab(2,4),tab(3,2),tab(5,0,4,false,true)],[4,2,3,5])
 await s.press()
 assert.deepEqual(s.queries,['TAB','normal'])
 assert.deepEqual(s.calls,[['activate',3,true]])
})

test('when necessary focus the other window, including a page already selected there',async()=>{
 for(const selected of [true,false]){
  const s=fixture([active(),tab(4,1,2,selected)],[4])
  await s.handler(command)
  assert.deepEqual(s.calls,[...selected?[]:[['activate',4,true]],['focus',2,true]])
 }
})

test('exclude frames, similarly named documents, foreign extensions and other private partitions',async()=>{
 const s=fixture([active(),tab(2,0),tab(3,1),tab(4,2),tab(5,0,3,false,true)],[5])
 s.contexts.push({tabId:2,frameId:4,documentUrl:s.home},
  {tabId:3,frameId:0,documentUrl:s.home+'.backup'},
  {tabId:4,frameId:0,documentUrl:s.home.replace('example','other')})
 await s.press()
 assert.deepEqual(s.calls,[['create',{active:true,windowId:1}]])
 const p=fixture([tab(1,2,1,true,true),tab(2,0,2),tab(3,1,3,false,true)],[2,3])
 await p.press()
 assert.deepEqual(p.calls,[['activate',3,true],['focus',3,true]])
})

test('Firefox extension views and rejected getContexts use top-level current tab IDs',async()=>{
 for(const opts of [{firefox:true},{noContexts:true}]){
  const s=fixture([active(),tab(2,0),tab(3,1),tab(4,2)],[2,3,4],opts)
  s.views[0].top={}
  s.views[1].browser.tabs.getCurrent=async()=>{throw Error('Closed')}
  await s.handler(command)
  assert.ok(s.queries.includes('tab'))
  assert.deepEqual(s.calls,[['activate',4,true]])
 }
})

test('a closing target falls through to the next page or one default new tab',async()=>{
 for(const closed of [[2],[2,3]]){
  const s=fixture([active(),tab(2,0),tab(3,1)],[2,3],{closed})
  await s.press()
  const expected=[['activate',2,true],['activate',3,true]]
  if(closed.length===2)expected.push(['create',{active:true,windowId:1}])
  assert.deepEqual(s.calls,expected)
 }
})

test('repeated commands coalesce even before the created document registers its context',async()=>{
 const s=fixture([active()],[])
 await Promise.all([s.press(),s.press(),s.press()])
 await s.handler(command)
 assert.deepEqual(s.calls,[['create',{active:true,windowId:1}]])
})
