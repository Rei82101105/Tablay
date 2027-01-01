"""Visible-range replay must respect the saved revision and keep the icon nodes."""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from directory import open_page
from integration import ROOT, isolated
from tile_drag_workflow import pin, rename, section, settle
from tile_four_cards import seed


def check(page, size):
    seed(page, size=size, rows=125)
    name = '网站 0-0'
    tile = pin(page, name)
    # The first snapshot could be a noncanonical import. Name two tiles so
    # this also covers removal of one name without removing the other.
    rename(page, pin(page, '网站 0-1'), '常看')
    initial = page.evaluate('state.desktopData.tiles')
    rename(page, tile, '重命名测试')
    after = page.evaluate('state.desktopData.tiles')
    assert after != initial
    other = pin(page, '网站 0-3')
    other.focus()
    probe = page.evaluate_handle("""() => {
      const focused=document.activeElement, scroller=document.querySelector('.t-scroll')
      const offset=scroller.scrollTop
      const marks=[...document.querySelectorAll('.t-grid .t-mark')]
      return ()=>focused===document.activeElement&&scroller.scrollTop===offset&&
        marks.length>0&&marks.every(el=>el.isConnected)
    }""")
    for shortcut, label, raw in [
            ('Control+z', name, initial), ('Control+y', '重命名测试', after),
            ('Control+z', name, initial), ('Control+Shift+z', '重命名测试', after)]:
        page.keyboard.press(shortcut)
        expect(pin(page, label)).to_be_visible()
        expect(pin(page, '常看')).to_be_visible()
        assert page.evaluate('configRepository.value(readDesktop()).desktopData.tiles') == raw
        assert probe.evaluate('check=>check()'), 'History replaced visible icons or moved focus'
    probe.dispose()
    # Structural history must still restore the entire original group.
    fold = section(page, '分类 0').locator('.t-group-toggle')
    fold.click()
    expect(fold).to_have_attribute('aria-expanded', 'false')
    page.keyboard.press('Control+z')
    expect(fold).to_have_attribute('aria-expanded', 'true')
    settle(page)
    expect(pin(page, '重命名测试')).to_be_visible()
    assert page.evaluate('configRepository.value(readDesktop()).desktopData.tiles') == after


if __name__=='__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('targets', nargs='*', default=['edge', 'extension'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            with isolated(pw, target, args.dist.resolve()) as (ctx, url):
                page, errors = open_page(ctx, url)
                for size in ['full', 'm', 'strip', 'short']:
                    check(page, size)
                assert not errors, errors
                print(target, 'tile history, exact saved revisions, focus and visible icons OK')
