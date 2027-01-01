"""Directory UI and live toolbar. All browser writes use a disposable extension fixture."""
import sys
from playwright.sync_api import expect, sync_playwright
from integration import ROOT, isolated
from bookmarks import test_extension, seed, tree


def drop(p, a, b, fraction=.85):
    r=a.bounding_box()
    t=b.bounding_box()
    p.mouse.move(r['x']+19,r['y']+12)
    p.mouse.down()
    p.mouse.move(r['x']+28,r['y']+13,steps=3)
    p.mouse.move(t['x']+t['width']*fraction,t['y']+16,steps=9)
    p.mouse.move(t['x']+t['width']*fraction+1,t['y']+16)
    p.mouse.up()


def open_page(ctx,url):
    p=ctx.pages[0] if ctx.pages else ctx.new_page()
    p.set_default_timeout(4500)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.goto(url)
    expect(p.locator('body.painted')).to_be_attached()
    assert p.evaluate('ready')
    return p,errors


def command(p,name,target=None):
    if target is None:
        p.locator('.dirBar').click(button='right',position={'x':3,'y':3})
    else:
        target.click(button='right')
    p.locator('#dirMenu').get_by_text(name,exact=True).click()


def layouts(ctx,url):
    p,errors=open_page(ctx,url)
    p.evaluate("async()=>{await view(true,'directory')}")
    panel=p.locator('#directory')
    expect(panel).to_have_attribute('data-style','rows')
    before=p.evaluate('state.pages')
    group=p.locator('.groupLine').first
    group.locator('.dirFold').click()
    expect(group.locator('.dirLinks')).to_be_hidden()
    field=p.locator('.dirControls input')
    field.fill('github')
    expect(group.locator('a:visible').first).to_contain_text('GitHub')
    for title,style in [('分组平铺','groups'),('双栏卡片','cards'),('图标平铺','icons'),('经典横排','rows')]:
        p.click('.dirStyle')
        p.locator('#dirMenu').get_by_text(title,exact=True).click()
        expect(panel).to_have_attribute('data-style',style)
        expect(field).to_have_value('github')
        assert p.evaluate('state.pages')==before
        assert p.evaluate("Core.validate(state,TARGET_INDEX).directoryStyle")==style
    field.fill('invalid.no-results/')
    expect(p.locator('.dirEmpty')).to_be_visible()
    field.press('Escape')
    expect(group.locator('.dirLinks')).to_be_hidden()
    group.locator('.dirFold').click()
    p.locator('.dirFoldAll').click()
    expect(p.locator('.dirLinks:visible')).to_have_count(0)
    p.locator('.dirFoldAll').click()
    expect(group.locator('.dirLinks')).to_be_visible()
    for style in ['groups','cards','rows','icons']:
        p.evaluate("settings('directory')")
        p.locator('[name=directoryStyle][value='+style+']').check()
        p.click('#studioClose')
        expect(panel).to_have_attribute('data-style',style)
        for width in [320,390,740,1024,1440]:
            p.set_viewport_size(dict(width=width,height=850))
            assert p.evaluate("""()=>Array.from(document.querySelectorAll('.dirList,.dirBar,.groupLine,.dirLinks'))
              .every(n=>n.scrollWidth<=n.clientWidth+1)"""),(style,width)
        assert p.evaluate('state.pages')==before
    p.reload()
    expect(panel).to_have_attribute('data-style','icons')
    assert p.evaluate('state.pages')==before
    expect(p.locator('.dirHeading').first).to_be_visible()
    assert not errors,errors


def local(ctx,url):
    p,errors=open_page(ctx,url)
    p.evaluate("async()=>{state.layout='directory';await view(true)}")
    links=p.locator('.dirLinks .siteLink')
    expect(links.first).to_have_text('GitHub')
    expect(p.locator('.dirLabel strong')).to_have_text('网址')
    expect(p.locator('.groupLine').first).to_contain_text('维基百科')
    expect(p.locator('#dirAddSite,#dirAddFolder,#dirNewPage,.dirInlineAdd,.dirTools,.dirCell')).to_have_count(0)
    p.locator('.dirLinks .siteLink').first.click(button='right')
    p.locator('#dirMenu').get_by_text('添加到其他文件夹',exact=True).click()
    folders=p.locator('#copyFolders label')
    expect(folders.first).to_contain_text('已有 1 份')
    folders.first.click()
    folders.nth(1).click()
    p.click('#ok')
    assert p.evaluate("foldersOn(current()).slice(0,2).map(p=>p.items.filter(x=>x.name==='GitHub').length)") == [2,1]
    drop(p,links.first,links.nth(2))
    expect(links.nth(2)).to_have_text('GitHub')
    p.reload()
    expect(links.nth(2)).to_have_text('GitHub')
    drop(p,links.nth(2),links.first,.1)
    expect(links.first).to_have_text('GitHub')
    drop(p,links.nth(2),p.locator('.dirHeading').first,.5)
    expect(p.locator('.groupLine').nth(1)).to_contain_text('知乎')
    p.keyboard.press('Control+z')
    expect(links.nth(2)).to_have_text('知乎')
    drop(p,links.first,p.locator('button[data-page="1"]'),.5)
    expect(p.locator('.dirBar .active')).to_contain_text('第 2 页')
    assert p.evaluate('current().items.at(-1).name')=='GitHub'
    p.keyboard.press('Control+z')
    expect(links.first).to_have_text('GitHub')
    command(p,'新建页')
    expect(p.locator('.dirBar .active')).to_contain_text('第 3 页')
    command(p,'添加网址')
    p.fill('#url','example.org/foo')
    p.press('#url','Enter')
    expect(links.first).to_have_attribute('href','https://example.org/foo')
    p.evaluate("settings('data')")
    setting=p.locator('[data-toggle=allowRepeats]')
    expect(setting).to_be_checked()
    setting.uncheck()
    p.click('#studioClose')
    command(p,'添加网址')
    p.fill('#url','example.org/foo')
    p.click('#ok')
    expect(p.locator('#error')).to_have_text('此位置已有该网址')
    p.keyboard.press('Escape')
    expect(links).to_have_count(1)
    command(p,'新建文件夹')
    p.fill('#title','测试目录')
    p.click('#ok')
    command(p,'添加网址',p.locator('.dirHeading').last)
    p.fill('#url','example.org')
    p.click('#ok')
    assert p.evaluate("current().items[1].items[0].url")=='https://example.org/'
    p.locator('.dirHeading').click(button='right')
    expect(p.locator('#dirMenu')).to_contain_text('新建子文件夹')
    p.keyboard.press('Escape')
    expect(p.locator('#dirMenu')).to_be_hidden()
    for selector in ['#clock','.dirBar','.dirList','.groupLine','#go','#cornerSettings']:
        assert p.eval_on_selector(selector,"el=>!el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))"), selector
    p.keyboard.press('Escape')
    assert p.eval_on_selector('#q',"el=>el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))")
    p.evaluate("""()=>{for(let i=0;i<35;i++)current().items.push({uid:Core.uid(),name:'Folder '+i,items:[]});draw()}""")
    for width in (1440,390):
        p.set_viewport_size(dict(width=width,height=720))
        p.wait_for_timeout(220)
        p.eval_on_selector('.dirList','el=>el.scrollTop=el.scrollHeight')
        assert p.evaluate("""()=>{
            const d=$('#directory').getBoundingClientRect(),s=$('.dirList'),r=s.getBoundingClientRect()
            return s.scrollTop>0&&r.right<d.right&&r.bottom<d.bottom&&$('.dirBar').getBoundingClientRect().top>=d.top&&s.scrollWidth===s.clientWidth
        }""")
    assert not errors,errors


def browser(ctx):
    p,errors=open_page(ctx,'chrome://newtab/')
    seed(p)
    p.evaluate("()=>{state.menuItems.push('connectToolbar');draw()}")
    start=tree(p)
    p.mouse.click(8,80,button='right')
    p.click('#connectToolbar')
    expect(p.locator('#dirLive.active')).to_be_visible()
    expect(p.locator('.dirPath')).to_have_count(0)
    p.locator('.dirHeading').first.click()
    p.locator('.dirPath button').click()
    expect(p.locator('.dirPath')).to_have_count(0)
    for mode in ('tablet', 'directory'):
        p.mouse.click(8,80,button='right')
        p.click('#deskModes')
        p.click(f'[data-view-mode={mode}]')
        expect(p.locator('#pages' if mode == 'tablet' else '#directory')).to_be_visible()
    expect(p.locator('#dirLive.active')).to_be_visible()
    p.click('#dirLive')
    expect(p.locator('#dirLive.active')).to_be_visible()
    for title in ['分组平铺','双栏卡片','图标平铺','经典横排']:
        p.click('.dirStyle')
        p.locator('#dirMenu').get_by_text(title,exact=True).click()
        expect(p.locator('#dirLive.active')).to_be_visible()
        assert tree(p)==start
    expect(p.locator('.dirBar nav button')).to_have_count(0)
    command(p,'新建页')
    expect(p.locator('.dirBar nav button')).to_have_text('第 1 页')
    command(p,'删除页面')
    if p.locator('#confirmPage').is_visible():
        expect(p.locator('#pageSummary')).to_contain_text('组件')
        p.click('#confirmPage')
    expect(p.locator('#dirLive.active')).to_be_visible()
    p.reload()
    expect(p.locator('#dirLive.active')).to_be_visible()
    expect(p.locator('.dirBar nav button')).to_have_count(0)
    assert tree(p)==start
    initial=p.evaluate('state.pages')
    p.evaluate("""async()=>{
        const bar=Core.toolbar((await chrome.bookmarks.getTree())[0])
        for(const title of ['A','B','C'])
          await chrome.bookmarks.create({parentId:bar.id,title,url:'https://example.org/'+title})
    }""")
    def link(name):
        return p.locator('.dirLinks .siteLink').filter(has_text='').get_by_text(name,exact=True).locator('..')
    expect(link('C')).to_be_visible()
    expect(p.locator('.groupLine').first).to_contain_text('C')
    expect(p.locator('.dirBar nav [data-page]')).to_have_count(0)
    def order():
        return p.evaluate("async()=> (await chrome.bookmarks.getChildren(Core.toolbar((await chrome.bookmarks.getTree())[0]).id)).map(n=>n.title).slice(-3)")
    original=tree(p)
    p.mouse.click(8,80,button='right')
    p.click('#editMode')
    link('A').click(button='right')
    expect(p.locator('#layoutActions [data-remove=icon]')).to_have_count(0)
    p.locator('#layoutActions').get_by_text('在此布局隐藏',exact=True).click()
    expect(link('A')).to_have_count(0)
    assert tree(p)==original
    p.click('#editWidgets')
    p.locator('#layoutActions button').filter(has_text='恢复图标').click()
    p.locator('#layoutActions [data-restore]').filter(has_text='A').click()
    expect(link('A')).to_be_visible()
    assert tree(p)==original
    p.click('#doneEditing')
    drop(p,link('A'),link('C'))
    p.wait_for_timeout(300)
    assert order()==['B','C','A'],order()
    drop(p,link('A'),link('B'),.08)
    p.wait_for_timeout(300)
    assert order()==['A','B','C'],order()
    link('A').click(button='right')
    p.locator('#dirMenu').get_by_text('添加到其他文件夹',exact=True).click()
    p.locator('#copyFolders label').first.click()
    p.click('#ok')
    expect(link('A')).to_have_count(2)
    link('A').last.click(button='right')
    p.locator('#dirMenu').get_by_text('添加到其他文件夹',exact=True).click()
    p.locator('#copyFolders label').first.click()
    p.click('#ok')
    expect(link('A')).to_have_count(3)
    drop(p,link('C'),p.locator('.dirHeading').first,.5)
    expect(p.locator('.groupLine').nth(1)).to_contain_text('C')
    assert p.evaluate("async()=> (await chrome.bookmarks.search({title:'C'}))[0].parentId===(await chrome.bookmarks.search({title:'测试资料'}))[0].id")
    drop(p,link('C'),link('B'))
    p.wait_for_timeout(250)
    assert order()==['A','B','C'],order()
    command(p,'添加网址')
    p.fill('#url','test.invalid')
    p.click('#ok')
    expect(link('test.invalid')).to_be_visible()
    link('test.invalid').click(button='right')
    p.locator('#dirMenu').get_by_text('编辑网址',exact=True).click()
    p.fill('#title','Changed')
    p.click('#ok')
    expect(link('Changed')).to_be_visible()
    link('Changed').click(button='right')
    p.locator('#dirMenu').get_by_text('编辑网址',exact=True).click()
    p.fill('#title','Local')
    p.evaluate("""async()=>{const [b]=await chrome.bookmarks.search({title:'Changed'})
      await chrome.bookmarks.update(b.id,{title:'Remote'})}""")
    expect(link('Remote')).to_have_count(1)
    p.click('#ok')
    expect(p.locator('[data-browser-write]')).to_contain_text('已变化')
    p.keyboard.press('Escape')
    expect(link('Local')).to_have_count(0)
    link('Remote').click(button='right')
    p.locator('#dirMenu').get_by_text('从浏览器删除').click()
    p.click('#removeOriginal')
    expect(link('Remote')).to_have_count(0)
    assert p.evaluate('state.pages')==initial
    p.reload()
    p.click('#dirLive')
    expect(link('A')).to_have_count(3)
    p.click('#dirLive',button='right')
    p.get_by_text('断开同步',exact=True).click()
    expect(p.locator('.dirPath')).to_have_count(0)
    assert order()==['A','B','C']
    p.mouse.click(8,80,button='right')
    p.click('#connectToolbar')
    expect(link('A')).to_have_count(3)
    before=tree(p)
    p.evaluate("()=>{state.bookmarkRepeats=false;draw()}")
    command(p,'添加网址')
    p.fill('#url','example.org/A')
    p.click('#ok')
    expect(p.locator('[data-browser-write]')).to_have_text('此位置已有该网址')
    p.keyboard.press('Escape')
    assert tree(p)==before
    p.evaluate("()=>{Core.setInstalled(state,'bookmarks',false);draw()}")
    p.wait_for_function("typeof ready!=='undefined' && ready && !feature('bookmarks')")
    expect(p.locator('#dirLive')).to_have_count(0)
    assert p.evaluate("typeof LiveBar==='undefined'")
    assert tree(p)==before
    assert not errors,errors


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome','firefox','extension','live']:
            if target in ('live','live-edge'):
                package,channel=('edge','msedge') if target=='live-edge' else ('chrome','chromium')
                with test_extension(pw,ROOT/'dist'/package,channel) as ctx:
                    browser(ctx)
            else:
                with isolated(pw,target,ROOT/'dist') as (ctx,url):
                    local(ctx,url)
                with isolated(pw,target,ROOT/'dist') as (ctx,url):
                    layouts(ctx,url)
            print(target,'directory OK')
