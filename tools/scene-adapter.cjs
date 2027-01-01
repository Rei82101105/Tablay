'use strict'
// The maintainer-only TypeScript build lives under tools/webwallgl.
// Ordinary profiles and the local kit only read the two reviewed outputs.
const {createHash}=require('node:crypto')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')

const expected={
 'webwallgl.global.min.js':'1ee10d815c6047fe3dd6bddeaddac0f5561c9db0a9cbff90e6ebe834dadfb9ef',
 'webwallgl-license.txt':'69fe465d24f00f32757595b64d64292868daeee2768ceb7229ecf5aa0718a7a2'
}

function sceneAssets(folder=join(__dirname,'../plugins/wallengine/runtime')){
 const files={}
 for(const [name,digest] of Object.entries(expected)){
  const file=join(folder,name)
  let bytes
  try{bytes=readFileSync(file)}catch(cause){
   throw Error('WebWallGL 3.5.1 could not read '+name+'. See docs/scene-adapter.md',{cause})
  }
  const actual=createHash('sha256').update(bytes).digest('hex')
  if(actual!==digest)throw Error(`WebWallGL 3.5.1 ${name} SHA-256 mismatch, expected ${digest}, got ${actual}. See docs/scene-adapter.md`)
  files[name]=bytes
 }
 return files
}
module.exports={sceneAssets}
