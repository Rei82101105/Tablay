"""Offline free desktop interruptions, preview parity and window resize."""
import argparse
from pathlib import Path

import free_desktop as mixed
from desktop_centering import resize
from desktop_commands import centre, launch, long_desktop
from directory import ROOT, expect, isolated, open_page, sync_playwright
from free_scroll import until

LAYOUT = 'JSON.stringify([state.pages,state.placements])'
PENDING = ('#deskMarquee,.inMarquee,#dragItem,.app.source,.batchFootprint,.gridPreview,'
           'body.freeMoving,body.dragging,#deskMenu:not([hidden]),#dirMenu:not([hidden]),#freeArrange:not([hidden])')


def seed(p):
    long_desktop(p)
    # Leave a pair of known empty cells two strips below the first pair.
    step, distance = p.evaluate("""()=>{
      const page=current()
      state.placements=[{uid:'clock06',type:'clock',page:page.uid,part:0,x:72,y:25,timeSize:44}]
      page.items=Array.from({length:270},(_,slot)=>({
        uid:'i'+slot,name:'I'+slot,url:'https://example.test/'+slot,slot}))
      draw()
      const m=pages.firstChild.firstChild.metrics,dy=2*m.visibleRows*m.pitch
      const holes=[1,2].map(i=>m.spots.findIndex(pt=>pt.x===m.stepX&&pt.y===m.spots[i].y+dy))
      if(holes.includes(-1))throw Error('Missing drop cells')
      page.items=page.items.filter(item=>!holes.includes(item.slot))
      draw()
      pages.scrollTop=0
      return [m.stepX,dy]
    }""")
    expect(p.locator('#pages .longDesktop .app')).to_have_count(268)
    expect(p.locator('[data-placement="clock06"]')).to_be_visible()
    return step, distance


def selected(p):
    return p.evaluate("DeskBatch.selection().map(x=>x.name).sort()")


def point(p, i=1):
    return centre(launch(p, 'I'+str(i)).locator('..'))


def interrupt(p, reason):
    if reason == 'right':
        p.mouse.down(button='right')
        p.mouse.up(button='right')
    elif reason == 'blur':
        p.evaluate("""()=>{
          window.lostFocus=false
          window.addEventListener('blur',e=>window.lostFocus=e.isTrusted,{once:true})
        }""")
        with p.context.new_page() as other:
            other.bring_to_front()
            until(p, 'window.lostFocus&&!document.hasFocus()')
            p.bring_to_front()
            until(p, 'document.hasFocus()')
    elif reason == 'resize':
        resize(p, 700, 540)
    else:
        p.evaluate("""()=>{
          const id=window.lastPress
          const owner=[pages,document.body].find(n=>n.hasPointerCapture(id))||drag.tile
          owner.dispatchEvent(new PointerEvent('pointercancel',{pointerId:id,bubbles:true}))
        }""")


def cancelled_frame(p, reason):
    seed(p)
    launch(p, 'I1').click(modifiers=['Control'])
    p.evaluate('pages.scrollTop=92')
    before = p.evaluate(LAYOUT)
    p.mouse.move(7, 110)
    p.mouse.down()
    p.mouse.move(190, 310, steps=4)
    expect(p.locator('#deskMarquee')).to_be_visible()
    if reason == 'blur':
        # A pending replacement must not expose I1 to desktop commands.
        p.keyboard.press('Enter')
        p.keyboard.press('Delete')
        assert p.evaluate('!attempts.length') and p.evaluate(LAYOUT) == before
    p.mouse.wheel(0, 360)
    until(p, 'pages.scrollTop===452')
    interrupt(p, reason)
    pending = p.locator(PENDING).count()
    p.mouse.move(260, 350)
    p.mouse.up()
    report = [pending, p.evaluate('pages.scrollTop'), selected(p)]
    print('marquee', reason, 'pending / top / selection', report, flush=True)
    assert p.evaluate(LAYOUT) == before and report == [0, 92, ['I1']], report


def right_order(p):
    # Compare identical gestures on one canvas. Edge dispatches pointerup
    # only for the last button, and contextmenu may arrive after capture ends.
    for prior in (False, True):
        for release in ('right', 'left', 'lost'):
            seed(p)
            if prior:
                launch(p, 'I1').click(modifiers=['Control'])
            p.evaluate('pages.scrollTop=92')
            before = p.evaluate(LAYOUT)
            p.mouse.move(7, 110)
            p.mouse.down()
            p.mouse.move(p.viewport_size['width'] - 7, 310, steps=4)
            expect(p.locator('#deskMarquee')).to_be_visible()
            assert p.locator('.inMarquee').count()
            assert p.evaluate('pages.hasPointerCapture(lastPress)')
            p.mouse.wheel(0, 360)
            until(p, 'pages.scrollTop===452')
            if release == 'lost':
                p.evaluate('pages.releasePointerCapture(lastPress)')
                p.mouse.move(7, 320)
                expect(p.locator('#deskMarquee')).to_have_count(0)
                p.mouse.up()
            else:
                p.mouse.down(button='right')
                if release == 'left':
                    p.mouse.up()
                p.mouse.up(button='right')
                if release == 'right':
                    p.mouse.up()
                if not prior:
                    expect(p.locator('#deskMenu')).to_be_visible()
                    p.keyboard.press('Escape')
            assert not p.evaluate('pages.hasPointerCapture(lastPress)')
            assert not p.locator(PENDING).count(), (prior, release)
            assert selected(p) == (['I1'] if prior else []), (prior, release, selected(p))
            assert p.evaluate(LAYOUT) == before and not p.evaluate('attempts.length')
            top = 92 if prior or release == 'lost' else 452
            assert p.evaluate('pages.scrollTop') == top, (prior, release)
            # A fresh right-click on the same empty strip must always work.
            p.mouse.click(7, 110, button='right')
            expect(p.locator('#freeArrange' if prior else '#deskMenu')).to_be_visible()
            p.keyboard.press('Escape')
            p.mouse.click(7, 110)
            assert not selected(p)
            print('marquee prior / first release', prior, release, 'OK', flush=True)


def left_first(p):
    # With the right button still down, a click can precede both pointerup
    # and contextmenu. It must neither open a link nor commit a pending move.
    for action in ('press', 'carry', 'mixed'):
        if action == 'mixed':
            mixed.seed(p)
            mixed.move(p, 34, 38, 525, 412)
            x, y = mixed.center(p.locator(mixed.CLOCK))
        else:
            seed(p)
            if action == 'carry':
                for i in (1, 2):
                    launch(p, 'I'+str(i)).click(modifiers=['Control'])
            x, y = point(p)
        before = p.evaluate(LAYOUT)
        picked = p.locator('.batchSelected')
        count = {'press': 0, 'carry': 2, 'mixed': 3}[action]
        expect(picked).to_have_count(count)
        p.mouse.move(x, y)
        p.mouse.down()
        if action != 'press':
            p.mouse.move(x+90, y+40, steps=4)
            expect(p.locator('body.freeMoving' if action == 'mixed' else '#dragItem')).to_be_visible()
        p.mouse.down(button='right')
        p.mouse.up()
        p.mouse.up(button='right')
        assert not p.evaluate('attempts.length') and p.evaluate(LAYOUT) == before, action
        assert not p.locator(PENDING).count() and picked.count() == count, action
        if action == 'press':
            p.mouse.click(*point(p))
            assert p.evaluate('attempts.splice(0)') == ['I1']
        p.keyboard.press('Escape')
        print('left released first', action, 'OK', flush=True)


def carry(p, reason):
    step, distance = seed(p)
    before = p.evaluate(LAYOUT)
    x, y = point(p)
    p.mouse.move(7, y-36)
    p.mouse.down()
    p.mouse.move(*point(p, 2), steps=5)
    p.mouse.up()
    assert selected(p) == ['I1', 'I2']
    p.mouse.move(x, y)
    p.mouse.down()
    p.mouse.move(x+step, y, steps=5)
    p.mouse.wheel(0, distance)
    until(p, f'pages.scrollTop==={distance}')
    cues = p.locator('#pages .batchFootprint:not(.noRoom) .gridPreview')
    expect(cues).to_have_count(2)
    preview = [centre(cues.nth(i)) for i in range(2)]
    if reason:
        interrupt(p, reason)
        pending = p.locator(PENDING).count()
        p.mouse.move(x+step+22, y+20)
        p.mouse.up()
        print('carry', reason, 'pending', pending, 'scroll', p.evaluate('pages.scrollTop'), flush=True)
        assert not pending and p.evaluate('pages.scrollTop') == 0
        assert p.evaluate(LAYOUT) == before and selected(p) == ['I1', 'I2']
        return
    p.mouse.up()
    after = [point(p, i) for i in (1, 2)]
    print('drop', [x, y], 'scroll', distance, 'preview', preview, 'actual', after, flush=True)
    assert after == preview and selected(p) == ['I1', 'I2']
    saved = p.evaluate(LAYOUT)
    assert saved != before
    assert p.evaluate('configRepository.value(readDesktop()).pages') == p.evaluate('state.pages')
    resize(p, 390, 520)
    narrow = [point(p, i) for i in (1, 2)]
    assert all(0 < a < 390 for a, _ in narrow)
    # Narrow cells can move above the viewport. Both selected icons must
    # remain reachable without changing their saved positions.
    assert p.evaluate('pages.scrollTop') == distance
    p.mouse.wheel(0, -200)
    until(p, f'pages.scrollTop==={distance-200}')
    for i in (1, 2):
        expect(launch(p, 'I'+str(i))).to_be_in_viewport()
    print('narrow after wheel', [point(p, i) for i in (1, 2)], flush=True)
    p.mouse.wheel(0, 200)
    until(p, f'pages.scrollTop==={distance}')
    assert selected(p) == ['I1', 'I2'] and p.evaluate(LAYOUT) == saved
    resize(p, 730, 570)
    print('730 -> 390 -> 730', after, narrow, [point(p, i) for i in (1, 2)], flush=True)
    assert [point(p, i) for i in (1, 2)] == after
    assert p.evaluate(LAYOUT) == saved and p.evaluate('pages.scrollTop') == distance
    p.keyboard.press('Escape')
    p.locator('#pager button').nth(1).click()
    assert p.evaluate('[state.page,pages.scrollTop]') == [1, 0]
    p.keyboard.press('PageUp')
    assert p.evaluate('[state.page,pages.scrollTop]') == [0, distance]
    with p.context.new_page() as other:
        other.set_viewport_size(p.viewport_size)
        other.goto(p.url)
        expect(launch(other, 'I1')).to_be_attached()
        other.evaluate('d=>pages.scrollTop=d', distance)
        assert [point(other, i) for i in (1, 2)] == after


def edit_resize(p):
    seed(p)
    p.evaluate('pages.scrollTop=370')
    p.mouse.click(7, 90, button='right')
    p.click('#editMode')
    assert p.evaluate('organizing&&pages.scrollTop===370')
    link = launch(p, 'I5')
    link.click(modifiers=['Control'])
    before = p.evaluate(LAYOUT)
    initial = point(p, 5)
    resize(p, 680, 520)
    middle = [point(p, 5), p.evaluate('pages.scrollTop'), selected(p)]
    resize(p, 730, 570)
    print('editing 730 -> 680 -> 730', initial, middle, point(p, 5), flush=True)
    assert middle[1:] == [370, ['I5']] and point(p, 5) == initial
    assert p.evaluate(LAYOUT) == before and selected(p) == ['I5']


def mixed_drag(p, reason):
    mixed.seed(p)
    mixed.move(p, 34, 38, 525, 412)
    nodes = p.locator('#pages .batchSelected,[data-placement].batchSelected')
    expect(nodes).to_have_count(3)
    before = p.evaluate(LAYOUT)
    mixed.move(p, *mixed.center(p.locator(mixed.CLOCK)), 80, 65, False)
    assert p.locator('body.freeMoving').count()
    interrupt(p, reason)
    p.mouse.move(480, 330)
    p.mouse.up()
    assert p.evaluate(LAYOUT) == before and nodes.count() == 3


def click(p):
    seed(p)
    for reason in ('blur', 'cancel', 'resize', 'right'):
        x, y = point(p)
        p.mouse.move(x, y)
        p.mouse.down()
        interrupt(p, reason)
        p.mouse.up()
        interrupted = p.evaluate('attempts.slice()')
        p.mouse.click(*point(p))
        ordinary = p.evaluate('attempts.splice(0)')
        print(reason, 'interrupted / including next click', interrupted, ordinary, flush=True)
        assert not interrupted and ordinary == ['I1']


def check(p):
    p.evaluate("""()=>{
      window.attempts=[]
      addEventListener('pointerdown',e=>window.lastPress=e.pointerId,true)
      // Observe the uncancelled native link action but never leave the fixture.
      document.addEventListener('click',e=>{
        const a=e.target.closest('#pages a.launch')
        if(a&&!e.defaultPrevented){attempts.push(a.member.name);e.preventDefault()}
      })
    }""")
    failures = []
    cases = [(fn, reason) for fn in (cancelled_frame, carry)
             for reason in ('blur', 'cancel', 'right', 'resize')]
    cases += [(right_order,), (left_first,)]
    cases += [(carry, None), (mixed_drag, 'blur'), (mixed_drag, 'right'), (click,), (edit_resize,)]
    for fn, *args in cases:
        try:
            fn(p, *args)
            assert not p.locator(PENDING).count() and p.evaluate('state.page===0&&!attempts.length')
        except AssertionError as exc:
            failures.append((fn.__name__, args, str(exc)[:250]))
            p.mouse.up()
            p.keyboard.press('Escape')
            p.keyboard.press('Escape')
            p.evaluate('attempts.length=0')
    assert not failures, failures


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('targets', nargs='*', default=['edge'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            with isolated(pw, target, args.dist.resolve()) as (ctx, url):
                p, errors = open_page(ctx, url)
                # Playwright otherwise keeps both background and foreground
                # Chromium tabs focused, so switching tabs never sends blur.
                if target != 'firefox':
                    ctx.new_cdp_session(p).send('Emulation.setFocusEmulationEnabled', {'enabled': False})
                check(p)
                assert not errors, errors
                print(target, 'free desktop gestures OK')
