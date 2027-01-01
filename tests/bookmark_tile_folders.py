"""Use a temporary bookmark bar to check local tile names, folders and source updates."""
import sys
from bookmarks import ROOT, expect, sync_playwright, test_extension, tree
from tile_drag_workflow import center, pin, rename, settle, start

def run(ctx, url, capture):
    p=ctx.new_page()
    p.set_default_timeout(5500)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.goto(url)
    p.wait_for_function('ready')
    ids=p.evaluate("""async () => {
        if(location.protocol!=='chrome-extension:'||!chrome.runtime.getManifest().permissions.includes('bookmarks'))
            throw Error('Only run on an isolated, pre-authorized test fixture')
        const [root]=await chrome.bookmarks.getTree()
        const bar=root.children.find(n=>n.folderType==='bookmarks-bar'||n.id==='1')
        const ids={}
        for(const [title,url] of [
            ['GitHub','https://github.com/'], ['MDN Web Docs','https://developer.mozilla.org/'],
            ['Stack Overflow','https://stackoverflow.com/'], ['开发工具'], ['学习资料'],
            ['维基百科','https://zh.wikipedia.org/'], ['哔哩哔哩','https://www.bilibili.com/'],
            ['豆瓣','https://www.douban.com/'], ['阅读清单'], ['设计灵感'],
            ['Gmail','https://mail.google.com/'], ['YouTube','https://www.youtube.com/'],
            ['知乎','https://www.zhihu.com/'], ['工作文档'], ['旅行计划'], ['常用工具']
        ]){
            const entry=await chrome.bookmarks.create({parentId:bar.id,title,...(url?{url}:{})})
            ids[title]=entry.id
        }
        await chrome.bookmarks.create({parentId:ids['开发工具'],title:'npm',url:'https://www.npmjs.com/'})
        return ids
    }""")
    original=tree(p)
    p.evaluate("async()=>{await view(true,'tablet');settings('bookmarks')}")
    p.locator('.copyOnly').click()
    p.locator('#bookmarkAll').check()
    p.locator('#previewSource').click()
    p.locator('#applySource').click()
    expect(p.locator('#modal')).to_be_hidden()
    if capture:
        p.mouse.move(1,1)
        p.evaluate("()=>{document.activeElement?.blur(); content.scrollTop=0}")
        p.wait_for_function("document.querySelectorAll('#bookmarkPanel .shelf .bookmark').length>=16")
        p.locator('#studio').screenshot(path=str(ROOT/'dist'/'bookmarks-doc.png'))
    p.evaluate("async()=>{if(studio.open)closeStudio();state.tileDesktopPinned=true;await view(true,'tiles')}")
    expect(pin(p,'GitHub')).to_be_visible()
    settle(p)
    rename(p,pin(p,'GitHub'),'代码托管')
    x,y=center(pin(p,'MDN Web Docs'))
    start(p,'代码托管',(x+20,y+5))
    expect(p.locator('.t-board .t-pin.t-join')).to_have_count(1)
    expect(p.locator('.t-join-hint')).to_have_count(0)
    if capture:
        box=p.locator('.t-board .t-grid').first.bounding_box()
        clip=dict(x=box['x']-12,y=box['y']-12,width=box['width']+24,height=box['width']+68)
        p.screenshot(clip=clip,path=str(ROOT/'dist'/'tiles-join-doc.png'))
    p.mouse.up()
    folder=pin(p,'文件夹')
    expect(folder).to_be_visible()
    expect(folder).to_have_attribute('aria-expanded','true')
    expect(p.locator('.t-content .t-header')).to_have_text('命名文件夹')
    if capture:
        p.mouse.move(1,1)
        settle(p)
        p.screenshot(clip=clip,path=str(ROOT/'dist'/'tiles-open-doc.png'))
    rename(p,folder,'开发参考')
    expect(p.locator('.t-content .t-header')).to_have_text('开发参考')
    expect(pin(p,'开发参考').locator('.is-folder i')).to_have_count(2)
    assert tree(p)==original
    p.reload()
    expect(pin(p,'开发参考')).to_be_visible()
    pin(p,'开发参考').click()
    labels=p.locator('.t-content .t-pin :is(.t-label,.t-name)')
    expect(labels).to_have_text(['MDN Web Docs','代码托管'])
    p.keyboard.press('Escape')
    assert tree(p)==original
    p.evaluate("()=>view(true,'tablet')")
    expect(p.locator('.plane .launch').filter(has_text='GitHub')).to_have_count(1)
    expect(p.locator('.plane .launch').filter(has_text='开发参考')).to_have_count(0)
    p.evaluate("id=>chrome.bookmarks.update(id,{title:'文档中心'})",ids['MDN Web Docs'])
    expect(p.locator('.plane .launch').filter(has_text='文档中心')).to_have_count(1)
    p.evaluate("()=>view(true,'tiles')")
    expect(pin(p,'开发参考')).to_be_visible()
    pin(p,'开发参考').click()
    expect(labels).to_have_text(['文档中心','代码托管'])
    p.keyboard.press('Escape')
    p.evaluate("id=>chrome.bookmarks.remove(id)",ids['MDN Web Docs'])
    expect(pin(p,'开发参考').locator('.is-folder i')).to_have_count(1)
    p.reload()
    pin(p,'开发参考').click()
    expect(labels).to_have_text(['代码托管'])
    # A bookmark event must not unmount either kind of inline name editor.
    before_edit=tree(p)
    def edit_during_sync(label,draft,source_title):
        field=p.get_by_role('textbox',name=label)
        field.fill(draft)
        p.evaluate("([id,title])=>chrome.bookmarks.update(id,{title})",[ids['知乎'],source_title])
        p.wait_for_timeout(500)  # Pass the normal 140 ms automatic sync delay.
        expect(field).to_be_focused()
        expect(field).to_have_value(draft)
        field.press('Enter')
        expect(pin(p,source_title)).to_be_visible()
        expect(pin(p,draft)).to_be_visible()
    p.locator('.t-content .t-header').click()
    edit_during_sync('文件夹名称','常用参考','问答社区')
    pin(p,'Stack Overflow').click(button='right')
    p.locator('.t-menu [aria-label=重命名]').click()
    edit_during_sync('磁贴名称','开发问答','知乎')
    p.reload()
    expect(pin(p,'常用参考')).to_be_visible()
    expect(pin(p,'开发问答')).to_be_visible()
    assert tree(p)==before_edit
    # A top-level bookmark moved only in Tiles survives deletion of its host
    # folder in the browser. Deleted browser children must not come back.
    # Imported first-level folders start as groups. Folding the group back
    # into a pin must preserve its link with the original folder.
    header=p.locator('.t-head [aria-label="开发工具"]')
    expect(header).to_be_visible()
    expect(pin(p,'npm')).to_be_visible()
    header.click(button='right')
    p.locator('.t-menu [aria-label="转为文件夹"]').click()
    tools=pin(p,'开发工具')
    settle(p)
    start(p,'开发问答',center(tools))
    expect(p.locator('.t-join[aria-label="开发工具"]')).to_have_count(1)
    p.mouse.up()
    expect(labels).to_have_text(['npm','开发问答'])
    assert tree(p)==before_edit
    p.keyboard.press('Escape')
    p.evaluate("id=>chrome.bookmarks.removeTree(id)",ids['开发工具'])
    expect(tools.locator('.is-folder i')).to_have_count(1)
    p.reload()
    tools.click()
    expect(labels).to_have_text(['开发问答'])
    assert p.evaluate("id=>chrome.bookmarks.get(id).then(([n])=>n.title)",ids['Stack Overflow'])=='Stack Overflow'
    assert not errors,errors
    print('OK — bookmark synchronization and independent tile folders, labels, rename and deletion')

if __name__=='__main__':
    with sync_playwright() as pw:
        for target in [v for v in sys.argv[1:] if not v.startswith('--')] or ['chrome','edge']:
            if target=='extension':target='chrome'
            channel='msedge' if target=='edge' else 'chromium'
            with test_extension(pw,ROOT/'dist'/target,channel) as ctx:
                run(ctx,target+'://newtab/','--capture' in sys.argv)
