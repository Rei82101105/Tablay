"""The thumbnail must reflect live edits, without changing the saved wallpaper."""
import sys
from directory import ROOT, expect, isolated, open_page, sync_playwright


def check(ctx,url,lite):
    p,errors=open_page(ctx,url)
    p.set_viewport_size(dict(width=1320,height=840))
    p.evaluate("settings('home')")
    preview=p.get_by_role('button',name='按住预览桌面',exact=True)
    expect(preview).to_be_visible()
    def blur():
        return preview.locator('.paperSample').evaluate('el=>getComputedStyle(el).filter')
    saved=p.evaluate('state.wallBlur||0')
    preview.hover()
    issues=[]
    if preview.evaluate("""el=>{
        const b=el.querySelector('.wallView').getBoundingClientRect()
        return b.width*b.height>el.clientWidth*el.clientHeight/2
    }"""):
        issues.append('hover control obscures the wallpaper')
    base=blur()
    slider=p.locator('#wallBlur')
    slider.evaluate("el=>{el.value=35;el.dispatchEvent(new Event('input',{bubbles:true}))}")
    if blur()==base:
        issues.append('thumbnail ignores slider input')
    assert p.evaluate('state.wallBlur||0')==saved
    slider.evaluate("el=>el.dispatchEvent(new Event('change',{bubbles:true}))")
    assert p.evaluate('state.wallBlur')==35
    p.keyboard.press('Escape')
    p.evaluate("settings('home')")
    preview.focus()
    p.keyboard.down('Space')
    assert p.evaluate("studio.classList.contains('wallPeeking')")
    p.keyboard.press('Shift')
    assert p.evaluate("studio.classList.contains('wallPeeking')"), 'unrelated key released preview'
    p.keyboard.up('Space')
    assert p.evaluate("!studio.classList.contains('wallPeeking')")
    preview.hover()
    p.mouse.down()
    preview.evaluate("""el=>el.dispatchEvent(new PointerEvent('pointerup',{pointerId:301}))""")
    assert p.evaluate("studio.classList.contains('wallPeeking')"), 'foreign pointer released preview'
    p.keyboard.press('Escape')
    assert p.evaluate("studio.open&&!studio.classList.contains('wallPeeking')")
    p.mouse.up()
    preview.hover()
    p.mouse.down()
    p.mouse.move(4,4)
    p.mouse.up()
    assert p.evaluate("studio.open&&!studio.classList.contains('wallPeeking')")
    slider.press('Home')
    assert blur()==base,(base,blur())
    if not lite:
        p.evaluate("settings('wallpaper')")
        expect(preview).to_be_visible()
        p.set_viewport_size(dict(width=360,height=660))
        assert p.evaluate("content.scrollWidth<=content.clientWidth")
    assert not errors,errors
    assert not issues,issues


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','lite-edge','extension']:
            lite=target.startswith('lite-')
            with isolated(pw,target.removeprefix('lite-'),ROOT/'dist'/('lite' if lite else '')) as (ctx,url):
                check(ctx,url,lite)
            print(target,'live wallpaper preview and hold to peek OK')
