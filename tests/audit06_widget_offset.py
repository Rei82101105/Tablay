"""Check mixed drag previews against painted positions on a long, offline desktop."""
import sys

from audit06_drag import frames, prepare
from desktop_centering import resize
from directory import ROOT, expect, isolated, open_page, sync_playwright
from free_desktop import CLOCK, DATA, move
from free_selection import glyph, names


# The clock lives outside the scrolling plane. Sample it and both shortcuts
# in the same frame. Only a single-icon drag uses a separate pointer ghost.
READ = """()=>{
  const clock=document.querySelector('[data-placement="wc"]')
  const link=i=>pages.querySelector('.launch[aria-label="S'+i+'"] .glyph')
  const nodes=[clock,document.querySelector('#dragItem .glyph')||link(0),link(1)]
  return {
    xy:nodes.map(el=>{
      const r=el.getBoundingClientRect()
      return [r.left+r.width/2,r.top+r.height/2]
    }),
    shift:nodes.map(el=>(el.closest('.app')||el).style.translate),
    top:pages.scrollTop
  }
}"""


def check_positions(actual, before, moving, dx=0, dy=0):
    for i, ((x, y), (a, b)) in enumerate(zip(actual['xy'], before['xy'])):
        expected = (a+dx, b+dy) if i in moving else (a, b)
        # Compare in CSS pixels, accounting for a normal wheel scroll.
        point = (x, y + actual['top'] - before['top'])
        assert max(abs(v-w) for v, w in zip(point, expected)) < .6, (i, expected, point, actual)


def check(p, top, action, target):
    prepare(p, action != 'vertical')
    if action == 'scale':
        session = p.context.new_cdp_session(p)
        session.send('Emulation.setDeviceMetricsOverride', dict(
            width=1440, height=920, deviceScaleFactor=1.25, mobile=False))
        frames(p)
        assert p.evaluate('devicePixelRatio') == 1.25
    if action == 'widget':
        p.locator(CLOCK).click(modifiers=['Control'])
        moving = {0}
    elif action == 'icon':
        glyph(p, 'S0').click(modifiers=['Control'])
        moving = {1}
    else:
        move(p, 34, 38, 525, 412)
        moving = {0, 1, 2}
    assert names(p) == {'S'+str(i-1) for i in moving if i}
    assert p.locator('[data-placement].batchSelected').count() == int(0 in moving)
    p.evaluate('y=>pages.scrollTop=y', top)
    frames(p)
    before, model = p.evaluate(READ), p.evaluate(DATA)
    assert before['top'] == top
    step, pitch = p.evaluate("""()=>{
      const m=pages.firstChild.firstChild.metrics
      return [m.stepX,m.pitch]
    }""")
    dx, dy = (0, pitch) if action == 'vertical' else (step, 0)
    x, y = before['xy'][int(action in ('vertical', 'icon', 'blur', 'wheel'))]
    p.mouse.move(x, y)
    p.mouse.down()
    p.evaluate("""()=>{
      const read=""" + READ + """
      window.samples=[]
      function tick(){
        if(document.body.matches('.freeMoving,.dragging'))samples.push(read())
        window.nextSample=requestAnimationFrame(tick)
      }
      tick()
    }""")
    # Cross the drag threshold, but remain below half of a snapped cell.
    p.mouse.move(x+dx/5, y+dy/5)
    frames(p, 2)
    if action == 'blocked':
        dx = 3*step  # S1 overlaps the unselected S2.
    p.mouse.move(x+dx, y+dy, steps=6)
    frames(p, 2)
    preview = p.evaluate(READ)
    trace = p.evaluate('()=>{cancelAnimationFrame(nextSample);return samples}')
    assert len(trace) >= 3
    assert p.evaluate("document.body.classList.contains('freeBlocked')") == (action == 'blocked')
    if action == 'escape':
        p.keyboard.press('Escape')
    elif action == 'blur':
        if target != 'firefox':
            p.context.new_cdp_session(p).send('Emulation.setFocusEmulationEnabled', {'enabled': False})
        with p.context.new_page() as other:
            other.bring_to_front()
            p.wait_for_function('!document.hasFocus()')
            p.bring_to_front()
    elif action == 'wheel':
        p.mouse.wheel(0, 40)
        p.wait_for_function('y=>pages.scrollTop===y', arg=top+40)
    elif action == 'resize':
        resize(p, 1152, 736)
        assert not p.locator('body.freeMoving').count() and p.evaluate(DATA) == model
        resize(p, 1440, 920)
    p.mouse.up()
    frames(p)
    end = p.evaluate(READ)
    print(target, top, action, 'before / first / preview / end',
          *[r['xy'][:2] for r in (before, trace[0], preview, end)], 'frames', len(trace), flush=True)
    assert not p.locator('body.freeMoving,body.freeBlocked,#dragItem,.app.source').count()
    assert p.evaluate('state.page===0&&!opens.length')
    assert end['top'] == top + (40 if action == 'wheel' else 0)
    if action != 'wheel':
        assert end['shift'] == before['shift']
    committed = action in ('horizontal', 'vertical', 'widget', 'icon', 'scale')
    check_positions(end, before, moving, dx if committed else 0, dy if committed else 0)
    saved = p.evaluate(DATA)
    assert (saved != model) == committed
    if committed:
        p.keyboard.press('Control+z')
        frames(p)
        assert p.evaluate(DATA) == model
        check_positions(p.evaluate(READ), before, moving)
        p.keyboard.press('Control+y')
        frames(p)
        assert p.evaluate(DATA) == saved
    p.reload()
    expect(p.locator('body.painted')).to_be_attached()
    p.evaluate('y=>pages.scrollTop=y', top)
    frames(p)
    check_positions(p.evaluate(READ), end, moving)
    if len(moving) == 3:
        check_positions(trace[0], before, moving)
        for sample in trace:
            a, b = sample['xy'][1]
            check_positions(sample, before, moving, a-before['xy'][1][0], b-before['xy'][1][1])
    else:
        check_positions(trace[0], before, moving, dx/5, dy/5)
    check_positions(preview, before, moving, dx, dy)


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge']:
            cases = [(top, action) for top in (0, 100) for action in ('horizontal', 'vertical')]
            cases += [(100, action) for action in ('escape', 'wheel', 'blur', 'resize', 'blocked', 'widget', 'icon')]
            if target != 'firefox':
                cases.append((100, 'scale'))
            failures = []
            with isolated(pw, target, ROOT / 'dist') as (ctx, url):
                for top, action in cases:
                    p, errors = open_page(ctx, url)
                    try:
                        check(p, top, action, target)
                    except AssertionError as error:
                        failures.append((top, action, str(error)[:220]))
                    finally:
                        p.close()
                    assert not errors, errors
            assert not failures, failures
            print(target, len(cases), 'widget offset cases OK', flush=True)
