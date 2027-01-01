// Per-document artwork only. This module never reads storage or initiates
// a network lookup. A renderer supplies the source- and permission-aware key.
/**
 * @param {{
 *   keys:WeakMap<Element,string>,
 *   immediateOnly:(image:HTMLImageElement|HTMLCanvasElement)=>boolean,
 *   pending:(image:HTMLImageElement|HTMLCanvasElement)=>boolean,
 *   copied:(from:HTMLCanvasElement,to:HTMLCanvasElement)=>void,
 *   inactive:()=>boolean
 * }} options
 */
function createIconHandoff({keys,immediateOnly,pending,copied,inactive}){
 /** @typedef {HTMLImageElement|HTMLCanvasElement} Mark */
 /** @typedef {Map<string,Mark|Mark[]>} Pool */
 const warmLimit=192,undoLimit=12,edgeLimit=256
 const warmMs=60000,undoMs=15000
 /** @type {Pool} */
 const recent=new Map()
 /** @type {Pool} */
 const removed=new Map()
 /** @type {Pool|undefined} */
 let exchange
 let recentTimer=0,removedTimer=0
 function sleep(){
  clearTimeout(recentTimer)
  clearTimeout(removedTimer)
  recent.clear()
  removed.clear()
  exchange?.clear()
 }
 /** @param {Mark} image */
 function readyKey(image){
  const key=keys.get(image)
  if(!key||pending(image))return
  if(!('src' in image))return image.width&&image.height?key:undefined
  if(!image.complete||!image.naturalWidth||image.closest('.pendingIcon')||
    image.hasAttribute('data-resolve')||image.hasAttribute('data-refine'))return
  return key
 }
 // A closing folder and a board being replaced can pass more than the
 // warm limit through the same paint. Never retain the excess on idle.
 function transferPool(){
  if(!exchange){
   exchange=new Map()
   Promise.resolve().then(()=>{exchange=undefined})
  }
  return exchange
 }
 /** @param {ParentNode} root */
 function marks(root){
  return /** @type {NodeListOf<Mark>} */ (root.querySelectorAll('img.mini,canvas.mini'))
 }
 // A preview, an open folder and a pin may show the same site. Collect
 // each occurrence once, including when the retiring subtrees overlap.
 /** @param {Pool} pool @param {ParentNode} root @param {number} [limit] */
 function collect(pool,root,limit){
  let count=0
  for(const image of marks(root)){
   const key=readyKey(image)
   if(!key)continue
   if(limit){
    if('src' in image&&(image.naturalWidth<8||/^https?:/i.test(image.src)))continue
    image.remove()
    if(++count>limit)pool=transferPool()
   }
   // An outstanding local upgrade belongs to the original node. Only a
   // synchronous paint can reconnect it before the result is delivered.
   const target=immediateOnly(image)?transferPool():pool
   const prior=target.get(key)
   if(!prior)target.set(key,image)
   else if(Array.isArray(prior)){
    if(!prior.includes(image))prior.push(image)
   }else if(prior!==image)target.set(key,[prior,image])
  }
 }
 /** @param {Pool} pool @param {string} key */
 function take(pool,key){
  const hit=pool.get(key)
  if(!hit)return
  if(Array.isArray(hit)){
   const image=hit.pop()
   if(hit.length===1)pool.set(key,hit[0])
   return image
  }
  pool.delete(key)
  return hit
 }
 // Copy only when an additional occurrence is needed. Keep vectors and
 // animation intact. Remote-only images must take the normal permission path.
 /** @param {Mark} image @param {string} key */
 function duplicate(image,key){
  if('src' in image){
   if(/^https?:/i.test(image.src))return
   const copy=/** @type {HTMLImageElement} */ (image.cloneNode(false))
   copy.loading='eager';copy.decoding='sync'
   keys.set(copy,key)
   return copy
  }
  const {width,height}=image
  if(Math.max(width,height)>edgeLimit)return
  const copy=document.createElement('canvas')
  copy.className=image.className
  copy.setAttribute('aria-hidden','true')
  copy.width=width;copy.height=height
  const context=copy.getContext('2d')
  if(!context)return
  try{context.drawImage(image,0,0)}catch{return}
  keys.set(copy,key)
  copied(image,copy)
  return copy
 }
 // Only small, detached local artwork may outlive the edit. No buttons,
 // listeners or lost image requests are retained for undo.
 /** @param {Pool} pool */
 function keepRemoved(pool){
  if(!pool.size||inactive())return
  let added=0
  for(const [key,hit] of pool){
   const image=Array.isArray(hit)?hit[0]:hit
   if(image.isConnected)continue
   if('src' in image){
    if(!image.src.startsWith('data:image/')||Math.max(image.naturalWidth,image.naturalHeight)>edgeLimit)continue
   }else if(Math.max(image.width,image.height)>edgeLimit)continue
   image.remove()
   removed.delete(key)
   if(removed.size>=undoLimit)removed.delete(/** @type {string} */ (removed.keys().next().value))
   removed.set(key,image)
   if(++added===undoLimit)break
  }
  if(added){
   clearTimeout(removedTimer)
   removedTimer=setTimeout(()=>removed.clear(),undoMs)
  }
 }
 /** @param {ParentNode} root */
 function retire(root){
  if(!inactive())collect(transferPool(),root)
 }
 /** @param {ParentNode} root */
 function closeBoard(root){
  clearTimeout(recentTimer)
  if(inactive()){recent.clear();return}
  // Leftovers from an earlier board may satisfy a synchronous undo, but
  // must never evict the image just removed from the current one.
  if(recent.size){
   const prior=transferPool()
   for(const [key,hit] of recent)if(!prior.has(key))prior.set(key,hit)
   recent.clear()
  }
  collect(recent,root,warmLimit)
  if(recent.size)recentTimer=setTimeout(()=>recent.clear(),warmMs)
 }
 /** @param {ParentNode|undefined} root @param {boolean} board */
 function open(root,board){
  /** @type {Pool} */
  const pool=new Map()
  /** @type {Map<string,Mark>|undefined} */
  let copies
  let depth=0
  if(root)collect(pool,root)
  function finish(){
   keepRemoved(pool)
   pool.clear()
  }
  if(!board&&pool.size)Promise.resolve().then(finish)
  /** @template T @param {ParentNode[]} retiring @param {()=>T} paint */
  function reuse(retiring,paint){
   depth++
   try{
    for(const row of retiring)collect(pool,row)
    return paint()
   }finally{
    depth--
    if(!depth)finish()
   }
  }
  /** @param {string} key @param {Mark} image */
  function remember(key,image){
   if(immediateOnly(image))return
   if(!copies){
    copies=new Map()
    Promise.resolve().then(()=>{copies=undefined})
   }
   copies.set(key,image)
  }
  // A folder preview stays mounted behind its open grid. Lend pixels
  // without taking any originals away from the closing animation.
  /** @param {ParentNode} root */
  function share(root){
   for(const image of marks(root)){
    const key=readyKey(image)
    if(key)remember(key,image)
   }
  }
  /** @param {string} key */
  function claim(key){
   const image=take(pool,key)||(board&&take(recent,key))||take(removed,key)||(exchange&&take(exchange,key))
   if(image){remember(key,image);return image}
   const original=copies?.get(key)
   if(original)return duplicate(original,key)
  }
  function clear(){pool.clear();copies?.clear()}
  return {claim,reuse,share,clear}
 }
 return {open,retire,closeBoard,sleep}
}
