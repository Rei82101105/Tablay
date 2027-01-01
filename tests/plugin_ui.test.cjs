'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const {spawnSync} = require('node:child_process')
const {createSession} = require('../tools/plugin-ui.cjs')
const {createManager,publishDistribution} = require('../tools/plugin-manager.cjs')
const builder = require('../build.cjs')

function fixture(t) {
  const temp = fs.realpathSync(os.tmpdir())
  const root = fs.mkdtempSync(path.join(temp,'tablay-ui-'))
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync(root)), temp)
    assert.match(path.basename(root), /^tablay-ui-[A-Za-z0-9]{6}$/)
    fs.rmSync(root,{recursive:true,force:true})
  })
  fs.writeFileSync(path.join(root,'.ui-test'),'fixture')
  return root
}

test('a UI confirmation applies exactly one checked plan and rejects stale or invalid input', t => {
  const root = fixture(t)
  const options = {root,...builder}
  const session = createSession(options)
  const manager = createManager(options)
  const target = {browser:'edge',inPlace:false}
  const preview = plugins => session({...target,action:'preview',plugins})
  assert.equal(session({action:'catalog'}).catalog.length,builder.listPlugins().length)
  assert.equal(session({...target,action:'status'}).installed,false)
  const first = preview(['clock'])
  assert.deepEqual(first.added,['clock'])
  assert.ok(!fs.existsSync(path.join(root,'dist')))
  const malformed = session({...target,action:'preview',plugins:['clock'],file:'folder.json'})
  assert.equal(malformed.ok,false)
  assert.equal(session({action:'commit',revision:first.revision}).ok,false)
  assert.equal(session({...target,action:'preview',file:'https://example.invalid/choice.json'}).ok,false)
  assert.equal(session({...target,browser:'../edge',action:'status'}).ok,false)
  assert.equal(session({...target,action:'recover'}).ok,false)
  assert.equal(preview(['../bad']).ok,false)
  const old = preview(['clock'])
  preview(['bookmarks'])
  assert.equal(session({action:'commit',revision:old.revision}).ok,false)
  const next = preview(['clock'])
  assert.deepEqual(session({action:'commit',revision:next.revision}).current,['clock'])
  assert.equal(session({action:'commit',revision:next.revision}).ok,false)
  const stale = preview([])
  manager.run({command:'install',args:['bookmarks']})
  assert.equal(session({action:'commit',revision:stale.revision}).ok,false)
  assert.deepEqual(manager.run({command:'list'}).plugins,['bookmarks','clock'])
})

test('the local UI uses manager validation and includes all dependencies in its confirmation', t => {
  const root = fixture(t)
  const session = createSession({
    root, listPlugins:()=>[{id:'base',name:'Base'},{id:'child',name:'Child',requires:['base']}],
    buildProfile(){throw Error('A preview must never call the builder')}
  })
  const plan = session({action:'preview',browser:'chrome',inPlace:false,plugins:['child']})
  assert.deepEqual(plan.plugins,['base','child'])
  assert.deepEqual(plan.dependencies,['base'])
  assert.ok(!fs.existsSync(path.join(root,'dist')))
})

test('the Windows launcher honors execution policy and falls back to the original console', () => {
  const cmd = fs.readFileSync(path.resolve(__dirname,'../Tablay-Manager.cmd'),'utf8')
  assert.doesNotMatch(cmd, /executionpolicy|encodedcommand|bypass|invoke-expression/i)
  assert.match(cmd,/Tablay-Plugins\.cmd/)
  for (const file of ['../tools/plugin-ui.ps1','plugin_ui_wpf.ps1']) {
    const script = fs.readFileSync(path.join(__dirname,file))
    assert.equal(script.subarray(0,3).toString('hex'),'efbbbf')
    assert.doesNotMatch(script.toString(), /executionpolicy|encodedcommand|bypass|invoke-expression/i)
  }
})

test('Windows PowerShell renders and operates an invisible WPF window in a temporary project',
  {skip:process.platform!=='win32'}, t => {
    const root=fixture(t)
    const project=path.resolve(__dirname,'..')
    fs.mkdirSync(path.join(root,'tools'))
    fs.mkdirSync(path.join(root,'kernel'))
    fs.copyFileSync(require.resolve('../kernel/output.cjs'),path.join(root,'kernel/output.cjs'))
    fs.mkdirSync(path.join(root,'assets'))
    for (const file of ['tools/plugin-manager.cjs','tools/plugin-ui.cjs','tools/plugin-ui.ps1','tools/plugin-ui.xaml','assets/128.png'])
      fs.copyFileSync(path.join(project,file),path.join(root,file))
    fs.writeFileSync(path.join(root,'build.cjs'),'module.exports = require('+JSON.stringify(require.resolve('../build.cjs'))+')')
    const manager = createManager({root,...builder})
    publishDistribution({root,browser:'edge',...builder})
    publishDistribution({root,browser:'chrome',...builder})
    const recipe = path.join(root,'我的安装清单 & 选择.json')
    fs.writeFileSync(recipe,JSON.stringify({format:'tablay-plugin-selection',version:1,plugins:['omni','full','bookmarks','wallpaper']}))
    const result = spawnSync('powershell.exe',[
      '-NoLogo','-NoProfile','-NonInteractive','-STA','-File',path.join(__dirname,'plugin_ui_wpf.ps1'),'-Project',root
    ],{cwd:root,windowsHide:true,env:{...process.env,TABLAY_JSON:recipe},encoding:'utf8',timeout:60000})
    assert.equal(result.status,0,result.stderr+result.stdout)
    assert.deepEqual(manager.run({command:'list'}).plugins,[])
    assert.deepEqual(manager.run({command:'list',browser:'chrome',inPlace:true}).plugins,['omni','full','bookmarks','wallpaper'])
    assert.deepEqual(manager.run({command:'list',browser:'firefox'}).plugins,['clock'])
    const save = process.env.TABLAY_UI_PREVIEW === '1' ? fs.mkdtempSync(path.join(os.tmpdir(),'tablay-ui-preview-')) : null
    for (const name of ['selection.png','compact.png','standard.png','edge.png']) {
      const file = path.join(root,name)
      assert.ok(fs.statSync(file).size>12500,'Expected a rendered '+name)
      if (save) fs.copyFileSync(file,path.join(save,name))
    }
    if (save) console.log('WPF previews',save)
  })

test('a failed GUI startup hands a dropped recipe to the actual text menu without running the filename',
  {skip:process.platform!=='win32'}, t => {
    const root=fixture(t)
    fs.mkdirSync(path.join(root,'tools'))
    fs.mkdirSync(path.join(root,'kernel'))
    fs.copyFileSync(require.resolve('../kernel/output.cjs'),path.join(root,'kernel/output.cjs'))
    for (const file of ['Tablay-Manager.cmd','Tablay-Plugins.cmd','tools/plugin-manager.cjs'])
      fs.copyFileSync(path.resolve(__dirname,'..',file),path.join(root,file))
    fs.writeFileSync(path.join(root,'build.cjs'),'module.exports = require('+JSON.stringify(require.resolve('../build.cjs'))+')')
    // Force a clean startup failure before any GUI can be shown.
    fs.writeFileSync(path.join(root,'tools/plugin-ui.ps1'),'exit 1\r\n')
    const recipe = '我的配方 & (测试)!.json'
    fs.writeFileSync(path.join(root,recipe),JSON.stringify({format:'tablay-plugin-selection',version:1,plugins:['clock']}))
    const result = spawnSync('cmd.exe',['/d','/v:off','/c','Tablay-Manager.cmd',recipe],{
      cwd:root,windowsHide:true,encoding:'utf8',input:'1\r\nn\r\n\r\n',timeout:18000
    })
    assert.equal(result.status,0,result.stderr+result.stdout)
    assert.match(result.stdout,/文字菜单/)
    assert.match(result.stdout,/clock/)
    assert.match(result.stdout,/已取消/)
    assert.ok(!fs.existsSync(path.join(root,'dist')))
  })
