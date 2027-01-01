'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {mkdtempSync,readFileSync,rmSync,unlinkSync,writeFileSync}=require('node:fs')
const {tmpdir}=require('node:os')
const {join}=require('node:path')
const {runInNewContext}=require('node:vm')
const {sceneAssets}=require('../tools/scene-adapter.cjs')
const {npmBundle,files}=require('../tools/webwallgl/sources.json')
const js='webwallgl.global.min.js',notice='webwallgl-license.txt'
const upstream=name=>readFileSync(join(__dirname,'../plugins/wallengine/vendor',name))
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')

test('the original npm distribution is a reference, the kit reads only prebuilt outputs',()=>{
 assert.equal(hash(upstream(js)),npmBundle)
 assert.equal(hash(upstream(notice)),files.LICENSE)
 const renderer=sceneAssets()
 assert.deepEqual(Object.keys(renderer).sort(),[js,notice].sort())
 assert.equal(hash(renderer[js]),'1ee10d815c6047fe3dd6bddeaddac0f5561c9db0a9cbff90e6ebe834dadfb9ef')
 assert.ok(renderer[js].length<=upstream(js).length)
 const notices=renderer[notice].toString()
 for(const text of [upstream(notice).toString().trimEnd(),'aurora-wallpaper','AMD FidelityFX SDK',
  'Mediabunny 1.56.0','Mozilla Public License Version 2.0','mediabunny-1.56.0.tgz'])
  assert.ok(notices.includes(text),'missing '+text.slice(0,36))
 const kit=readFileSync(join(__dirname,'../tools/kit-inputs.txt'),'utf8')
 assert.match(kit,/^plugins\/wallengine\/runtime webwallgl\.global\.min\.js webwallgl-license\.txt$/m)
 assert.doesNotMatch(kit,/^plugins\/wallengine\/vendor|^tools\/webwallgl/m)
})

test('missing, truncated, substituted and appended bytes prevent either asset from shipping',t=>{
 const folder=mkdtempSync(join(tmpdir(),'tablay-scene-'))
 t.after(()=>rmSync(folder,{recursive:true,force:true}))
 const assets=sceneAssets()
 for(const [name,good] of Object.entries(assets))writeFileSync(join(folder,name),good)
 for(const [name,good] of Object.entries(assets)){
  unlinkSync(join(folder,name))
  assert.throws(()=>sceneAssets(folder),error=>error.message.includes('could not read '+name))
  for(const bad of [good.subarray(0,-1),upstream(name),Buffer.concat([good,Buffer.of(255)])]){
   writeFileSync(join(folder,name),bad)
   assert.throws(()=>sceneAssets(folder),/WebWallGL.*SHA-256 mismatch.*scene-adapter\.md/)
  }
  writeFileSync(join(folder,name),good)
 }
 assert.deepEqual(sceneAssets(folder),assets)
})

test('the isolated bundle loads local files and exposes the texture codec used by SceneBank',async()=>{
 const context={window:{addEventListener(){}},document:{addEventListener(){}},TextDecoder,TextEncoder}
 const renderer=sceneAssets()[js].toString('utf8')
 runInNewContext(renderer,context,{contextCodeGeneration:{strings:false,wasm:false},timeout:2000})
 const {mount,fileSource,textureCodec}=context.WebWallGL
 assert.equal(typeof mount,'function')
 const meta={file:'scene.pkg',type:'scene'}
 const local=fileSource(new File(['local'],meta.file),meta)
 assert.deepEqual(await local.project(),meta)
 assert.equal(Buffer.from(await local.scenePkg()).toString(),'local')
 assert.equal(typeof textureCodec.parseTex,'function')
 // One literal-only LZ4 block containing one RGBA pixel.
 const bytes=textureCodec.lz4Decompress(Uint8Array.of(0x40,16,57,80,255),4)
 assert.deepEqual([...textureCodec.decodePixels(0,bytes,1,1)],[16,57,80,255])
 for(const hook of ['SceneClock.attach','SceneClock.particles','SceneMotion.attach','SceneMotion.frame',
  'SceneImages.get','SceneImages.slots','SceneImages.apply'])
  assert.equal(renderer.split(hook+'(').length-1,1,hook)
 assert.ok(!renderer.includes('.simAudio.update('))
})
