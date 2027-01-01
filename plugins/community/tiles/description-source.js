// Keep the original bookmark for navigation. Only the displayed, normalized
// public address can be fetched. Unknown query strings are never replayed.
function descriptionTarget(value){
 let u
 try{u=new URL(value)}catch{return null}
 const host=u.hostname
 if(!/^https?:$/.test(u.protocol)||u.port||u.username||u.password||u.href.length>4096||
    !/^(?:[a-z0-9][a-z0-9-]*\.)+[a-z][a-z0-9-]*$/i.test(host)||
    /(?:^|\.)(?:local|lan|internal|localhost|localdomain|home|intranet|corp|private|onion|arpa|invalid|test)$/i.test(host))return null
 let path
 try{path=decodeURIComponent(u.pathname)}catch{return null}
 if(/(?:^|\/)(?:logout|logoff|signout|sign-out|unsubscribe|verify|activate|confirm|delete|remove|checkout|oauth\d?|reset[-_]?(?:password)?|invite|token|magic-link|download|api)(?:[/.;]|$)|[\u0000-\u001f\\@]|\.(?:exe|msi|zip|pdf|png|jpg|mp[34]|apk|dmg|webm|gif|tar|gz|svg|mkv|webp|avi|rar)$/i.test(path)||
    /[?&](?:[^&=]*(?:token|passw|auth|secret|session|cookie|ticket|signature|access_key|api_key|x-amz-|credential)[^&=]*|sig|key|code|pwd|jwt)=/i.test(u.search))return null
 const params=new URLSearchParams()
 for(const [key,v] of u.searchParams){
  if(/^(?:token|access.token|session|sig|key|code|pwd|jwt|secret|auth|signature|ticket|password)$/i.test(key))return null
  if(!/^[\w.-]{1,96}$/.test(v))continue
  if(key==='v'&&/(^|\.)youtube\.com$/.test(host)&&u.pathname==='/watch'||
     key==='id'&&(/^\d{1,20}$/.test(v)||host==='play.google.com')||
     /^(?:aid|bvid|p)$/.test(key)&&/(^|\.)bilibili\.com$/.test(host)||
     key==='story_fbid'&&/(^|\.)facebook\.com$/.test(host)&&/^\d+$/.test(v))params.set(key,v)
 }
 u.protocol='https:'
 u.hash=''
 u.search=params.toString()
 return u
}

// This function is self-contained. Its optional second use runs in an
// isolated world on an explicitly chosen, already open matching document.
function pageDescription(address,fragment){
 const live=!fragment
 if(live&&location.href!==address)return ''
 const page=fragment||document
 const {hostname,pathname,search}=new URL(address)
 const home=pathname==='/'&&!search
 const title=(page.querySelector('title')?.textContent||'').trim()
 const blocked=/^(?:(?:请|进行|正在)?(?:验证|安全验证|人机验证|访问验证)|验证码|访问受限|出错啦|页面不存在|链接已失效|安全中心|系统提示|登录(?:注册)?[ _|·-]|just a moment|checking your browser|attention required|access denied|login required|security check|verify you are human|request blocked|please wait|(?:403|404|429|503)\b|page not found|robot check|captcha|too many requests)/i
 const gate=/^(?:unsupported (?:browser|client)|browser not supported|update your browser|checking if the site connection|create an account or log in|log in or sign up|sign in (?:to|or)|当前浏览器版本过低|不支持的浏览器)/i
 if(blocked.test(title)||gate.test(title))return ''
 const meta=new Map()
 for(const el of page.querySelectorAll('meta[content]')){
  const key=(el.getAttribute('property')||el.name||el.getAttribute('itemprop')||'').trim().toLowerCase()
  if(key&&!meta.has(key))meta.set(key,el.content.slice(0,2800))
 }
 const site=s=>hostname===s||hostname.endsWith('.'+s)
 const structured=[],paragraphs=[]
 let budget=80
 function schema(entry,depth=0){
  if(!entry||typeof entry!=='object'||depth>5||--budget<0)return
  if(Array.isArray(entry)){
   for(const x of entry){if(budget<1)break;schema(x,depth+1)}
   return
  }
  const type=String(entry['@type']||'')
  if(home&&/(?:Organization|WebSite|Brand|Corporation|Business)/i.test(type))structured.push(entry.slogan,entry.description)
  if(!home&&/(?:Article|Posting|VideoObject|Answer|Question|SoftwareSourceCode|SoftwareApplication|Product|Course|Book|ScholarlyArticle|Movie|PodcastEpisode|TechArticle|CreativeWork|WebPage)/i.test(type)){
   if(!/WebSite|Organization/i.test(type))structured.push(entry.abstract,entry.description)
   if(!live&&/Article|Posting|Answer|Question/.test(type))paragraphs.push(entry.articleBody,entry.text)
  }
  for(const k of ['mainEntity','@graph','publisher','brand'])if(entry[k])schema(entry[k],depth+1)
 }
 for(const tag of page.querySelectorAll('script[type="application/ld+json" i]')){
  if(budget<1)break
  const text=tag.textContent
  if(text.length>196608)continue
  try{schema(JSON.parse(text))}catch{}
 }
 // Prefer the current work's own text to a portal's shared boilerplate.
 const specific=[]
 function plain(node){
  const copy=node.cloneNode(true)
  for(const skip of copy.querySelectorAll('script,style,svg,noscript,template,.reference,.mw-editsection,[hidden],[aria-hidden=true]'))skip.remove()
  return copy.textContent.trim()
 }
 if(!home&&!live){
  let selector
  if(site('wikipedia.org'))selector='.mw-parser-output>p,section[data-mw-section-id="0"]>p'
  else if(site('arxiv.org'))selector='blockquote.abstract'
  else if(site('stackoverflow.com')||site('stackexchange.com'))selector='#question .s-prose p'
  else if(site('news.ycombinator.com'))selector='.toptext'
  else if(site('zhihu.com'))selector='.Post-RichText p,.RichContent-inner .RichText p'
  else if(site('weixin.qq.com'))selector='#js_content p'
  else if(site('github.com'))selector='[itemprop="about"]'
  if(selector)for(const e of page.querySelectorAll(selector)){
   if(specific.length>=4)break
   const value=plain(e)
   if(value.length>=12)specific.push(value)
  }
  for(const p of page.querySelectorAll('article p,[itemprop="articleBody"] p')){
   if(paragraphs.length>=6)break
   const value=plain(p)
   if(value.length>=24&&!/^(?:beta\s*[—-]|note:|warning:|this (?:repository|project) (?:has been|is (?:still )?(?:under|archived)))/i.test(value))paragraphs.push(value)
  }
 }
 const values=[...structured,meta.get('og:description'),meta.get('twitter:description'),
   meta.get('description'),meta.get('dc.description'),meta.get('dcterms.description'),
   meta.get('citation_abstract'),...specific,...paragraphs]
 if(site('arxiv.org')||site('wikipedia.org'))values.unshift(...specific)
 for(const candidate of values){
  if(typeof candidate!=='string')continue
  let text=candidate.slice(0,2800).replace(/<[^>]{1,400}>/g,' ').replace(/[\x00-\x1F\x7F\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,' ')
   .replace(/\s+/g,' ').trim()
  if(site('github.com')){
   text=text.replace(/(?:\s+|^)Contribute to [\w.-]+\/[\w.-]+ development by creating an account on GitHub\.?$/i,'')
   const name=pathname.split('/').slice(1,3).join('/')
   if(name&&text.toLowerCase().endsWith(' - '+name.toLowerCase()))text=text.slice(0,-name.length-3)
   if(!home&&/^(?:GitHub is where|GitHub is a|Join GitHub|Sign in to GitHub|Explore GitHub)/i.test(text))continue
  }
  if(site('bilibili.com'))text=text.replace(/[,，、。\s]*(?:(?:视频播放量|视频作者|播放量)\s*[\d:：]|UP主更多精彩视频|共计\d+条视频，包括).*$/,'')
  if(site('csdn.net'))text=text.replace(/^文章(?:浏览|阅读)[^。]{0,160}。/,'').replace(/_.*?CSDN博客$/,'')
  if(site('arxiv.org'))text=text.replace(/^Abstract:\s*/i,'')
  if(site('wikipedia.org'))text=text.replace(/\[\s*\d+\s*\]/g,'')
  if(site('instagram.com'))text=text.replace(/^[\d.,KM ]+ (?:likes|Likes)[^:]{0,180}:\s*/,'')
  text=text.trim()
  if(!text||blocked.test(text)||gate.test(text)||/^(?:https?:\/\/\S+|undefined|null|none|no description provided\.?)$/i.test(text)||
    /(?:please enable javascript|enable cookies|you need to enable javascript|人机验证|请完成安全验证|请先登录|扫码登录|访问过于频繁|验证你是人类|sign in to continue|login to continue|log in to (?:view|see)|verify that you are human)/i.test(text))continue
  if(!home&&(/^(?:知乎[，, -]*有问题|知乎是一个|哔哩哔哩[（(]|小红书[，, -]*你的生活|抖音[，, -]*记录美好生活|简书是一个优质的创作社区|Enjoy the videos and music|Share your videos with friends|Make your day|From breaking news|Log in to (?:X|Twitter)|OSCHINA\.NET 是面向开发者|Abstract page for arXiv)/i.test(text)||
      site('instagram.com')&&/See Instagram photos and videos from/i.test(text)||
      site('gitlab.com')&&pathname!=='/gitlab-org/gitlab'&&/^GitLab is the (?:open-source|most comprehensive) DevSecOps platform/i.test(text)||
      [title,meta.get('og:site_name'),meta.get('og:title'),hostname].includes(text)))continue
  if(text.length<3||text.length<6&&!/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text))continue
  // Preserve a short complete sentence where possible; bound storage per page.
  const cut=text.match(/^(.{18,184}?[。！？]|.{40,184}?[.!?](?=\s+[A-Z\d\u4e00-\u9fff]|$))/u)
  if(cut)return cut[1]
  const chars=Array.from(text)
  return chars.length>200?chars.slice(0,199).join('').trimEnd()+'…':text
 }
 return ''
}

// Read only a bounded HTML prefix. No navigation, credentials, referrer,
// redirect or external script, image, stylesheet or iframe loads.
async function fetchDescription(url,signal){
 const controller=new AbortController(),abort=()=>controller.abort()
 if(signal.aborted)return {}
 signal.addEventListener('abort',abort,{once:true})
 const timer=setTimeout(abort,7500)
 try{
  const response=await fetch(url,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
   cache:'no-store',signal:controller.signal,headers:{Accept:'text/html,application/xhtml+xml'}})
  if(response.status===429)return {throttle:true}
  const type=response.headers.get('content-type')||''
  if(!response.ok||!response.body||!/^\s*(?:text\/html|application\/xhtml\+xml)\s*(?:;|$)/i.test(type))return {}
  const host=new URL(url).hostname
  const limit=(/(^|\.)youtube\.com$|^play\.google\.com$/.test(host)?1536:host==='github.com'?512:256)*1024
  const reader=response.body.getReader(),buf=new Uint8Array(limit)
  let n=0,scanned=0,headDone=false
  const template=document.implementation.createHTMLDocument('').createElement('template')
  let decoder
  function extract(end){
   const bytes=buf.subarray(0,end)
   if(!decoder){
    const charset=(type+' '+new TextDecoder().decode(bytes.subarray(0,2048))).match(/charset\s*=\s*["']?([\w-]+)/i)?.[1]
    decoder=/^(gb2312|gbk|gb18030|big5|shift_jis|euc-jp|euc-kr|windows-125[12])$/i.test(charset)?new TextDecoder(charset):new TextDecoder()
   }
   // Inert template in a browsing-context-free document. Nothing from
   // this document is ever inserted into the live DOM.
   template.innerHTML=decoder.decode(bytes)
   return pageDescription(url,template.content)
  }
  while(n<limit&&!signal.aborted){
   const {value,done}=await reader.read()
   if(done)break
   const bytes=value.subarray(0,limit-n)
   buf.set(bytes,n)
   n+=bytes.length
   // Most sites, including GitHub, declare their summary in the head.
   // Stop the transfer there unless we need the article/README fallback.
   if(!headDone&&n-scanned>=4096&&!/(\.wikipedia\.org|^arxiv\.org)$/.test(host)){
    const start=Math.max(0,scanned-8)
    const tail=new TextDecoder('iso-8859-1').decode(buf.subarray(start,n))
    scanned=n
    const i=tail.search(/<\/head>/i)
    if(i!==-1){
     headDone=true
     const text=extract(start+i+7)
     if(text)return {text}
    }
   }
  }
  if(signal.aborted)return {}
  return {text:extract(n)}
 }catch{return {}}
 finally{
  abort()
  clearTimeout(timer)
  signal.removeEventListener('abort',abort)
 }
}

function missingOrigins(origins,grants){
 const granted=new Set(grants)
 if(['<all_urls>','*://*/*','https://*/*'].some(g=>granted.has(g)))return []
 return [...origins].filter(origin=>{
  const parts=new URL(origin).hostname.split('.')
  for(const scheme of ['https://','*://']){
   if(granted.has(scheme+parts.join('.')+'/*'))return false
   for(let i=0;i<parts.length-1;i++)if(granted.has(scheme+'*.'+parts.slice(i).join('.')+'/*'))return false
  }
  return true
 }).map(origin=>origin+'/*')
}

async function matchingTabs(api,targets,signal){
 const addresses=new Map(targets.map(row=>[row.url.href,row]))
 const found=new Map(),patterns=[...new Set(targets.map(row=>row.url.origin+'/*'))]
 for(let i=0;i<patterns.length&&!signal.aborted;i+=50){
  let tabs
  try{tabs=await api.tabs.query({url:patterns.slice(i,i+50),currentWindow:true})}catch{continue}
  for(const tab of tabs){
   if(tab.incognito||tab.discarded||!tab.url||!Number.isInteger(tab.id))continue
   const href=descriptionTarget(tab.url)?.href
   if(addresses.get(href)?.originals.has(tab.url))found.set(href,tab)
  }
 }
 return found
}

async function completeDescriptions(api,targets,signal,opened,update){
 const tabs=opened?await matchingTabs(api,targets,signal):new Map()
 const queues=new Map()
 for(const row of targets){
  const key=row.url.origin
  if(!queues.has(key))queues.set(key,[])
  queues.get(key).push(row)
 }
 const jobs=queues.entries()
 const delay=ms=>new Promise(resolve=>{
  const end=()=>{clearTimeout(timer);signal.removeEventListener('abort',end);resolve()}
  const timer=setTimeout(end,ms)
  signal.addEventListener('abort',end,{once:true})
 })
 async function worker(){
  for(const [origin,rows] of jobs){
   if(signal.aborted)break
   let next=0,throttled=false,home
   async function read(url){
    if(signal.aborted||throttled)return ''
    if(next>performance.now())await delay(next-performance.now())
    if(signal.aborted)return ''
    next=performance.now()+(rows.length>24?1250:500)
    const result=await fetchDescription(url,signal)
    if(result.throttle)throttled=true
    return result.text||''
   }
   for(const row of rows){
    if(signal.aborted)return
    const {href}=row.url
    const tab=tabs.get(href)
    let text,source
    if(tab){
     try{
      const [frame]=await api.scripting.executeScript({target:{tabId:tab.id},func:pageDescription,args:[tab.url]})
      text=frame.result
      if(text)source='已打开的页面'
     }catch{}
    }
    if(!text&&href!==origin+'/'){
     text=await read(href)
     if(text)source='页面简介'
    }
    if(!text&&!signal.aborted){
     if(home===undefined)home=await read(origin+'/')
     text=home
     source='网站首页'
    }
    if(!signal.aborted)update(row,text,text?source:throttled?'网站限流':'未找到')
   }
  }
 }
 await Promise.all(Array.from({length:Math.min(4,queues.size)},worker))
}
