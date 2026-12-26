// Explicit inputs only. The build is independent of the caller's working directory.
const fs = require('node:fs')
const path = require('node:path')
const { Script } = require('node:vm')
const { defaults, nameOK, template } = require('./base.js')
const root = path.dirname(__dirname)
const assets = path.join(root, 'assets')
const browsers = ['edge', 'chrome', 'firefox']
const scripts = [
  'base.js', 'core.js', 'land.js', 'platform.js', 'common.js', 'engines.js', 'paper-media.js',
  'controls.js', 'studio.js', 'brand.js', 'minimal.js', 'menu.js', 'completion.js', 'suggestions.js', 'app.js'
]
const styles = ['style.css', 'studio.css', 'paper-media.css', 'minimal.css', 'suggestions.css']
const marks = ['baidu.png', 'bing.svg', 'duckduckgo.svg', 'google.svg', 'so360.svg', 'sogou.png', 'yahoo.svg', 'sources.txt']

function basicEngines() {
  const engines = require('./basic.json')
  const ids = defaults.filter(id => id !== 'browser')
  if (!Array.isArray(engines) || engines.length !== ids.length) throw Error('Invalid engine list')
  return ids.map((id, index) => {
    const entry = engines[index]
    if (entry?.id !== id || !nameOK(entry.name) || !template(entry.url) ||
        !/^data:image\/[\w+.-]+;base64,[a-z0-9+/=]+$/i.test(entry.icon))
      throw Error('Invalid search engine ' + id)
    return { id, name: entry.name, url: entry.url, icon: entry.icon }
  })
}

function build({ dir, browser, version = require('../package.json').version, lite = true }) {
  if (!browsers.includes(browser)) throw Error('Unknown browser')
  if (!/^\d+(?:\.\d+){0,3}$/.test(version)) throw Error('Invalid extension version')
  const name = lite ? 'Tablay Lite' : 'Tablay'
  const manifest = {
    manifest_version: 3, name, version,
    description: '极简新标签页，支持自定义搜索、壁纸和搜索引擎标志。',
    permissions: ['search'],
    optional_host_permissions: ['https://api.bing.com/*', 'https://suggestqueries.google.com/*', 'https://suggestion.baidu.com/*'],
    chrome_url_overrides: { newtab: 'index.html' },
    icons: { 16: '16.png', 32: '32.png', 48: '48.png', 128: '128.png' }
  }
  if (browser === 'firefox') {
    manifest.browser_specific_settings = { gecko: {
      id: (lite ? 'tablay-lite' : 'tablay') + '@rei82101105.github.io',
      strict_min_version: '140.0',
      data_collection_permissions: { required: ['searchTerms'], optional: [] }
    } }
  }

  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8')
    .replaceAll('{{name}}', name).replaceAll('{{version}}', version)
    .replaceAll('{{edition}}', lite ? 'lite' : 'core')
  const write = (file, data) => fs.writeFileSync(path.join(dir, file), data)
  const copy = (from, to = from) => fs.copyFileSync(path.join(assets, from), path.join(dir, to))
  fs.mkdirSync(dir, { recursive: true })
  if (!fs.lstatSync(dir).isDirectory() || fs.readdirSync(dir).length) throw Error('Expected empty output directory')
  write('manifest.json', JSON.stringify(manifest, null, 2))
  write('index.html', html)
  write('basic.js', 'const BASIC = ' + JSON.stringify(basicEngines()) + '\n')
  for (const file of [...scripts, ...styles]) {
    const body = fs.readFileSync(path.join(__dirname, file), 'utf8')
    const source = file === 'common.js' ? commonSource(body) : body
    if (file.endsWith('.js')) new Script(source, { filename: file })
    write(file, source)
  }
  for (const file of [...Object.values(manifest.icons), 'Tablay-Original.svg', 'icon-license.txt']) copy(file)
  for (const mark of marks) copy('wordmarks/' + mark, 'wordmark-' + mark)
  return manifest
}

// Both editions embed the same glyphs in common.js, without an extra request.
function commonSource(body) {
  return fs.readFileSync(path.join(__dirname, 'symbols.js'), 'utf8') + '\n' + body
}

module.exports = build
module.exports.commonSource = commonSource
module.exports.basicEngines = basicEngines
if (require.main === module) {
  for (const browser of browsers) {
    const backup = require('./output.cjs').publish(root, ['kernel-dev', browser],
      dir => build({ dir, browser, lite: true }),
      dir => JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).name === 'Tablay Lite')
    if (backup) console.log('旧版目录已完整备份到 ' + backup)
    console.log(browser, require('../package.json').version, 'Tablay Lite')
  }
}
