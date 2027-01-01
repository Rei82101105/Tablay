"""Short landscape windows and a 250% zoom-equivalent workshop viewport."""
import sys
from tile_workshop import ROOT, editor, expect, isolated, open_page, sync_playwright


def check(ctx, url):
    p, errors = open_page(ctx, url)
    bounds = {}
    p.evaluate("settings('home')")
    for style in ('0', '1'):
        p.locator('[name=windowsSettings]').select_option(style)
        p.evaluate("settings('tiles')")
        p.locator('#studioContent [aria-label="磁贴工坊"]').click()
        w = editor(p)
        item = w.locator('[aria-label="编辑 github.com"]')
        expect(item).to_be_attached()
        for size in [(333, 209), (416, 261), (461, 300), (568, 320), (680, 360)]:
            p.set_viewport_size(dict(zip(('width', 'height'), size)))
            boxes = w.locator('header,.workspace,footer').evaluate_all("""els=>els.map(el=>{
              const {x,y,width,height}=el.getBoundingClientRect()
              return [x,y,width,height,el.scrollWidth-el.clientWidth]
            })""")
            assert all(b[-1] <= 1 for b in boxes), (style, size, boxes)
            assert boxes[1][3] >= w.locator('.card').first.bounding_box()['height'], (style, size, boxes)
            assert bounds.setdefault(size, boxes) == boxes, (size, boxes, bounds[size])
            for selector in ('#filter', '#close', '#import', '#export', '#apply'):
                expect(w.locator(selector)).to_be_in_viewport(ratio=.99)
            w.locator('#filter').fill('github')
            item.click()
            back = w.locator('#backToList')
            expect(back).to_be_focused()
            expect(back).to_be_in_viewport(ratio=.99)
            back.click()
            expect(item).to_be_focused()
            expect(item).to_be_in_viewport(ratio=.99)
            w.locator('#export').click()
            expect(w.locator('#formats')).to_be_in_viewport(ratio=.99)
            w.locator('#svg').focus()
            expect(w.locator('#svg')).to_be_in_viewport(ratio=.99)
            p.keyboard.press('Escape')
            expect(w.locator('#export')).to_be_focused()
            w.locator('#clearFilter').click()
        w.locator('#close').click()
        expect(w).to_have_count(0)
        p.evaluate("settings('home')")
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        for browser in sys.argv[1:] or ['edge', 'extension']:
            with isolated(pw, browser, ROOT/'dist') as (ctx, url):
                check(ctx, url)
                print(browser, 'compact workshop controls and navigation OK')
