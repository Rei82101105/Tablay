const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { execFileSync } = require('node:child_process')

const root = path.join(__dirname, '..')

test('the five independent search engines match the shared catalog', () => {
  const catalog = require('../assets/targets.json')
  const { defaults } = require('../kernel/base.js')
  const expected = defaults.filter(id => id !== 'browser').map(id => {
    const { name, url, icon } = catalog.find(row => row.id === id)
    return { id, name, url, icon }
  })
  assert.equal(expected.length, 5)
  assert.deepEqual(require('../kernel/basic.json'), expected)
})

test('the kernel builds all browsers without a catalog, plugin host or add-ons', t => {
  assert.ok(fs.existsSync(path.join(root, 'kernel/build.cjs')), 'missing standalone build')
  const isolated = fs.mkdtempSync(path.join(os.tmpdir(), 'tablay-kernel-'))
  t.after(() => {
    if (path.dirname(isolated) === path.resolve(os.tmpdir()))
      fs.rmSync(isolated, { recursive: true, force: true })
  })
  for (const name of ['package.json', 'kernel', 'assets/wordmarks', 'assets/Tablay-Original.svg',
    'assets/icon-license.txt', 'assets/16.png', 'assets/32.png', 'assets/48.png', 'assets/128.png'])
    fs.cpSync(path.join(root, name), path.join(isolated, name), { recursive: true })
  for (const name of ['src', 'plugins', 'tools', 'assets/targets.json', 'assets/groups.json'])
    assert.equal(fs.existsSync(path.join(isolated, name)), false, name)
  execFileSync(process.execPath, [path.join(isolated, 'kernel/build.cjs')], { cwd: isolated })

  const build = require(path.join(isolated, 'kernel/build.cjs'))
  for (const browser of ['edge', 'chrome', 'firefox']) {
    const dir = path.join(isolated, browser)
    fs.mkdirSync(dir)
    build({ dir, browser, version: '1.2.3', lite: false })
    for (const [folder, lite] of [[dir, false], [path.join(isolated, 'dist/kernel-dev', browser), true]]) {
      const read = name => fs.readFileSync(path.join(folder, name), 'utf8')
      const manifest = JSON.parse(read('manifest.json'))
      const basic = read('basic.js')
      assert.match(basic, /^const BASIC\s*=/)
      assert.deepEqual(JSON.parse(basic.slice(basic.indexOf('=') + 1)), require('../kernel/basic.json'))
      assert.equal(manifest.name, lite ? 'Tablay Lite' : 'Tablay')
      assert.equal(manifest.version, lite ? require('../package.json').version : '1.2.3')
      if (browser === 'firefox') assert.equal(manifest.browser_specific_settings.gecko.id,
        (lite ? 'tablay-lite' : 'tablay') + '@rei82101105.github.io')
      assert.deepEqual(manifest.permissions, ['search'])
      assert.deepEqual(manifest.host_permissions, ['https://api.bing.com/*'])
      assert.deepEqual(manifest.optional_host_permissions.slice().sort(),
        ['https://suggestion.baidu.com/*', 'https://suggestqueries.google.com/*'])
      // Alt+S uses a single event handler, never a page content script.
      assert.deepEqual(manifest.background, browser === 'firefox' ? { scripts: ['return-tab.js'] } : { service_worker: 'return-tab.js' })
      assert.equal(manifest.commands['return-to-tablay'].suggested_key.default, 'Alt+S')
      assert.equal(read('return-tab.js'), fs.readFileSync(path.join(isolated, 'kernel/return-tab.js'), 'utf8'))
      for (const key of ['content_scripts', 'optional_permissions', 'web_accessible_resources'])
        assert.ok(!manifest[key], key)
      const html = read(manifest.chrome_url_overrides.newtab)
      assert.ok(html.includes(manifest.name + ' · 新标签页'))
      const refs = new Set([...html.matchAll(/\b(?:src|href)="([^"]+)"/g)].map(hit => hit[1]))
      refs.add('return-tab.js')
      for (const name of [...refs, ...Object.values(manifest.icons)])
        assert.ok(fs.existsSync(path.join(folder, name)), name)
      for (const name of fs.readdirSync(folder)) {
        assert.ok(fs.statSync(path.join(folder, name)).isFile(), name)
        assert.doesNotMatch(name, /plugin|catalog|desktop|phone|clock|bookmark|omni|music|wallpaper|private/i)
        if (/\.(?:js|css)$/.test(name)) assert.ok(refs.has(name), name)
        if (!/\.(?:js|html|css|json)$/.test(name)) continue
        const source = read(name).replace(/data:image\/[\w+.-]+;base64,[\w+/=]+/g, '')
        // The English catalog is inert display data; only executable kernel
        // code must not know about plugins or the host application.
        if (!['i18n-en.js','i18n.js'].includes(name))
          assert.doesNotMatch(source, /plugin|desktop|phoneEdit|miniClock|#clock|bookmark|OmniSearch|TablayOmni|nowPlaying|miniPlayer|wallStop|tileStart|privateHost|TARGET_INDEX|installed\(/i)
      }
    }
  }
})

test('unknown data round-trips without becoming active state or changing any prototype', () => {
  assert.ok(fs.existsSync(path.join(root, 'kernel/core.js')), 'missing independent core')
  const Core = require('../kernel/core.js')
  const extra = JSON.parse('{"__proto__":{"unsafe":1},"constructor":"old","toJSON":false,"other":{"saved":[null,"<script>",12]}}')
  const data = {
    ...extra, schemaVersion: 1, full: true, engine: 'bing', mode: 'night',
    brand: { mode: 'auto', x: 3, y: 52, size: 88, another: { html: '<svg onload=alert(1)>' } },
    minimal: { searchWidth: 750, extra: { color: 'red' } },
    menuItems: ['somethingElse', 'editMode'],
    hiddenWidgets: ['another.search', 'minimal.brand'],
  }
  const state = Core.validate(data)
  assert.equal(state.full, false)
  assert.equal(state.mode, 'ink')
  assert.equal(state.brand.mode, 'bing')
  assert.equal(state.minimal.searchWidth, 750)
  assert.equal(state.minimal.extra, undefined)
  assert.equal(state.brand.another, undefined)
  for (const key of Object.keys(extra)) assert.ok(!Object.hasOwn(state, key), key)
  assert.equal({}.unsafe, undefined)
  state.minimal.searchWidth = 480
  state.brand.size = 64
  const saved = JSON.parse(Core.backupText(Core.serialize(state)))
  assert.equal(saved.full, false)
  assert.equal(saved.kernelVersion, 1)
  for (const key of Object.keys(extra)) assert.deepEqual(saved[key], extra[key])
  assert.deepEqual(saved.minimal.extra, data.minimal.extra)
  assert.deepEqual(saved.brand.another, data.brand.another)
  assert.equal(saved.minimal.searchWidth, 480)
  assert.equal(saved.brand.size, 64)
  assert.deepEqual(saved.menuItems, data.menuItems)
  assert.deepEqual(saved.hiddenWidgets, data.hiddenWidgets)
  assert.equal({}.unsafe, undefined)
})

test('unsafe imports cannot select URLs, alter UI ranges or opt into a local file', () => {
  assert.ok(fs.existsSync(path.join(root, 'kernel/core.js')), 'missing independent core')
  const Core = require('../kernel/core.js')
  const data = Core.initial()
  const option = { id: 'option-user', name: '搜索', url: 'https://example.org/?q=%s' }
  const custom = { ...data, engineOptions: ['browser', option], engine: option.id }
  assert.equal(Core.query(Core.validate(custom).engineOptions[1].url, ' 中文 + '),
    'https://example.org/?q=%E4%B8%AD%E6%96%87%20%2B')
  for (const url of ['javascript:alert("%s")', 'https://name:pass@example.org/?q=%s',
    'https://example.org/', 'https://%s.example.org/']) {
    assert.throws(() => Core.validate({ ...custom, engineOptions: ['browser', { ...option, url }] }))
  }
  for (const invalid of [{ engine: 'unknown' }, { engineOptions: ['browser', 'browser'] },
    { minimal: { searchX: 101 } }, { motion: 'true' }, { paperEntrance: 'invalid' }, { suggestRows: 10 }, { suggestSource: '__proto__' },
    { brand: { ...data.brand, mode: '" onclick="alert(1)' } }, { shade: 71 }, { mode: '__proto__' }]) {
    assert.throws(() => Core.validate({ ...data, ...invalid }))
  }
  assert.throws(() => Core.validate({ ...data, schemaVersion: 2 }), { code: 'NEWER_CONFIG' })
  assert.throws(() => Core.validate({ ...data, kernelVersion: 2 }), { code: 'NEWER_CONFIG' })
  const local = { ...data, wall: 'a'.repeat(32), wallPaused: true }
  assert.equal(Core.serialize(Core.validate(local)).wall, local.wall)
  assert.ok(!Core.exportConfig(Core.validate(local)).wall)
  assert.equal(Core.importConfig(local, data).wall, undefined)
  assert.equal(Core.importConfig(data, local).wall, local.wall)
  assert.equal(Core.importConfig({ ...data, bg: 'data:image/jpeg;base64,Zm9v' }, data).bg, undefined)
  assert.equal(Core.exportConfig(Core.validate({ ...data, wall: 'tide' })).wall, 'tide')
  assert.equal(Core.canImport(8000001), false)
  assert.equal(Core.canImport(8000000), true)
})

test('restoring a fresh kernel backup keeps local data it cannot represent', () => {
  const Core = require('../kernel/core.js')
  const current = Core.validate({
    ...Core.initial(), full: true,
    pages: [{ name: '保留数据', items: [{ id: 'kept' }] }],
    minimal: { searchWidth: 610, oldSize: 48 },
    brand: { ...Core.initial().brand, oldStyle: { custom: 'value' } },
    menuItems: ['oldCommand', 'editMode'],
    hiddenWidgets: ['another.search', 'minimal.brand'],
    uninstalled: ['first', 'second']
  })
  const source = Core.initial()
  source.minimal.searchWidth = 510
  source.menuItems = []
  source.hiddenWidgets = ['minimal.search']
  const saved = Core.serialize(Core.importConfig(source, current))
  assert.equal(saved.full, false)
  assert.equal(saved.minimal.searchWidth, 510)
  assert.equal(saved.minimal.oldSize, 48)
  assert.deepEqual(saved.brand.oldStyle, { custom: 'value' })
  assert.deepEqual(saved.pages, [{ name: '保留数据', items: [{ id: 'kept' }] }])
  assert.deepEqual(saved.uninstalled, ['first', 'second'])
  assert.deepEqual(saved.menuItems, ['oldCommand'])
  assert.deepEqual(saved.hiddenWidgets, ['another.search', 'minimal.search'])
  assert.deepEqual(Core.serialize(current).menuItems, ['oldCommand', 'editMode'])
})
