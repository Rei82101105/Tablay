"""Run after building both editions, with disposable browser profiles."""
import sys
from directory import ROOT, isolated, open_page, sync_playwright, expect
from widget_resize import move, resize, start_edit


def check(ctx,url):
    p,errors=open_page(ctx,url)
    widget=p.locator('#brand')
    original=p.evaluate('state.engine')
    expect(widget).to_be_hidden()

    # A search destination is not a choice of decoration.
    for key in ('google','bing','baidu','browser'):
        p.click('#engine')
        p.locator('#engineRow [data-engine='+key+']').click()
        expect(widget).to_be_hidden()
    start_edit(p)
    for key in ('sogou','so360','duckduckgo','yahoo','google'):
        p.click('#editWidgets')
        p.click('#layoutActions [data-widget=brand]')
        p.click(f'#layoutActions [data-mark="{key}"]')
        p.wait_for_function("document.querySelector('#brand img').naturalWidth>0")
        assert widget.locator('img').get_attribute('src').startswith('wordmark-'+key+'.')
        assert p.evaluate('(Core.lite?Core.validate(state):Core.validate(state,TARGET_INDEX)).brand.mode')==key
    resize(p,'#brand','e',23,0)
    expect(widget).to_be_visible()
    p.wait_for_function('document.querySelector("#brand img").naturalWidth>0')
    assert p.evaluate("document.querySelector('#brand img').src.endsWith('wordmark-google.svg')")
    assert p.evaluate('state.engine')==original
    assert abs(widget.bounding_box()['width']-272*84/72)<1
    move(p,'#brand',360,450)
    resize(p,'#brand','e',15,0,cancel=True)
    resize(p,'#brand','e',15,0)
    assert p.evaluate('state.brand')==dict(x=25,y=50,mode='google',size=92)
    p.click('#doneEditing')
    p.reload()
    p.wait_for_function('ready')
    expect(widget).to_be_visible()
    assert abs(widget.bounding_box()['width']-272*92/72)<1
    original_box=widget.bounding_box()
    p.click('#engine')
    p.click('#engineRow [data-engine=bing]')
    assert p.evaluate('state.engine')=='bing'
    assert widget.locator('img').get_attribute('src')=='wordmark-google.svg'
    assert widget.bounding_box()==original_box
    if not p.evaluate('Core.lite'):
        p.evaluate("()=>view(true,'directory')")
        expect(widget).to_be_hidden()
        p.evaluate('()=>view(false)')
        expect(widget).to_be_visible()
    start_edit(p)
    widget.click(button='right')
    p.click('#layoutActions [data-remove=brand]')
    p.click('#doneEditing')
    expect(widget).to_be_hidden()
    assert p.evaluate('state.engine')=='bing'
    assert not errors,errors


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','extension','lite-edge','lite-extension']:
            lite=target.startswith('lite-')
            root=ROOT/'dist'
            with isolated(pw,target.removeprefix('lite-'),root/'lite' if lite else root) as (ctx,url):
                check(ctx,url)
            print(target,'engine logo OK')
