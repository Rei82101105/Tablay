// @ts-check
// The hot path stays synchronous so closing the tab right after a drop is
// safe. Both editions retain the v1 JSON keys, including downgrade recovery.
// The provider is lazy: private frames must never even open the public store.
/** @param {()=>Pick<Storage,'getItem'|'setItem'|'removeItem'>} open
 * @param {(record:string)=>void} [onRetire] Called after a recovery record leaves the store.
 * @param {(expected:string|null,next:string,previous:string|null)=>void} [beforePublish]
 * Optional synchronous preparation, before either generation is replaced. */
function createConfigStore(open,onRetire,beforePublish){
 const key='tablay.config.v1',backup=key+'.previous'
 const read=()=>open().getItem(key)
 const previous=()=>open().getItem(backup)
 /** @param {string|null} record */
 function retired(record){
  if(record!==null)try{onRetire?.(record)}catch{} // The edit has already committed.
 }
 function forgetPrevious(){
  const prior=onRetire?previous():null
  open().removeItem(backup)
  retired(prior)
 }
 /**
  * A stale editor must reload. localStorage has no atomic compare/exchange,
  * so also recheck after preparing recovery and before publishing the head.
  * @param {string|null} expected
  * @param {string} next
  */
 function publish(expected,next){
  const disk=open()
  if(disk.getItem(key)!==expected)return false
  if(next===expected)return true
  const prior=expected===null?null:disk.getItem(backup)
  beforePublish?.(expected,next,prior)
  if(expected!==null&&prior!==expected){
   disk.setItem(backup,expected)
   if(disk.getItem(key)!==expected)return false
  }
  try{
   disk.setItem(key,next)
  }catch(error){
   // A quota failure used to silently consume a working recovery point.
   // Restore it only while both values are still ours.
   try{
    if(expected!==null&&prior!==expected&&disk.getItem(key)===expected&&disk.getItem(backup)===expected){
     if(prior===null)disk.removeItem(backup)
     else disk.setItem(backup,prior)
    }
   }catch{} // Keep the original failure. The primary was never replaced.
   throw error
  }
  if(prior!==expected)retired(prior)
  return true
 }
 /** Replace only the encoding of a revision that was verified in durable
  * storage. Preserve any existing recovery point. If none exists, keep
  * the original bytes too when there is room. Never use this for edits.
  * @param {string} expected @param {string} next */
 function migrate(expected,next){
  const disk=open()
  if(disk.getItem(backup)===null){
   try{return publish(expected,next)}
   catch(error){
    if(!(error instanceof Error&&error.name==='QuotaExceededError'))throw error
   }
  }
  if(disk.getItem(key)!==expected)return false
  disk.setItem(key,next)
  return true
 }
 /** @param {string|null} failed @param {string} validated */
 function recover(failed,validated){
  const disk=open()
  if(!validated||disk.getItem(backup)!==validated||disk.getItem(key)!==failed)return false
  disk.setItem(key,validated)
  return true
 }
 /** Reserve room for the next two complete generations, without touching either.
  * @param {number} units @param {string} nonce */
 function probe(units,nonce){
  const current=read()?.length||0,retained=previous()?.length||0
  const extra=2*Math.max(units,current)-current-retained
  if(extra<=0)return
  const disk=open(),temp=key+'.size-'+nonce
  if(disk.getItem(temp)!==null)throw Error('Storage probe already in use')
  try{disk.setItem(temp,' '.repeat(extra))}
  finally{disk.removeItem(temp)}
 }
 return Object.freeze({key,read,previous,forgetPrevious,publish,migrate,recover,probe})
}
if(typeof module!=='undefined')module.exports={createConfigStore}
