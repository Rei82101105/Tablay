// Developer inputs only. The extension builder never imports this module.
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'

export const lock=JSON.parse(readFileSync(new URL('./sources.json',import.meta.url),'utf8'))
export const dir=import.meta.dirname
export const cache=join(dir,'upstream',lock.commit)
export const hash=bytes=>createHash('sha256').update(bytes).digest('hex')

export function verify(name,bytes,expected){
 const actual=hash(bytes)
 if(actual!==expected)throw Error(`WebWallGL ${name} SHA-256 mismatch, expected ${expected}, got ${actual}`)
 return bytes
}

if(!/^[0-9a-f]{40}$/.test(lock.commit))throw Error('Expected a full WebWallGL commit')
for(const name of Object.keys(lock.files)){
 if(!name.split('/').every(part=>/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(part)))throw Error('Invalid source path '+name)
}
