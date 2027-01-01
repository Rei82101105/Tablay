// Fast switches keep the current view. After a longer absence clients may
// shed reconstructible resources. Pausing sound and hiding sensitive content
// must still happen immediately, independently of this timer.
/** @typedef {{sleep:()=>void,wake?:()=>void,signal?:AbortSignal}} StandbyClient */
const PageStandby=(()=>{
 /** @type {Set<StandbyClient>} */
 const clients=new Set()
 let asleep=false,timer=0
 /** @param {StandbyClient} client */
 function notify(client){
  if(!clients.has(client))return
  try{
   if(asleep)client.sleep()
   else client.wake?.()
  }catch(error){console.error(error)}
 }
 /** @param {boolean} next */
 function change(next){
  clearTimeout(timer)
  timer=0
  if(next===asleep)return
  asleep=next
  for(const client of [...clients])notify(client)
 }
 function visibility(){
  if(!document.hidden)change(false)
  else if(!asleep&&!timer)timer=setTimeout(()=>change(document.hidden),12000)
 }
 /** @param {StandbyClient} client */
 function watch(client){
  const {signal}=client
  function stop(){
   clients.delete(client)
   signal?.removeEventListener('abort',stop)
  }
  if(!signal?.aborted){
   clients.add(client)
   signal?.addEventListener('abort',stop,{once:true})
   if(asleep)notify(client)
  }
  return stop
 }
 document.addEventListener('visibilitychange',visibility)
 document.addEventListener('freeze',()=>change(true))
 document.addEventListener('resume',visibility)
 window.addEventListener('pagehide',event=>{if(event.persisted)change(true)})
 window.addEventListener('pageshow',visibility)
 visibility()
 return Object.freeze({watch,get asleep(){return asleep}})
})()
