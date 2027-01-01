"""Migrate two desktop copies between separate temporary Chromium profiles."""
import os
import sys
from pathlib import Path
from backup_safety import choose, export
from bookmarks import test_extension, seed, tree
from directory import ROOT, expect, open_page, sync_playwright


def screenshot(p, name):
    if folder := os.environ.get('TABLAY_SHOTS'):
        p.locator('dialog:has(#modal)').screenshot(path=str(Path(folder)/(name+'.png')))


def original_backup(p):
    bar = seed(p)
    original = tree(p)
    p.evaluate("""async () => {
      await view(true,'tablet')
      state.snapGrid=false
      state.bookmarks=true
      const [root]=await chrome.bookmarks.getTree()
      const profile=localBookmarkSource()
      state=Core.syncToolbar(state,root,TARGET_INDEX,profile,'auto',['tablet','tiles']).state
      state=Core.syncToolbar(state,root,TARGET_INDEX,profile,'manual',['directory']).state
      current().autoArrange=true
      current().items[0].name='我的入口'
      current().items[0].slot=17
      current().items[1].items[0].hidden='directory'
      draw()
    }""")
    data=export(p)
    assert data['siteSources']==dict(tablet='auto',tiles='auto',directory='manual')
    assert data['useBrowserBookmarks'] and tree(p)==original
    return data,bar


def apply_backup(p,data):
    p.evaluate("settings('data')")
    choose(p,data)
    expect(p.locator('[data-restore=bookmarks]')).to_be_checked()
    expect(p.locator('#modal')).to_contain_text('已授权')
    p.click('#apply')
    expect(p.locator('#modal')).to_be_hidden()
    expect(p.locator('#msg')).to_contain_text('已导入')
    expect(p.locator('#msg')).not_to_contain_text('未更新')
    assert p.evaluate('state.siteSources')==data['siteSources']


def check_current(p, first_id):
    actual=p.evaluate("""() => {
      const profile=localStorage.getItem(storeKey+'.bookmarkSource')
      const read=mode=>{
        const lib=Core.siteLibrary(state,mode), stamp=JSON.parse(lib.siteStamp)
        return [lib.pages[0].items.map(x=>x.name),stamp.profile===profile,
          stamp.entries.length, stamp.entries[0].id, lib.pages[0].items[0].bookmarkSource===profile]
      }
      return ['auto','manual'].map(read)
    }""")
    assert actual==[[['我的入口','测试资料','本机新增'],True,6,first_id,True],
                    [['测试入口','测试资料','本机新增'],True,6,first_id,True]],actual
    assert p.evaluate("""() => {
      const page=Core.siteLibrary(state,'auto').pages[0]
      return page.autoArrange && page.items[0].slot===17 &&
        page.items[1].items[0].hidden==='directory'
    }""")


def transfer(p,data):
    # A different profile can have the same root number but different item IDs.
    p.evaluate("""async () => {
      const [root]=await chrome.bookmarks.getTree()
      const bar=Core.toolbar(root)
      const x=await chrome.bookmarks.create({parentId:bar.id,title:'占位',url:'https://example.org/dummy'})
      await chrome.bookmarks.remove(x.id)
    }""")
    bar=seed(p)
    new_id=p.evaluate("""async id=>(await chrome.bookmarks.create({parentId:id,title:'本机新增',
      url:'https://example.org/new'})).id""",bar)
    first_id=p.evaluate("async id=>(await chrome.bookmarks.getChildren(id))[0].id",bar)
    assert first_id!=data['pages'][0]['items'][0]['bookmarkId']
    expected=tree(p)
    for _ in range(2):
        apply_backup(p,data)
        check_current(p,first_id)
        assert tree(p)==expected
        p.reload()
        # On a slower extension reload, polling a string via page-side eval
        # can trip the manifest's content security policy. Wait for the actual
        # restored site, then verify readiness and both copies as before.
        expect(p.locator('.plane .launch').filter(has_text='我的入口')).to_be_visible(timeout=7500)
        assert p.evaluate('()=>ready')
        check_current(p,first_id)
    p.evaluate("()=>view(true,'tiles')")
    titles=p.locator('.t-board .t-pin :is(.t-label,.t-name)')
    def check_tile(title, bookmark_id, url):
        label=titles.filter(has_text=title)
        expect(label).to_have_count(1)
        expect(label).to_have_text(title)
        assert label.evaluate("""el=>{
          const site=el.closest('.t-pin').site
          const source=Core.siteSource(state,'tiles')
          const item=Core.siteLibrary(state,source).pages[0].items.find(x=>x.uid===site.uid)
          return [source,item.bookmarkId,site.url]
        }""")==['auto',bookmark_id,url]
    check_tile('我的入口',first_id,'https://example.org/root')
    check_tile('本机新增',new_id,'https://example.org/new')
    p.evaluate("id=>chrome.bookmarks.update(id,{title:'随后改名'})",new_id)
    check_tile('随后改名',new_id,'https://example.org/new')
    expect(titles.filter(has_text='本机新增')).to_have_count(0)
    assert p.evaluate("Core.siteLibrary(state,'manual').pages[0].items[2].name")=='本机新增'
    p.evaluate("settings('directory')")
    p.locator('[data-check-source=manual]').click()
    expect(p.locator('#sourceSummary')).to_contain_text('修改 1')
    p.click('#applySource')
    expect(p.locator('#modal')).to_be_hidden()
    assert p.evaluate("Core.siteLibrary(state,'manual').pages[0].items[2].name")=='随后改名'
    p.evaluate('closeStudio()')
    p.evaluate("id=>chrome.bookmarks.remove(id)",new_id)
    expect(titles.filter(has_text='随后改名')).to_have_count(0)
    check_tile('我的入口',first_id,'https://example.org/root')
    assert p.evaluate("Core.siteLibrary(state,'manual').pages[0].items[2].name")=='随后改名'
    return tree(p)


def legacy(p, expected):
    # Simulate a pre-fix import. The new toolbar is identical and the only
    # change is the local profile key. No second import should be necessary.
    p.evaluate("""() => {
      settings('tiles')
      localStorage.setItem(storeKey+'.bookmarkSource','changedProfile')
    }""")
    p.locator('[data-check-source=auto]').click()
    expect(p.locator('#sourceSummary')).to_contain_text('已是最新')
    expect(p.locator('#applySource')).to_have_text('完成')
    expect(p.locator('#sourceHelp')).to_contain_text('原有排列保持不变')
    screenshot(p,'source-reconnect')
    p.click('#applySource')
    expect(p.locator('#modal')).to_be_hidden()
    assert p.evaluate("JSON.parse(Core.siteLibrary(state,'auto').siteStamp).profile")=='changedProfile'
    p.locator('[data-check-source=auto]').click()
    expect(p.locator('#sourceSummary')).to_contain_text('已是最新')
    expect(p.locator('#applySource')).to_have_text('完成')
    screenshot(p,'source-current')
    p.click('#applySource')
    expect(p.locator('#modal')).to_be_hidden()
    p.evaluate("""() => {
      localStorage.removeItem(storeKey+'.bookmarkSource')
      closeStudio()
    }""")
    p.reload()
    for _ in range(80):
        if p.evaluate("""() => ready && JSON.parse(Core.siteLibrary(state,'auto').siteStamp).profile===
            localStorage.getItem(storeKey+'.bookmarkSource')"""):
            break
        p.wait_for_timeout(50)
    else:
        raise AssertionError('Existing installation did not repair its source on startup')
    assert p.evaluate("Core.siteLibrary(state,'auto').pages[0].items.map(x=>x.name)")==['我的入口','测试资料']
    assert tree(p)==expected
    p.evaluate("settings('directory')")
    p.locator('[data-check-source=manual]').click()
    expect(p.locator('#sourceSummary')).to_contain_text('保留原有 1 项')
    expect(p.locator('#applySource')).to_have_text('连接并同步')
    p.click('#applySource')
    expect(p.locator('#modal')).to_be_hidden()
    assert tree(p)==expected
    assert p.evaluate("Core.siteLibrary(state,'manual').pages[0].items[2].name")=='随后改名'


def main(pw, path):
    with test_extension(pw,path) as ctx:
        p,errors=open_page(ctx,'chrome://newtab/')
        data,_=original_backup(p)
        assert not errors,errors
    with test_extension(pw,path) as ctx:
        p,errors=open_page(ctx,'chrome://newtab/')
        p.set_default_timeout(7500)
        try:
            expected=transfer(p,data)
            legacy(p,expected)
            assert not errors,errors
        finally:
            if errors:print(errors,flush=True)
    print('Fresh install, repeat import, legacy source repair, manual updates, live tile changes and reload OK')


if __name__=='__main__':
    with sync_playwright() as pw:
        main(pw, Path(sys.argv[1]) if len(sys.argv)>1 else ROOT/'dist/chrome')
