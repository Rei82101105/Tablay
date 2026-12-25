"""Exercise Via bookmark transfer in an offline, disposable Android-sized context."""
from pathlib import Path
import sys
from directory import ROOT, expect, open_page, sync_playwright

FILE = '''<!DOCTYPE NETSCAPE-Bookmark-file-1>
<TITLE>Bookmarks</TITLE>
<DL><p>
    <DT><H3>测试 &amp; 文档</H3>
    <DL><p>
        <DT><A HREF="https://example.org/?a=1&amp;b=2">&lt;标题&gt; &amp; "书签"</A>
        <DT><A HREF="https://example.org/?a=1&amp;b=2">重复</A>
        <DT><H3>子目录</H3></DT>
        <DL><p>
            <DT><A HREF="https://example.com">主页</A>
            <DT><A HREF="javascript:alert(0)">拒绝</A>
            <DT><A HREF="https://u:p@example.net">拒绝</A>
            <DT><A HREF="file:///data/secret">拒绝</A>
        </DL>
    </DL>
    <DT><A HREF="https://www.google.com">Google</A>
</DL>'''
NEW = FILE.replace('主页</A>', '主页</A>\n<DT><A HREF="https://test.example/">新项</A>')

def test(pw, file):
    browser = pw.chromium.launch(channel='msedge')
    ctx = browser.new_context(viewport={'width':360,'height':800}, is_mobile=True, has_touch=True,
                              offline=True, accept_downloads=True, reduced_motion='reduce')
    p, errors = open_page(ctx, file.as_uri())
    p.evaluate("()=>view(true,'directory')")
    p.evaluate("ViaBookmarks.open()")
    expect(p.locator('#viaOpenBookmarks')).to_be_visible()
    assert p.evaluate("content.scrollWidth<=content.clientWidth")
    old = p.evaluate("state.pages")
    bar = 'state.pages.find(x=>x.toolbar).items'
    def upload(html):
        p.locator('#viaFile').set_input_files({'name':'test.html','mimeType':'text/html','buffer':html.encode()})
        expect(p.locator('#viaImport')).to_be_enabled()
    def note(text):
        expect(p.locator('#viaStatus')).to_contain_text(text)
    upload(FILE)
    note('新增 3 个网站、2 个文件夹')
    assert p.evaluate("state.layout==='directory' && current().toolbar")
    assert p.evaluate("state.pages.filter(x=>!x.toolbar)")==old
    imported=p.evaluate(bar)
    assert imported[0]['name']=='测试 & 文档'
    assert imported[0]['items'][0]['name']=='<标题> & "书签"'
    assert len(imported[0]['items'][1]['items'])==1
    upload(FILE)
    note('没有新增书签')
    assert p.evaluate(bar)==imported
    p.locator('#viaUndo').tap()
    assert p.evaluate('state.pages')==old
    upload(FILE)
    note('新增 3 个网站')
    p.evaluate("()=>{current().items[0].name='保留重命名';draw()}")
    p.reload()
    p.wait_for_function('ready')
    p.evaluate("ViaBookmarks.open()")
    upload(NEW)
    note('新增 1 个网站、0 个文件夹')
    assert p.evaluate(bar)[0]['name']=='保留重命名'
    unchanged=p.evaluate('saved')
    upload('<DL><DT><a href="data:,1">Bad</a></DL>')
    note('未找到')
    upload('<DL><DT><H3>深层</H3>'*12+'<DL><DT><A HREF="https://test.example/">test</A></DL>'+'</DL>'*12)
    note('超过 11 层')
    assert p.evaluate('saved')==unchanged
    assert p.locator('#viaScope').input_value()=='bar'
    with p.expect_download() as promise:
        p.locator('#viaExport').tap()
    html=promise.value.path().read_text(encoding='utf-8')
    assert html.count('<A HREF=')==4
    assert '&lt;标题&gt;' in html and 'a=1&amp;b=2' in html and 'javascript:' not in html
    upload(html)
    note('没有新增书签')
    assert p.evaluate('saved')==unchanged
    p.evaluate("""()=>{
        window.originalWrite=Storage.prototype.setItem
        Storage.prototype.setItem=function(key,value){
            if(key===storeKey)throw new Error('quota')
            return originalWrite.call(this,key,value)
        }
    }""")
    upload(FILE.replace('https://example.com','https://more.example'))
    note('无法保存')
    assert p.evaluate("saved===localStorage.getItem(storeKey) && !JSON.stringify(state).includes('more.example')")
    p.evaluate("()=>{Storage.prototype.setItem=window.originalWrite}")
    p.evaluate("()=>view(true,'tablet')")
    p.evaluate("ViaBookmarks.open()")
    assert p.evaluate(bar)[0]['items'][1]['items'][1]['name']=='新项'
    assert not errors,errors
    browser.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        test(pw,Path(sys.argv[1]).resolve() if len(sys.argv)>1 else ROOT/'dist/via/Tablay.html')
        print('Via bookmark transfer OK')
