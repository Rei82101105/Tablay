const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const source=readFileSync(require.resolve('../kernel/page-standby.js'),'utf8')

function tab(hidden=false){
 const document=Object.assign(new EventTarget(),{hidden}),window=new EventTarget()
 let id=0
 const timers=new Map(),calls=[],errors=[]
 const standby=runInNewContext(source+'\nPageStandby',{document,window,console:{error:e=>errors.push(e)},
  setTimeout(fn,ms){timers.set(++id,{fn,ms});return id},clearTimeout(id){timers.delete(id)}})
 function visible(on){
  document.hidden=!on
  document.dispatchEvent(new Event('visibilitychange'))
 }
 function wait(){
  assert.equal(timers.size,1)
  const {fn,ms}=timers.values().next().value
  assert.equal(ms,12000)
  timers.clear()
  fn()
 }
 function watch(name,signal){
  return standby.watch({sleep:()=>calls.push('-'+name),wake:()=>calls.push('+'+name),signal})
 }
 return {document,window,timers,calls,errors,standby,watch,visible,wait}
}

test('fast tab changes keep the page intact and every feature shares one deadline',()=>{
 const t=tab()
 t.watch('wall');t.watch('tiles')
 t.visible(false)
 const [timer]=t.timers.values()
 t.visible(false)
 assert.equal(t.timers.size,1)
 assert.equal(t.timers.values().next().value,timer)
 t.visible(true)
 assert.equal(t.timers.size,0)
 timer.fn()
 assert.deepEqual(t.calls,[])
 t.visible(false);t.wait()
 assert.deepEqual(t.calls,['-wall','-tiles'])
 t.visible(false)
 assert.equal(t.timers.size,0)
 t.visible(true);t.visible(true)
 assert.deepEqual(t.calls,['-wall','-tiles','+wall','+tiles'])
})

test('a page opened in the background and late subscribers stay parked until shown',()=>{
 const t=tab(true)
 t.watch('wall');t.wait()
 const sub=new AbortController()
 t.watch('late',sub.signal)
 sub.abort()
 t.watch('stale',sub.signal)
 t.visible(true)
 assert.deepEqual(t.calls,['-wall','-late','+wall'])
})

test('freezing and restoring a page is idempotent, resume in background stays asleep',()=>{
 const t=tab()
 t.watch('tiles')
 t.visible(false)
 t.document.dispatchEvent(new Event('freeze'))
 t.window.dispatchEvent(Object.assign(new Event('pagehide'),{persisted:true}))
 t.document.dispatchEvent(new Event('resume'))
 assert.equal(t.timers.size,0)
 assert.deepEqual(t.calls,['-tiles'])
 t.document.hidden=false
 t.window.dispatchEvent(new Event('pageshow'))
 t.visible(true)
 assert.deepEqual(t.calls,['-tiles','+tiles'])
})

test('removed and failed clients cannot block other clients or run after disposal',()=>{
 const t=tab()
 const sub=new AbortController()
 t.standby.watch({sleep(){sub.abort();throw Error('bad client')}})
 t.watch('stale',sub.signal)
 const stop=t.watch('ok')
 t.visible(false);t.wait();t.visible(true)
 assert.equal(t.errors.length,1)
 assert.deepEqual(t.calls,['-ok','+ok'])
 stop();stop()
 t.visible(false);t.wait();t.visible(true)
 assert.deepEqual(t.calls,['-ok','+ok'])
})
