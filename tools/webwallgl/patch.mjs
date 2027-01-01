import {applyPatch,parsePatch} from 'diff'
import {lock,verify} from './inputs.mjs'

// Exact source and result digests forbid a fuzzy match, an extra modification
// or a silent drift in the code surrounding one of the integration points.
export function adapt(files,patch){
 const remaining=new Set(Object.keys(lock.patched))
 const changed=new Map()
 for(const edit of parsePatch(patch)){
  const name=edit.oldFileName?.slice(2)
  if(!remaining.delete(name)||edit.oldFileName!=='a/'+name||edit.newFileName!=='b/'+name)
   throw Error('Unexpected or duplicate WebWallGL patch target '+name)
  const source=verify(name,files.get(name),lock.files[name]).toString('utf8')
  const result=applyPatch(source,edit,{fuzzFactor:0,autoConvertLineEndings:false})
  if(!result||result===source)throw Error('WebWallGL patch did not apply to '+name)
  changed.set(name,verify('patched '+name,result,lock.patched[name]))
 }
 if(remaining.size)throw Error('Missing WebWallGL patches for '+[...remaining].join(', '))
 return changed
}
