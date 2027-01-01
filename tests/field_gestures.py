"""Offline pointer release, cancellation, zoom and keyboard checks for settings."""
import argparse
from pathlib import Path
from directory import ROOT, expect, isolated, open_page, sync_playwright


def mouse(p, chromium):
    # Chromium can deliver a final position without a preceding pointermove.
    # Playwright mouse.up() alone always reuses the last move position.
    session = p.context.new_cdp_session(p) if chromium else None

    def send(phase, x, y):
        if session:
            session.send('Input.dispatchMouseEvent', dict(type='mouse'+phase, x=x, y=y,
                         button='left', buttons=0 if phase == 'Released' else 1, clickCount=1))
        else:
            p.mouse.move(x, y)
            if phase == 'Pressed':
                p.mouse.down()
            if phase == 'Released':
                p.mouse.up()
    return send


def begin(control, scale=1):
    control.evaluate("""(el,scale)=>{
      el.style.transform=scale===1?'':'scale('+scale+')'
      el.dataset.changes='0'
      el.addEventListener('pointerdown',e=>el.dataset.pointer=e.pointerId,{once:true})
      el.addEventListener('change',window.countChanges??=e=>e.target.dataset.changes++)
    }""", scale)
    control.scroll_into_view_if_needed()
    rect = control.bounding_box()
    return rect['x'], rect['y']+rect['height']/2, rect['width']


def result(control, changes):
    expect(control).to_have_attribute('data-changes', str(changes))
    assert control.evaluate("el=>!el.hasAttribute('data-dragging')&&!el.style.getPropertyValue('--switch-shift')")


def switches(p, send):
    control = p.locator('#studio [data-toggle=motion]')
    for scale, move, end, cancel, expected in [
            (1, 14, 2, None, False), (1, 5, 12, None, True),
            (1.75, 10, 10, None, False), (.75, 7, 7, None, True),
            (1, 14, 12, 'Escape', False), (1, 14, 12, 'blur', False),
            (1, 14, 12, 'lost', False)]:
        if control.is_checked():
            control.press('Space')
        left, y, width = begin(control, scale)
        x = left + .3*width
        send('Pressed', x, y)
        send('Moved', x+move, y)
        pos = control.evaluate("el=>parseFloat(el.style.getPropertyValue('--switch-shift'))")
        assert abs(pos*scale-move) <= 1, (pos, scale, move)
        if cancel == 'lost':
            control.evaluate("el=>el.releasePointerCapture(+el.dataset.pointer)")
        elif cancel == 'blur':
            p.evaluate("window.dispatchEvent(new Event('blur'))")
        elif cancel:
            p.keyboard.press(cancel)
        send('Released', x+end, y)
        expect(p.locator('#studio')).to_be_visible()
        assert p.evaluate('state.motion') == control.is_checked() == expected, (scale, end, cancel)
        result(control, int(expected))
    control.press('Space')
    expect(control).to_be_checked()
    control.locator('..').locator('b').click()
    expect(control).not_to_be_checked()
    result(control, 2)


def slide(p, send, control, scale, middle, final, cancel=None, diameter=19):
    control.press('Home')
    left, y, width = begin(control, scale)
    start = left + diameter*scale/2
    span = width - diameter*scale
    send('Pressed', start, y)
    send('Moved', start+span*middle, y)
    lo, hi, value = control.evaluate('el=>[+el.min,+el.max,el.valueAsNumber]')
    assert abs(value-(lo+(hi-lo)*middle)) <= 1, (lo, hi, value, scale)
    if cancel == 'blur':
        p.evaluate("window.dispatchEvent(new Event('blur'))")
    elif cancel == 'lost':
        control.evaluate("el=>el.releasePointerCapture(+el.dataset.pointer)")
    elif cancel:
        p.keyboard.press(cancel)
    send('Released', start+span*final, y)
    target = lo+1 if cancel == 'ArrowRight' else lo if cancel else lo+(hi-lo)*final
    result(control, int(target != lo))
    value = float(control.input_value())
    assert abs(value-target) <= 1, (value, target, scale, final, cancel)
    return value


def directory(p, send):
    p.evaluate("async()=>{await view(true,'directory');settings('directory')}")
    nav = p.locator('#navWidth')
    left, y, width = begin(nav)
    value, lo, hi = nav.evaluate('el=>[+el.value,+el.min,+el.max]')
    x = left + 9.5 + (width-19)*(value-lo)/(hi-lo)
    for cancel in (False, True):
        send('Pressed', x, y)
        send('Moved', left+width*.2, y)
        expect(p.locator('#navWidthValue')).to_contain_text('px')
        if cancel:
            p.keyboard.press('Escape')
        send('Released', left+width*.75 if cancel else x, y)
        result(nav, 0)
        expect(nav).to_have_attribute('aria-valuetext', '自动')
        expect(p.locator('#navWidthValue')).to_have_text('自动')
        assert p.evaluate("!('directoryWidth' in state)")
    p.click('#studioClose')
    p.evaluate('organize(true)')
    panel = p.locator('#directory')
    initial = round(panel.bounding_box()['width'])
    for side, direction in [('left', -1), ('right', 1)]:
        edge = p.locator('.dirResize.'+side)
        for delta in (0, -30):
            r = edge.bounding_box()
            x, y = r['x']+r['width']/2, r['y']+43
            send('Pressed', x, y)
            send('Moved', x+direction*70, y)
            assert round(panel.bounding_box()['width']) == initial+140
            send('Released', x+direction*delta, y)
            assert round(panel.bounding_box()['width']) == initial+2*delta
            if delta:
                assert p.evaluate('state.directoryWidth') == initial+2*delta
                edge.press('Enter')
            assert p.evaluate("!('directoryWidth' in state)&&!$('#directory').style.width")
    p.evaluate('organize(false)')


def check(ctx, url, chromium, full):
    p, errors = open_page(ctx, url)
    p.evaluate("settings('home')")
    send = mouse(p, chromium)
    switches(p, send)
    blur = p.locator('#wallBlur')
    for cancel in (None, 'Escape', 'lost', 'Tab', 'ArrowRight', 'blur'):
        value = slide(p, send, blur, 1.25, .85, .10, cancel)
        assert value == p.evaluate('state.wallBlur || 0')
        expect(p.locator('#wallBlurValue')).to_have_text(f'{int(value)} px')
        expect(p.locator('#studio')).to_be_visible()
        if cancel is None:
            # Firefox can omit change on returning to the value at focus time.
            blur.press('Home')
            result(blur, 2)
            assert p.evaluate('state.wallBlur===0')
    value = slide(p, send, blur, .8, .15, .9)
    assert value == 36 and p.evaluate('state.wallBlur===36')
    # A nonzero preview must restore the rendered wallpaper as well as the
    # readout, even if the mouse is released at a third position after Esc.
    left, y, width = begin(blur)
    send('Pressed', left+9.5+(width-19)*.9, y)
    send('Moved', left+9.5+(width-19)*.35, y)
    expect(blur).to_have_attribute('aria-valuetext', '14 px')
    assert p.evaluate("state.wallBlur===36&&$('#land').style.filter==='blur(14px)'")
    p.keyboard.press('Escape')
    send('Released', left+width*.75, y)
    result(blur, 0)
    expect(blur).to_have_attribute('aria-valuetext', '36 px')
    assert p.evaluate("state.wallBlur===36&&$('#land').style.filter==='blur(36px)'")
    blur.press('ArrowLeft')
    expect(blur).to_have_value('35')
    blur.press('End')
    result(blur, 2)
    assert p.evaluate('state.wallBlur===40')
    # A changed viewport invalidates the original thumb geometry.
    before = p.viewport_size
    left, y, width = begin(blur)
    send('Pressed', left+width-9.5, y)
    send('Moved', left+width*.15, y)
    p.set_viewport_size(dict(width=720, height=740))
    expect(blur).to_have_value('40')
    send('Released', left+width*.3, y)
    result(blur, 0)
    assert p.evaluate('state.wallBlur===40')
    p.click('#studioClose')
    p.set_viewport_size(before)
    if full:
        directory(p, send)
        p.evaluate("async()=>{await view(false);Widgets.change('brand',true,'google')}")
        p.locator('#brand').click(button='right')
        p.locator('#layoutActions').get_by_text('标志设置', exact=True).click()
        size = p.locator('#widgetEditor [name=size]')
        slide(p, send, size, 1, .9, .25, 'Escape', diameter=17)
        slide(p, send, size, 1, .1, .8, diameter=17)
        p.click('#widgetCancel')
        p.evaluate("()=>{state.snapGrid=true;return view(true,'tablet')}")
        p.evaluate('organize(true)')
        p.click('#phoneWallpaper')
        value = slide(p, send, p.locator('#phoneWallBlur'), 1, .7, .2)
        assert value == 8 and p.evaluate('state.wallBlur===8')
    assert not errors, errors


def touch(p):
    session = p.context.new_cdp_session(p)

    def dispatch(phase, x=0, y=0):
        points = [] if phase in ('End', 'Cancel') else [dict(x=x, y=y, id=0)]
        session.send('Input.dispatchTouchEvent', dict(type='touch'+phase, touchPoints=points))

    p.evaluate("settings('home')")
    slider = p.locator('#wallBlur')
    for phase in ('End', 'Cancel', 'Scroll'):
        x, y, width = begin(slider)
        dispatch('Start', x+.15*width, y)
        dispatch('Move', x+.75*width, y+130 if phase == 'Scroll' else y)
        if phase == 'End':
            dispatch('Move', x+.32*width, y)
        dispatch('Cancel' if phase == 'Cancel' else 'End')
        result(slider, int(phase == 'End'))
        if phase == 'End':
            saved = slider.input_value()
            assert 0 < int(saved) < 20
        assert int(slider.input_value()) == p.evaluate('state.wallBlur') == int(saved)

    p.evaluate("settings('clock')")
    toggle = p.locator('[data-toggle=seconds]')
    for phase in ('End', 'Cancel', 'Scroll', 'Reverse'):
        before = toggle.is_checked()
        x, y, width = begin(toggle)
        step = -1 if before else 1
        x += width*(.7 if before else .3)
        dispatch('Start', x, y)
        if phase == 'Scroll':
            dispatch('Move', x+1, y+90)
        else:
            dispatch('Move', x+step*18, y)
        if phase == 'Reverse':
            dispatch('Move', x+step*3, y)
        dispatch('Cancel' if phase == 'Cancel' else 'End')
        result(toggle, int(phase == 'End'))
        assert p.evaluate('state.seconds') == toggle.is_checked() == (before != (phase == 'End'))


def run(pw, target, dist):
    lite = target.startswith('lite-')
    browser = target.removeprefix('lite-')
    package = dist/'lite' if lite else dist
    with isolated(pw, browser, package) as (ctx, url):
        check(ctx, url, browser != 'firefox', not lite)
    if browser in ('edge','chrome') and not lite:
        engine = pw.chromium.launch(channel='msedge' if browser=='edge' else browser)
        with engine.new_context(viewport=dict(width=390,height=844), device_scale_factor=2,
                                is_mobile=True, has_touch=True, offline=True, reduced_motion='reduce') as ctx:
            p, errors = open_page(ctx, url)
            touch(p)
            assert not errors, errors
        engine.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('targets', nargs='*', default=['edge','lite-edge','extension'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            run(pw, target, args.dist.resolve())
            print(target, 'settings switch and range gestures OK', flush=True)
