"""Desktop materials are independent of layout, icon preferences and wallpaper."""
import argparse
from pathlib import Path

from directory import ROOT, expect, isolated, open_page, sync_playwright
from theme_surfaces import themed


SEED = """async phone => {
    await view(true, 'tablet')
    const folder = {uid:'files', name:'资料', largeFolder:phone, items:slots([
        site('GitHub','github.com'),site('豆瓣','douban.com'),site('文档','docs.invalid')
    ])}
    Object.assign(state,{
        page:0,snapGrid:phone,horizontal:true,iconStyle:'soft',showLabels:true,desktopIconsVisible:true,
        onlineIcons:false,motion:true,uiAccent:{mode:'custom',color:'#FFCC00'},
        pages:[{uid:'work',items:slots([folder,site('搜索','bing.com'),site('项目','github.com')])},
               {uid:'second',items:[]}],
        placements:[{uid:'timer',type:'clock',page:'work',part:0,x:50,y:14}]
    })
    draw()
}"""


# Measure the existing controls in place, including the fixed page controls
# and any open editor. A backdrop filter must never be applied per shortcut.
MEASURE = """async ([windows, surface]) => {
    state.windowsSettings = windows
    syncMaterial()
    await document.fonts.ready
    await new Promise(requestAnimationFrame)
    const css = getComputedStyle
    const visible = sel => [...document.querySelectorAll(sel)].filter(el=>el.getClientRects().length)
    const boxes = visible(
        '#pages .app,.launch,.glyph,.stack i,.folderQuick>*,.caption,[data-placement],'+
        '#phoneTools,#phoneTools button,.pageTools,#tray,#pager,#pager button,#deskBatch,'+
        'dialog[open],dialog[open] :is(button,input,select,.widgetCard,.widgetFields,.widgetPreview)'
    ).map(el=>{
        const r = el.getBoundingClientRect(), s = css(el)
        return [el.id || el.localName,r.x,r.y,r.width,r.height,s.fontSize,s.borderRadius,s.display]
    })
    const panel = document.querySelector(surface)
    const style = css(panel)
    const blur = el => css(el).backdropFilter || 'none'
    return {
        boxes, data: JSON.stringify([state.pages,state.placements,state.iconStyle,state.showLabels,
                                    state.desktopIconsVisible,state.snapGrid]),
        fill: [style.backgroundColor,style.backgroundImage],
        blur: blur(panel), scrim: panel.matches('dialog') ? css(panel,'::backdrop').backdropFilter : 'none',
        support: CSS.supports('backdrop-filter:blur(1px)') &&
            !matchMedia('(prefers-reduced-transparency:reduce),(forced-colors:active)').matches,
        repeated: visible('.app,.launch,.glyph,.stack i,.widgetCard,.widgetPreview,.calendarCard')
            .filter(el=>blur(el)!=='none').map(el=>el.className)
    }
}"""


def compare(p, name, surface, shots):
    expect(p.locator(surface)).to_be_visible()
    frames = []
    for windows in [False, True]:
        state = p.evaluate(MEASURE, [windows, surface])
        if shots:
            p.screenshot(path=shots / f"{name}-{'windows' if windows else 'modern'}.png")
        assert not state['repeated'], (name, state['repeated'])
        assert ('blur(' in state['blur']) == (windows and state['support']), (name, windows, state['blur'])
        assert state['scrim'] in [None, 'none'], (name, state['scrim'])
        frames.append(state)
    modern, windows = frames
    assert modern['data'] == windows['data'], (name, 'saved layout changed')
    assert modern['boxes'] == windows['boxes'], (name, 'controls moved')
    if windows['support']:
        assert modern['fill'] != windows['fill'], (name, modern['fill'])


def sticky_toolbar(p):
    if not p.evaluate("CSS.supports('container-type:scroll-state')"):
        return
    # No extra rectangle at rest. A scrolled card must not show behind the
    # controls once the toolbar is pinned to the top of the viewport.
    states = p.locator('.widgetToolbar').evaluate("""async bar=>{
        const list = bar.closest('#modal')
        const snapshots = []
        for (const offset of [0,list.scrollHeight,0]) {
            list.scrollTop = offset
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
            snapshots.push(getComputedStyle(bar,'::before').display)
        }
        return snapshots
    }""")
    assert states == ['none','block','none'], states


def check(ctx, url, shots=None):
    p, errors = open_page(ctx, url)
    for phone, width, height in [(False, 1366, 768), (True, 390, 844)]:
        kind = 'phone' if phone else 'desktop'
        p.set_viewport_size(dict(width=width, height=height))
        p.evaluate(SEED, phone)
        if phone:
            expect(p.locator('#pages .largeFolder')).to_have_count(1)
        p.evaluate("window.originalLaunch = document.querySelector('#pages .launch')")
        for wallpaper, color in [('white','rgb(0, 0, 0)'), ('black','rgb(255, 255, 255)')]:
            p.evaluate("mode=>{state.mode=mode;applyWallpaperTone();landscape(mode)}", wallpaper)
            compare(p, f'{kind}-{wallpaper}', '#pager', shots)
            expect(p.locator('#pages .caption').first).to_have_css('color', color)
            assert p.evaluate('originalLaunch.isConnected')
            p.evaluate('openFolder(current().items[0])')
            compare(p, f'{kind}-{wallpaper}-folder', '#tray', shots)
            expect(p.locator('#inside .caption').first).to_have_css('color','rgb(0, 0, 0)')
            p.evaluate('closeFolder()')
        p.evaluate('state.showLabels=false;applyIconStyle()')
        compare(p, f'{kind}-hidden-labels', '#pager', shots)
        expect(p.locator('#pages .caption').nth(1)).to_have_css('opacity', '0')
        p.evaluate('state.showLabels=true;applyIconStyle()')
        if phone:
            p.evaluate("state.iconStyle='glass';applyIconStyle()")
            expect(p.locator('#pages .caption').first).to_be_hidden()
            compare(p, 'phone-glass-icons', '#pager', shots)
            assert p.locator('#pages .launch').first.evaluate(
                "el=>getComputedStyle(el).backgroundColor.startsWith('rgba(')")
            p.evaluate("state.iconStyle='soft';applyIconStyle()")
        else:
            p.evaluate('state.desktopIconsVisible=false;applyIconStyle()')
            compare(p, 'desktop-hidden-icons', '#pager', shots)
            expect(p.locator('#pages .launch').first).to_be_hidden()
            p.evaluate('state.desktopIconsVisible=true;applyIconStyle()')
            themed(p, '#pager .current', 'background-color', '--select-bg')
            shortcuts = p.locator('#pages .launch')
            shortcuts.nth(1).click(modifiers=['Control'])
            shortcuts.nth(2).click(modifiers=['Control'])
            expect(p.locator('#pages .batchSelected')).to_have_count(2)
            shortcuts.nth(2).click(button='right')
            compare(p, 'arrange', '#freeArrange', shots)
            p.keyboard.press('Escape')
            p.mouse.click(12, 150)
        p.evaluate('organize(true)')
        if phone:
            p.click('#phoneIconStyle')
            compare(p, 'phone-style', 'dialog:has(#phoneStyleSheet)', shots)
            themed(p, '#phoneStyleSheet [aria-pressed=true]', 'background-color', '--select-bg')
            p.click('#close')
            p.click('#phoneWallpaper')
            compare(p, 'phone-wallpaper', 'dialog:has(#phoneWallSheet)', shots)
            p.click('#close')
        p.evaluate('WidgetPicker.open()')
        compare(p, f'{kind}-picker', 'dialog:has(#widgetEditor)', shots)
        if phone:
            sticky_toolbar(p)
        p.click('.widgetCard:has([data-widget=search]) [data-configure]')
        compare(p, f'{kind}-widget', 'dialog:has(#widgetEditor)', shots)
        themed(p, '#widgetApply','background-color','--primary-fill')
        assert p.evaluate("!document.querySelector('#widgetEditor').getAnimations({subtree:true}).length")
        p.click('#widgetCancel')
        p.click('#close')
        p.click('#doneEditing')
    assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('--shots', type=Path)
    parser.add_argument('targets', nargs='*', default=['edge','via'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            with isolated(pw,target,args.dist.resolve()) as (ctx,url):
                check(ctx,url,args.shots / target if args.shots else None)
                print(target, 'desktop materials OK')
