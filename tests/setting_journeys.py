"""Fresh offline profiles for home persistence, routing, editing and saving."""
import argparse
from pathlib import Path
from directory import ROOT, open_page, sync_playwright, expect


def home(p):
    # Start is only a temporary overlay until explicitly chosen as home.
    start = p.locator('#tileStart')
    start.click()
    p.evaluate("settings('home')")
    current = p.locator('#layoutStyles [aria-pressed=true]')
    expect(current).to_have_attribute('data-style','minimal')
    tiles = p.locator('#layoutStyles [data-style=tiles]')
    expect(tiles).to_be_in_viewport()
    tiles.click()
    expect(current).to_have_attribute('data-style','tiles')
    p.reload()
    expect(p.locator('.t-board')).to_be_visible()
    p.evaluate("settings('home')")
    p.locator('#layoutStyles [data-style=tablet]').click()
    expect(current).to_have_attribute('data-style','tablet')
    p.click('#studioClose')
    start.click()
    expect(p.locator('.t-board')).to_be_visible()
    p.reload()
    p.wait_for_function("ready")
    assert p.evaluate("currentStyleId()==='tablet' && tileMenuOnly()")
    p.evaluate("settings('home')")
    for width in (1366,810,741,720,390,320):
        p.set_viewport_size({'width': width, 'height': 720})
        assert p.locator('#layoutStyles').evaluate("""el=>el.scrollWidth<=el.clientWidth+1&&
            [...el.children].every(b=>b.scrollWidth<=b.clientWidth+1)"""),width


def draft(p):
    p.evaluate("settings('search')")
    panel = p.locator('#engineSettings')
    panel.get_by_role('button',name='管理备选引擎').click()
    panel.get_by_role('button',name='添加引擎').click()
    panel.locator('.engineEditor input').first.fill('云杉搜索')
    nav = p.locator('#studioNav')
    nav.locator('[data-section=home]').click()
    p.locator('select[name=windowsSettings]').select_option('1')
    expect(p.locator('#savedHint')).to_contain_text('界面风格')
    expect(nav.locator('[data-section=search]')).to_have_attribute('data-draft','true')
    nav.locator('[data-section=plugins]').click()
    p.click('[data-uninstall=clock]')
    seen = []
    def cancel(dialog):
        seen.append(dialog.message)
        dialog.dismiss()
    p.once('dialog',cancel)
    p.click('[data-confirm-remove=clock]')
    assert len(seen)==1 and '引擎' in seen[0],seen
    nav.locator('[data-section=search]').click()
    expect(panel.locator('.engineEditor input').first).to_have_value('云杉搜索')
    panel.get_by_role('button',name='取消',exact=True).click()
    expect(nav.locator('[data-section=search]')).not_to_have_attribute('data-draft','true')


def size(p):
    p.evaluate("settings('search')")
    size = p.locator('#sizeSearch')
    before = p.evaluate('state.minimal.searchWidth')
    size.click()
    width = p.locator('#widgetEditor input[name=searchWidth]')
    width.fill('480')
    p.click('#widgetCancel')
    expect(size).to_be_focused()
    assert p.evaluate('state.minimal.searchWidth') == before
    size.click()
    width.fill('510')
    p.click('#widgetApply')
    expect(size).to_be_focused()
    assert p.evaluate('state.minimal.searchWidth') == 510
    p.reload()
    p.wait_for_function("ready")
    assert p.evaluate('state.minimal.searchWidth') == 510


def menu(p):
    p.evaluate("settings('home')")
    nav = p.locator('#studioNav')
    sections = nav.locator('[role=group]')
    assert sections.count()>=3
    assert nav.locator('button').count()==13
    for width in (1440,1024,390):
        p.set_viewport_size({'width':width,'height':720})
        buttons=nav.locator('button')
        buttons.first.press('End')
        expect(buttons.last).to_be_in_viewport(ratio=0.95)
        buttons.last.press('Home')
        expect(buttons.first).to_be_in_viewport(ratio=0.95)
        assert nav.evaluate("el=>el.scrollWidth<=el.clientWidth+1")
        if width==1440:
            assert nav.evaluate("el=>el.scrollHeight<=el.clientHeight+1")
    p.set_viewport_size({'width':1366,'height':768})
    expect(p.locator('#accentMode')).to_be_in_viewport(ratio=0.96)
    expect(p.locator('#wallSample')).to_be_in_viewport(ratio=0.96)


if __name__ == '__main__':
    args=argparse.ArgumentParser()
    args.add_argument('--dist',type=Path,default=ROOT/'dist')
    args.add_argument('--target',default='edge')
    cmd=args.parse_args()
    url=(cmd.dist/cmd.target/'index.html').resolve().as_uri()
    failed=[]
    expect.set_options(timeout=1700)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='msedge' if cmd.target=='edge' else cmd.target,headless=True)
        for test in (home,draft,size,menu):
            ctx=browser.new_context(offline=True,viewport={'width':1280,'height':720},reduced_motion='reduce')
            try:
                p,errors=open_page(ctx,url)
                p.set_default_timeout(1900)
                test(p)
                assert not errors,errors
                print(test.__name__,'OK')
            except Exception as err:
                import traceback
                traceback.print_exc(limit=3)
                failed.append(test.__name__)
            finally:
                ctx.close()
        browser.close()
    assert not failed,failed
