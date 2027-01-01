"""Configure phone widgets without changing other copies or global preferences."""
import re
import sys
from directory import ROOT, expect, open_page, sync_playwright


def check(browser, target, width, height):
    touch = width < 600
    ctx = browser.new_context(viewport=dict(width=width, height=height), is_mobile=touch,
                              has_touch=touch, reduced_motion='reduce', offline=True)
    p, errors = open_page(ctx, (ROOT / 'dist' / target / 'index.html').as_uri())
    p.evaluate("async()=>{await view(true,'tablet');state.snapGrid=true;draw();organize(true)}")
    market, editor = p.locator('#widgetPicker'), p.locator('#widgetEditor')

    def press(button):
        button.tap() if touch else button.click()

    def fits():
        r = p.locator('dialog[open]').bounding_box()
        assert r['x'] >= -1 and r['x'] + r['width'] <= width + 1, r
        assert r['y'] >= -1 and r['y'] + r['height'] <= height + 1, r
        for element in [p.locator('#modal'), market, editor]:
            if element.is_visible():
                assert element.evaluate('e=>e.scrollWidth<=e.clientWidth+1'), element

    def show():
        press(p.locator('#phoneWidgets'))
        expect(market).to_be_visible()
        fits()

    def configure(card):
        press(card.locator('button[data-configure]'))
        expect(editor).to_be_visible()
        fits()

    def edit(uid):
        show()
        press(market.locator('#widgetAdded'))
        configure(market.locator(f'.widgetInstance[data-uid="{uid}"]'))

    def field(name):
        return editor.locator(f'[name="{name}"]')

    def apply():
        fits()
        press(p.locator('#widgetApply'))
        expect(market).to_be_hidden()
        assert p.evaluate('organizing')

    def placement(uid):
        return p.evaluate('id=>state.placements.find(w=>w.uid===id)', uid)

    def globals_snapshot():
        return p.evaluate("""()=>[state.clock,state.date,state.clockDisplay,state.use24,
            state.seconds,state.desktopStyle,state.engine,state.tabletBrand,state.widgetTargets]""")

    baseline = globals_snapshot()
    initial = p.evaluate('state.placements')
    search = next(row for row in initial if row['type'] == 'search')
    original = next(row for row in initial if row['type'] == 'clock')
    saved = p.evaluate('localStorage.getItem(storeKey)')

    # Reset and cancel affect only the open draft, even after a change of layout.
    show()
    configure(market.locator('.widgetCard:has([data-mode=week])'))
    expect(field('mode')).to_have_value('week')
    field('mode').select_option('month')
    field('sundayStart').select_option('1')
    fits()
    press(p.locator('#widgetReset'))
    expect(field('mode')).to_have_value('week')
    expect(field('sundayStart')).to_have_value('0')
    field('mode').select_option('month')
    field('sundayStart').select_option('1')
    press(p.locator('#widgetCancel'))
    expect(editor).to_be_hidden()
    expect(market.locator('#widgetDiscover')).to_be_visible()
    assert p.evaluate('state.placements') == initial
    assert p.evaluate('localStorage.getItem(storeKey)') == saved

    # Configure a new logo directly from discovery. Its action is per copy.
    configure(market.locator('.widgetCard:has([data-mark=google])'))
    expect(field('mode')).to_have_value('google')
    field('size').fill('96')
    field('widgetTarget').select_option('directory')
    apply()
    logo = p.evaluate('state.placements.at(-1)')
    assert logo['type'] == 'brand' and logo['mode'] == 'google' and logo['size'] == 96
    assert logo['widgetTargets']['google'] == 'directory'
    assert globals_snapshot() == baseline

    # Saving from the installed list updates in place, without adding a search box.
    edit(search['uid'])
    bar_width = 320 if touch else 520
    field('searchWidth').fill(str(bar_width))
    field('searchHeight').fill('56')
    apply()
    resized = placement(search['uid'])
    assert (resized['searchWidth'], resized['searchHeight']) == (bar_width, 56)
    assert p.evaluate('state.placements.length') == len(initial) + 1

    # Quick add still works. Changing this copy must leave the original alone.
    show()
    press(market.locator('[data-widget=clock]'))
    copy = p.evaluate('state.placements.at(-1)')
    assert copy['type'] == 'clock' and copy['uid'] != original['uid']
    edit(copy['uid'])
    field('clockDisplay').select_option('both')
    field('timeSize').fill('56')
    field('dateSize').fill('16')
    field('clockDisplay').select_option('clock')
    field('use24').select_option('0')
    field('seconds').select_option('1')
    apply()
    changed = placement(copy['uid'])
    assert changed['clockDisplay'] == 'clock' and changed['timeSize'] == 56
    assert changed['use24'] is False and changed['seconds'] is True
    assert placement(original['uid']) == original and globals_snapshot() == baseline
    press(p.locator('#layoutUndo'))
    assert placement(copy['uid']) == copy and placement(search['uid']) == resized
    press(p.locator('#layoutRedo'))
    assert placement(copy['uid']) == changed
    press(p.locator('#doneEditing'))
    p.reload()
    p.wait_for_function('ready')
    assert placement(copy['uid']) == changed and placement(original['uid']) == original
    assert placement(search['uid']) == resized and placement(logo['uid']) == logo
    assert globals_snapshot() == baseline
    for row, pattern in [(original, r'^\d\d:\d\d$'), (copy, r'^\d{1,2}:\d\d:\d\d\s*[AP]M$')]:
        clock = p.locator(f'main [data-placement="{row["uid"]}"] time')
        expect(clock).to_have_text(re.compile(pattern))

    # Exercise the stored destination after restoring the desktop from disk.
    p.evaluate('uid=>goPage([...pages.children].indexOf(widgetScreen(uid)),false)', logo['uid'])
    press(p.locator(f'main [data-placement="{logo["uid"]}"]'))
    p.wait_for_function("currentStyleId()==='directory'")
    assert not errors, errors
    ctx.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'chrome']:
            browser = pw.chromium.launch(channel='msedge' if target == 'edge' else target)
            for width, height in [(1440, 900), (390, 844)]:
                check(browser, target, width, height)
                print(target, width, 'widget options OK')
            browser.close()
