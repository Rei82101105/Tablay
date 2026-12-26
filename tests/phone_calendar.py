"""Calendar placement, local dates and touch editing on an isolated desktop."""
import sys
from directory import ROOT, expect, open_page, sync_playwright


def check(pw, target):
    browser = pw.chromium.launch(channel='msedge' if target == 'edge' else target)
    ctx = browser.new_context(viewport={'width':390, 'height':844}, is_mobile=True,
                              has_touch=True, reduced_motion='reduce', offline=True)
    p, errors = open_page(ctx, (ROOT/'dist'/target/'index.html').as_uri())
    p.evaluate("()=>view(true,'tablet')")
    p.evaluate("()=>organize(true)")
    assert p.evaluate("""()=>{
        const el=document.createElement('div')
        DesktopWidgets.renderCalendar(el,'week',new Date(2026,0,1))
        const week=[...el.querySelectorAll('.calDays span')].slice(7).map(x=>x.textContent)
        if(week.join()!=='29,30,31,1,2,3,4')return false
        DesktopWidgets.renderCalendar(el,'month',new Date(2024,1,29))
        return el.querySelector('[aria-current=date]').textContent==='29'&&
            el.querySelectorAll('.calDays span:not(.outside)').length===36
    }""")
    p.evaluate("Widgets.change('calendar',true,'week')")
    calendar = p.locator('.miniCalendar')
    mode = "state.placements.find(w=>w.type==='calendar')?.mode"
    expect(calendar).to_be_visible()
    expect(calendar.locator('.sizeEdge')).to_have_count(0)
    expect(calendar.locator('.calDays span')).to_have_count(14)
    expect(calendar.locator('[aria-current=date]')).to_have_text(p.evaluate("String(new Date().getDate())"))
    calendar.tap()
    p.locator('#layoutActions').get_by_text('切换为月历').tap()
    assert p.evaluate(mode) == 'month'
    assert calendar.locator('.calDays span').count() in [35,42,49]
    p.locator('#layoutUndo').tap()
    assert p.evaluate(mode) == 'week'
    p.locator('#layoutRedo').tap()
    assert p.evaluate(mode) == 'month'
    rect=calendar.bounding_box()
    x,y = rect['x']+rect['width']/2,rect['y']+rect['height']/2
    p.mouse.move(x,y)
    p.mouse.down()
    p.mouse.move(x,y+90,steps=10)
    p.mouse.up()
    assert calendar.bounding_box()['y'] > rect['y']+20
    placed = p.evaluate("state.placements.find(w=>w.type==='calendar')")
    calendar.tap()
    p.locator('#layoutActions [data-remove=calendar]').tap()
    expect(calendar).to_have_count(0)
    p.locator('#layoutUndo').tap()
    expect(calendar).to_be_visible()
    p.locator('#doneEditing').tap()
    p.reload()
    p.wait_for_function('ready')
    assert p.evaluate("state.placements.find(w=>w.type==='calendar')") == placed
    expect(calendar).to_be_visible()
    for width,height in [(280,560),(320,500),(390,844)]:
        p.set_viewport_size({'width':width,'height':height})
        p.wait_for_function("""()=>{
            const el=document.querySelector('.miniCalendar')
            const r=el.getBoundingClientRect()
            if(r.left<0||r.right>innerWidth||r.top<0||r.bottom>innerHeight)return false
            return [...document.querySelectorAll('[data-placement]:not([inert],.miniCalendar)')].every(o=>{
                const b=o.getBoundingClientRect()
                return r.right<=b.left||r.left>=b.right||r.bottom<=b.top||r.top>=b.bottom
            })
        }""")
    assert p.evaluate("state.placements.find(w=>w.type==='calendar')") == placed
    p.evaluate("()=>view(false)")
    expect(calendar).to_have_count(0)
    p.evaluate("()=>view(true,'tablet')")
    expect(calendar).to_be_visible()
    assert not errors, errors
    browser.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome']:
            check(pw,target)
            print(target,'phone calendar OK')
