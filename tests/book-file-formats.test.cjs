const test=require('node:test')
const assert=require('node:assert/strict')
const C=require('../src/core')
const read=(filename,data)=>C.parseBook(filename,data)
test('optional description fields are plain text and never part of the link or name',()=>{
 const expected={title:'主页',url:'https://book.test/',description:'课程 <参考> & 习题'}
 for(const {nodes} of [
  read('links.csv','名称,网址,描述\n主页,https://book.test,课程 <参考> & 习题'),
  read('links.json',JSON.stringify([{...expected,description:' \u202e课程 <参考> & 习题  '}]))
 ]){
  assert.deepEqual(nodes,[expected])
  const html=C.exportBook(nodes)
  assert(html.includes('<DT><A HREF="https://book.test/">主页</A>'))
  assert(html.includes('<DD>课程 &lt;参考&gt; &amp; 习题'))
 }
})
test('Chromium, Firefox and exported arrays pass only sanitized titles and absolute web addresses',()=>{
 const result=read('测试.json',JSON.stringify({roots:{bookmark_bar:{name:'栏',children:[
  {id:'12',name:'test',url:'https://example.org',icon:'https://external.invalid/t',hidden:true},
  {url:'javascript:void(0)'},{url:'file:///path'}, {url:'https://a:pass@host.test'},
  {title:'子目录',children:[{title:'abc',uri:'https://nested.test/'}]}
 ]}}}))
 assert.equal(result.skipped,3)
 assert.equal(result.name,'测试')
 assert.deepEqual(result.nodes,[{title:'栏',children:[{title:'test',url:'https://example.org/'},
  {title:'子目录',children:[{title:'abc',url:'https://nested.test/'}]}]}])
 const ordinary=read('Untitled.json','[{"title":"","url":"HTTPS://a.test"}]')
 assert.deepEqual(ordinary.nodes,[{title:'a.test',url:'https://a.test/'}])
 assert.throws(()=>read('bad.json','{"roots":'))
 assert.throws(()=>read('bad.json','[{"url":"data:text/html,oops"}]'))
})
test('quoted CSV, Chinese headers, repeated links and paths survive import',()=>{
 const {nodes,skipped}=read('list.csv','名称,网址,文件夹\r\n"一, ""甲""",https://a.test,开发/文档\r\n"换\n行",https://a.test,开发/文档\r\n坏地址,file:///d:,开发')
 const index=C.indexBook(nodes)
 assert.equal(index.links,2)
 assert.equal(index.repeats,1)
 assert.equal(index.folders,2)
 assert.equal(skipped,1)
 assert.equal(index.rows[2].node.title,'一, "甲"')
 assert.equal(index.rows[3].node.title,'换 行')
 assert.equal(index.rows[2].path,'开发 / 文档')
 assert.throws(()=>read('bad.csv','标题,链接\n"A,https://example.org'))
})
test('nested Markdown headings, text URLs and roundtrip HTML escape untrusted names',()=>{
 const result=read('links.md','# 工具\n## 设计\n- [one](https://example.org/a_(b))\n- [two <tag>](https://example.org/?a=1&b=2 "标题")\n![image](https://img.test/)\n~~~\n[example](https://example.test/)\n~~~')
 const index=C.indexBook(result.nodes)
 assert.equal(index.links,2)
 assert.equal(index.rows[2].node.url,'https://example.org/a_(b)')
 assert.equal(index.rows[3].path,'工具 / 设计')
 const html=C.exportBook(result.nodes)
 assert(html.includes('two &lt;tag&gt;')&&!html.includes('<tag>'))
 assert(html.includes('a=1&amp;b=2'))
 assert.equal(C.indexBook(read('plain.txt','https://a.test\nhttps://b.test 书名').nodes).links,2)
 assert.throws(()=>read('x.txt','nothing'))
})
