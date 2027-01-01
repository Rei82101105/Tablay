"""A real press, drag and release on the packaged default desktop, no artificial pause."""
from pathlib import Path
from tempfile import TemporaryDirectory
import sys
import zipfile
from playwright.sync_api import expect, sync_playwright
from tile_drag_workflow import center, settle, clean


def check(ctx, url):
    page = ctx.new_page()
    errors = []
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_viewport_size(dict(width=2002, height=1107))
    page.goto(url)
    page.locator('#tileStart').click()
    board = page.locator('.t-board')
    expect(board).to_be_visible()
    settle(page)
    sites = board.locator('.t-section > .t-grid > .t-pin:not(.t-widget):not([aria-expanded])')
    first, second = sites.nth(0), sites.nth(1)
    names = [t.get_attribute('aria-label') for t in (second, first)]
    x,y = center(second)
    page.mouse.move(*center(first))
    page.mouse.down()
    page.mouse.move(x,y,steps=7)
    page.mouse.up()
    clean(page)
    settle(page)
    labels = board.locator('.t-content .t-pin :is(.t-label,.t-name)')
    print('Direct drop', names, labels.all_text_contents(),errors, flush=True)
    expect(labels).to_have_text(names,timeout=1200)
    page.reload()
    expect(board).to_have_count(0)
    page.locator('#tileStart').click()
    expect(board).to_be_visible()
    settle(page)
    board.locator('.t-pin[aria-expanded]').filter(has=page.locator('.t-label,.t-name',has_text='文件夹')).first.click()
    expect(labels).to_have_text(names)
    for _ in range(2):
        page.mouse.click(82,24)
        expect(labels).to_have_count(0)
        expect(board).to_be_visible()
        assert page.evaluate("requestedStyleId()==='tiles'")
    assert not errors,errors
    page.close()


if __name__=='__main__':
    with TemporaryDirectory(prefix='Tablay drag ') as tmp, sync_playwright() as pw:
        extension=sys.argv[1]=='extension'
        path=Path(__file__).resolve().parents[1]/'dist'/'chrome' if extension else Path(sys.argv[1])
        if path.is_file():
            with zipfile.ZipFile(path) as z:
                z.extractall(tmp)
            path=Path(tmp)
        ctx=pw.chromium.launch_persistent_context('',channel='chromium' if extension else 'msedge',headless=True,offline=True,
            args=['--disable-extensions-except='+str(path.resolve()),'--load-extension='+str(path.resolve())])
        try:
            check(ctx,'chrome://newtab/' if extension else 'edge://newtab/')
        finally:
            ctx.close()
