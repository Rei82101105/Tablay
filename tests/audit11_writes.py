"""Trace config value bytes on an offline Full build. No elapsed-time measurements."""
import json

from config_database import flush
from directory import ROOT, isolated, open_page, sync_playwright


SEED = """async n=>{
  const source='file-'+'3'.repeat(32),key='tiles-'+source
  const items=Array.from({length:n},(_,i)=>({uid:String(i+1).padStart(24,'0'),
    slot:i,name:'S'+i,url:'https://cards.invalid/'+i}))
  const groups=Array.from({length:10},(_,i)=>({name:'组'+i,lane:i%2,pins:[]}))
  items.forEach(({uid},i)=>groups[i%10].pins.push({uid,size:'m'}))
  groups[1].pins.push({card:'imageCard',media:'1'.repeat(32),size:'m',fit:'cover'})
  const layout={auto:false,columns:4,lanes:2,groups,imported:items.map(x=>x.uid)}
  Object.assign(state,{motion:false,onlineIcons:false,enhanceIcons:false,layout:'tiles',
    tileDesktopPinned:true,siteSources:{tiles:source},fileSources:{[source]:{layout:'tiles',id:'audit11',name:'Audit'}},
    pages:[{uid:'audit11page',name:'Audit',items}],page:0,initialized:true,
    siteLibraries:{local:{layout:'tablet',page:0,pages:[{uid:'localpage',items:[]}]}},
    desktopData:{tiles:'{}',[key]:JSON.stringify(layout)}})
  if(!save())throw Error('seed')
  await configRepository.flush()
  window.fixture={key,raw:saved,data:structuredClone(state)}
}"""


# Use the host's save(previousLayouts) like desktop-host.write. Reset to the
# same durable head between edits so the recovery write is comparable.
TRACE = """async op=>{
  const {key,raw,data}=fixture
  if(saved!==raw){
    if(!configStore.recover(saved,raw))throw Error('reset')
    configRepository.accept(await configRepository.open(raw))
    saved=raw
  }
  configRepository.forgetPrevious()
  await configRepository.flush()
  state=structuredClone(data)
  const before=state.desktopData, board=JSON.parse(before[key])
  const pref=op==='preference'
  let prior
  if(pref)state.shade=31
  else{
    if(op==='media')board.groups[1].pins.at(-1).media='2'.repeat(32)
    else board.groups[0].name='新组'
    state.desktopData={...before,[key]:JSON.stringify(board)}
    prior=op==='mismatch'?{}:before
  }
  const set=Storage.prototype.setItem,put=IDBObjectStore.prototype.put,tail=editLayouts
  const local=[],db=[]
  let fallback=0,ok
  try{
    Storage.prototype.setItem=function(k,v){
      set.call(this,k,v)
      if(k.startsWith(storeKey))local.push([k,v])
    }
    IDBObjectStore.prototype.put=function(v,k){
      const request=put.apply(this,arguments)
      if(this.transaction.db.name==='tablay.config.parts'&&this.name==='blocks')db.push([k,v])
      return request
    }
    editLayouts=(raw,b,a)=>{
      if(b)fallback++
      return tail(raw,b,a)
    }
    ok=save(prior)
    await configRepository.flush()
  }finally{
    Storage.prototype.setItem=set
    IDBObjectStore.prototype.put=put
    editLayouts=tail
  }
  const bytes=v=>new TextEncoder().encode(v).length
  const head=JSON.parse(saved),index=head.tablayStorage
  const names=new Map(index.parts.map(([name,id])=>[id,name]))
  const writes=local.map(([k,v])=>[k===storeKey?'head':k===storeKey+'.previous'?'previous':
    'journal:'+names.get(k.slice((storeKey+'.pending.').length)),bytes(v)])
  for(const [k,v] of db)writes.push(['db:'+names.get(k),bytes(v)])
  const expected=Core.storageRecord(state)
  const actual=(await createConfigRepository(configStore,{storage:()=>localStorage,
    model:ConfigBlocks,shape:workspaceSchema,database:createConfigDatabase(),uid:Core.uid}).open(saved)).data
  return {op,ok,fallback,writes,total:writes.reduce((s,[,n])=>s+n,0),changed:index.changed,
    full:bytes(encodeConfig(expected)),previous:configStore.previous()===raw,
    intact:ConfigEnvelope.canonical(actual)===ConfigEnvelope.canonical(expected)}
}"""


def check(page):
    page.evaluate(SEED, 5000)
    first = flush(page)['parts']
    key = 'desktopData:tiles-file-' + '3' * 32
    assert {'pages', 'bookRows', 'siteLibraries:local', 'desktopData:tiles', key} <= first.keys()
    for op in ('preference', 'layout', 'media', 'mismatch'):
        result = page.evaluate(TRACE, op)
        print(json.dumps(result, ensure_ascii=False), flush=True)
        assert result['ok'] and result['previous'] and result['intact'], result
        assert result['fallback'] == int(op == 'mismatch')
        parts = flush(page)['parts']
        changed = [] if op == 'preference' else [key]
        assert [name for name in first if parts[name] != first[name]] == result['changed'] == changed
        writes = result['writes']
        expected = ['previous', 'head']
        if changed:
            expected = ['journal:' + key, *expected, 'db:' + key]
            assert writes[0][1] == writes[-1][1]
        assert [name for name, size in writes] == expected, writes


if __name__ == '__main__':
    with sync_playwright() as pw, isolated(pw, 'extension', ROOT / 'dist') as (ctx, url):
        page, errors = open_page(ctx, url)
        check(page)
        assert not errors, errors
