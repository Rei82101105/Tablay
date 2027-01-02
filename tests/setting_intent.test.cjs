const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const controls = vm.createContext({I18n:{text:value=>value}})
vm.runInContext(fs.readFileSync(path.join(__dirname,'../kernel/controls.js'),'utf8'), controls)
const {settingMatches} = controls

function results(word, section, paths) {
  return Array.from(settingMatches(word, section, paths).sort((a,b) => a[2]-b[2]), row => row[1])
}

test('a category heading cannot turn an unrelated checkbox into a backup action', () => {
  const paths = [
    ['允许重复网址','#repeat','收藏 桌面'],
    ['导出配置','#export','备份桌面']
  ]
  assert.deepEqual(results('备份 桌面','数据与备份',paths), ['#export'])
  assert.deepEqual(results('默认 主页','主页外观',[['壁纸','#photo','默认壁纸']]), [])
})

test('task phrases combine a complete verb and its object without matching scraps of words', () => {
  const paths = [['时间卡片','#clock','日期 时钟'],['磁贴','#art','视频 动画']]
  assert.deepEqual(results('视频磁贴','外观',paths), ['#art'])
  assert.deepEqual(results('磁贴 视频','外观',paths), ['#art'])
  assert.deepEqual(results('时间动画','外观',paths), [])
  assert.deepEqual(results('频磁','外观',paths), [])
  assert.deepEqual(results('','外观',paths), [])
})

test('aliases beat partial titles, exact titles still win, and mixed-width shortcuts work', () => {
  const paths = [
    ['添加桌面入口','#shortcut','入口'],
    ['主页选择','#home','桌面 Ctrl Win'],
    ['桌面','#desktop','位置']
  ]
  assert.deepEqual(results('桌面','首页',paths),['#desktop','#home','#shortcut'])
  assert.deepEqual(results('ＣＴＲＬ + Win','首页',paths),['#home'])
})
