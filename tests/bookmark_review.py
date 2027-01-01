"""Review actual changes and destination before applying a bookmark copy."""
import argparse
from pathlib import Path
from bookmarks import ROOT, expect, seed, sync_playwright, test_extension, tree
from directory import open_page


def start(ctx, url):
    p, errors = open_page(ctx, url)
    bar = seed(p)
    p.evaluate("async()=>{state.onlineIcons=false;await view(true,'tablet');settings('bookmarks')}")
    return p, errors, bar


def import_all(p, mode):
    p.locator('.copyOnly').click()
    p.locator('#bookmarkAll').check()
    p.locator('.sourceModes label').filter(has_text=mode).click()
    p.locator('#previewSource').click()
    p.locator('#applySource').click()
    expect(p.locator('#modal')).to_be_hidden()


def repeated_import(ctx, url):
    p, errors, _ = start(ctx, url)
    original = tree(p)
    import_all(p, '跟随浏览器更新')
    before = p.evaluate('[readDesktop(),localStorage.getItem(storeKey+".previous")]')
    p.set_viewport_size(dict(width=320, height=488))
    p.locator('.copyOnly').click()
    p.locator('#previewSource').click()
    expect(p.locator('#sourceSummary')).to_contain_text('已是最新')
    expect(p.locator('#applySource')).to_have_text('完成')
    expect(p.locator('.sourceModes')).to_be_in_viewport(ratio=.97)
    expect(p.locator('#applySource')).to_be_in_viewport(ratio=.97)
    p.locator('#applySource').click()
    expect(p.locator('#modal')).to_be_hidden()
    assert before == p.evaluate('[readDesktop(),localStorage.getItem(storeKey+".previous")]')
    assert original == tree(p)
    assert not errors, errors


def shared_review(ctx, url):
    p, errors, bar = start(ctx, url)
    import_all(p, '手动副本')
    expect(p.locator('#savedLabel')).to_contain_text('手动副本')
    p.evaluate("""async id=>{
        const api=chrome.bookmarks
        const entry=(await api.search({title:'测试入口'}))[0]
        const page=(await api.search({title:'样本记录'}))[0]
        await api.remove(entry.id)
        await api.update(page.id,{title:'新样本',url:'https://data.example/files'})
        for(let i=1;i<=45;i++)await api.create({parentId:id,title:'第'+i+'份资料',url:'https://example.org/doc-'+i})
    }""", bar)
    original = tree(p)
    before = p.evaluate('readDesktop()')
    check = p.locator('.sourcePanel [data-check-source=manual]')
    expect(check).to_have_count(1)
    p.set_viewport_size(dict(width=360, height=650))
    check.click()
    expect(p.locator('#sourceSummary')).to_contain_text('删除 1')
    expect(p.locator('#sourceChanges')).to_contain_text('测试入口')
    expect(p.locator('#sourceChanges')).to_contain_text('样本记录')
    expect(p.locator('#sourceChanges')).to_contain_text('data.example')
    p.keyboard.press('Tab')
    changes = p.locator('#sourceChanges')
    expect(changes).to_be_focused()
    # Wait on the element property. Polling a string of JavaScript on a
    # Chromium extension page can hit its content security policy.
    expect(changes).to_have_js_property('scrollTop', 0)
    p.keyboard.press('PageDown')
    expect(changes).not_to_have_js_property('scrollTop', 0)
    assert changes.evaluate('el => el.scrollTop') > 0
    expect(p.locator('#applySource')).to_be_in_viewport(ratio=.96)
    assert p.evaluate("box.scrollWidth <= box.clientWidth+1")
    p.locator('#sourceChanges button').click()
    expect(p.locator('#sourceChanges')).to_contain_text('第45份资料')
    p.keyboard.press('Escape')
    assert before == p.evaluate('readDesktop()')
    assert tree(p) == original
    assert not errors, errors


def metadata_only(ctx, url):
    p, errors, _ = start(ctx, url)
    import_all(p, '手动副本')
    names = p.evaluate('state.pages[0].items.map(item=>item.name)')
    p.evaluate("""async()=>{
        const [item]=await chrome.bookmarks.search({title:'测试资料'})
        await chrome.bookmarks.move(item.id,{index:0})
    }""")
    original = tree(p)
    p.locator('[data-check-source=manual]').click()
    expect(p.locator('#sourceSummary')).to_contain_text('已是最新')
    expect(p.locator('#applySource')).to_have_text('完成')
    p.locator('#applySource').click()
    expect(p.locator('#modal')).to_be_hidden()
    assert names == p.evaluate('state.pages[0].items.map(item=>item.name)')
    assert original == tree(p)
    assert not errors, errors


def concurrent_review(ctx, url, *, stored=False, supersede=False):
    p, errors, _ = start(ctx, url)
    before = tree(p)
    p.locator('.copyOnly').click()
    expect(p.locator('[data-bookmark-target]:checked')).to_have_attribute('data-bookmark-target', 'tablet')
    p.locator('.sourceModes label').filter(has_text='手动副本').click()
    p.locator('#previewSource').click()
    expect(p.locator('#applySource')).to_be_visible()
    # An unrelated change in a second tab must survive reviewing a stale copy.
    other = ctx.new_page()
    other.goto(url)
    other.wait_for_function('ready')
    changed = other.evaluate("""async stored=>{
        state.showLabels=!state.showLabels
        if(stored)state.desktopData={...state.desktopData,tiles:JSON.stringify({name:'next'.repeat(6200)})}
        if(!draw())throw Error('write failed')
        if(stored)await configRepository.flush()
        return state.showLabels
    }""", stored)
    p.wait_for_function("!!deferredSync")
    other.close()
    p.locator('#applySource').click()
    expect(p.locator('#previewSource')).to_be_enabled()
    expect(p.locator('#applySource')).to_be_hidden()
    assert p.evaluate('JSON.parse(readDesktop()).showLabels') == changed
    if stored:
        # Let the actual disk read finish, but hold delivery until the old
        # controls are gone. This also exercises the modal's ownership guard.
        p.evaluate("""()=>{
          const start=IDBDatabase.prototype.transaction
          IDBDatabase.prototype.transaction=function(table,mode,...args){
            const tx=start.call(this,table,mode,...args)
            if(this.name==='tablay.config.parts'&&mode==='readonly'){
              IDBDatabase.prototype.transaction=start
              Object.defineProperty(tx,'oncomplete',{set(done){
                tx.addEventListener('complete',e=>window.finishReview=()=>done.call(tx,e),{once:true})
              }})
            }
            return tx
          }
        }""")
    p.locator('#previewSource').click()
    if stored:
        p.wait_for_function("()=>window.finishReview&&!document.querySelector('#previewSource')")
        if supersede:
            p.evaluate("""()=>{pop('另一个对话框','<button id="newReview">完成</button>');dlg.close()}""")
        p.evaluate("finishReview()")
        p.wait_for_function("()=>saved===readDesktop()")
        assert p.evaluate("state.desktopData.tiles===JSON.stringify({name:'next'.repeat(6200)})")
        if supersede:
            assert not p.evaluate("dlg.open||Core.siteSource(state,'tablet')!=='local'")
            assert tree(p) == before
            assert not errors, errors
            return
    expect(p.locator('#applySource')).to_be_visible()
    expect(p.locator('[data-bookmark-target=directory]')).not_to_be_checked()
    expect(p.locator('[data-bookmark-target=tablet]')).to_be_checked()
    p.locator('#applySource').click()
    expect(p.locator('#modal')).to_be_hidden()
    assert p.evaluate('state.showLabels') == changed
    assert p.evaluate('state.siteSources') == {'tablet':'manual'}
    assert tree(p) == before
    assert not errors, errors


def stored_review(ctx, url):
    concurrent_review(ctx, url, stored=True)


def superseded_review(ctx, url):
    concurrent_review(ctx, url, stored=True, supersede=True)


def append_conflict(ctx, url):
    p, errors, _ = start(ctx, url)
    p.locator('.copyOnly').click()
    p.locator('#appendLocal').click()
    p.wait_for_function('state.pages.some(page=>page.toolbar)&&!studio.open&&!dlg.open')
    p.evaluate("""()=>{
        const x=state.pages.find(page=>page.toolbar).items[0]
        Object.assign(x,{bookmarkSource:'foreign',url:'https://foreign.example/old',name:'其他来源'})
        draw()
        settings('bookmarks')
    }""")
    p.locator('.copyOnly').click()
    p.locator('#appendLocal').click()
    expect(p.locator('#keepBookmarks')).to_be_visible()
    before = p.evaluate('readDesktop()')
    p.evaluate("""async()=>{
        const [item]=await chrome.bookmarks.search({title:'测试入口'})
        await chrome.bookmarks.update(item.id,{title:'刚刚改名'})
    }""")
    original = tree(p)
    p.locator('#keepBookmarks').click()
    expect(p.locator('#retryImport')).to_be_visible()
    assert before == p.evaluate('readDesktop()')
    p.locator('#retryImport').click()
    expect(p.locator('#modal')).to_contain_text('刚刚改名')
    p.locator('#keepBookmarks').click()
    expect(p.locator('#modal')).to_be_hidden()
    names = p.evaluate('state.pages.find(page=>page.toolbar).items.map(x=>x.name)')
    assert '其他来源' in names and '刚刚改名' in names and '测试入口' not in names
    assert original == tree(p)
    assert not errors, errors


def search_context(ctx, url):
    p, errors, _ = start(ctx, url)
    p.evaluate("""async()=>{
        const [folder]=await chrome.bookmarks.search({title:'测试资料'})
        await chrome.bookmarks.create({parentId:folder.id,title:'样本记录',url:'https://example.org/data'})
    }""")
    original = tree(p)
    panel = p.locator('#bookmarkPanel')
    panel.locator('#refreshLibrary').click()
    panel.locator('#lookup').fill('样本记录')
    paths = panel.locator('.bookmarkLocation')
    expect(paths).to_have_count(2)
    assert paths.nth(0).inner_text().endswith('测试资料 › 实验数据')
    assert paths.nth(1).inner_text().endswith('测试资料')
    p.set_viewport_size(dict(width=350, height=660))
    expect(paths.first).to_be_visible()
    assert panel.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
    panel.locator('#lookup').fill('实验')
    panel.locator('.bookmark .name').click()
    panel.locator('#back').click()
    expect(panel.locator('#lookup')).to_have_value('实验')
    assert original == tree(p)
    assert not errors, errors


def back_to_folder(ctx, url):
    p, errors, bar = start(ctx, url)
    p.evaluate("""async id=>{
        for(let i=0;i<66;i++)await chrome.bookmarks.create({parentId:id,title:'分组'+i})
    }""", bar)
    original = tree(p)
    panel = p.locator('#bookmarkPanel')
    panel.locator('#refreshLibrary').click()
    panel.locator('.more').click()
    last = panel.locator('.bookmark .name').filter(has_text='分组65')
    last.scroll_into_view_if_needed()
    old = panel.locator('.shelf').evaluate('s=>s.scrollTop')
    last.click()
    expect(panel.locator('.crumb')).to_contain_text('分组65')
    panel.locator('#back').click()
    expect(last).to_be_in_viewport(ratio=.9)
    assert abs(panel.locator('.shelf').evaluate('s=>s.scrollTop') - old)<2
    assert original == tree(p)
    assert not errors, errors


def main(pw, folder, target):
    errors = []
    for test in (repeated_import, shared_review, metadata_only, concurrent_review, stored_review, superseded_review,
                 append_conflict, search_context, back_to_folder):
        with test_extension(pw, folder / target, 'msedge' if target == 'edge' else 'chromium') as ctx:
            try:
                test(ctx, target+'://newtab/')
                print('PASS', target, test.__name__, flush=True)
            except Exception as exc:
                print('FAIL', target, test.__name__, str(exc)[:500], flush=True)
                errors.append(test.__name__)
    assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('targets', nargs='*', default=['chrome','edge'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            main(pw, args.dist.resolve(), target)
