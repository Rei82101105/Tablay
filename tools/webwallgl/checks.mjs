// Run after fetching the exact sources. No browser, network or production writes.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {test} from 'node:test'
import {cache,dir,lock,verify} from './inputs.mjs'
import {adapt} from './patch.mjs'

const patch=readFileSync(join(dir,'tablay.patch'),'utf8')
const sources=new Map(Object.keys(lock.patched).map(key=>[key,readFileSync(join(cache,key))]))

test('all five exact TypeScript results retain the scene integration contract',()=>{
 const changed=adapt(sources,patch)
 const get=name=>changed.get('renderer/src/'+name+'.ts')
 assert.equal(changed.size,5)
 assert.match(get('api/index'),/export \{ tex as textureCodec \} from "\.\.\/vendor"/)
 assert.match(get('scene/assets'),/SceneClock.attach\(scene.layers, recomputeVisibility\);\s*SceneMotion.attach\(scene.layers, scene.general\)/)
 assert.doesNotMatch(get('scene/loop'),/probeHostCaps/)
 const scripts=get('scene/scripts')
 assert.match(scripts,/SceneMotion.frame\(\s*particleSystemsByLayer, animDt, audioSim.enabled \? activeAudioSnapshot\(\) : null, scriptedTransformDirty,/)
 assert.match(scripts,/SceneClock.particles\(particleSystemsByLayer\)/)
 assert.match(scripts,/audioDriverRef.current\?\.pump\(\)/)
 assert.doesNotMatch(scripts,/simAudio.update/)
 const textures=get('scene/textures')
 const image=textures.slice(textures.indexOf('const loadWallpaperFile'),textures.indexOf('const loadTexInner'))
 assert.match(image,/SceneImages.get\(rel\)/)
 assert.doesNotMatch(image,/fetch\(|new Image|\.src\s*=/)
 assert.match(textures,/SceneImages.slots\(\s*layer,/)
 assert.match(textures,/await Promise.all\(texJobsSettled\);\s*SceneImages.apply\(textures, propTexSlots\)/)
})

test('incomplete, repeated, renamed and redirected files are rejected',()=>{
 for(const key of sources.keys()){
  const start=patch.indexOf('--- a/'+key+'\n')
  const end=patch.indexOf('--- a/',start+1)
  const part=patch.slice(start,end<0?undefined:end)
  assert.ok(start>=0&&part.length)
  assert.throws(()=>adapt(sources,patch.replace(part,'')),/Missing WebWallGL patches/)
  assert.throws(()=>adapt(sources,patch+part),/duplicate WebWallGL patch target/)
  assert.throws(()=>adapt(sources,patch.replace('+++ b/'+key,'+++ b/../other.ts')),/Unexpected/)
  const changed=new Map(sources)
  changed.set(key,sources.get(key)+'\n')
  assert.throws(()=>adapt(changed,patch),/SHA-256 mismatch/)
 }
})

test('missing hunks, malformed replacements and altered source context fail closed',()=>{
 const altered=patch.replace('SceneImages.get(rel)','fetch(rel)')
 assert.throws(()=>adapt(sources,altered),/patched .*SHA-256 mismatch/)
 const hunks=[...patch.matchAll(/^@@ [\s\S]*?(?=^@@ |^--- a\/|(?![\s\S]))/gm)]
 assert.equal(hunks.length,10)
 for(const [hunk] of hunks)
  assert.throws(()=>adapt(sources,patch.replace(hunk,'')),/did not apply|patched .*SHA-256 mismatch/)
 assert.throws(()=>adapt(sources,patch.replace('const recomputeVisibility =','const unknown =')),/did not apply/)
 assert.throws(()=>verify('original npm player',Buffer.from('invalid'),lock.npmBundle),/SHA-256 mismatch/)
})
