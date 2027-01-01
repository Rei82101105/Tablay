"""Find bookmark sources before a browser tree finishes loading, offline."""
import sys
from bookmarks import ROOT, expect, seed, sync_playwright, test_extension, tree
from directory import open_page


def check(ctx):
    p, errors = open_page(ctx, 'chrome://newtab/')
    seed(p)
    p.goto(p.evaluate("chrome.runtime.getURL('index.html')"))
    expect(p.locator('body.painted')).to_be_attached()
    original = tree(p)
    p.evaluate("settings('home')")
    field = p.locator('#findSetting')
    content = p.locator('#studioContent')
    copy = content.locator('.copyOnly')

    def find(text):
        field.fill(text)
        field.press('Enter')

    def pending():
        p.evaluate("""()=>{
          const api=Platform.api.bookmarks, get=api.getTree
          window.releaseTree=null
          api.getTree=async()=>{
            api.getTree=get
            const data=await get.call(api)
            await new Promise(resolve=>window.releaseTree=resolve)
            return data
          }
        }""")
        find('书签同步')
        p.wait_for_function("typeof releaseTree==='function'")
        expect(copy).to_be_focused()

    def finish():
        p.evaluate("""async()=>{
          releaseTree()
          await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
        }""")

    for width, height, style in [(320, 568, '0'), (390, 470, '1'), (640, 360, '0'), (741, 500, '1')]:
        p.set_viewport_size(dict(width=width, height=height))
        find('界面风格')
        p.locator('[name=windowsSettings]').select_option(style)
        pending()
        if width == 390:
            # A second result selected while the same panel is loading.
            find('批量补全图标')
            expect(content.locator('#siteArt')).to_be_focused()
            find('书签同步')
        finish()
        expect(content.locator('#bookmarkPanel .bookmark').first).to_be_attached()
        expect(copy).to_be_focused()
        expect(copy).to_be_in_viewport(ratio=.99, timeout=1200)
        p.keyboard.press('Enter')
        expect(p.locator('#previewSource')).to_be_visible()
        p.keyboard.press('Escape')
        expect(p.locator('#previewSource')).to_be_hidden()

    p.set_viewport_size(dict(width=390, height=390))
    field.fill('书签来源')
    options = p.locator('#settingResults button')
    expect(options.filter(has_text='导入收藏夹栏')).to_have_count(1)
    options.filter(has_text='网站来源').first.click()
    expect(content.locator('[data-site-source]').first).to_be_focused()

    # Moving the viewport or returning to the finder must cancel the reveal.
    pending()
    # Keep the browser's own scroll anchoring from masking a forced reveal.
    content.evaluate("el=>{el.style.overflowAnchor='none';el.scrollTop=45}")
    top = content.evaluate("el=>el.scrollTop")
    assert top > 0
    finish()
    expect(copy).to_be_focused()
    assert content.evaluate("el=>el.scrollTop") == top
    content.evaluate("el=>el.style.removeProperty('overflow-anchor')")
    find('主题色')
    pending()
    field.fill('搜索联想')
    field.press('Escape')
    expect(field).to_be_focused()
    top = content.evaluate("el=>el.scrollTop")
    finish()
    expect(field).to_be_focused()
    assert content.evaluate("el=>el.scrollTop") == top

    # A different page or an uninstalled manager no longer owns the target.
    find('主题色')
    pending()
    find('搜索联想')
    finish()
    expect(content.locator('[data-toggle=basicSuggestions]')).to_be_focused()
    pending()
    p.evaluate("()=>{Core.setInstalled(state,'bookmarks',false);renderStudio()}")
    expect(copy).to_have_count(0)
    finish()
    field.fill('书签来源')
    expect(options.filter(has_text='网站来源')).to_have_count(0)
    field.press('Enter')
    expect(content.locator('[data-module=bookmarks] [data-install]')).to_be_focused()
    assert tree(p) == original
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        for package in sys.argv[1:] or ['chrome', 'edge']:
            with test_extension(pw, ROOT/'dist'/package) as ctx:
                check(ctx)
                print(package, 'bookmark finder positioning and cancellation OK')
