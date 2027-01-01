const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawnSync } = require('node:child_process')
const { createManager } = require('../tools/plugin-manager.cjs')
const builder = require('../build.cjs')
const origins = require('../plugins/wallpaper/origins.json')

function isolated(t) {
  const temp = fs.realpathSync(os.tmpdir())
  const root = fs.mkdtempSync(path.join(temp, 'tablay-local-profiles-'))
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync(root)), temp)
    assert.match(path.basename(root), /^tablay-local-profiles-[A-Za-z0-9]{6}$/)
    fs.rmSync(root, { recursive: true, force: true })
  })
  return {root, manager:createManager({root, ...builder})}
}
const read = file => fs.readFileSync(file, 'utf8')
const json = file => JSON.parse(read(file))
const catalog = builder.listPlugins().map(m => m.id)

for (const browser of ['edge','chrome','firefox']) {
  test('local installer validates the actual ' + browser + ' package across repeated in-place changes', t => {
    const {root, manager} = isolated(t)
    const base = path.join(root, 'dist', 'installed')
    const dir = path.join(base,browser)
    const file = name => path.join(dir,name)
    const exists = name => fs.existsSync(file(name))
    const request = (command, ...args) => manager.run({browser,command,args})
    const record = path.join(base,'.' + browser + '.tablay.json')
    const firefox = browser === 'firefox'
    function check(plugins) {
      assert.deepEqual(new Set(json(record).plugins), new Set(plugins))
      assert.deepEqual(fs.readdirSync(base).sort(), [path.basename(record), browser])
      const manifest = json(file('manifest.json'))
      const enabled = id => plugins.includes(id)
      const worker = enabled('omni') && !firefox
      assert.deepEqual(new Set(manifest.permissions), new Set([
        'search', ...(!firefox && enabled('bookmarks') ? ['favicon'] : []),
        ...(enabled('omni') ? ['storage'] : []), ...(worker ? ['scripting'] : [])
      ]))
      assert.deepEqual(manifest.optional_permissions || [], enabled('bookmarks') ? ['bookmarks'] : [])
      assert.deepEqual(manifest.host_permissions, ['https://api.bing.com/*'])
      const hosts = new Set(worker
        ? ['http://*/*','https://*/*']
        : ['https://suggestqueries.google.com/*','https://suggestion.baidu.com/*',
            ...(enabled('wallpaper') ? origins : [])])
      if (enabled('wallengine') && !firefox) hosts.add('file:///*')
      if (!worker && (enabled('full') || enabled('tiles'))) {
        hosts.add('https://api.open-meteo.com/*')
        hosts.add('https://geocoding-api.open-meteo.com/*')
      }
      assert.deepEqual(new Set(manifest.optional_host_permissions), hosts)
      if (firefox) {
        const gecko = manifest.browser_specific_settings.gecko
        assert.equal(gecko.id, 'tablay@rei82101105.github.io')
        assert.deepEqual(gecko.data_collection_permissions.optional, enabled('bookmarks') ? ['bookmarksInfo'] : [])
      }
      assert.deepEqual(manifest.background, firefox ? {scripts:['return-tab.js']} :
        {service_worker: enabled('wallengine') ? 'wallpaper-worker.js' : worker ? 'omni/worker.js' : 'return-tab.js'})
      assert.equal(exists('wallpaper-worker.js'), enabled('wallengine') && !firefox)
      assert.equal(!!manifest.web_accessible_resources, worker)
      assert.equal(exists('omni/worker.js'), worker)
      assert.equal(exists('omni/sites'), enabled('omni'))
      assert.equal(exists('plugins/wallengine/channel.html'), false)
      assert.equal(exists('plugins/wallengine/scene.html'), enabled('wallengine'))
      assert.equal(exists('plugin-catalog.json'), !!plugins.length)
      assert.equal(exists('plugins.js'), !!plugins.length)
      for (const id of catalog) assert.equal(exists('plugins/'+id), enabled(id), id)
      if (plugins.length) {
        const profiles = json(file('plugin-catalog.json')).plugins
        assert.deepEqual(new Set(profiles.map(m=>m.id)), new Set(plugins))
        const bundle = JSON.parse(read(file('plugins.js')).split('\n',1)[0].split('TablayBundle=')[1])
        assert.deepEqual(bundle.installTokens,json(record).installTokens)
        for (const item of bundle.scripts.concat(bundle.styles)) assert.ok(exists(item.file),item.file)
        const styles = bundle.styles.map(item => read(file(item.file))).join('\n')
        assert.equal(styles.includes('#tileStart'), enabled('tiles'))
        assert.equal(styles.includes('.clockFont'), enabled('clock'))
        assert.equal(styles.includes('.bgm-panel'), false)
        assert.equal(styles.includes('#dirLive'), enabled('directory') && enabled('bookmarks'))
      } else {
        for (const name of ['styles','plugins','omni','catalog.js','boot.js','startup.js']) assert.ok(!exists(name),name)
      }
    }
    assert.equal(request('core').dir, dir)
    check([])
    fs.writeFileSync(file('user-data.txt'), 'saved locally')
    for (let round = 0; round < 2; round++) {
      assert.equal(request('all').dir, dir)
      check(catalog)
      request('uninstall', 'omni','tiles')
      check(catalog.filter(id => !['omni','tiles'].includes(id)))
      request('set', 'wallpaper')
      check(['wallpaper'])
      request('install', 'wallengine')
      check(['wallpaper', 'wallengine'])
      request('uninstall', 'wallpaper')
      check(['wallengine'])
      request('set', 'bookmarks','directory')
      check(['bookmarks','directory'])
      request('update')
      check(['bookmarks','directory'])
      request('uninstall', 'bookmarks')
      check(['directory'])
      request('uninstall', 'directory')
      check([])
      assert.equal(read(file('user-data.txt')), 'saved locally')
    }
    fs.appendFileSync(file('index.html'), '<!-- local edit -->')
    assert.throws(() => request('install','clock'), /修改|校验/)
    assert.ok(read(file('index.html')).endsWith('<!-- local edit -->'))
  })
}

test('real launcher imports the exported JSON and can uninstall without touching the source tree', t => {
  const {root} = isolated(t)
  const tools = path.join(root,'tools')
  fs.mkdirSync(tools)
  fs.mkdirSync(path.join(root,'kernel'))
  fs.copyFileSync(require.resolve('../kernel/output.cjs'),path.join(root,'kernel/output.cjs'))
  const entry = path.join(tools,'plugin-manager.cjs')
  fs.copyFileSync(require.resolve('../tools/plugin-manager.cjs'),entry)
  fs.writeFileSync(path.join(root,'build.cjs'),'module.exports = require(' + JSON.stringify(require.resolve('../build.cjs')) + ')')
  const selection = '我的插件 & 导出清单.json'
  fs.writeFileSync(path.join(root,selection),JSON.stringify({
    format:'tablay-plugin-selection',version:1,plugins:['full','tiles']
  }))
  const options = {cwd: root, encoding:'utf8', input:'1\r\n\r\n', timeout:30000}
  const windows = process.platform === 'win32'
  if (windows) fs.copyFileSync(path.resolve(__dirname,'../Tablay-Plugins.cmd'),path.join(root,'Tablay-Plugins.cmd'))
  const result = windows
    ? spawnSync('cmd.exe',['/d','/v:off','/c','Tablay-Plugins.cmd',selection],options)
    : spawnSync(process.execPath,[entry,'--menu',selection],options)
  assert.equal(result.status, 0, result.stderr + result.stdout)
  assert.match(result.stdout,/edge:\/\/extensions/)
  const dir = path.join(root,'dist','installed','edge')
  assert.deepEqual(json(path.join(dir,'plugin-catalog.json')).plugins.map(p=>p.id),['full','tiles'])
  const removal = spawnSync(process.execPath,[entry,'uninstall','full','tiles'],options)
  assert.equal(removal.status, 0, removal.stderr + removal.stdout)
  assert.ok(!fs.existsSync(path.join(dir,'plugins')))
  assert.deepEqual(json(path.join(dir,'manifest.json')).permissions,['search'])
})

test('a missing dynamic script or style, or an unexpected packaged plugin, must not replace the active install', t => {
  const {root,manager} = isolated(t)
  const current = manager.run({command:'core'})
  const original = read(path.join(current.dir,'index.html'))
  for (const failure of ['scripts','styles','selection','token']) {
    const partial = createManager({
      root,
      listPlugins:builder.listPlugins,
      buildProfile(options) {
        builder.buildProfile(options)
        const f = name => path.join(options.dir,name)
        if (failure === 'selection') {
          const info = json(f('plugin-catalog.json'))
          info.plugins = []
          fs.writeFileSync(f('plugin-catalog.json'), JSON.stringify(info))
        } else {
          const script = read(f('plugins.js'))
          const bundle = JSON.parse(script.split('\n',1)[0].split('TablayBundle=')[1])
          if (failure === 'token') {
            bundle.installTokens.clock = '0'.repeat(32)
            fs.writeFileSync(f('plugins.js'),'const TablayBundle='+JSON.stringify(bundle)+script.slice(script.indexOf('\n')))
          } else fs.unlinkSync(f(bundle[failure].find(m => m.when === 'clock').file))
        }
      }
    })
    assert.throws(() => partial.run({command:'install',args:['clock']}), /资源|清单|标记/)
    assert.deepEqual(manager.run({command:'list'}).plugins, [])
    assert.equal(read(path.join(current.dir,'index.html')), original)
  }
})

test('a staged Tiles profile needs the offline tools, but not Full WebDAV', t => {
  const {root,manager} = isolated(t)
  const active = manager.run({command:'core'})
  const install = buildProfile => createManager({root,...builder,buildProfile})
    .run({command:'install',args:['tiles']})
  for (const tool of ['editors','workshop','descriptions']) {
    const name = 'plugins/tiles/' + tool + '.js'
    assert.throws(() => install(options => {
      builder.buildProfile(options)
      fs.unlinkSync(path.join(options.dir,name))
    }), {message:'生成的扩展缺少资源 ' + name})
    assert.deepEqual(manager.run({command:'list'}).plugins,[])
    assert.ok(!fs.existsSync(path.join(active.dir,'plugins.js')))
  }
  assert.equal(install(builder.buildProfile).dir,active.dir)
  assert.ok(!fs.existsSync(path.join(active.dir,'webdav.js')))
})

test('Full WebDAV needs both deferred assets before a distribution can replace the previous install', t => {
  const {root} = isolated(t)
  const {publishDistribution} = require('../tools/plugin-manager.cjs')
  const publish = buildProfile => publishDistribution({root,browser:'edge',...builder,buildProfile})
  const active = publish(builder.buildProfile)
  const record = path.join(root,'dist','.edge.tablay.json')
  const original = read(record)
  for (const name of ['webdav.js','webdav.css']) {
    assert.throws(() => publish(options => {
      builder.buildProfile(options)
      fs.unlinkSync(path.join(options.dir,name))
    }), {message:'生成的扩展缺少资源 ' + name})
    assert.equal(read(record),original)
    assert.ok(fs.existsSync(path.join(active.dir,name)))
  }
})

test('an older registered Full distribution without lazy editors or WebDAV upgrades at its original path', t => {
  const {root,manager} = isolated(t)
  const {publishDistribution} = require('../tools/plugin-manager.cjs')
  const publish = () => publishDistribution({root,browser:'edge',...builder})
  const {dir} = publish()
  const record = path.join(root,'dist','.edge.tablay.json')
  const file = name => path.join(dir,name)
  // Simulate the receipt of a build before these modules existed.
  const missing = new Set(['plugins/tiles/editors.js','webdav-boot.js','webdav.js','webdav.css'])
  for (const name of missing) fs.unlinkSync(file(name))
  const script = read(file('plugins.js'))
  const bundle = JSON.parse(script.split('\n',1)[0].split('TablayBundle=')[1])
  bundle.scripts = bundle.scripts.filter(item => !missing.has(item.file))
  fs.writeFileSync(file('plugins.js'),'const TablayBundle='+JSON.stringify(bundle)+script.slice(script.indexOf('\n')))
  const hash = value => require('node:crypto').createHash('sha256').update(value).digest('hex')
  const {checksum,...info} = json(record)
  info.files = info.files.filter(([name]) => !missing.has(name))
  info.files.find(([name]) => name==='plugins.js')[1] = hash(read(file('plugins.js')))
  fs.writeFileSync(record,JSON.stringify({...info,checksum:hash(JSON.stringify(info))}))
  assert.deepEqual(manager.run({command:'list',inPlace:true}).plugins,catalog)
  assert.equal(publish().dir,dir)
  for (const name of missing) assert.ok(fs.existsSync(file(name)),name)
})

for (const browser of ['edge','chrome','firefox']) {
  test('an unregistered ' + browser + ' distribution archives obsolete assets and carries user files across normal builds', t => {
    const {root,manager} = isolated(t)
    const {publishDistribution} = require('../tools/plugin-manager.cjs')
    const publish = () => publishDistribution({root,browser,...builder})
    const run = (command, ...args) => manager.run({browser,command,args,inPlace:true})
    const dir = path.join(root,'dist',browser)
    const file = name => path.join(dir,name)
    fs.mkdirSync(dir,{recursive:true})
    builder.buildProfile({dir,browser,plugins:catalog})
    fs.mkdirSync(file('plugins/music'),{recursive:true})
    const mine = {
      'user.txt':'personal',
      'personal.js':'// user code',
      'styles/personal.css':'/* my own style */',
      'plugins/music/mine.js':'// user code under a plugin directory'
    }
    for (const [name,value] of Object.entries(mine)) fs.writeFileSync(file(name),value)
    fs.appendFileSync(file('index.html'),'<script src="retired.js"></script>')
    fs.writeFileSync(file('retired.js'),'// former release')
    fs.appendFileSync(file('app.js'),'// custom edit')
    const script = read(file('plugins.js'))
    const bundle = JSON.parse(script.split('\n',1)[0].split('TablayBundle=')[1])
    bundle.styles.push({file:'styles/retired.css',when:'clock'})
    fs.writeFileSync(file('styles/retired.css'),'/* former generated asset */')
    fs.writeFileSync(file('plugins.js'),'const TablayBundle='+JSON.stringify(bundle)+script.slice(script.indexOf('\n')))
    if (browser === 'firefox') {
      mine['music.js'] = '// unrelated to the old player'
      fs.writeFileSync(file('music.js'),mine['music.js'])
    } else {
      fs.writeFileSync(file('music.js'),'// linked old player')
      fs.appendFileSync(file('index.html'),'<script src="music.js"></script>')
    }
    assert.throws(() => run('core'),/build\.cjs --full/)
    const first = publish()
    assert.equal(first.mode,'distribution')
    assert.equal(first.dir,dir)
    assert.match(path.basename(path.dirname(first.backup)),/\.before-tablay-/)
    assert.equal(read(path.join(first.backup,'retired.js')),'// former release')
    assert.equal(read(path.join(first.backup,'styles/retired.css')),'/* former generated asset */')
    assert.ok(read(path.join(first.backup,'app.js')).endsWith('// custom edit'))
    assert.ok(!read(file('app.js')).endsWith('// custom edit'))
    assert.ok(!fs.existsSync(file('retired.js')))
    assert.ok(!fs.existsSync(file('styles/retired.css')))
    assert.equal(fs.existsSync(file('music.js')),browser==='firefox')
    const before = fs.readFileSync(path.join(root,'dist','.'+browser+'.tablay.json'))
    assert.deepEqual(run('list').plugins,catalog)
    assert.deepEqual(fs.readFileSync(path.join(root,'dist','.'+browser+'.tablay.json')),before)
    run('core')
    const again = publish()
    assert.equal(again.mode,'in-place')
    assert.deepEqual(again.plugins,[])
    assert.equal(again.backup,undefined)
    assert.ok(!fs.existsSync(file('omni')))
    assert.deepEqual(fs.readdirSync(file('plugins/music')),['mine.js'])
    assert.deepEqual(fs.readdirSync(file('styles')),['personal.css'])
    assert.deepEqual(json(file('manifest.json')).permissions,['search'])
    const core = path.join(root,'fresh')
    fs.mkdirSync(core)
    builder.buildProfile({dir:core,browser,plugins:[]})
    const files = folder => fs.readdirSync(folder,{recursive:true})
      .filter(name=>fs.statSync(path.join(folder,name)).isFile()).map(name=>name.split(path.sep).join('/')).sort()
    assert.deepEqual(files(dir),files(core).concat(Object.keys(mine)).sort())
    for (const name of files(core)) assert.deepEqual(fs.readFileSync(file(name)),fs.readFileSync(path.join(core,name)),name)
    for (const [name,value] of Object.entries(mine)) {
      assert.equal(read(file(name)),value)
      assert.equal(read(path.join(first.backup,name)),value)
    }
    run('install','clock')
    assert.deepEqual(publish().plugins,['clock'])
    assert.deepEqual(json(file('plugin-catalog.json')).plugins.map(m=>m.id),['clock'])
    assert.ok(!fs.existsSync(file('plugins/music/player.js')))
  })
}


test('a legacy OmniSearch site or locale missing from an otherwise identical build is only kept in the backup', t => {
  const {root,manager} = isolated(t)
  const {publishDistribution} = require('../tools/plugin-manager.cjs')
  const dir = path.join(root,'dist','edge')
  fs.mkdirSync(dir,{recursive:true})
  builder.buildProfile({dir,browser:'edge',plugins:catalog})
  fs.mkdirSync(path.join(dir,'omni/locale'),{recursive:true})
  const old = ['omni/sites/obsolete-site.png','omni/locale/messages.json']
  for (const name of old) fs.writeFileSync(path.join(dir,name),'old asset')
  const first = publishDistribution({root,browser:'edge',...builder})
  assert.ok(first.backup)
  for (const name of old) {
    assert.equal(read(path.join(first.backup,name)),'old asset')
    assert.ok(!fs.existsSync(path.join(dir,name)))
  }
  manager.run({browser:'edge',command:'uninstall',args:['omni'],inPlace:true})
  assert.ok(!fs.existsSync(path.join(dir,'omni')))
  const next = publishDistribution({root,browser:'edge',...builder})
  assert.equal(next.backup,undefined)
  assert.ok(!next.plugins.includes('omni'))
  assert.ok(!fs.existsSync(path.join(dir,'omni')))
})
