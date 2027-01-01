"""Check visual preferences on the real launcher without rebuilding its tiles."""
import sys
from directory import ROOT, expect, open_page, sync_playwright


def check(pw, target):
    browser = pw.chromium.launch(channel='msedge' if target == 'edge' else target)
    ctx = browser.new_context(viewport=dict(width=390, height=844), has_touch=True,
                              is_mobile=True, offline=True, reduced_motion='reduce')
    p, errors = open_page(ctx, (ROOT / 'dist' / target / 'index.html').as_uri())
    p.evaluate("()=>view(true,'tablet')")
    p.evaluate("""()=>{
        state.snapGrid=true
        draw()
        window.originalTile = document.querySelector('.plane .launch')
        window.originalIcon = originalTile.querySelector('img')
        settings('full')
    }""")
    for style in ('glass', 'native', 'soft', 'glass'):
        p.select_option('[name=iconStyle]',style)
        assert p.evaluate("""style=>state.iconStyle===style && document.body.dataset.iconStyle===style
          && originalTile.isConnected && originalIcon===originalTile.querySelector('img')
          && getComputedStyle(originalTile.querySelector('.glyph')).backdropFilter==='none'""", style)
    expect(p.locator('[data-toggle=showLabels]')).to_be_hidden()
    p.select_option('[name=iconStyle]','soft')
    p.locator('[data-toggle=showLabels]').tap()
    p.select_option('[name=iconStyle]','glass')
    p.locator('#studioClose').tap()
    p.reload()
    p.wait_for_function('ready && state.full')
    expect(p.locator('body')).to_have_attribute('data-icon-style','glass')
    expect(p.locator('.plane .caption').first).to_be_hidden()
    p.evaluate('organize(true)')
    switch = p.locator('#phoneTools > button:nth-child(3)')
    expect(switch).to_have_attribute('id', 'phoneIconStyle')
    p.evaluate("()=>{window.tileBeforeSwitch=document.querySelector('.plane .launch');window.initialSheet=sheetIndex}")
    for style in ('native','soft','glass','native'):
        before = p.evaluate('state.iconStyle')
        switch.tap()
        expect(p.locator('#phoneStyleSheet [aria-pressed=true]')).to_have_attribute('data-icon-choice',before)
        assert p.evaluate('state.iconStyle') == before
        p.locator(f'[data-icon-choice="{style}"]').tap()
        expect(p.locator('body')).to_have_attribute('data-icon-style',style)
        assert p.evaluate('''style=>organizing && !dlg.open && !studio.open && sheetIndex===initialSheet
             && tileBeforeSwitch.isConnected && JSON.parse(localStorage.getItem(storeKey)).iconStyle===style
             && !state.showLabels''',style)
    p.locator('#layoutUndo').tap()
    expect(p.locator('body')).to_have_attribute('data-icon-style','glass')
    p.locator('#layoutRedo').tap()
    expect(p.locator('body')).to_have_attribute('data-icon-style','native')
    p.reload()
    p.wait_for_function('ready && state.full')
    expect(p.locator('body')).to_have_attribute('data-icon-style','native')
    p.evaluate('organize(true)')
    for part in ('#clock', 'form'):
        p.locator(part).click()
        expect(p.locator('main .editFocus')).to_have_count(1)
        assert p.locator(part).evaluate("el=>getComputedStyle(el,'::after').content!=='none'")
    p.locator('#phoneWallpaper').tap()
    expect(p.locator('[data-paper]')).to_have_count(20)
    p.locator('[data-paper=silver]').tap()
    for w,h in [(390,844),(844,390)]:
        p.set_viewport_size(dict(width=w,height=h))
        assert p.eval_on_selector('#land',"el=>getComputedStyle(el).backgroundImage.includes('radial-gradient')")
    assert not errors, errors
    browser.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome']:
            check(pw,target)
            print(target, 'desktop theme OK')
