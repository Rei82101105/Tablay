"""Resize the real directory panel with either edge, using disposable profiles."""
import sys
from playwright.sync_api import expect, sync_playwright
from integration import ROOT, isolated
from directory import open_page
from integration import desktop_menu


def check(ctx,url):
    p,errors=open_page(ctx,url)
    p.evaluate("""async()=>{
        await view(true,'directory')
        for(let i=0;i<20;i++)current().items.push({uid:Core.uid(),name:'Folder '+i,items:[]})
        draw()
    }""")
    panel=p.locator('#directory')
    left=p.locator('.dirResize.left')
    right=p.locator('.dirResize.right')
    before=p.evaluate('state.pages')
    def width():
        box=panel.bounding_box()
        assert abs(2*box['x']+box['width']-p.viewport_size['width'])<1
        return round(box['width'])
    def pull(edge,dx,cancel=False):
        r=edge.bounding_box()
        x,y=r['x']+6,r['y']+43
        p.mouse.move(x,y)
        p.mouse.down()
        old=p.evaluate('saved')
        p.mouse.move(x+dx,y,steps=7)
        assert p.evaluate('saved')==old
        if cancel:
            p.keyboard.press('Escape')
        p.mouse.up()

    expect(left).to_be_hidden()
    desktop_menu(p)
    p.click('#editMode')
    expect(left).to_have_css('cursor','ew-resize')
    assert width()==1050
    # The scrollbar stays outside the resize target.
    assert p.evaluate("$('.dirList').getBoundingClientRect().right <= $('.dirResize.right').getBoundingClientRect().left")
    pull(left,100)
    assert width()==850
    pull(right,150)
    assert width()==1150
    pull(right,-100,cancel=True)
    assert width()==1150
    assert p.evaluate('state.pages')==before
    p.reload()
    p.wait_for_function('ready')
    assert width()==1150
    expect(right).to_be_hidden()
    right.dispatch_event('dblclick')
    right.dispatch_event('keydown', dict(key='ArrowRight'))
    assert width()==1150
    desktop_menu(p)
    p.click('#editMode')
    # A delayed rebuild must not invalidate keyboard focus on the current tab.
    current_tab=p.locator('.dirBar [aria-current=page]')
    current_tab.focus()
    p.set_viewport_size(dict(width=410,height=720))
    p.wait_for_timeout(200)
    expect(current_tab).to_be_focused(timeout=600)
    assert right.get_attribute('aria-valuemax')=='386'
    assert width()==386
    assert p.evaluate("$('.dirList').scrollWidth===$('.dirList').clientWidth")
    p.set_viewport_size(dict(width=1440,height=900))
    p.wait_for_timeout(200)
    assert width()==1150
    pull(right,-275)
    assert width()==600
    assert p.locator('.dirLinks').first.evaluate("el=>getComputedStyle(el).gridTemplateColumns.split(' ').length")==3
    pull(right,-200)
    assert width()==320
    assert p.evaluate("$('.dirList').scrollWidth===$('.dirList').clientWidth")
    pull(left,-550)
    assert width()==1416
    right.dblclick()
    assert width()==1050
    left.press('ArrowLeft')
    assert width()==1066
    right.press('Enter')
    assert width()==1050 and p.evaluate("!('directoryWidth' in state)")
    p.keyboard.press('Escape')
    expect(left).to_be_hidden()
    expect(right).to_be_hidden()
    assert not errors,errors


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome','firefox','extension']:
            with isolated(pw,target,ROOT/'dist') as (ctx,url):
                check(ctx,url)
            print(target,'directory resize, cancel, persistence, responsive layout and reset OK')
