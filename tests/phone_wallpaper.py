"""Compact wallpaper picker in the desktop editor. Uses generated local pixels."""
import base64
import sys
from directory import ROOT, isolated, open_page, sync_playwright, expect


def check(ctx, url):
    p, errors = open_page(ctx, url)
    p.bring_to_front()
    p.set_viewport_size(dict(width=360, height=740))
    p.evaluate("()=>{state.snapGrid=true;return view(true,'tablet')}")
    p.evaluate('organize(true)')
    sheet = p.locator('#phoneWallSheet')

    def show():
        p.click('#phoneWallpaper')
        expect(sheet).to_be_visible()
        assert p.evaluate("""()=>{
            const r=dlg.getBoundingClientRect()
            return Math.abs(r.top+r.bottom-innerHeight)<2&&Math.abs(r.left+r.right-innerWidth)<2&&box.scrollWidth<=box.clientWidth&&
                box.querySelectorAll('[data-paper]').length===Core.palettes.size
        }""")

    show()
    sheet.locator('[data-paper="breeze"]').click()
    expect(sheet).to_be_hidden()
    assert p.evaluate("organizing&&state.mode==='breeze'&&document.body.classList.contains('breezePaper')")
    show()
    p.locator('#phoneWallBlur').press('End')
    assert p.evaluate("state.wallBlur===40&&$('#land').style.filter==='blur(40px)'")
    p.locator('#phoneWallShade').focus()
    p.keyboard.press('End')
    assert p.evaluate("JSON.parse(localStorage.getItem(storeKey)).breezeShade===70")
    p.mouse.click(10, 10)
    expect(sheet).to_be_hidden()
    show()
    sheet.locator('[data-paper="white"]').click()
    show()
    expect(p.locator('#phoneWallShade')).to_be_hidden()

    def upload(data):
        p.locator('#phoneWallFile').set_input_files(
            dict(name='small.png', mimeType='image/png', buffer=data))

    upload(b'bad input')
    expect(p.locator('#modal [role=alert]')).to_be_visible()
    assert p.evaluate("!state.bg")
    upload(base64.b64decode(p.evaluate("document.createElement('canvas').toDataURL().split(',')[1]")))
    expect(sheet).to_be_hidden()
    expect(p.locator('#photo')).to_be_visible()
    assert p.evaluate("state.wall&&$('#photo').src.startsWith('blob:')")
    show()
    expect(sheet.locator('#phoneWallLocal')).to_have_attribute('aria-pressed','true')
    sheet.locator('[data-paper="mist"]').click()
    expect(p.locator('#photo')).to_be_hidden()
    assert p.evaluate("!state.bg&&state.mode==='mist'")
    p.evaluate("pop('Test','<p>Dialog</p>')")
    assert p.evaluate('dlg.getBoundingClientRect().bottom<innerHeight-50')
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'extension']:
            with isolated(pw, target, ROOT/'dist') as (ctx, url):
                check(ctx, url)
            print(target, 'mobile wallpaper picker OK')
