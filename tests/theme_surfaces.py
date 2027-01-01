"""Check accent inheritance, active rows, clipping and focus in offline test profiles."""
import sys
from bookmarks import seed, test_extension
from directory import ROOT, expect, isolated, open_page, sync_playwright
from theme import css


def themed(p, selector, prop, variable, pseudo=None):
    """Compare rendered colors, including browser-normalized CSS color functions."""
    actual, desired = p.locator(selector).first.evaluate("""(el,[key,variable,pseudo])=>{
        const sample=document.createElement('span')
        const styles=getComputedStyle(el,pseudo)
        const actual=styles.getPropertyValue(key)
        const value=styles.getPropertyValue(variable)
        if(!value)return [actual,variable+' is not defined']
        sample.style.color=value
        document.body.append(sample)
        const expected=getComputedStyle(sample).color
        sample.remove()
        return [actual,expected]
    }""", [prop, variable, pseudo])
    assert actual == desired, (selector, prop, actual, variable, desired)


def swatch(p, lite=False):
    if not lite:
        p.evaluate("async()=>{await view(true,'tablet');state.motion=false;draw()}")
    p.evaluate("settings('home')")
    p.select_option('#accentMode', 'custom')
    p.click('[data-swatch="#7653b7"]')
    p.click('#studioClose')
    p.mouse.move(60, 31)


def setting_tabs(p):
    for name, selector in [('home','#layoutStyles'),('plugins','#segments'),
                           ('wallpaper','.wallTabs'),('wallengine','.wePages')]:
        p.evaluate('key=>settings(key)', name)
        if name=='wallpaper' and not p.evaluate("Platform.extension"):
            expect(p.locator('h3#wallLib')).to_have_text('在线图库')
            expect(p.locator(selector)).to_have_count(0)
            p.click('#studioClose')
            continue
        expect(p.locator(selector)).to_be_visible()
        themed(p, selector, 'background-color', '--tab-track')
        themed(p, selector+' :is([aria-pressed=true],[aria-selected=true])', 'color', '--active-ink')
        if name=='plugins':
            themed(p,'.pluginGrid [data-plugin] .moduleIcon','color','--active-ink')
            themed(p,'.pluginGrid [data-plugin] .moduleIcon','background-color','--select-bg')
            action=p.locator('#segments [aria-pressed=false]').first
            action.hover()
            themed(p,'#segments [aria-pressed=false]:hover','background-color','--hover')
            p.mouse.move(0,0)
        p.click('#studioClose')


def bright_actions(p):
    p.evaluate("settings('home')")
    p.locator('#accentHex').fill('#FFFF00')
    p.locator('#accentHex').press('Enter')
    p.evaluate("settings('wallpaper')")
    action = '#wallFind'
    before = css(p, action, 'background-color')
    p.locator(action).hover()
    themed(p, action, 'background-color', '--theme-hover')
    themed(p, action, 'color', '--active-ink')
    assert css(p, action, 'background-color') != before
    themed(p, '#wallTerm', 'color', '--muted', '::placeholder')
    p.evaluate("settings('tiles')")
    p.locator('#studioContent [aria-label="磁贴工坊"]').click()
    themed(p, 'dialog.tileWorkshop #brand', 'color', '--muted', '::placeholder')
    # Artwork uses the picked colour even when buttons need a darker fill.
    workshop = p.locator('dialog.tileWorkshop')
    workshop.locator('[aria-label="编辑 github.com"]').click()
    workshop.locator('#theme').click()
    expect(workshop.locator('#hex')).to_have_value('#FFFF00')
    assert css(p, 'dialog.tileWorkshop #theme', 'background-color', '::before') == 'rgb(255, 255, 0)'
    themed(p, 'dialog.tileWorkshop #apply', 'background-color', '--primary-fill')
    assert css(p, 'dialog.tileWorkshop #apply', 'background-color') != 'rgb(255, 255, 0)'
    p.click('dialog.tileWorkshop #close')
    p.evaluate("settings('home')")
    p.click('[data-swatch="#7653b7"]')
    p.click('#studioClose')


def tile_styles(p):
    p.evaluate("async()=>{state.mode='black';await view(true,'tiles');draw()}")
    p.click('.t-rail [aria-label="设置"]')
    p.select_option('select[aria-label=磁贴背景]', label='显示壁纸')
    expect(p.locator('.tileHome')).to_have_attribute('data-tile-background', 'wallpaper')
    p.locator('.t-shade input').fill('45')
    p.click('#studioClose')
    p.locator('.t-board [data-card=timeCard]').first.click()
    current = '.t-sample:has(>button[aria-pressed=true])'
    themed(p, current+' button', 'color', '--active-ink')
    themed(p, current, 'background-color', '--select-bg', '::before')
    # The opaque selection strip must stop before the translucent preview.
    assert p.locator(current).evaluate("""el=>{
        const height=parseFloat(getComputedStyle(el,'::before').height)
        return height>0 && height<=el.querySelector('.t-preview').offsetTop
    }""")
    p.keyboard.press('Escape')


def grid_preview(p):
    p.evaluate("settings('full')")
    mode = p.locator('#moduleBody select[name=snapGrid]')
    mode.select_option(label='手机桌面')
    p.locator('#gridControls summary').click()
    reserved = '#gridDiagram .reserved'
    count = p.locator(reserved).count()
    assert count > 0
    themed(p, reserved, 'background-color', '--accent')
    expect(p.locator('#gridCapacity')).to_contain_text(f'组件占用 {count} 格')
    mode.select_option(label='Windows 桌面')
    p.click('#studioClose')


def badges(p):
    field = p.locator('#q')
    p.evaluate("state.desktopSearch=true;draw()")
    field.fill('test')
    field.press('Escape')
    assert css(p, '.searching #pages .glyph.edgeIcon', 'overflow') == 'visible'
    assert css(p, '.searching #pages .glyph.edgeIcon>.mini', 'border-radius') != '0px'
    field.fill('')
    p.evaluate("state.desktopSearch=false;draw()")


def clear_search(p, selector):
    field = p.locator(selector).first
    field.fill('中文')
    themed(p, selector, 'caret-color', '--active-ink')
    if p.evaluate("CSS.supports('selector(input::-webkit-search-cancel-button)')"):
        box = field.bounding_box()
        inset = field.evaluate("el=>parseFloat(getComputedStyle(el).paddingRight)")
        field.click(position={'x': box['width'] - inset - 10, 'y': box['height']/2})
        expect(field).to_have_value('')
    else:
        field.fill('')


def suggestions(p, enhanced):
    field = p.locator('#q')
    clear_search(p, '#q')
    field.fill('gta6')
    field.press('ArrowDown')
    focus = '#suggest .wordLine:has(.result:focus-visible)'
    expect(p.locator(focus)).to_have_count(1)
    themed(p, focus, 'background-color', '--select-bg')
    themed(p, focus+' b', 'color', '--active-ink')
    themed(p, focus+' .complete', 'color', '--active-ink')
    themed(p, focus+' .suggestParts span', 'color', '--ink')
    if enhanced:
        p.click('#suggest [data-tab=groups]')
        field.press('ArrowDown')
        themed(p, '#suggest .groupHit:focus-visible', 'background-color', '--select-bg')
    p.keyboard.press('Escape')
    expect(p.locator('#suggest')).to_be_hidden()
    field.fill('')
    p.mouse.click(24, 300)


def workspace(p):
    icons = p.locator('#pages .app .launch')
    icons.first.click(modifiers=['Control'])
    icons.nth(1).click(modifiers=['Control'])
    icons.nth(1).click(button='right')
    p.keyboard.press('ArrowDown')
    focused = '#freeArrange button:focus-visible'
    themed(p, focused, 'color', '--active-ink')
    themed(p, focused, 'background-color', '--select-bg')
    p.keyboard.press('Escape')
    p.mouse.click(10, 140)
    p.evaluate("organize(true)")
    themed(p, '#doneEditing', 'background-color', '--primary-fill')
    expect(p.locator('#phoneWidgets')).to_be_hidden()
    p.click('#editWidgets')
    p.get_by_role('button',name='小组件市场',exact=True).click()
    clear_search(p, '.widgetToolbar input')
    assert css(p, '.widgetToolbar input', 'outline-style') == 'none'
    themed(p, '.widgetToolbar label', 'outline-color', '--accent')
    p.locator('.widgetCard [data-widget=clock]').hover()
    themed(p, '.widgetCard [data-widget=clock]>svg', 'background-color', '--widget-action')
    p.click('.widgetCard:has([data-widget=search]) [data-configure]')
    themed(p, '#widgetApply', 'background-color', '--primary-fill')
    p.click('#widgetCancel')
    p.click('#close')
    p.click('#doneEditing')


def directory(p):
    p.evaluate("async()=>{await view(true,'directory');state.directoryStyle='groups';draw()}")
    clear_search(p, '.dirControls input')
    assert css(p, '.dirControls input', 'outline-style') == 'none'
    themed(p, '.dirControls label', 'outline-color', '--accent')
    assert 'inset' in css(p, '.dirBar .active', 'box-shadow'), 'active underline must fit inside scrolling nav'
    p.click('.dirStyle')
    p.keyboard.press('ArrowDown')
    themed(p, '#dirMenu button:focus-visible', 'background-color', '--select-bg')
    p.keyboard.press('Escape')
    p.evaluate("state.directoryStyle='cards';draw()")
    groups = p.locator('#directory .dirLabel :is(strong,.siteLink)>svg')
    assert groups.count() > 1
    assert len(set(groups.evaluate_all("els=>els.map(el=>getComputedStyle(el).color)"))) == 1
    themed(p, '#directory .dirLabel :is(strong,.siteLink)>svg', 'color', '--active-ink')


def omni(p):
    p.emulate_media(color_scheme='light')
    p.evaluate("settings('omni')")
    pages = p.locator('#workspace nav .page')
    pages.first.click()
    primary = '#workspace .btn.primary:visible'
    themed(p, primary, 'background-color', '--primary-fill')
    p.locator(primary).first.hover()
    assert css(p, primary, 'background-color') != 'rgb(5, 105, 164)'
    pages.nth(2).click()
    clear_search(p, '#workspace section .findbox input')
    search = '#workspace .findbox:focus-within'
    assert css(p, search, '--accent') == css(p, search, '--control')
    assert css(p, search, '--control') == css(p, 'body', '--accent')
    p.emulate_media(color_scheme='dark')
    expect(p.locator('#omni.dark')).to_be_visible()
    themed(p, '#workspace section .findbox input', 'caret-color', '--active-ink')
    assert css(p, search, '--accent') != css(p, search, '--control')
    assert 'inset' in css(p, primary, 'box-shadow')
    manager = p.locator('#workspace[open]')
    manager.locator('nav [data-page=library]').click()
    join = manager.locator('.platform-actions').first.get_by_role('button', name='加入组')
    menu = manager.locator('.join-menu')
    for keyboard in (True, False):
        join.click()
        expect(menu).to_be_visible()
        if keyboard:
            menu.get_by_role('button', name='新建搜索组').focus()
            p.keyboard.press('Tab')
        else:
            manager.locator('section[data-page=library] .findbox input').first.click()
        expect(menu).to_have_count(0)
    p.click('#studioClose')


def bookmarks(pw):
    # Only the disposable extension fixture has a bookmarks permission.
    with test_extension(pw, ROOT/'dist'/'chrome') as ctx:
        p, errors = open_page(ctx, 'chrome://newtab/')
        seed(p)
        swatch(p)
        p.evaluate("settings('bookmarks')")
        p.wait_for_selector('#bookmarkPanel #makeMark')
        clear_search(p, '#bookmarkPanel #lookup')
        themed(p, '#bookmarkPanel #makeMark', 'background-color', '--primary-fill')
        p.locator('#bookmarkPanel .bookmark .icon').first.hover()
        themed(p, '#bookmarkPanel .bookmark .icon:hover', 'color', '--active-ink')
        p.locator('.barCopy').click()
        expect(p.locator('#dirLive.active')).to_be_visible()
        themed(p, '#dirLive.active', 'color', '--active-ink')
        assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        for edition in sys.argv[1:] or ['edge', 'lite-edge', 'via', 'extension']:
            if edition == 'extension':
                bookmarks(pw)
            else:
                lite = edition.startswith('lite-') or edition == 'via-core'
                target = 'via' if edition == 'via-core' else edition.removeprefix('lite-')
                root = ROOT/'dist'
                with isolated(pw, target, root/'lite' if edition.startswith('lite-') else root) as (ctx, url):
                    if edition == 'via-core':
                        url = (root/'via-core'/'Tablay.html').as_uri()
                    p, errors = open_page(ctx, url)
                    swatch(p, lite)
                    enhanced = not lite and target != 'via'
                    if enhanced:
                        setting_tabs(p)
                        bright_actions(p)
                        grid_preview(p)
                        badges(p)
                    suggestions(p, enhanced)
                    if not lite:
                        workspace(p)
                        directory(p)
                    if enhanced:
                        tile_styles(p)
                        omni(p)
                    assert not errors, errors
            print(edition, 'themed surfaces OK', flush=True)
