'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {resolve}=require('node:path')
const ts=require('typescript')

test('settings supports old mounts, optional navigation and awaited mounts without loosening argument types',()=>{
 const file=require.resolve('../src/plugin-runtime.js')
 const {options}=ts.convertCompilerOptionsFromJson(require('../tsconfig.json').compilerOptions,resolve(__dirname,'..'))
 const host=ts.createCompilerHost(options),read=host.readFile
 const valid=[
  "const {register,handlers}=createPluginRuntime(()=>true,[])",
  "register('legacy',{settings(host){host.hidden=false}})",
  "register('clock',{settings(host,target){host.textContent=target??''}})",
  "register('omni',{async settings(host,target,keyword){await Promise.resolve();host.textContent=(target??'')+(keyword??'')}})",
  "const {settings}=handlers.omni",
  "settings(document.body)",
  "settings(document.body,'preferences')",
  "settings(document.body,'preferences','word')",
  "settings(document.body,undefined,'word')",
  "const mounted=settings(document.body)",
  "if(mounted)mounted.then(()=>{})"
 ]
 const invalid=[
  ['settings()',2554],
  ['settings(document)',2345],
  ['settings(document.body,42)',2345],
  ["settings(document.body,'preferences',false)",2345],
  ["settings(document.body,'preferences','word','extra')",2554],
  ["register('bad',{settings:async()=>42})",2322]
 ]
 // Compile the actual JSDoc and both sets of callers in a single in-memory file.
 const prefix=read(file)+'\n'+valid.join('\n')+'\n'
 host.readFile=path=>resolve(path)===file?prefix+invalid.map(([call])=>call).join('\n'):read(path)
 const errors=ts.getPreEmitDiagnostics(ts.createProgram([file],options,host))
 const start=prefix.split('\n').length-1
 assert.deepEqual(errors.map(d=>[d.file?.getLineAndCharacterOfPosition(d.start).line-start,d.code]),
  invalid.map(([,code],i)=>[i,code]))
})
