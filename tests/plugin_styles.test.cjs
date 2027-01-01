const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const groups = require('../tools/styles.cjs')

const markers = {
  tiles: ['#tileStart', '.startPanes', '--start-width', '.rangeReset'],
  community: ['.communityDesktop'],
  workspace: ['.localHit', '.pendingIcon'],
  desktops: ['#desktopShortcut', '#layoutStyles', '#modeMenu svg+svg{'],
  folders: ['#dirMenu', '#folderLayer', '#copyFolders', '.catalogTools', '#hiddenPanel'],
  full: ['#pager', '#pages', '.addSheet', '#gridControls', '.miniCalendar', '.calendarCard', '.view-full'],
  directory: ['#directory', '.dirLinks', '.dirResize', '#navWidth', '[name=directoryStyle]'],
  bar: ['#dirLive', '.barCopy'],
  bookmarks: ['#bookmarkPanel', '.barWelcome', '#originalList', '.bookmark .name'],
  omni: ['.groupHit', '#suggestTabs', '.tabIntro', '#sidebarNote', '.view-omni', '#tablay-omnisearch', '#choices'],
  clock: ['#clock', '.miniClock', '.clockFont', '--time-face']
}
const plugins = ['full','directory','clock','bookmarks','omni','wallpaper','wallengine','tiles']
const read = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8')

test('style groups keep the original core entry and use independent sheets with safe, unique paths', () => {
  assert.deepEqual(Object.keys(groups), ['style.css','studio.css','minimal.css','suggestions.css'])
  const seen = new Set()
  for (const [name, parts] of Object.entries(groups)) {
    const core = name==='studio.css' ? ['kernel/materials.css','kernel/fields.css','kernel/flyouts.css','kernel/studio.css','kernel/motion.css','src/studio.css'] : name==='suggestions.css' ? ['kernel/' + name, 'src/' + name] : ['src/' + name]
    assert.deepEqual(parts.filter(p => !p.when).map(p => p.file), core)
    assert.deepEqual(parts.slice(0, core.length), core.map(file => ({file})))
    for (const {file, when} of parts) {
      assert.match(file, /^(?:kernel|src|plugins)\/(?:[\w-]+\/)*[\w-]+\.css$/)
      assert.ok(!seen.has(file), file)
      seen.add(file)
      if (when) assert.ok(Object.hasOwn(markers, when) || plugins.includes(when), when)
      const css = read(file)
      assert.ok(css.trim())
      assert.equal(css.split('{').length, css.split('}').length, file)
      assert.doesNotMatch(css, /@import\b/)
    }
  }
})

test('all build paths share a single menu and popover definition', () => {
  const common = read('kernel/flyouts.css')
  assert.ok(require('../kernel/build.cjs').settingsSource('').includes(common))
  assert.ok(groups['studio.css'].some(({file,when}) => !when && file==='kernel/flyouts.css'))
  for (const marker of ['#deskMenu{', 'button.localAction:popover-open{', '#cornerSettings::before{']) {
    assert.ok(common.includes(marker),marker)
    for (const file of ['src/style.css','kernel/style.css']) assert.ok(!read(file).includes(marker),file+' '+marker)
  }
})

test(`all ${2 ** plugins.length} selections include only CSS owned by the selected plugins and their shared views`, () => {
  const parts = Object.values(groups).flat().map(({file, when}) => ({when, css: read(file)}))
  for (let mask=0; mask<2**plugins.length; mask++) {
    const enabled = new Set(plugins.filter((_, i) => mask & (1 << i)))
    if (enabled.has('tiles')) enabled.add('community')
    if (enabled.has('full') || enabled.has('directory')) enabled.add('folders')
    if (enabled.has('folders') || enabled.has('community')) enabled.add('desktops')
    if (enabled.has('desktops') || enabled.has('bookmarks')) enabled.add('workspace')
    if (enabled.has('bookmarks') && enabled.has('directory')) enabled.add('bar')
    const css = parts.filter(part => !part.when || enabled.has(part.when)).map(part => part.css).join('\n')
    for (const [owner, selectors] of Object.entries(markers)) {
      for (const token of selectors) {
        assert.equal(css.includes(token), enabled.has(owner), token + ' / ' + [...enabled].join(','))
      }
    }
    for (const token of ['#cornerSettings', '.miniSearch', '.miniBrand', '.sizeEdge', '#studioContent',
      '#engineRow', '#suggest', '.wallGrid', '#deskMenu', '.backupActions button>svg+svg:last-child']) assert.ok(css.includes(token), token)
  }
})
