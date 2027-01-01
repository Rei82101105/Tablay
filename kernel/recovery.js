// Runs before the first required script. A missing stylesheet or ordered
// launch script can leave the normal error toast inside the transparent shell.
// Do not intercept optional images, async feature loads or runtime exceptions.
if(typeof document!=='undefined'&&document.currentScript){
 const stop=()=>document.removeEventListener('error',failed,true)
 function failed({target}){
  if(document.body?.classList.contains('painted'))return stop()
  if(!target.matches?.('script[src],link[rel="stylesheet"]')||target.async)return
  stop()
  document.documentElement.dataset.startupFailed=''
  const file=new URL(target.src||target.href).pathname.split('/').pop()
  function show(){
   // No dependencies on the application or its style sheets.
   const css=document.createElement('style')
   css.textContent=`
    html[data-startup-failed] body{opacity:1!important;margin:0;background:Canvas;color:CanvasText}
    html[data-startup-failed] body>:not(#launchIssue){display:none!important}
    #launchIssue{position:fixed;inset:0;display:grid;place-items:center;overflow:auto;
     font:14px/1.6 system-ui,sans-serif;text-align:left;padding:20px;box-sizing:border-box}
    #launchIssue article{max-width:27em;min-width:0}
    #launchIssue strong{font-size:20px}
    #launchIssue p{margin:10px 0;color:inherit;overflow-wrap:anywhere}
    #launchIssue button{display:inline-flex;align-items:center;justify-content:center;color:white;
     background:#245ad2;border:0;border-radius:12px;padding:9px 18px;cursor:pointer;font:inherit;margin-top:8px}
   `
   document.head.append(css)
   const note=document.createElement('section')
   note.id='launchIssue'
   note.setAttribute('role','alert')
   note.innerHTML='<article><strong>Tablay 未能加载</strong><p></p>'+
    '<p>请先重新加载。若仍无法打开，请用完整安装包更新当前扩展，避免卸载时丢失数据。</p>'+
    '<button type="button">重新加载</button></article>'
   note.querySelector('p').textContent='未能读取 '+file+'。'
   note.querySelector('button').onclick=()=>location.reload()
   document.body.append(note)
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',show,{once:true})
  else show()
 }
 document.addEventListener('error',failed,true)
 window.addEventListener('load',stop,{once:true})
}
