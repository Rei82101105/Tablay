const test=require('node:test')
const assert=require('node:assert/strict')
const Core=require('../src/core.js')

const link=(title,url='https://test.example/',description)=>({title,url,...description&&{description}})
const index=Core.indexBook([{
 title:'编程',children:[{
  title:'入门资料',children:[
   link('知识库','https://docs.example/a','Python 入门教程'),
   link('教程 · Python 速查'),
   link('Python教程中文'),
   link('Ｐｙｔｈｏｎ 教程'),
   link('Python','https://test.example/','速查 教程'),
   link('Python 教程'),
   link('镜像','https://docs.example/python/教程.html'),
   link('字典','https://docs.example/%E8%AF%8D%E5%85%B8.html')
  ]
 }]
}])
const find=text=>index.find(text).map(row=>row.node.title)

test('the score uses direct names, descriptions and all words before folder context',()=>{
 assert.deepEqual(find('Python 教程'),[
  'Ｐｙｔｈｏｎ 教程','Python 教程','教程 · Python 速查','Python教程中文','镜像','知识库','Python'
 ])
 assert.deepEqual(find('速查 教程'),['教程 · Python 速查','Python'])
 assert.deepEqual(find('编程/资料/镜像'),['镜像'])
 assert.deepEqual(find('入门资料 docs.example 词典'),['字典'])
 assert.deepEqual(find('编程 教程 速查'),['教程 · Python 速查','Python'])
})
test('a folder path alone does not flood the result list',()=>{
 assert.deepEqual(find('编程'),['编程'])
 assert.deepEqual(find('编程 资料'),['入门资料'])
 assert.deepEqual(find('编程/资料/不存在'),[])
 assert.deepEqual(find('HTTPS://docs.example/a'),['知识库'])
 assert.deepEqual(find('   '),['编程'])
})
test('mixed Chinese and Latin boundaries work with full width forms and no spaces',()=>{
 assert.deepEqual(find('ｐＹｔｈｏＮ教程').slice(0,2),['Python教程中文','教程 · Python 速查'])
 assert.deepEqual(find('ＤｏＣｓ．ＥｘＡｍＰｌＥ知识库'),['知识库'])
 assert.ok(Core.localQuery('C++入门').rank('入门笔记 C++')<Infinity)
 assert.equal(Core.localQuery('C++入门').rank('入门笔记 C'),Infinity)
})
test('a library name is a refinement only and browser URLs keep their protocols',()=>{
 const row=index.rows.find(x=>x.node.title==='知识库')
 assert.equal(index.score(row,Core.localQuery('个人资料'),'个人资料'),Infinity)
 assert.ok(index.score(row,Core.localQuery('个人资料 python'),'个人资料')<Infinity)
 assert.equal(Core.localQuery('http://docs.example').rank('书签','https://docs.example/'),Infinity)
 assert.ok(Core.localQuery('docs.example').rank('书签','https://docs.example/')<Infinity)
})
