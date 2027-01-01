// @ts-check
// One Web Lock spans a complete job across tabs. The rolling request log is
// also shared across reconnects and folders. No account or path goes into it.
const WebDavRate=(()=>{
 const minute=60_000,windowMs=30*minute
 /** @typedef {{auto?:boolean,base?:unknown,paused?:string,checked?:number,retryAt?:number}} DavSchedule */
 /** @param {DavSchedule|null} p */
 const allows=p=>!!(p?.auto&&p.base&&!p.paused)
 /** @param {DavSchedule} p @param {number} now @param {boolean} dirty */
 function schedule(p,now,dirty){
  return Math.max(dirty?45_000:15_000,(p.checked||0)+(dirty?4:20)*minute-now,(p.retryAt||0)-now)
 }
 /** @param {number} ms @param {AbortSignal|null} [signal] */
 function sleep(ms,signal){
  return new Promise((resolve,reject)=>{
   const cancel=()=>{clearTimeout(timer);reject(new DOMException('已取消','AbortError'))}
   const timer=setTimeout(()=>{signal?.removeEventListener('abort',cancel);resolve(undefined)},ms)
   signal?.addEventListener('abort',cancel,{once:true})
  })
 }
 /** @param {{url:string,interval?:number,now?:()=>number,wait?:typeof sleep,storage?:Pick<Storage,'getItem'|'setItem'>,send?:typeof fetch}} opts */
 function rateGate({url,interval=1,now=Date.now,storage=localStorage,send=fetch,wait=sleep}){
  const {hostname,origin}=new URL(url)
  const local=/^(localhost|127\.0\.0\.1|\[::1\])$/.test(hostname),limit=120
  const key='tablay.dav.requests.'+origin
  const gap=Math.min(5,Math.max(local?0:1,Number(interval)||0))*1000
  /** @returns {{starts:number[],pause:number}} */
  function read(){
   const log=JSON.parse(storage.getItem(key)||'{"starts":[],"pause":0}')
   log.starts=log.starts.filter(/** @param {number} n */ n=>n>now()-windowMs&&n<=now()+windowMs)
   return log
  }
  /** @param {number} until */
  function pause(until){
   const log=read()
   log.pause=Math.max(log.pause,until)
   storage.setItem(key,JSON.stringify(log))
  }
  /** Only user-initiated read-only verification waits for local capacity.
   * A server throttle still returns immediately to the ordinary retry UI.
   * @param {AbortSignal} signal @param {(until:number)=>void} pending */
  async function capacity(signal,pending){
   for(;;){
    signal.throwIfAborted()
    const log=read()
    if(log.pause>now()||log.starts.length<limit)return
    const until=log.starts[0]+windowMs
    pending(until)
    await wait(Math.max(1,until-now()),signal)
   }
  }
  /** @type {typeof fetch} */
  async function one(input,init){
   const signal=init?.signal
   signal?.throwIfAborted()
   let log=read()
   const next=(log.starts.at(-1)||0)+gap
   if(next>now()){
    await wait(next-now(),signal)
    signal?.throwIfAborted()
    log=read()
   }
   const until=Math.max(log.pause,log.starts.length>=limit?log.starts[0]+windowMs:0)
   if(until>now())return new Response(null,{status:429,headers:{'Retry-After':String(Math.ceil((until-now())/1000))}})
   log.starts.push(now())
   storage.setItem(key,JSON.stringify(log))
   return send(input,init)
  }
  let tail=Promise.resolve()
  /** @type {typeof fetch} */
  function enqueue(input,init){
   const result=tail.then(()=>one(input,init))
   tail=result.then(()=>{},()=>{})
   return result
  }
  return {fetch:enqueue,pause,capacity}
 }
 return {rateGate,allows,schedule}
})()
if(typeof module!=='undefined')module.exports=WebDavRate
