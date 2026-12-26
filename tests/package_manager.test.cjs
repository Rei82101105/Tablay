const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawnSync } = require('node:child_process')
const { createManager } = require('../tools/plugin-manager.cjs')

function listPlugins() {
  return [
    { id: 'full', name: '手机桌面' },
    { id: 'tiles', name: '磁贴桌面', requires: ['full'] },
    { id: 'cards', name: '卡片', requires: ['tiles'] },
    { id: 'music', name: '音乐' }
  ]
}
function buildProfile({ dir, browser, plugins }) {
  const fs = require('node:fs'), path = require('node:path')
  if (!path.isAbsolute(dir) || fs.readdirSync(dir).length) throw Error('expected an empty output folder')
  const put = (name, data) => fs.writeFileSync(path.join(dir, name), data)
  put('manifest.json', JSON.stringify({
    name: 'Tablay', version: '1.0.0', manifest_version: 3,
    chrome_url_overrides: { newtab: 'index.html' },
    permissions: plugins.includes('music') ? ['storage'] : []
  }))
  put('index.html', browser + plugins.map(id => '<script src="' + id + '/main.js"></script>').join(''))
  for (const id of plugins) {
    fs.mkdirSync(path.join(dir, id))
    for (const file of ['main.js', 'style.css', 'asset.png']) put(id + '/' + file, id)
  }
}
function setup(t, build = buildProfile) {
  const temp = fs.realpathSync(os.tmpdir())
  const root = fs.mkdtempSync(path.join(temp, 'tablay-manager-'))
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync(root)), temp)
    assert.match(path.basename(root), /^tablay-manager-[A-Za-z0-9]{6}$/)
    fs.rmSync(root, {recursive: true, force: true})
  })
  const base = path.join(root, 'dist', 'installed'), target = path.join(base, 'edge')
  const manager = createManager({ root, buildProfile: build, listPlugins })
  const run = (command, args = [], options = {}) => manager.run({ browser: 'edge', command, args, ...options })
  const file = name => path.join(target, name)
  return { root, base, target, run, file, manager, meta: path.join(base, '.edge.tablay.json') }
}
const read = file => fs.readFileSync(file, 'utf8')
const selection = plugins => ({format: 'tablay-plugin-selection', version: 1, plugins})

test('rebuild at one fixed path removes plugin code, CSS, assets and permissions, and supports reinstall', t => {
  const { run, base, target, file } = setup(t)
  assert.deepEqual(run('list').plugins, [])
  assert.ok(!fs.existsSync(base))
  assert.equal(run('install', ['music']).dir, target)
  assert.ok(fs.existsSync(file('music/asset.png')))
  assert.deepEqual(JSON.parse(read(file('manifest.json'))).permissions, ['storage'])
  assert.equal(run('uninstall', ['music']).dir, target)
  assert.deepEqual(fs.readdirSync(target).sort(), ['index.html', 'manifest.json'])
  assert.deepEqual(JSON.parse(read(file('manifest.json'))).permissions, [])
  assert.deepEqual(fs.readdirSync(base).sort(), ['.edge.tablay.json', 'edge'])
  assert.deepEqual(run('install', ['music']).plugins, ['music'])
  assert.equal(read(file('music/style.css')), 'music')
  assert.deepEqual(run('update').plugins, ['music'])
  assert.deepEqual(run('core').plugins, [])
  assert.deepEqual(run('all').plugins, ['full','tiles','cards','music'])
  assert.deepEqual(run('set', ['tiles']).plugins, ['full','tiles'])
})

test('dependency closure, explicit cascade, and browser isolation', t => {
  const { run, base, root } = setup(t)
  fs.mkdirSync(path.join(root, 'dist', 'edge'), {recursive: true})
  const original = path.join(root, 'dist', 'edge', 'existing.txt')
  fs.writeFileSync(original, 'leave alone')
  const installed = run('install', ['cards','music'])
  assert.deepEqual(installed.plugins, ['full','tiles','cards','music'])
  assert.throws(() => run('uninstall', ['full']), /tiles.*cards.*--cascade/)
  assert.deepEqual(run('list').plugins, installed.plugins)
  assert.deepEqual(run('uninstall', ['full'], {cascade: true}).plugins, ['music'])
  for (const browser of ['chrome','firefox']) {
    run('set', ['tiles'], {browser})
    assert.ok(read(path.join(base,browser,'index.html')).startsWith(browser))
  }
  assert.deepEqual(run('list').plugins, ['music'])
  assert.equal(read(original), 'leave alone')
})

test('only a versioned JSON selection of known plugin IDs can control the build', t => {
  const { root, run } = setup(t)
  const json = path.join(root, '导出 清单.json')
  const apply = value => {
    fs.writeFileSync(json, '\uFEFF' + JSON.stringify(value))
    return run('apply', [json])
  }
  assert.deepEqual(apply(selection(['tiles'])).plugins, ['full','tiles'])
  for (const bad of [null, {}, {plugins: []}, {...selection([]), version: 2}, selection('music'),
    selection([{}]), selection(['../../elsewhere']), selection(['full; echo nope']), selection(['unknown'])]) {
    assert.throws(() => apply(bad))
    assert.deepEqual(run('list').plugins, ['full','tiles'])
  }
  assert.deepEqual(apply(selection([])).plugins, [])
  for (const browser of ['../edge', 'C:\\temp', '__proto__', 'edge/../edge']) {
    assert.throws(() => run('core', [], {browser}))
  }
  for (const [command, args] of [['set',[]],['core',['music']],['install',['not-found']],['install',[]],['unknown',[]]]) {
    assert.throws(() => run(command, args))
  }
})

test('preserves unrelated files and empty folders, refuses collisions and edited managed files', t => {
  const {run, file} = setup(t)
  run('install',['music'])
  fs.writeFileSync(file('music/我的歌单.json'), 'personal')
  fs.mkdirSync(file('other'))
  run('core')
  assert.deepEqual(fs.readdirSync(file('music')), ['我的歌单.json'])
  assert.ok(fs.statSync(file('other')).isDirectory())
  run('update')
  assert.equal(read(file('music/我的歌单.json')), 'personal')
  fs.writeFileSync(file('music/main.js'), 'unmanaged')
  assert.throws(() => run('install',['music']), /冲突|覆盖/)
  assert.equal(read(file('music/main.js')), 'unmanaged')
  fs.writeFileSync(file('index.html'), 'edited')
  assert.throws(() => run('core'), /修改|校验/)
  assert.equal(read(file('index.html')), 'edited')
})

test('refuses unknown installations and altered records without using their paths for deletion', t => {
  const {run, target, meta, root} = setup(t)
  fs.mkdirSync(target, {recursive: true})
  assert.throws(() => run('all'), /管理|记录/)
  fs.rmdirSync(target)
  run('all')
  const outside = path.join(root, 'keep.txt')
  fs.writeFileSync(outside, 'outside')
  const record = JSON.parse(read(meta))
  record.files.push(['../../keep.txt', 'forged'])
  fs.writeFileSync(meta, JSON.stringify(record))
  assert.throws(() => run('core'), /管理|记录|校验/)
  assert.equal(read(outside), 'outside')
})

test('rejects directory links at the root, output and nested levels', t => {
  const { run, root, base, file } = setup(t)
  const other = path.join(root, 'other')
  fs.mkdirSync(other)
  const link = name => fs.symlinkSync(other, name, process.platform === 'win32' ? 'junction' : 'dir')
  link(path.join(root,'dist'))
  assert.throws(() => run('all'), /链接|路径/)
  fs.unlinkSync(path.join(root, 'dist'))
  fs.mkdirSync(base, {recursive: true})
  link(path.join(base, 'edge'))
  assert.throws(() => run('all'), /链接|路径/)
  fs.unlinkSync(path.join(base, 'edge'))
  run('all')
  link(file('music/redirect'))
  assert.throws(() => run('core'), /链接|路径/)
  assert.deepEqual(fs.readdirSync(other), [])
})

test('a failed or incomplete build never replaces a working extension', t => {
  let failure
  const { run, file, base } = setup(t, options => {
    buildProfile(options)
    if (failure === 'throw') throw Error('broken build')
    if (failure === 'invalid') fs.writeFileSync(path.join(options.dir, 'manifest.json'), '{}')
    if (failure === 'missing') fs.unlinkSync(path.join(options.dir,'full','main.js'))
  })
  run('install',['music'])
  for (failure of ['throw', 'invalid', 'missing']) {
    assert.throws(() => run('set',['full']))
    assert.equal(read(file('music/main.js')), 'music')
    assert.deepEqual(run('list').plugins, ['music'])
    assert.deepEqual(fs.readdirSync(base).sort(), ['.edge.tablay.json','edge'])
  }
})

test('a failed publish or metadata switch restores the previous directory and metadata', t => {
  const { run, target, meta, file, base } = setup(t)
  run('install',['music'])
  const old = read(meta)
  const rename = fs.renameSync
  for (const blocked of [target, meta]) {
    let once = true
    const fault = t.mock.method(fs, 'renameSync', (from, to) => {
      if (once && to === blocked) { once = false; throw Error('busy') }
      return rename(from, to)
    })
    assert.throws(() => run('core'), /busy/)
    fault.mock.restore()
    assert.equal(read(meta), old)
    assert.equal(read(file('music/main.js')), 'music')
    assert.deepEqual(fs.readdirSync(base).sort(), ['.edge.tablay.json','edge'])
  }
})

function mockCLI(t, injection = '') {
  const fixture = setup(t)
  const { root } = fixture
  const tools = path.join(root,'tools')
  fs.mkdirSync(tools)
  fs.mkdirSync(path.join(root,'kernel'))
  fs.copyFileSync(require.resolve('../kernel/output.cjs'),path.join(root,'kernel/output.cjs'))
  const entry = path.join(tools,'plugin-manager.cjs')
  fs.copyFileSync(require.resolve('../tools/plugin-manager.cjs'), entry)
  fs.writeFileSync(path.join(root,'build.cjs'), [injection, listPlugins.toString(), buildProfile.toString(),
    'module.exports = {buildProfile,listPlugins}'].join('\n'))
  const cli = (args, input = '', mode = '') => spawnSync(process.execPath, [entry,...args], {
    cwd: root, encoding: 'utf8', input, timeout: 15000, env: {...process.env, TABLAY_TEST_CRASH: mode}
  })
  return {...fixture, cli}
}

test('command line and Explorer drag-and-drop preview need no shell evaluation or browser access', t => {
  const { cli, run, root, base } = mockCLI(t)
  const json = path.join(root, '插件选择 & (local)!.json')
  fs.writeFileSync(json, JSON.stringify(selection(['tiles'])))
  for (const input of ['2\nn\n', '2\n']) {
    const result = cli(['--menu',json], input)
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /full/)
    assert.match(result.stdout, /tiles/)
    assert.match(result.stdout, /扩展 ID.*备份/)
    assert.equal(fs.existsSync(base), false)
  }
  const confirm = cli(['--menu',json], '2\n\n')
  assert.equal(confirm.status, 0, confirm.stderr)
  assert.match(confirm.stdout, /chrome:\/\/extensions/)
  assert.deepEqual(run('list',[],{browser:'chrome'}).plugins, ['full','tiles'])
  const menu = cli([], '1\n1\n4\ny\n0\n')
  assert.equal(menu.status, 0, menu.stderr)
  assert.deepEqual(run('list').plugins, ['music'])
  assert.equal(cli(['--browser','firefox','apply',json]).status, 0)
  assert.deepEqual(run('list',[],{browser:'firefox'}).plugins, ['full','tiles'])
  assert.notEqual(cli(['--browser','chrome','uninstall','full']).status, 0)
  assert.equal(cli(['uninstall','full','--cascade','--browser','chrome']).status, 0)
  assert.deepEqual(run('list',[],{browser:'chrome'}).plugins, [])
  assert.notEqual(cli(['core','--output',root]).status, 0)
})

test('another writer cannot run or recover while a build holds the per-browser lock', t => {
  const { run } = setup(t, options => {
    assert.throws(() => run('core'), /正在|中断|recover/)
    assert.throws(() => run('recover'), /正在/)
    buildProfile(options)
  })
  assert.deepEqual(run('set',['music']).plugins, ['music'])
})

test('recover restores a pre-commit crash and keeps a fully committed update after process exit', t => {
  const { cli, run, file } = mockCLI(t, [
    "const fs = require('node:fs'), path = require('node:path')",
    "const rename = fs.renameSync",
    "fs.renameSync = (from, to) => {",
    "  rename(from, to)",
    "  if (process.env.TABLAY_TEST_CRASH === path.basename(to)) process.exit(77)",
    "}"
  ].join('\n'))
  run('install',['music'])
  fs.writeFileSync(file('personal.txt'), 'mine')
  for (const mode of ['previous','edge','.edge.tablay.json']) {
    const crash = cli(['core'], '', mode)
    assert.equal(crash.status, 77, crash.stderr)
    assert.throws(() => run('all'), /中断|recover/)
    run('recover')
    assert.equal(read(file('personal.txt')), 'mine')
    assert.deepEqual(run('list').plugins, mode === '.edge.tablay.json' ? [] : ['music'])
  }
})

test('Windows launcher handles a quoted dropped filename containing shell metacharacters', {skip: process.platform !== 'win32'}, t => {
  const { root, run } = mockCLI(t)
  const file = 'Tablay & (demo)! 配方.json'
  fs.writeFileSync(path.join(root,file), JSON.stringify(selection(['music'])))
  fs.copyFileSync(path.join(__dirname, '..', 'Tablay-Plugins.cmd'), path.join(root,'Tablay-Plugins.cmd'))
  // All command text here is fixed and local. No user-provided string is evaluated.
  const result = spawnSync('cmd.exe', ['/d','/v:off','/c','Tablay-Plugins.cmd',file], {
    cwd: root, encoding: 'utf8', input: '3\r\n\r\n', timeout: 15000
  })
  assert.equal(result.status, 0, result.stderr + result.stdout)
  assert.match(result.stdout, /about:debugging/)
  assert.deepEqual(run('list', [], {browser:'firefox'}).plugins, ['music'])
})


test('refuses a selection through a linked parent and a record hard-linked elsewhere', t => {
  const {root, run, meta, base} = setup(t)
  const data = path.join(root, 'data'), link = path.join(root, 'redirect')
  fs.mkdirSync(data)
  fs.writeFileSync(path.join(data, 'selection.json'), JSON.stringify(selection(['music'])))
  fs.symlinkSync(data, link, process.platform === 'win32' ? 'junction' : 'dir')
  assert.throws(() => run('apply', [path.join(link,'selection.json')]), /链接|路径/)
  assert.equal(fs.existsSync(base), false)
  run('core')
  const copy = path.join(root, 'record.json')
  fs.linkSync(meta, copy)
  assert.throws(() => run('all'), /链接|路径/)
  assert.equal(read(meta), read(copy))
})

test('changes since confirmation are detected, and file contents are never evaluated as commands', t => {
  const { root, run } = setup(t)
  const json = path.join(root, 'choice.json')
  fs.writeFileSync(json, JSON.stringify({...selection(['music']), dir: '..', command: 'all'}))
  const first = run('apply', [json], {preview:true})
  fs.writeFileSync(json, JSON.stringify(selection(['full'])))
  first.commit()
  assert.deepEqual(run('list').plugins, ['music'])
  const stale = run('core', [], {preview:true})
  run('all')
  assert.throws(() => stale.commit(), /重新核对/)
  assert.deepEqual(run('list').plugins, ['full','tiles','cards','music'])
})

test('missing or cyclic dependencies fail before a build is attempted', t => {
  const {root} = setup(t)
  for (const dep of ['a', 'missing']) {
    const manager = createManager({
      root, buildProfile, listPlugins:() => [{id:'a', requires:['b']}, {id:'b', requires:[dep]}]
    })
    assert.throws(() => manager.run({command:'all'}), /依赖|未知/)
    assert.equal(fs.existsSync(path.join(root,'dist')), false)
  }
})

test('an interrupted first installation leaves no unowned target and can be retried', t => {
  const { cli, run, target } = mockCLI(t, [
    "const fs = require('node:fs'), path = require('node:path')",
    "const rename = fs.renameSync",
    "fs.renameSync = (from,to) => { rename(from,to); if (path.basename(to) === 'edge') process.exit(78) }"
  ].join('\n'))
  assert.equal(cli(['all']).status, 78)
  const { saved } = run('recover')
  assert.equal(fs.existsSync(target), false)
  assert.ok(fs.existsSync(path.join(saved,'interrupted','next','manifest.json')))
  assert.deepEqual(run('install',['music']).plugins, ['music'])
})

test('an unexpected change to a backup stops deletion and can be recovered without overwriting newer files', t => {
  const { run, file, meta, base } = setup(t)
  run('all')
  const rename = fs.renameSync
  const fault = t.mock.method(fs, 'renameSync', (from, to) => {
    rename(from, to)
    if (to === meta) fs.writeFileSync(path.join(base,'.edge.tablay.pending','previous','unexpected.txt'), 'new content')
  })
  assert.throws(() => run('core'), /recover/)
  fault.mock.restore()
  assert.equal(fs.existsSync(file('music')), false)
  const { saved } = run('recover')
  assert.equal(read(path.join(saved,'interrupted','previous','unexpected.txt')), 'new content')
  assert.deepEqual(run('list').plugins, [])
})

test('rejects absent content scripts and late changes to staged files before publishing', t => {
  let failure
  const { run, file } = setup(t, options => {
    buildProfile(options)
    if (failure === 'content') {
      const manifest = path.join(options.dir,'manifest.json')
      fs.writeFileSync(manifest, JSON.stringify({...JSON.parse(read(manifest)), content_scripts:[{js:['absent.js']}]}))
    }
  })
  run('install',['music'])
  failure = 'content'
  assert.throws(() => run('core'), /absent\.js/)
  failure = 'tamper'
  fs.writeFileSync(file('mine.txt'),'keep')
  const copy = fs.copyFileSync
  const fault = t.mock.method(fs, 'copyFileSync', (from, to, flags) => {
    copy(from, to, flags)
    fs.writeFileSync(path.join(path.dirname(to),'index.html'), 'unexpected')
  })
  assert.throws(() => run('core'), /修改|校验/)
  fault.mock.restore()
  assert.equal(read(file('music/main.js')), 'music')
  assert.equal(read(file('mine.txt')), 'keep')
})

test('a checksum never authorizes absolute, escaping, duplicated or malformed file records', t => {
  const { run, meta, file } = setup(t)
  run('core')
  const saved = read(meta)
  const {createHash} = require('node:crypto')
  for (const name of ['../outside', '/tmp/outside', 'C:\\elsewhere', 'a:b', 'a/../b', '.', '', 'index.html']) {
    const {checksum, ...info} = JSON.parse(saved)
    info.files.push([name, 'a'.repeat(64)])
    const hash = createHash('sha256').update(JSON.stringify(info)).digest('hex')
    fs.writeFileSync(meta, JSON.stringify({...info, checksum:hash}))
    assert.throws(() => run('list'), /记录|校验/)
    assert.equal(read(file('index.html')), 'edge')
  }
})

test('in-place takeover requires a complete distribution record and never silently changes a normal build', t => {
  const {root, run} = setup(t)
  const { publishDistribution } = require('../tools/plugin-manager.cjs')
  const dir = path.join(root, 'dist', 'edge')
  const publish = (list = listPlugins) => publishDistribution({root, browser:'edge', buildProfile, listPlugins:list})
  const limited = () => listPlugins().slice(0,2)
  const at = (command,...args) => run(command,args,{inPlace:true})
  assert.throws(() => at('core'), /build\.cjs --full/)
  assert.ok(!fs.existsSync(dir))
  assert.equal(publish(limited).dir, dir)
  const preview = run('core',[],{inPlace:true, preview:true})
  assert.deepEqual(preview.removed,['full','tiles'])
  assert.deepEqual(publish().plugins,['full','tiles','cards','music'])
  assert.throws(() => preview.commit(), /重新核对/)
  assert.deepEqual(at('set','music').plugins, ['music'])
  assert.deepEqual(publish().plugins, ['music'])
  assert.equal(read(path.join(dir,'music/style.css')),'music')
  assert.deepEqual(at('core').plugins, [])
  assert.deepEqual(publish().plugins, [])
  assert.deepEqual(fs.readdirSync(dir).sort(),['index.html','manifest.json'])
  assert.deepEqual(run('install',['full']).plugins,['full'])
  assert.deepEqual(at('list').plugins, [])
  assert.deepEqual(at('install','tiles').plugins,['full','tiles'])
  assert.deepEqual(publish().plugins,['full','tiles'])
  assert.deepEqual(run('list').plugins,['full'])
})

test('unregistered distributions only trust matching build artifacts and preserve additional local files', t => {
  const {root,run} = setup(t)
  const {publishDistribution} = require('../tools/plugin-manager.cjs')
  const dir = path.join(root,'dist','edge')
  const publish = () => publishDistribution({root,browser:'edge',buildProfile,listPlugins})
  fs.mkdirSync(dir, {recursive:true})
  buildProfile({dir, browser:'edge',plugins:listPlugins().map(m=>m.id)})
  fs.writeFileSync(path.join(dir,'custom.js'),'local-only')
  fs.writeFileSync(path.join(dir,'music/notes.txt'),'local')
  assert.throws(() => run('core',[],{inPlace:true}), /build\.cjs --full/)
  publish()
  run('core',[],{inPlace:true})
  assert.equal(read(path.join(dir,'custom.js')), 'local-only')
  assert.deepEqual(fs.readdirSync(path.join(dir,'music')),['notes.txt'])
  assert.equal(read(path.join(dir,'music/notes.txt')),'local')
  const meta = path.join(root, 'dist', '.edge.tablay.json')
  const before = read(meta)
  fs.writeFileSync(path.join(dir,'index.html'),'custom content')
  assert.throws(() => run('list',[],{inPlace:true}),/修改|校验/)
  assert.throws(() => publish(),/修改|校验/)
  assert.equal(read(path.join(dir,'index.html')),'custom content')
  assert.equal(read(meta),before)
})

test('ordinary publication cannot adopt an arbitrary directory, even with a plausible manifest', t => {
  const {root,run} = setup(t)
  const {publishDistribution} = require('../tools/plugin-manager.cjs')
  const dir = path.join(root,'dist','edge')
  fs.mkdirSync(dir,{recursive:true})
  fs.writeFileSync(path.join(dir,'secret.txt'),'keep')
  fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({
    name:'Tablay',manifest_version:3,version:'1.0.0',chrome_url_overrides:{newtab:'index.html'}
  }))
  fs.writeFileSync(path.join(dir,'index.html'),'<title>Tablay</title>')
  assert.throws(() => publishDistribution({root,browser:'edge',buildProfile,listPlugins}), /旧版|Tablay|目录/)
  assert.equal(read(path.join(dir,'secret.txt')),'keep')
  assert.deepEqual(fs.readdirSync(path.dirname(dir)),['edge'])
  assert.throws(() => run('core',[],{inPlace:true}),/build\.cjs --full/)
})

test('the CLI can preview and explicitly select the original location, including a dropped recipe', t => {
  const {root,run,cli} = mockCLI(t)
  const {publishDistribution} = require('../tools/plugin-manager.cjs')
  publishDistribution({root,browser:'edge',buildProfile,listPlugins})
  const preview = cli(['core','--in-place','--preview'])
  assert.equal(preview.status,0,preview.stderr)
  assert.match(preview.stdout,/dist[\\/]edge/)
  assert.deepEqual(run('list',[],{inPlace:true}).plugins,['full','tiles','cards','music'])
  const menu = cli([],'4\n5\ny\n0\n')
  assert.equal(menu.status,0,menu.stderr)
  assert.deepEqual(run('list',[],{inPlace:true}).plugins,[])
  const file = path.join(root,'install.json')
  fs.writeFileSync(file,JSON.stringify(selection(['tiles'])))
  const imported = cli(['--menu',file], '4\n\n')
  assert.equal(imported.status,0,imported.stderr)
  assert.deepEqual(run('list',[],{inPlace:true}).plugins,['full','tiles'])
  assert.equal(cli(['--in-place','uninstall','tiles']).status,0)
  assert.deepEqual(run('list',[],{inPlace:true}).plugins,['full'])
  assert.equal(run('list').installed,false)
})


const stopOnRename = [
  "const fs = require('node:fs'), path = require('node:path')",
  "const rename = fs.renameSync",
  "fs.renameSync = (from, to) => {",
  "  rename(from, to)",
  "  if (process.env.TABLAY_TEST_CRASH === path.basename(to)) process.exit(77)",
  "}"
].join('\n')

test('repair an interrupted first publication without trusting unregistered files', t => {
  const {root,run,cli} = mockCLI(t,stopOnRename)
  const dir = path.join(root,'dist','edge')
  fs.mkdirSync(dir,{recursive:true})
  buildProfile({dir,browser:'edge',plugins:listPlugins().map(m=>m.id)})
  fs.writeFileSync(path.join(dir,'personal.txt'),'mine')
  const script = "require('./tools/plugin-manager.cjs').publishDistribution({root:process.cwd(),browser:'edge',...require('./build.cjs')})"
  for (const mode of ['previous','edge','.edge.tablay.json']) {
    const attempt = spawnSync(process.execPath,['-e',script],{
      cwd:root,encoding:'utf8',timeout:15000,env:{...process.env,TABLAY_TEST_CRASH:mode}
    })
    assert.equal(attempt.status,77,attempt.stderr)
    assert.throws(() => run('core',[],{inPlace:true}), /recover.*--in-place/)
    const recovered = cli(['recover','--in-place'])
    assert.equal(recovered.status,0,recovered.stderr)
    assert.equal(read(path.join(dir,'personal.txt')),'mine')
    assert.equal(read(path.join(dir,'music/main.js')),'music')
    if (mode !== '.edge.tablay.json') assert.throws(() => run('list',[],{inPlace:true}), /build\.cjs/)
  }
  assert.equal(run('list',[],{inPlace:true}).mode,'distribution')
})

test('in-place recovery keeps user files and distinguishes committed choices from incomplete changes', t => {
  const {root,run,cli} = mockCLI(t,stopOnRename)
  const {publishDistribution} = require('../tools/plugin-manager.cjs')
  const publish = () => publishDistribution({root,browser:'edge',buildProfile,listPlugins})
  const {dir} = publish()
  run('set',['music'],{inPlace:true})
  fs.writeFileSync(path.join(dir,'mine.txt'),'personal')
  for (const mode of ['previous','edge','.edge.tablay.json']) {
    const crash = cli(['--in-place','core'],'',mode)
    assert.equal(crash.status,77,crash.stderr)
    assert.throws(publish,/recover.*--in-place/)
    const restored = run('recover',[],{inPlace:true})
    assert.ok(fs.existsSync(path.join(restored.saved,'interrupted','owner.json')))
    assert.equal(read(path.join(dir,'mine.txt')),'personal')
    assert.deepEqual(publish().plugins,mode === '.edge.tablay.json' ? [] : ['music'])
  }
})

test('in-place rejects a receipt copied from another location or missing a referenced resource', t => {
  const {root,run,meta} = setup(t)
  const {publishDistribution} = require('../tools/plugin-manager.cjs')
  const publish = () => publishDistribution({root,browser:'edge',buildProfile,listPlugins})
  const {dir} = publish()
  const file = path.join(root,'dist','.edge.tablay.json')
  const full = read(file)
  run('all')
  fs.copyFileSync(meta,file)
  assert.throws(() => run('core',[],{inPlace:true}),/校验/)
  assert.throws(publish,/校验/)
  const {checksum,...info} = JSON.parse(full)
  info.files = info.files.filter(([name])=>name!=='music/main.js')
  const signature = require('node:crypto').createHash('sha256').update(JSON.stringify(info)).digest('hex')
  fs.writeFileSync(file,JSON.stringify({...info,checksum:signature}))
  assert.throws(() => run('core',[],{inPlace:true}),/资源/)
  assert.throws(publish,/资源/)
  assert.equal(read(path.join(dir,'music/main.js')),'music')
})


test('only newly installed plugins receive fresh tokens, including dependencies, and updates keep them', t => {
  const options = []
  const {root,run,meta} = setup(t, o => {
    options.push(o)
    buildProfile(o)
  })
  const crypto = require('node:crypto')
  const random = t.mock.method(crypto,'randomBytes')
  const recorded = () => JSON.parse(read(meta))
  const plan = run('install',['tiles'],{preview:true})
  assert.equal(random.mock.callCount(),0)
  assert.equal(options.length,0)
  assert.ok(!fs.existsSync(meta))
  plan.commit()
  assert.equal(random.mock.callCount(),2)
  const tokens = recorded().installTokens
  assert.deepEqual(Object.keys(tokens),['full','tiles'])
  assert.match(tokens.tiles,/^[a-f0-9]{32}$/)
  assert.match(tokens.full,/^[a-f0-9]{32}$/)
  assert.notEqual(tokens.tiles,tokens.full)
  assert.deepEqual(options.at(-1).installTokens,tokens)
  run('update')
  run('install',['full'])
  assert.deepEqual(options.at(-1).installTokens,tokens)
  assert.equal(random.mock.callCount(),2)
  run('uninstall',['tiles'])
  assert.deepEqual(recorded().installTokens,{full:tokens.full})
  assert.deepEqual(options.at(-1).installTokens,{full:tokens.full})
  const recipe = path.join(root,'choice.json')
  const supplied = 'a'.repeat(32)
  fs.writeFileSync(recipe,JSON.stringify({...selection(['tiles']),installTokens:{tiles:supplied}}))
  run('apply',[recipe])
  const restored = recorded().installTokens
  assert.equal(restored.full,tokens.full)
  assert.match(restored.tiles,/^[a-f0-9]{32}$/)
  assert.notEqual(restored.tiles,tokens.tiles)
  assert.notEqual(restored.tiles,supplied)
  assert.equal(random.mock.callCount(),3)
  run('core')
  assert.ok(!Object.hasOwn(options.at(-1),'installTokens'))
  assert.ok(!Object.hasOwn(recorded(),'installTokens'))
  run('install',['full'])
  assert.notEqual(recorded().installTokens.full,tokens.full)
})

test('ordinary full distributions omit tokens and a pinned in-place build retains only its new installations', t => {
  const options = []
  const build = o => { options.push(o); buildProfile(o) }
  const {root,run} = setup(t,build)
  const {publishDistribution} = require('../tools/plugin-manager.cjs')
  const publish = () => publishDistribution({root,browser:'edge',buildProfile:build,listPlugins})
  const records = () => JSON.parse(read(path.join(root,'dist','.edge.tablay.json')))
  const random = t.mock.method(require('node:crypto'),'randomBytes')
  publish()
  publish()
  assert.equal(random.mock.callCount(),0)
  assert.ok(options.every(o=>!Object.hasOwn(o,'installTokens')))
  assert.ok(!Object.hasOwn(records(),'installTokens'))
  run('uninstall',['music'],{inPlace:true})
  assert.ok(!Object.hasOwn(records(),'installTokens'))
  run('install',['music'],{inPlace:true})
  const first = records().installTokens
  assert.deepEqual(Object.keys(first),['music'])
  assert.match(first.music,/^[a-f0-9]{32}$/)
  publish()
  assert.deepEqual(records().installTokens,first)
  assert.deepEqual(options.at(-1).installTokens,first)
  assert.equal(random.mock.callCount(),1)
  run('core',[],{inPlace:true})
  publish()
  assert.ok(!Object.hasOwn(records(),'installTokens'))
  assert.ok(!Object.hasOwn(options.at(-1),'installTokens'))
  run('install',['music'],{inPlace:true})
  assert.notEqual(records().installTokens.music,first.music)
})

test('old receipts stay token-free on update and malformed or unowned tokens cannot reach the builder', t => {
  const calls = []
  const {meta,run} = setup(t,o=>{calls.push(o);buildProfile(o)})
  run('install',['music'])
  const {checksum,installTokens,...old} = JSON.parse(read(meta))
  function write(data) {
    const hash = require('node:crypto').createHash('sha256').update(JSON.stringify(data)).digest('hex')
    fs.writeFileSync(meta,JSON.stringify({...data,checksum:hash}))
  }
  write(old)
  run('update')
  assert.ok(!Object.hasOwn(calls.at(-1),'installTokens'))
  const key = '1'.repeat(32)
  for (const invalid of [null,[],{},'text',{tiles:key},{music:key+'\n'},{music:1},{music:{}},
    {music:'A'.repeat(32)},{music:'";throw Error(); //'}, {music:key.slice(1)}, {['__proto__']:key}]) {
    write({...old,installTokens:invalid})
    assert.throws(()=>run('update'),/校验/)
  }
  assert.equal(calls.length,2)
})
