"""Run after building both editions, with disposable browser profiles."""
import sys
from directory import ROOT, isolated, open_page, sync_playwright, expect
from integration import leave_studio
from widget_resize import move, resize, start_edit


def check(ctx,url):
    p,errors=open_page(ctx,url)
    widget=p.locator('#brand')
    original=p.evaluate('state.engine')
    expect(widget).to_be_hidden()

    def layout():
        p.click('#cornerSettings')
        p.click('#studioNav [data-section=minimal]')
        p.click('#mini-brand')

    layout()
    mode=p.locator('#mini-brandMode')
    mode.select_option('google')
    p.fill('#mini-size','84')
    expect(p.locator('#miniPreview .miniBrand img')).to_be_visible()
    expect(widget).to_be_visible()
    p.wait_for_function('document.querySelector("#brand img").naturalWidth>0')
    assert p.evaluate("document.querySelector('#brand img').src===builtin.google.icon")
    assert p.evaluate('state.engine')==original
    assert widget.bounding_box()['width']==84
    p.locator('[data-part=brand]').press('ArrowRight')
    assert p.evaluate('state.brand.x')==51
    leave_studio(p)
    expect(p.locator('#brand .sizeEdge:visible')).to_have_count(0)
    start_edit(p)
    move(p,'#brand',360,360)
    resize(p,'#brand','e',15,0,cancel=True)
    resize(p,'#brand','e',15,0)
    assert p.evaluate('state.brand')==dict(x=25,y=40,mode='google',size=114)
    p.click('#doneEditing')
    p.reload()
    p.wait_for_function('ready')
    expect(widget).to_be_visible()
    assert widget.bounding_box()['width']==114
    layout()
    mode.select_option('auto')
    leave_studio(p)
    p.click('#engine')
    p.click('#engineRow [data-engine=bing]')
    assert p.evaluate("document.querySelector('#brand img').src===builtin.bing.icon")
    if not p.evaluate('Core.lite'):
        p.evaluate("()=>view(true,'directory')")
        expect(widget).to_be_hidden()
        p.evaluate('()=>view(false)')
        expect(widget).to_be_visible()
    layout()
    mode.select_option('hidden')
    leave_studio(p)
    expect(widget).to_be_hidden()
    expect(p.locator('#pureName')).to_be_hidden()
    assert not errors,errors


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','extension','lite-edge','lite-extension']:
            lite=target.startswith('lite-')
            root=ROOT/'dist'
            with isolated(pw,target.removeprefix('lite-'),root/'lite' if lite else root) as (ctx,url):
                check(ctx,url)
            print(target,'engine logo OK')
