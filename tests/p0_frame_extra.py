"""Inspect inset tile geometry, menus and native drag with an isolated Edge build."""
import argparse
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from directory import open_page
from integration import ROOT
from tile_drag_workflow import center, clean, pin, section, seed, settle, start
from tile_performance import seed_wallpaper


def check(p, output):
    p.set_default_timeout(4500)
    original = seed(p)
    seed_wallpaper(p)
    root = p.locator('.tileHome')
    settings = p.locator('.t-rail [aria-label=设置]')
    close = p.locator('#studioClose')
    side = p.locator('.t-side-list')
    scroll = p.locator('.t-scroll')
    menu = p.locator('.t-menu:not(.t-flyout):visible')
    toggle = p.locator('input[aria-label=半透明磁贴]')

    def shot(name):
        if output:
            output.mkdir(exist_ok=True, parents=True)
            p.screenshot(path=output / (name+'.png'), scale='css', animations='disabled')

    def resize(width, height):
        p.set_viewport_size({'width': width, 'height': height})
        p.evaluate('()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))')
        expect(side).to_have_count(int(width >= 900))
        assert root.evaluate("""el=>{
          const b=el.getBoundingClientRect(), start=document.querySelector('#tileStart')
          const panels=[el,...el.querySelectorAll('.t-rail,.t-side-list,.t-scroll,.t-column')]
          return b.x>0&&b.y>0&&b.right<innerWidth&&b.bottom<=start.getBoundingClientRect().top+1&&
            panels.every(node=>node.scrollWidth<=node.clientWidth+1)&&
            getComputedStyle(el).backdropFilter==='none'
        }"""), (width, height, root.bounding_box())

    def hit(panel):
        expect(panel).to_be_in_viewport(ratio=.99)
        assert panel.evaluate("""m=>[...m.querySelectorAll('button:enabled:not([hidden])')].every(b=>{
          const r=b.getBoundingClientRect()
          return b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
        })"""), (p.viewport_size, panel.bounding_box())

    def context(item):
        x, y = center(item)
        p.mouse.click(x, y, button='right')
        hit(menu)
        box = menu.bounding_box()
        # The menu can flip at either edge, but cannot drift by the panel inset.
        assert box['x']-2 <= x <= box['x']+box['width']+2, (x, box)
        assert box['y']-2 <= y <= box['y']+box['height']+2, (y, box)
        assert min(abs(x-box['x']), abs(x-box['x']-box['width']), abs(box['x']-4)) <= 2, (x, box)

    settings.click()
    p.locator('select[aria-label=磁贴布局]').select_option('panel')
    expect(root).to_have_attribute('data-tile-frame', 'panel')
    assert root.evaluate("el=>getComputedStyle(el,'::before').backdropFilter==='none'")
    p.locator('#studioNav [data-section=home]').click()
    p.locator('[name=windowsSettings]').select_option(label='WinUI')
    close.click()
    assert root.evaluate("el=>getComputedStyle(el,'::before').backdropFilter.includes('blur(')")
    for w, h in [(1600,900),(1366,768),(900,640),(899,640),(740,650),(584,288),(390,620),(320,560)]:
        resize(w, h)
        if w in (1366, 390):
            shot('frame-'+str(w))
        context(pin(p, 'D'))
        if w in (1600, 584, 320):
            menu.locator('[aria-label=调整大小]').click()
            fly = p.locator('.t-flyout')
            hit(fly)
            start_box=p.locator('#tileStart').bounding_box()
            surface=fly.bounding_box()
            if start_box:
                assert surface['y']+surface['height']<=start_box['y'] or surface['x']>=start_box['x']+start_box['width']
            shot('sizes-'+str(w))
            p.keyboard.press('Escape')
            expect(menu).to_be_visible()
        p.keyboard.press('Escape')
        expect(menu).to_have_count(0)

    resize(1600, 900)
    side.evaluate('el=>el.scrollTop=el.scrollHeight')
    last = side.locator('.t-row[aria-label=U]')
    expect(last).to_be_in_viewport(ratio=.99)
    context(last)
    expect(menu.locator('[aria-label=编辑网站]')).to_be_visible()
    shot('index-end')
    p.keyboard.press('Escape')

    # Keep the grab point, group preview and noncommitting Escape in sync.
    owner = section(p, '下方').locator('.t-header')
    dest = section(p, '满行').locator('.t-header')
    x, y = center(owner)
    u, v = center(dest)
    grab = owner.locator('..').bounding_box()
    p.mouse.move(x, y)
    p.mouse.down()
    p.mouse.move(u, v, steps=8)
    ghost = p.locator('.t-group-ghost').bounding_box()
    bar = p.locator('.t-drop-bar').bounding_box()
    assert abs(ghost['x']+x-grab['x']-u) < 1.5 and abs(ghost['y']+y-grab['y']-v) < 1.5, ghost
    assert abs(bar['x']-ghost['x']) < 1.5 and abs(bar['width']-ghost['width']) < 1.5, bar
    shot('group-drag')
    p.keyboard.press('Escape')
    p.mouse.up()
    clean(p)
    assert center(owner) == (x, y)

    # The same slot must be previewed, committed and restored after reopening.
    grid = section(p, '满行').locator('.t-grid').bounding_box()
    target = grid['x']+155, grid['y']+grid['height']+12
    start(p, 'E', target)
    ghost = center(p.locator('.t-ghost'))
    assert all(abs(a-b) < 1.5 for a,b in zip(target,ghost)), (target,ghost)
    preview = p.locator('.t-target').bounding_box()
    assert abs(preview['x']-grid['x']-104) < 1.5 and abs(preview['y']-grid['y']-104) < 1.5
    shot('pin-drag')
    p.mouse.up()
    settle(p)
    clean(p)
    assert pin(p, 'E').bounding_box() == preview
    assert p.evaluate('state.pages') == original
    p.evaluate('configRepository.flush()')
    p.reload()
    expect(root).to_have_attribute('data-tile-frame', 'panel')
    expect(side).to_be_visible()
    expect(pin(p, 'E')).to_be_visible()
    settle(p)
    assert pin(p, 'E').bounding_box() == preview
    resize(900, 465)
    scroll.evaluate('el=>el.scrollTop=el.scrollHeight')
    item = pin(p, 'U')
    expect(item).to_be_in_viewport(ratio=.99)
    context(item)
    menu.locator('[aria-label=重命名]').click()
    field = p.locator('.t-pin-name')
    expect(field).to_be_focused()
    expect(field).to_be_in_viewport(ratio=.99)
    before, after = item.bounding_box(), field.bounding_box()
    assert abs(before['y']+before['height']-after['y']-after['height']) < 1.5, (before,after)
    assert after['x'] < before['x']+before['width'] and before['x'] < after['x']+after['width']
    panel = root.bounding_box()
    assert panel['x'] <= after['x'] and after['x']+after['width'] <= panel['x']+panel['width'], (panel,after)
    shot('rename-scrolled')
    field.press('Escape')
    settings.click()
    toggle.check()
    p.locator('.t-shade input').fill('0')
    close.click()
    p.evaluate("document.querySelector('#extras').style.background='black'")
    expect(root).to_have_class(re.compile(r'\bis-clear\b'))
    expect(side).to_be_visible()
    shot('dark-wallpaper')
    # At zero wash the underlying wallpaper may be completely black. Check
    # both the alphabet headings and site names against the index surface.
    ratios = side.evaluate("""el=>{
      const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
      function luminance(color){
        ctx.fillStyle=color
        ctx.fillRect(0,0,1,1)
        const [r,g,b]=Array.from(ctx.getImageData(0,0,1,1).data,
          v=>v<=10?v/3294.6:((v/255+.055)/1.055)**2.4)
        return .2126*r+.7152*g+.0722*b
      }
      return ['.t-side-heading','.t-row'].map(selector=>{
        const style=getComputedStyle(el.querySelector(selector))
        luminance('black')
        luminance(getComputedStyle(el).backgroundColor)
        const bg=luminance(style.backgroundColor),fg=luminance(style.color)
        return (Math.max(bg,fg)+.05)/(Math.min(bg,fg)+.05)
      })
    }""")
    assert min(ratios) >= 4.5, ratios
    assert p.evaluate('state.pages') == original


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--build', type=Path, default=ROOT/'dist/edge')
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    ext = str(args.build.resolve())
    with sync_playwright() as pw, pw.chromium.launch_persistent_context(
            '', channel='msedge', headless=True, offline=True, reduced_motion='reduce',
            viewport={'width':1600,'height':900}, device_scale_factor=1.25,
            args=['--disable-sync','--disable-background-networking',
                  '--disable-extensions-except='+ext,'--load-extension='+ext]) as ctx:
        page, errors = open_page(ctx, 'edge://newtab/')
        check(page, args.output)
        assert not errors, errors
    print('PASS tile panel, 125% scale, widths 320–1600, menus, drag, reload and scrolled rename')
