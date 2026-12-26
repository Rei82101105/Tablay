// Chromium only. Relay a same-tab video element's range request back to
// the page that owns its transient URL. No files, permission or native
// connections live in this worker. There is no public or HTTP route.
;(()=>{
 const prefix=chrome.runtime.getURL('_tablay_video/')
 self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))
 // On a fresh extension installation the first new tab can be created
 // between registration and activation. Claim it on demand, without reload.
 self.addEventListener('message',e=>{
  if(e.data==='tablay-video-claim'&&e.source?.type==='window'&&e.ports[0])
   e.waitUntil(self.clients.claim().then(()=>e.ports[0].postMessage(true)))
 })
 self.addEventListener('fetch',event=>{
  const request=event.request
  if(request.method!=='GET'||request.destination!=='video'||!request.url.startsWith(prefix))return
  event.respondWith((async()=>{
   const client=event.clientId&&await self.clients.get(event.clientId)
   if(!client||client.type!=='window'||new URL(client.url).origin!==self.location.origin)
    return new Response(null,{status:403})
   const channel=new MessageChannel(),reply=channel.port1
   const answer=new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Video session expired')),3500)
    reply.onmessage=e=>{clearTimeout(timer);resolve(e.data)}
    reply.onmessageerror=()=>{clearTimeout(timer);reject(Error('Invalid media'))}
   })
   try{
    client.postMessage({type:'tablay-video',url:request.url,range:request.headers.get('Range')},[channel.port2])
    const {stream,headers,status}=await answer
    return new Response(stream,{headers,status})
   }catch{return new Response(null,{status:410})}
   finally{reply.close()}
  })())
 })
})()