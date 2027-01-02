const test=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const Core=require('../kernel/core')

const catalog=readFileSync(require.resolve('../kernel/i18n-en.js'),'utf8')
const runtime=readFileSync(require.resolve('../kernel/i18n.js'),'utf8')
const create=(navigator={language:'zh-CN',languages:['zh-CN']})=>
 runInNewContext(catalog+'\n'+runtime+'\n;I18n',{navigator})

test('language preference defaults to the system and round-trips through storage',()=>{
 const initial=Core.initial()
 assert.equal(initial.language,'system')
 for(const language of ['system','zh','en']){
  const restored=Core.validate({...initial,language},{})
  assert.equal(restored.language,language)
  assert.equal(JSON.parse(Core.backupText(restored)).language,language)
 }
 assert.throws(()=>Core.validate({...initial,language:'fr'},{}))
})

test('language resolution supports system, Chinese and English explicitly',()=>{
 assert.equal(create({language:'en-US',languages:['en-US','zh-CN']}).resolve('system'),'en')
 assert.equal(create({language:'zh-TW',languages:['zh-TW','en-US']}).resolve('system'),'zh')
 assert.equal(create({language:'zh-CN'}).resolve('system'),'zh')
 assert.equal(create({language:'fr-FR'}).resolve('system'),'en')
 assert.equal(create({language:'en-US'}).resolve('zh'),'zh')
 assert.equal(create({language:'zh-CN'}).resolve('en'),'en')
})

test('English catalog covers common settings and count phrases while preserving user text',()=>{
 const I18n=create({language:'en-US'})
 I18n.apply('system')
 assert.equal(I18n.language,'en')
 assert.equal(I18n.text('设置'),'Settings')
 assert.equal(I18n.text('搜索联想'),'Search suggestions')
 assert.equal(I18n.text('界面语言'),'Interface language')
 assert.equal(I18n.text('跟随系统'),'Follow system')
 assert.equal(I18n.text('未找到相关设置'),'No matching settings')
 assert.equal(I18n.text('第 3 页'),'Page 3')
 assert.equal(I18n.text('已选 12 项'),'12 selected')
 assert.equal(I18n.text('已移动到用户文件夹'),'已移动到用户文件夹')
 assert.equal(I18n.month(0,true),'Jan')
 assert.equal(I18n.weekday(0),'Sunday')
 assert.equal(I18n.weekday(0,true),'Sun')
 I18n.apply('zh')
 assert.equal(I18n.language,'zh')
 assert.equal(I18n.text('设置'),'设置')
 assert.equal(I18n.month(0),'1月')
 assert.equal(I18n.weekday(0),'星期日')
 assert.equal(I18n.weekday(0,true),'日')
})

test('the English catalog contains usable, non-empty translations',()=>{
 const en=runInNewContext(catalog+'\n;TABLAY_EN',{})
 const keys=['设置','取消','搜索','主页外观','基础搜索','数据与备份','界面语言','跟随系统','简体中文','跟随系统']
 for(const key of keys)assert.ok(typeof en[key]==='string'&&en[key].trim(),key)
 assert.equal(en['搜索联想'],'Search suggestions')
 assert.equal(en['撤销'],'Undo')
})
