// Explicit opt-in. Fetch individual immutable files, without running upstream setup scripts.
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {dirname,join} from 'node:path'
import {cache,lock,verify} from './inputs.mjs'

const files=Object.entries(lock.files)
const root='https://raw.githubusercontent.com/oneincase/webwallgl/'+lock.commit+'/'
let next=0
async function worker(){
 while(next<files.length){
  const [name,digest]=files[next++]
  const to=join(cache,name)
  try{
   verify(name,await readFile(to),digest)
   continue
  }catch(error){
   if(error.code!=='ENOENT')throw error
  }
  const response=await fetch(root+name,{redirect:'error',signal:AbortSignal.timeout(30000)})
  if(!response.ok)throw Error(name+' HTTP '+response.status)
  const data=verify(name,Buffer.from(await response.arrayBuffer()),digest)
  await mkdir(dirname(to),{recursive:true})
  await writeFile(to,data,{flag:'wx'})
 }
}
await Promise.all(Array.from({length:6},worker))
console.log('WebWallGL',lock.commit,files.length,'verified source files')
