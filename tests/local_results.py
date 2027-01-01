"""Offline search regressions. Run after the full build with python tests/local_results.py edge."""
import sys

from bookmarks import ROOT, expect, seed, sync_playwright, test_extension, tree


def check(ctx):
    p = ctx.pages[0] if ctx.pages else ctx.new_page()
    p.set_default_timeout(4500)
    errors, requests = [], []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
    p.goto('chrome://newtab/')
    expect(p.locator('body.painted')).to_be_attached()
    assert p.evaluate('ready')
    seed(p)
    p.evaluate("""async () => {
        const [folder]=await chrome.bookmarks.search('测试资料')
        await chrome.bookmarks.create({parentId:folder.id,title:'镜像项目',url:'https://mirror.test/'})
        await chrome.bookmarks.create({parentId:folder.id,title:'资料清单'})
        await chrome.bookmarks.create({parentId:folder.id,title:'隐藏来源目录'})
    }""")
    before = tree(p)
    p.evaluate("""() => {
        const entry=(name,url)=>({uid:Core.uid(),name,url})
        const folder=(name,items)=>({uid:Core.uid(),name,items})
        state.initialized=true
        state.pages.push({uid:Core.uid(),items:[
            folder('藏书', [folder('资料清单', [entry('项目 <img>', 'https://site.test/a')])]),
            entry('镜像项目','https://MIRROR.test'),
            {...folder('私有目录',[entry('私有记录','https://private.test/')]),hidden:'both'},
            {...entry('只在导航显示','https://nav.test/'),hidden:'tablet'}
        ]})
        state.pages[1].items[0].slot=252
        state.layout='tablet'
        // This suite verifies the explicit local-only search path. New
        // extension installs have an independent online completion default.
        state.suggestSource='local'
        state.bookmarks=false
        draw()
        window.queries=[]
        Platform.search=async text=>queries.push(text)
        window.grants=0
        Platform.api.permissions.request=async()=>{grants++;return false}
        window.reads=[]
        const lookup=Platform.api.bookmarks.search
        window.held=new Promise(done=>{window.release=done})
        Platform.api.bookmarks.search=async text=>{
            reads.push(text)
            if(text==='论文索引')await held
            return lookup(text)
        }
    }""")
    hits = p.locator('#suggest .localHit')
    for term in ['私有', '只在导航显示', '论文索引', '私有目录 记录', '私有 private.test']:
        p.fill('#q',term)
        expect(hits).to_have_count(0)
    p.wait_for_timeout(220)
    assert p.evaluate('reads.length') == 0
    for term in ['藏书 项目', 'SITE.test   清单', '资料清单 项目']:
        p.fill('#q',term)
        expect(hits).to_have_count(1)
        expect(hits.locator('span')).to_have_text('项目 <img>')
        expect(hits.locator('small')).to_have_text('第 2 页 / 藏书 / 资料清单')
        expect(hits.locator('img')).to_have_count(0)
        expect(hits).to_have_attribute('title', '第 2 页 / 藏书 / 资料清单\nhttps://site.test/a')
    p.fill('#q','藏书 清单')
    expect(hits).to_have_count(1)
    expect(hits.locator('span')).to_have_text('资料清单')
    p.fill('#q','镜像 藏书')
    expect(hits).to_have_count(0)
    assert p.evaluate('[queries.length,reads.length,grants]') == [0,0,0]
    p.fill('#q','SITE.test')
    expect(hits).to_contain_text('项目 <img>')
    expect(hits.locator('img')).to_have_count(0)
    p.press('#q','Enter')
    assert p.evaluate('queries') == ['SITE.test']
    # An offscreen nested folder should work with pagination, free placement and navigation.
    for layout, snap in [('tablet', True), ('tablet', False), ('directory', True)]:
        p.evaluate("""([layout,snap])=>{
            state.full=false;state.page=0;state.layout=layout;state.snapGrid=snap;draw()
        }""",[layout,snap])
        p.fill('#q','资料清单')
        expect(hits.locator('small')).to_have_text('第 2 页 / 藏书')
        p.press('#q','ArrowDown')
        expect(hits).to_be_focused()
        p.keyboard.press('Enter')
        expect(p.locator('#folderTitle')).to_have_text('资料清单')
        assert p.evaluate('state.full && state.page===1 && opened.name==="资料清单"')
        p.click('#folderClose')
    p.evaluate("()=>{state.layout='directory';state.bookmarks=true;draw()}")
    p.fill('#q','只在导航显示')
    expect(hits).to_have_count(1)
    p.fill('#q','论文索引')
    # Moving over a result should postpone layout changes, not discard a
    # bookmark which arrived while the pointer was over a different row.
    p.locator('.wordLine .result').first.hover()
    p.evaluate("release()")
    p.wait_for_timeout(360)
    expect(hits).to_have_count(0)
    p.locator('#q').hover()
    expect(hits).to_contain_text('书签')
    assert p.evaluate('reads.includes("论文索引") && !grants')
    p.fill('#q','资料清单')
    expect(hits).to_have_count(2)
    expect(hits.nth(1).locator('small')).to_contain_text('测试资料')
    p.fill('#q','实验数据')
    expect(hits).to_contain_text('书签')
    p.press('#q','ArrowDown')
    p.keyboard.press('Enter')
    expect(p.locator('#modal .crumb span')).to_have_text('实验数据')
    expect(p.locator('#modal .shelf a')).to_contain_text('样本记录')
    p.click('#modal #back')
    expect(p.locator('#modal .crumb span')).to_have_text('测试资料')
    p.keyboard.press('Escape')
    p.fill('#q','镜像项目')
    p.wait_for_timeout(300)
    assert p.evaluate("reads.includes('镜像项目')")
    expect(hits).to_have_count(1)
    p.evaluate("""async()=>{
        const [f]=await chrome.bookmarks.search('测试资料')
        state.pages[1].items.push(Core.bookmarkItem({...f,children:[]}))
        reads.length=0
    }""")
    p.fill('#q','测试资料')
    p.wait_for_timeout(300)
    assert p.evaluate("reads.includes('测试资料')")
    expect(hits).to_have_count(1)
    expect(hits.locator('small')).to_have_text('第 2 页')
    p.evaluate("()=>{state.pages[1].items.at(-1).hidden='both'}")
    p.fill('#q','隐藏来源目录')
    p.wait_for_timeout(300)
    expect(hits).to_have_count(0)
    p.evaluate("""async()=>{
        state.pages[1].items.pop()
        const [f]=await chrome.bookmarks.search('测试资料')
        localStorage.setItem(storeKey+'.hiddenBar', JSON.stringify([f.id]))
    }""")
    p.fill('#q','实验数据')
    p.wait_for_timeout(300)
    expect(hits).to_have_count(0)
    p.fill('#q','样本记录')
    p.wait_for_timeout(290)
    assert p.evaluate("reads.includes('样本记录')")
    expect(hits).to_have_count(0)
    p.evaluate("""()=>{
        const check=Platform.api.permissions.contains
        window.restore=()=>{Platform.api.permissions.contains=check}
        Platform.api.permissions.contains=async()=>false
    }""")
    p.fill('#q','仅在其他收藏夹')
    p.wait_for_timeout(240)
    assert p.evaluate("!grants && !reads.includes('仅在其他收藏夹')")
    expect(hits).to_have_count(0)
    p.evaluate("""()=>{
        restore()
        // Full also enables Tiles. Ensure no desktop can contribute a local result.
        for(const desktop of Core.layouts(state))Core.setEnabled(state,desktop.id,false)
        if(Core.layouts(state).length)throw Error('Expected no active desktop')
        draw()
    }""")
    p.fill('#q','资料清单')
    expect(hits).to_have_count(0)
    p.fill('#q','仅在其他收藏夹')
    expect(hits).to_have_attribute('title','https://example.org/other')
    assert tree(p) == before
    assert not requests, requests
    assert not errors, errors
    p.route('https://example.org/other',lambda route:route.fulfill(body='local-only'))
    hits.click()
    p.wait_for_url('https://example.org/other')


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome']:
            with test_extension(pw, ROOT / 'dist' / target) as ctx:
                check(ctx)
            print(target, 'local results OK')
