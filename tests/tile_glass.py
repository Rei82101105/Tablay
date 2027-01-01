"""Check the same board in both WinUI finishes, including the reduced-effects path."""
import argparse
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from directory import open_page
from integration import ROOT, isolated
from tile_materials import prepare, sample
from settings_contrast import readable


def select(page, name, value):
    page.locator('.t-rail [aria-label=设置]').click()
    picker = page.locator(f'select[aria-label="{name}"]')
    expect(picker).to_have_count(1)
    picker.select_option(value)
    expect(picker).to_have_value(value)
    page.locator('#studioClose').click()
    page.mouse.move(1, 1)


def transparency(page, checked):
    page.locator('.t-rail [aria-label=设置]').click()
    switch = page.locator('input[aria-label=半透明磁贴]')
    expect(switch).to_be_enabled()
    switch.set_checked(checked)
    assert switch.is_checked() == checked
    page.locator('#studioClose').click()
    page.mouse.move(1, 1)


def metrics(p):
    return p.evaluate("""()=>{
      const q=s=>document.querySelector('.tileHome '+s), css=s=>getComputedStyle(q(s))
      const full='.t-bookmark[data-size=full]'
      return {
        glass:document.querySelector('.tileHome').dataset.glass,
        radii:['full','strip','short','m'].map(size=>parseFloat(css('.t-grid>.t-pin[data-size='+size+']').borderTopLeftRadius)),
        blur:getComputedStyle(document.querySelector('.tileHome')).backdropFilter,
        text:css(full+' .t-name').color,
        box:css(full).boxShadow,
        icon:css(full+' .t-mark').backgroundColor,
        domain:q('.t-bookmark[data-size=strip]:not(.t-has-note) .t-detail').textContent,
        first:q(full+' .t-detail').textContent,
        allFit:[...document.querySelectorAll('.t-bookmark')].every(el=>{
          const r=el.getBoundingClientRect()
          return [...el.querySelectorAll('.t-mark,.t-name,.t-detail')].every(child=>{
            const box=child.getBoundingClientRect()
            return !box.width||box.left>=r.left-1&&box.right<=r.right+1&&box.top>=r.top-1&&box.bottom<=r.bottom+1
          })
        })
      }
    }""")


def contrast(p):
    # Probe the actual composite, including the gradient over extreme frames.
    # A middling wash can give less contrast than either end of the slider.
    p.set_viewport_size(dict(width=1430,height=768))
    sample(p,'windows')
    p.evaluate("new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))")
    try:
        for kind in ['classic','clear']:
            for wash in [0,45,67,80,100]:
                p.evaluate("""([mode,n])=>{
                  const root=document.querySelector('.tileHome')
                  document.querySelector('#extras').style.background='black'
                  root.dataset.glass=mode
                  root.style.setProperty('--book-wash',n+'%')
                  root.style.setProperty('--tile-soften',Math.min(2,n/48)+'px')
                }""",[kind,wash])
                try:
                    readable(p,'.t-head .t-header span','.t-dayline','.t-bookmark[data-size=full] .t-name',
                             '.t-bookmark[data-size=full] .t-detail','.t-captioned .t-label',
                             '.t-bookmark[data-size=strip] .t-detail')
                except AssertionError as exc:
                    raise AssertionError((kind,wash,str(exc))) from exc
    finally:
        p.evaluate("document.querySelector('#extras').style.removeProperty('background')")


def check(p):
    p.set_viewport_size(dict(width=2002, height=1050))
    prepare(p)
    sample(p, 'windows')
    original = p.evaluate('JSON.parse(state.desktopData.tiles).groups')
    select(p, '磁贴边角', 'soft')
    normal = sample(p,'windows')
    def board_glass(data):
        return [name for name in data['glass'] if {'t-menu','t-gallery'}.isdisjoint(name.split())]

    assert len(board_glass(normal))==1 and 'tileHome' in board_glass(normal)[0], normal['glass']
    baseline = metrics(p)
    full, strip, short, square = baseline['radii']
    assert 30<=full<=40 and 14<=strip<=21 and strip==short and square<strip, baseline
    assert baseline['first']=='Web 开发文档与示例' and '.' in baseline['domain']
    assert baseline['glass']=='classic', baseline
    for name in ['clear','classic','clear']:
        transparency(p, name=='clear')
        win = sample(p, 'windows')
        data = metrics(p)
        assert data['glass']==name and data['allFit'], data
        assert win['geometry']==normal['geometry'] and board_glass(win)==board_glass(normal), name
        assert data['text']==baseline['text'] and data['icon']==baseline['icon'], data
        assert data['box']==baseline['box'], data
        if name=='clear':
            assert all(0 < a < b for a,b in zip(win['fills'],normal['fills'])), win['fills']
            radius=lambda s:float(s.split('blur(')[1].split('px')[0])
            assert 0 < radius(data['blur']) < radius(baseline['blur']), data
        assert (data['blur']==baseline['blur'])==(name=='classic'), data
        plain = sample(p, 'modern')
        assert plain['geometry']==normal['geometry'] and plain['glass']==[]
        assert min(plain['fills'])==255 and metrics(p)['text']==baseline['text']
        sample(p,'windows')
    p.reload()
    expect(p.locator('.tileHome')).to_have_attribute('data-glass','clear')
    expect(p.locator('.tileHome')).to_have_attribute('data-book-corners','soft')
    assert p.evaluate('JSON.parse(state.desktopData.tiles).groups')==original
    for width in [2002,1366,820,390,320]:
        p.set_viewport_size(dict(width=width,height=920))
        p.wait_for_timeout(100)
        before=sample(p,'windows')
        data=metrics(p)
        assert data['allFit'] and before['scroll']<=1,(width,data)
        assert sample(p,'modern')['geometry']==before['geometry'],width
    if p.context.browser.browser_type.name=='chromium':
        contrast(p)
    p.emulate_media(forced_colors='active')
    assert not sample(p,'windows')['glass']


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('targets',nargs='*')
    args=parser.parse_args()
    with sync_playwright() as pw:
        for name in args.targets or ['edge','extension']:
            with isolated(pw,name,args.dist.resolve()) as (ctx,url):
                page,errors=open_page(ctx,url)
                check(page)
                assert not errors,errors
                print(name,'soft cards and WinUI glass OK',flush=True)
