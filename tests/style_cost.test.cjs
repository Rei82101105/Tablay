const test=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')

test('hot lists never trigger document-wide button or wildcard invalidation',()=>{
 // A :has() rule can be registered on a distant ancestor. A generic
 // descendant key invalidates every button when a virtualized row moves,
 // even for a currently hidden modal. Keep targets component-specific.
 for(const file of ['plugins/community/tiles/desktop.css','plugins/omni/desktop-search.css','kernel/studio.css']){
  const css=readFileSync(require.resolve('../'+file),'utf8')
  const unsafe=css.split('\n').filter(line=>/:has\([^\n{]+\)\s*(?:>\s*)?:not\(#|:has\([^\n{]+\)[^{]*\sbutton(?:[:\s{])/.test(line))
  assert.deepEqual(unsafe,[],file)
 }
})
