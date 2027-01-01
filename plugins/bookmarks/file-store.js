// Only the catalog is needed to paint a launcher. Bodies are immutable and
// loaded on demand. No bookmarks permission or remote fetch.
const BookStore=(()=>{
 const signal=storeKey+'.bookCatalog'
 const maxFileMB=64
 const exceedsImportLimit=file=>file.size>maxFileMB*1024*1024
 const listeners=new Set(),cache=new Map()
 let dbPromise,catalog
 const removed=()=>Object.assign(Error('这份书签库已移除，请重新导入文件。'),{code:'BOOK_REMOVED'})
 const damaged=()=>Error('书签库记录不完整或不一致，已保留本机数据。请检查原文件。')
 const storageError=()=>Error('无法访问本机书签库，请检查浏览器的可用空间和网站存储权限。')
 function checkAccess(){
  if(privateHost)throw Error('隐私空间无法访问本机书签库。')
 }
 function publish(){
  try{localStorage.setItem(signal,Core.uid())}catch{}
 }
 function invalidate(reset=false){
  catalog=null
  if(reset)cache.clear()
  for(const fn of listeners){
   try{fn()}catch{} // A view failure must not turn a committed write into a pending one.
  }
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)cache.clear()})
 window.addEventListener('storage',e=>{if(e.key===signal||e.key===null)invalidate(true)})
 function connect(){
  checkAccess()
  return dbPromise??=new Promise((resolve,reject)=>{
   const req=indexedDB.open('tablay.book-files.v1',1)
   let blocked=false
   req.onupgradeneeded=()=>{
    req.result.createObjectStore('books')
    req.result.createObjectStore('trees')
   }
   req.onerror=req.onblocked=()=>{blocked=true;reject(storageError())}
   req.onsuccess=()=>{
    const db=req.result
    if(blocked)return db.close()
    db.onversionchange=db.onclose=()=>{db.close();dbPromise=null;invalidate(true)}
    resolve(db)
   }
  }).catch(err=>{dbPromise=null;throw err})
 }

 // The storage key is authoritative. Never allow one damaged row to
 // impersonate another, grant search access or poison the rest of the list.
 const identifier=value=>typeof value==='string'&&/^[\w-]{1,100}$/.test(value)&&!Object.hasOwn(Object.prototype,value)
 const count=value=>Number.isSafeInteger(value)&&value>=0
 function valid(book,key){
  return identifier(key)&&book?.id===key&&typeof book.name==='string'&&book.name.trim()&&book.name.length<=256&&
   count(book.time)&&count(book.links)&&book.links>0&&count(book.folders)&&book.links+book.folders<=150000&&
   count(book.repeats)&&book.repeats<book.links&&count(book.skipped)&&count(book.depth)&&book.depth>=1&&book.depth<=65&&
   Array.isArray(book.layouts)&&book.layouts.every(identifier)&&
   (book.globalSearch===undefined||typeof book.globalSearch==='boolean')
 }
 async function readCatalog(){
  const db=await connect()
  return new Promise((resolve,reject)=>{
   const tx=db.transaction(['books','trees']),meta=tx.objectStore('books')
   // Library IDs are strings. Probe only the reserved journal key alongside
   // the headers, so even a cold launch never has to clone a book body.
   const keys=meta.getAllKeys(),rows=meta.getAll(),pending=tx.objectStore('trees').getKey(0)
   tx.onabort=()=>reject(storageError())
   tx.oncomplete=()=>{
    if(pending.result!==undefined){
     if(!navigator.locks?.request)return reject(storageError())
     // A live writer owns this lock through desktop publication. A closed
     // tab releases it, leaving the next reader responsible for recovery.
     return resolve(navigator.locks.request(signal+'.append',()=>finishAppend(db)).then(readCatalog))
    }
    const books=[],byId=new Map()
    for(const [i,book] of rows.result.entries()){
     const key=keys.result[i]
     if(!valid(book,key)){byId.set(key,null);continue}
     Object.freeze(book.layouts)
     books.push(Object.freeze(book))
     byId.set(key,book)
    }
    books.sort((a,b)=>b.time-a.time)
    resolve({books:Object.freeze(books),byId,incomplete:books.length!==rows.result.length})
   }
  })
 }
 function snapshot(){
  if(catalog)return catalog
  const current=()=>catalog===pending
  const pending=readCatalog().then(value=>{
   if(!current())return snapshot()
   // A local restore can preserve IndexedDB but omit the launcher hint.
   try{if(value.books.length&&!localStorage.getItem(signal))publish()}catch{}
   return {...value,current}
  },error=>{
   if(!current())return snapshot()
   catalog=null
   throw error
  })
  return catalog=pending
 }
 async function list(){return (await snapshot()).books}
 async function searchable(layout){
  const {books,incomplete}=await snapshot()
  return {books:books.filter(book=>book.globalSearch||layout&&book.layouts.includes(layout)),incomplete}
 }

 // Resolve the target inside the transaction. Only imports and renames
 // reserve a name against the complete catalog. A key probe checks for a
 // missing body without reading or cloning a potentially very large tree.
 async function change(id,{reserveName=false,importing=false},run){
  const db=await connect()
  return new Promise((resolve,reject)=>{
   const tx=db.transaction(['books','trees'],'readwrite')
   const meta=tx.objectStore('books'),tree=tx.objectStore('trees')
   const names=reserveName?meta.getAll():null
   const key=importing?tree.getKey(id):null
   const request=meta.get(id)
   let result,failed,changed=true
   request.onsuccess=()=>{
    try{
     const prev=request.result
     if(prev!==undefined&&!valid(prev,id))throw damaged()
     const hasTree=key?.result===id
     if(importing&&prev&&hasTree)changed=false
     result=run({prev,meta,tree,names:names?.result.map(b=>b?.name),hasTree})
    }catch(e){failed=e;tx.abort()}
   }
   tx.onabort=()=>reject(failed||storageError())
   tx.oncomplete=()=>{
    if(changed){
     if(importing||!result)cache.delete(id)
     publish()
     invalidate()
    }
    resolve(result)
   }
  })
 }
 function sameStats(book,{links,folders,repeats,depth}){
  return book.links===links&&book.folders===folders&&book.repeats===repeats&&book.depth===depth
 }
 async function readIndex(book){
  const db=await connect()
  const nodes=await new Promise((resolve,reject)=>{
   const tx=db.transaction('trees'),req=tx.objectStore('trees').get(book.id)
   tx.oncomplete=()=>resolve(req.result)
   tx.onabort=()=>reject(storageError())
  })
  if(nodes===undefined)throw Error('书签库内容缺失，名称和入口已保留。请重新导入相同文件。')
  const index=Core.indexBook(nodes)
  if(!sameStats(book,index))throw damaged()
  // Each row already references the corresponding node. Freeze that shared
  // tree once, without another recursive walk or per-search copies.
  for(const {node} of index.rows){
   if(node.children){
    if(node.url!==undefined)throw damaged()
    Object.freeze(node.children)
   }
   Object.freeze(node)
  }
  return {nodes:Object.freeze(nodes),index}
 }
 // Limit the combined footprint, not just the number of documents. A
 // two-entry queue would evict every index on every keystroke with 3+ books.
 const maxRows=80000,maxBooks=12
 function indexFor(book){
  const {id}=book
  let entry=cache.get(id)
  if(entry)cache.delete(id)
  else{
   entry={count:book.links+book.folders}
   let size=entry.count
   for(const x of cache.values())size+=x.count
   for(const [key,x] of cache){
    if(cache.size<maxBooks&&size<=maxRows)break
    cache.delete(key)
    size-=x.count
   }
   entry.pending=readIndex(book).catch(e=>{
    if(cache.get(id)===entry)cache.delete(id)
    throw e
   })
  }
  // open() may have crossed visibilitychange while awaiting the catalog.
  // Finish the caller's read without repopulating a hidden tab's index.
  if(!document.hidden)cache.set(id,entry)
  return entry.pending
 }
 async function open(id){
  // An invalidation can arrive during either asynchronous read. Recheck
  // membership and permissions before handing a view its mutable header.
  for(;;){
   const {byId,current}=await snapshot()
   if(!current())continue
   const book=byId.get(id)
   if(book===null)throw damaged()
   if(!book)throw removed()
   try{
    const body=await indexFor(book)
    if(current())return {...book,...body}
   }catch(e){if(current())throw e}
  }
 }
 async function ingest(file){
  checkAccess()
  if(exceedsImportLimit(file))throw Error('单个文件上限为 '+maxFileMB+' MB，请拆分文件后重试。')
  const bytes=await file.arrayBuffer()
  let text
  try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
  catch{
   const encoding=new Uint8Array(bytes,0,1)[0]===255?'utf-16le':'gb18030'
   try{text=new TextDecoder(encoding,{fatal:true}).decode(bytes)}
   catch{throw Error('无法识别文件编码，请另存为 UTF-8。')}
  }
  const images=typeof siteIcon==='undefined'?null:siteIcon.importImages?.()
  const {name,nodes,skipped}=Core.parseBook(file.name,text,images?.add)
  const {links,folders,repeats,depth}=Core.indexBook(nodes)
  // The digest identifies equivalent trees, independent of the filename,
  // browser's timestamps and embedded thumbnails.
  const hash=crypto.subtle&&await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(nodes)))
  const id=hash?'book-'+Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join(''):Core.uid()
  const saved=await change(id,{reserveName:true,importing:true},({prev,meta,tree,names,hasTree})=>{
   if(prev){
    if(!sameStats(prev,{links,folders,repeats,depth}))throw damaged()
    if(!hasTree)tree.add(nodes,id)
    return {...prev,existing:true,restored:!hasTree,skipped}
   }
   if(hasTree)throw damaged()
   const label=Core.uniqueBookName(name,names)
   const book={id,name:label,links,folders,repeats,skipped,depth,time:Date.now(),layouts:[]}
   meta.add(book,id)
   tree.add(nodes,id)
   return book
  })
  try{await images?.save(id)}catch{} // Artwork is optional. The book is already committed.
  return saved
 }
 function update(id,fields,expectedScope){
  return change(id,{reserveName:fields.name!==undefined},({prev,meta,names})=>{
   if(!prev)throw removed()
   // Recheck in the same write transaction. A form left open in one tab
   // must not restore search access another tab has since withdrawn.
   if(expectedScope&&(!!prev.globalSearch!==!!expectedScope.globalSearch||
      prev.layouts.length!==expectedScope.layouts.length||prev.layouts.some(key=>!expectedScope.layouts.includes(key))))
    throw Error('书签库的搜索范围或入口已变化，请重新打开书签库后再试。')
   const book={...prev}
   if(typeof fields.globalSearch==='boolean')book.globalSearch=fields.globalSearch
   if(fields.name!==undefined){
    book.name=fields.name.trim().slice(0,256)
    if(!book.name)throw Error('请输入书签库名称。')
    if(book.name!==prev.name&&names.includes(book.name))throw Error('已有同名书签库，请换一个名称。')
   }
   if(fields.layouts){
    book.layouts=[...new Set(fields.layouts)]
    if(book.layouts.some(layout=>!Core.desktopFor(layout)))throw Error('请选择可用的桌面。')
   }
   meta.put(book,id)
   return book
  })
 }
 function remove(id){
  return change(id,{},({prev,meta,tree})=>{
   if(!prev)throw removed()
   meta.delete(id)
   tree.delete(id)
  })
 }
 // Only original file libraries can be archived. Reading these records never
 // calls browser.bookmarks. Invalid catalog rows must stop an outgoing sync.
 async function originals({requireTree=false}={}){
  const {books,incomplete}=await snapshot()
  if(incomplete)throw damaged()
  if(!requireTree||!books.length)return books
  // Only a restore needs to distinguish a catalog entry from a complete
  // library. Read keys, never cloned trees or a potentially stale index.
  const db=await connect()
  const present=await new Promise((resolve,reject)=>{
   const tx=db.transaction('trees'),keys=tx.objectStore('trees').getAllKeys()
   tx.oncomplete=()=>resolve(new Set(keys.result))
   tx.onabort=()=>reject(storageError())
  })
  return books.filter(book=>present.has(book.id))
 }
 // Only the synchronous restore that owns the lock can nominate a head.
 // A partitioned head already has a fresh revision. For inline JSON use
 // the existing local checks, not a persistent copy of the user's data.
 let issuing
 const armed=/^([\w-]{1,100})\.([a-f0-9]{64})(?:\.([a-f0-9]{32}|\d+-\d+-\d+))?$/
 function headStamp(raw,token){
  if(!raw)return
  try{
   const doc=JSON.parse(raw)
   if(doc.schemaVersion===2)return ConfigBlocks.parse(doc).revision
   if(doc.schemaVersion===1)return [raw.length,ConfigBlocks.checksum(token,raw),ConfigBlocks.checksum(raw,token)].join('-')
  }catch{} // A damaged generation cannot confirm a publication.
 }
 function beforePublish(current,next,previous){
  if(issuing)return issuing(next,previous)
  // A peer may rotate both generations before ever opening its catalog.
  // A matching, already published head releases the prewritten guard. A
  // removal works even when quota prevents a final notification write.
  try{
   const key=signal+'.append',marker=localStorage.getItem(key)
   if(!marker)return
   const [,token,,stamp]=armed.exec(marker)||[]
   if(!stamp||!identifier(token))return
   const guard=key+'.'+token+'.pending',scope=localStorage.getItem(guard)
   if(scope!=='1'&&scope!=='current')return
   if(headStamp(current,token)===stamp||scope==='1'&&headStamp(previous,token)===stamp)
    localStorage.removeItem(guard)
   // A later inline edit can independently produce the exact target bytes.
   // Disqualify only this still-pending token, without growing its reservation.
   else if(headStamp(next,token)===stamp&&localStorage.getItem(storeKey)===current&&
      localStorage.getItem(guard)===scope&&localStorage.getItem(key)===marker)
    localStorage.setItem(guard,'0')
  }catch{} // An unavailable receipt must never reject an unrelated edit.
 }
 // A temporary entry in the existing tree store travels atomically with
 // the added rows. Only the owner of the append lock may resolve it. The
 // desktop itself is never copied into this database or written by recovery.
 async function finishAppend(db,committed){
  const key=signal+'.append'
  const record=await new Promise((resolve,reject)=>{
   const tx=db.transaction('trees'),entry=tx.objectStore('trees').get(0)
   tx.onabort=()=>reject(storageError())
   tx.oncomplete=()=>resolve(entry.result)
  })
  if(record===undefined)return false
  const {token,added}=record||{}
  if(!identifier(token)||!Array.isArray(added)||!added.length||
     added.some(row=>!valid(row?.header,row?.id)||typeof row.created!=='boolean'))throw damaged()
  const guard=key+'.'+token+'.pending'
  let keep=committed
  if(keep===undefined){
   const marker=localStorage.getItem(key)
   keep=marker===token
   // Process exit between the synchronous desktop write and its commit
   // callback. A different edit alone is not evidence that ours landed.
   const [,owner,intent,stamp]=armed.exec(marker)||[]
   if(owner===token){
    const scope=localStorage.getItem(guard)
    keep=!!stamp&&scope===null
    const raw=readDesktop(),prior=configStore.previous()
    // Only old, unstamped intents use content alone. A preexisting copy
    // of the target in the recovery slot never proves a new publication.
    const candidates=scope==='0'?[]:stamp&&scope!=='1'?[raw]:[raw,prior]
    for(const head of candidates)if(!keep&&head&&(!stamp||headStamp(head,token)===stamp)){
     const {data}=await configRepository.open(head)
     const {hash}=await ConfigEnvelope.measure('desktop',ConfigEnvelope.canonical(data))
     if(intent===hash){keep=true;break}
    }
    if(raw!==readDesktop()||prior!==configStore.previous())throw storageError()
   }
  }
  // Only ids registered by successful local additions belong to this
  // operation. Reused pictures and older files have no such ownership.
  const prefix=key+'.'+token+'.'
  const tracked=Object.keys(localStorage).filter(k=>k.startsWith(prefix))
  if(!keep&&tracked.length){
   const ids=kind=>tracked.filter(k=>k.startsWith(prefix+kind+'.')).map(k=>k.slice(prefix.length+kind.length+1))
   const pictures=ids('tile')
   if(pictures.length){
    const tiles=Core.adapters?.find(a=>a.tileMediaSync)?.tileMediaSync()
    await tiles?.release?.(pictures)
   }
   for(const id of ids('wall'))if(TablayBase.localFile(id)){
    await navigator.locks.request(paperLock(id),{ifAvailable:true},async lock=>{
     if(!lock)return
     try{if(JSON.parse(readDesktop())?.wall===id||JSON.parse(configStore.previous())?.wall===id)return}
     catch{return} // The previous generation may still own this file.
     await paperStorage('delete',id)
    })
   }
  }
  // The guard must outlive the rollback transaction, including a restart
  // partway through media cleanup.
  for(const k of tracked)if(k!==guard)localStorage.removeItem(k)
  await new Promise((resolve,reject)=>{
   const tx=db.transaction(['books','trees'],'readwrite')
   const meta=tx.objectStore('books'),tree=tx.objectStore('trees'),pending=tree.get(0)
   pending.onsuccess=()=>{
    if(pending.result?.token!==token)return tx.abort()
    if(!keep)for(const {id,created,header} of added){
     const check=meta.get(id)
     check.onsuccess=()=>{
      // A different tab can commit while its storage notification fails.
      // Only undo our own, still identical headers and their immutable trees.
      if(JSON.stringify(check.result)!==JSON.stringify(header))return
      if(created)meta.delete(id)
      tree.delete(id)
     }
    }
    tree.delete(0)
   }
   tx.onabort=()=>reject(storageError())
   tx.oncomplete=()=>resolve()
  })
  try{localStorage.removeItem(key);localStorage.removeItem(guard)}catch{}
  if(committed===undefined){publish();invalidate(true)}
  return true
 }
 // Receive immutable books in one transaction. The existing catalog wins
 // collisions (including a local rename). A shared cloud backup must never
 // delete a device's own originals or change an existing search permission.
 async function appendOriginals(entries,restore){
  if(!entries.length)return
  const db=await connect()
  const known=restore&&await snapshot()
  const stale=()=>Object.assign(Error('本机书签库在同步时已变化，请重新同步。'),{code:'STALE'})
  const same=(map,ids,rows)=>ids.length===map.size&&
   rows.every((book,i)=>valid(book,ids[i])&&JSON.stringify(map.get(ids[i]))===JSON.stringify(book))
  let check
  const append=journal=>new Promise((resolve,reject)=>{
   const tx=db.transaction(['books','trees'],'readwrite')
   const meta=tx.objectStore('books'),tree=tx.objectStore('trees')
   const all=meta.getAll(),keys=meta.getAllKeys(),bodies=tree.getAllKeys(),fresh=[]
   let failed
   bodies.onsuccess=()=>{
    try{
     const catalog=new Map(keys.result.map((id,i)=>[id,all.result[i]]))
     const present=new Set(bodies.result),names=all.result.map(book=>book?.name)
     if(journal&&(!restore.current()||!known.current()||!same(known.byId,keys.result,all.result)))throw stale()
     for(const {info,nodes} of entries){
      const {id}=info,prev=catalog.get(id)
      if(!valid(info,id))throw damaged()
      // Recheck both stores in the same write transaction. A concurrent
      // import may already have fixed the tree or renamed the library.
      if(catalog.has(id)){
       if(!valid(prev,id)||!sameStats(prev,info))throw damaged()
       if(present.has(id))continue
      }else{
       if(present.has(id))throw damaged()
       const book={...info,name:Core.uniqueBookName(info.name,names)}
       meta.add(book,id)
       catalog.set(id,book);names.push(book.name)
      }
      tree.add(nodes,id)
      present.add(id)
      fresh.push({id,created:!prev,header:catalog.get(id)})
     }
     if(journal&&fresh.length)tree.add({...journal,added:fresh},0)
    }catch(e){failed=e;tx.abort()}
   }
   tx.onabort=()=>reject(failed||storageError())
   tx.oncomplete=()=>resolve(fresh)
  })
  async function joint(){
   const key=signal+'.append'
   if(await finishAppend(db))throw stale()
   const token=Core.uid()
   const added=await append({token})
   if(!added.length)return added
   const expected=new Map(known.byId)
   for(const {id,header} of added)expected.set(id,header)
   check=()=>new Promise((resolve,reject)=>{
    const tx=db.transaction(['books','trees']),meta=tx.objectStore('books')
    const keys=meta.getAllKeys(),rows=meta.getAll(),tree=tx.objectStore('trees')
    const bodies=added.map(({id})=>tree.getKey(id))
    tx.onabort=()=>reject(storageError())
    tx.oncomplete=()=>same(expected,keys.result,rows.result)&&bodies.every((q,i)=>q.result===added[i].id)?
     resolve():reject(stale())
   })
   try{
    await restore.desktop({check,
     track:(kind,id)=>localStorage.setItem(key+'.'+token+'.'+kind+'.'+id,'1'),
     arm(hash,commit){
      const marker=token+'.'+hash
      localStorage.setItem(key,marker+'.preparing')
      issuing=(next,previous)=>{
       const stamp=headStamp(next,token)
       if(!stamp)throw storageError()
       localStorage.setItem(key+'.'+token+'.pending',headStamp(previous,token)===stamp?'current':'1')
       localStorage.setItem(key,marker+'.'+stamp)
      }
      try{return commit()}finally{issuing=null}
     },
     published:()=>localStorage.setItem(key,token)})
    await check()
   }finally{
    const committed=restore.written()
    if(committed===false)try{localStorage.removeItem(key)}catch{}
    await finishAppend(db,committed)
   }
   return added
  }
  if(restore&&!navigator.locks?.request)throw storageError()
  let added
  try{
   added=restore?await navigator.locks.request(signal+'.append',joint):await append()
  }catch(error){
   if(restore)invalidate(true)
   throw error
  }
  if(!added.length)return
  for(const {id} of added)cache.delete(id)
  publish()
  const marker=localStorage.getItem(signal)
  invalidate()
  const changed=()=>Error('书签库已有变更，已保留原件。')
  const verify=check&&async function(){
   await check()
   if(!marker||localStorage.getItem(signal)!==marker)throw changed()
  }
  return {check:verify,async undo(){
   if(!marker||localStorage.getItem(signal)!==marker)throw changed()
   await new Promise((resolve,reject)=>{
    const tx=db.transaction(['books','trees'],'readwrite')
    const meta=tx.objectStore('books'),tree=tx.objectStore('trees')
    // A notification can fail after another tab has committed its edit.
    // Verify every affected header inside the write transaction before
    // deleting anything. The immutable trees need not be read back.
    const checks=added.map(({id})=>meta.get(id))
    let stale=false
    checks.at(-1).onsuccess=()=>{
     stale=localStorage.getItem(signal)!==marker||checks.some(({result},i)=>{
      const {id,header}=added[i]
      return !valid(result,id)||!sameStats(result,header)||result.time!==header.time||
       result.name!==header.name||result.globalSearch!==header.globalSearch||
       result.skipped!==header.skipped||JSON.stringify(result.layouts)!==JSON.stringify(header.layouts)
     })
     if(stale)return tx.abort()
     for(const {id,created} of added){
      if(created)meta.delete(id)
      tree.delete(id)
     }
    }
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(stale?changed():storageError())
   })
   publish();invalidate(true)
  }}
 }
 return {list,open,searchable,ingest,maxFileMB,exceedsImportLimit,update,remove,
  listen:fn=>listeners.add(fn),signal,originals,appendOriginals,beforePublish}
})()
