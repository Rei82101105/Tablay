"""Per-instance edits across pages, cancellation and undo on both axes."""
import sys
from directory import ROOT, open_page, sync_playwright, expect


def check(pw,target):
    browser = pw.chromium.launch(channel='msedge' if target=='edge' else target)
    ctx=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,offline=True)
    p,errors=open_page(ctx,(ROOT/'dist'/target/'index.html').as_uri())
    p.bring_to_front()
    p.evaluate("async()=>{await view(true,'tablet');state.snapGrid=true;draw();state.motion=false;draw();organize(true)}")
    p.wait_for_timeout(260)
    p.locator('#clock').tap()
    p.locator('#layoutActions button').filter(has_text='复制').tap()
    p.locator('#phonePaste').tap()
    clocks=p.locator('[data-placement][data-type=clock]')
    expect(clocks).to_have_count(2)
    start=p.evaluate('state.placements')
    for horizontal in (True,False):
        p.evaluate('h=>{state.horizontal=h;draw()}',horizontal)
        for cancel in (True,False):
            rect=clocks.last.bounding_box()
            p.mouse.move(rect['x']+rect['width']/2,rect['y']+rect['height']/2)
            p.mouse.down()
            p.mouse.move(*((345,413) if horizontal else (206,720)),steps=6)
            p.wait_for_function('state.page===1')
            p.mouse.move(186,392,steps=6)
            if cancel:
                p.keyboard.press('Escape')
            p.mouse.up()
            if not cancel:
                assert p.evaluate('state.placements.at(-1).page===current().uid&&state.page===1')
                assert p.evaluate('state.placements.slice(0,-1)')==start[:-1]
                p.locator('#layoutUndo').tap()
            assert p.evaluate('organizing&&state.page===0')
            assert p.evaluate('state.placements')==start
    p.locator('#phoneWidgets').tap()
    p.locator('#widgetPicker [data-widget=search]').tap()
    searches=p.locator('[data-placement][data-type=search]')
    expect(searches).to_have_count(2)
    p.locator('#doneEditing').tap()
    p.locator('.engineCopy').tap()
    expect(p.locator('#engineRow')).to_be_visible()
    p.keyboard.press('Escape')
    p.locator('#q').fill('second')
    p.keyboard.press('Escape')
    p.locator('.miniSearch:not(form) input').first.tap()
    expect(p.locator('#q')).to_have_value('')
    p.locator('#q').fill('first')
    p.keyboard.press('Escape')
    p.locator('.miniSearch:not(form) input').tap()
    expect(p.locator('#q')).to_have_value('second')
    assert not errors,errors
    browser.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome']:
            check(pw,target)
            print(target,'placement editing OK')
