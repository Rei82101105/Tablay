// Dev-only reconstruction of scripts/build-lib.mjs (UMD player) and
// scripts/assemble-lib.mjs at sources.json's exact WebWallGL revision.
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {basename,dirname,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {build} from 'vite'
import {transform} from 'esbuild'
import ts from 'typescript'
import {cache,dir,hash,lock,verify} from './inputs.mjs'
import {adapt} from './patch.mjs'

const stage=process.argv[2]==='--stage'
if(process.argv.length!==(stage?3:2))throw Error('Usage: node build.mjs [--stage]')

function typecheck(root){
 const config=JSON.parse(readFileSync(join(root,'tsconfig.json'),'utf8'))
 const files=['renderer/src/api/index.ts','tablay.d.ts']
 const options=ts.parseJsonConfigFileContent({...config,files,include:[]},ts.sys,root)
 const program=ts.createProgram(options.fileNames,options.options)
 const errors=[...options.errors,...ts.getPreEmitDiagnostics(program)]
 if(errors.length)throw Error(ts.formatDiagnostics(errors,ts.createCompilerHost(options.options)))
}

async function compile(root){
 const helper=name=>import(pathToFileURL(join(root,'scripts/lib',name)).href)
 const {glslPlugin,embeddedGlslPlugin}=await helper('glsl-plugin.mjs')
 const {minRawJsPlugin}=await helper('min-raw-plugin.mjs')
 const result=await build({
  root,configFile:false,publicDir:false,envFile:false,logLevel:'error',
  plugins:[glslPlugin(),embeddedGlslPlugin(),minRawJsPlugin()],
  build:{
   target:'es2022',write:false,minify:false,sourcemap:false,
   rollupOptions:{external:[],output:{inlineDynamicImports:true}},
   lib:{entry:join(root,'renderer/src/api/index.ts'),name:'WebWallGL',formats:['umd'],fileName:()=> 'webwallgl.global.js'}
  }
 })
 const output=(Array.isArray(result)?result[0]:result).output
 if(output.length!==1||output[0].type!=='chunk'||output[0].imports.length||output[0].dynamicImports.length)
  throw Error('Expected one self-contained WebWallGL player')
 const {code}=await transform(output[0].code,{
  minify:true,sourcefile:'webwallgl.global.js',loader:'js',legalComments:'inline',charset:'utf8'
 })
 return code
}

function notices(files){
 const read=name=>files.get(name).toString('utf8').trimEnd()
 const bunny=JSON.parse(readFileSync(join(dir,'node_modules/mediabunny/package.json'),'utf8'))
 const license=readFileSync(join(dir,'node_modules/mediabunny/LICENSE'),'utf8').trimEnd()
 return [
  'WebWallGL '+lock.version+' (Tablay adaptation)\nhttps://github.com/oneincase/webwallgl/tree/'+lock.commit,
  read('LICENSE'),read('renderer/vendor/we-scene/LICENSE'),read('renderer/vendor/we-scene/render/FSR31-NOTICE.txt'),
  'Mediabunny '+bunny.version+'\nCopyright (c) 2026-present, Vanilagy and contributors\n'+
  'Unmodified source in the src/ directory of https://registry.npmjs.org/mediabunny/-/mediabunny-'+bunny.version+'.tgz',
  license
 ].join('\n\n')+'\n'
}

// Copy only hashed inputs into a fresh workspace. No cached extra file can
// take precedence during module resolution or run as a build plugin.
const files=new Map()
for(const [name,digest] of Object.entries(lock.files))
 files.set(name,verify(name,readFileSync(join(cache,name)),digest))
const root=mkdtempSync(join(dir,'.build-'))
try{
 for(const [name,data] of files){
  const file=join(root,name)
  mkdirSync(dirname(file),{recursive:true})
  writeFileSync(file,data)
 }
 verify('original npm player',await compile(root),lock.npmBundle)
 console.log('Reproduced webwallgl@'+lock.version,lock.npmBundle)

 const patch=readFileSync(join(dir,'tablay.patch'),'utf8')
 for(const [name,data] of adapt(files,patch))writeFileSync(join(root,name),data)
 writeFileSync(join(root,'tablay.d.ts'),readFileSync(join(dir,'tablay.d.ts')))
 typecheck(root)
 const outputs={'webwallgl.global.min.js':await compile(root),'webwallgl-license.txt':notices(files)}
 const folder=join(dir,stage?'candidate':'../../plugins/wallengine/runtime')
 if(stage)mkdirSync(folder,{recursive:true})
 for(const [name,data] of Object.entries(outputs)){
  if(stage)writeFileSync(join(folder,name),data)
  else verify(name,readFileSync(join(folder,name)),hash(data))
  console.log(stage?'Staged':'Verified',name,Buffer.byteLength(data),hash(data))
 }
}finally{
 if(dirname(root)===dir&&basename(root).startsWith('.build-'))rmSync(root,{recursive:true,force:true})
}
