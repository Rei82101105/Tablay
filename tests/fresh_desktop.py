"""Check the new sample without migrating real layouts or explicit choices."""
import argparse
from pathlib import Path
from directory import ROOT, isolated, open_page, sync_playwright, expect


def check(ctx, url, lite):
    p, errors = open_page(ctx, url)
    corner = p.locator('#cornerSettings')
    p.mouse.move(500, 52)
    expect(corner).to_have_css('opacity','1')
    assert p.evaluate("!state.full && state.pinSettings && !state.windowsSettings && state.paperEntrance==='soft'")
    assert p.evaluate("""()=>{
      const previous=Core.initial()
      delete previous.pinSettings
      return !Core.validate(previous,{}).pinSettings
    }""")
    p.evaluate("settings('home')")
    p.locator('[name=pinSettings]').select_option('0')
    p.locator('#studioClose').click()
    p.reload()
    p.wait_for_function('ready')
    expect(corner).to_have_css('opacity','0')
    if lite:
        assert not errors, errors
        return
    p.set_viewport_size({'width':1366, 'height':768})
    p.locator('#tileStart').click()
    board=p.locator('.tileHome')
    expect(board).to_have_attribute('data-book-corners','large')
    expect(board.locator('.t-board .t-grid>.t-pin:not(.t-widget)')).to_have_count(19)
    before = p.evaluate('state.desktopData.tiles')
    for width,height in [(1366,768),(1200,720),(1440,850),(1920,1080),(1024,650),(390,780),(1366,768)]:
        p.set_viewport_size({'width':width,'height':height})
        p.wait_for_function("document.querySelector('.t-scroll').clientWidth<=innerWidth")
        p.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))')
        count,bottom,lanes = p.evaluate("""()=>{
          const view=$('.t-scroll').getBoundingClientRect()
          const pins=[...document.querySelectorAll('.t-board .t-grid>.t-pin:not(.t-widget)')].map(el=>el.getBoundingClientRect())
          return [pins.filter(p=>p.width&&p.left>=view.left-1&&p.right<=view.right+1&&p.top>=view.top-1&&p.bottom<=view.bottom+1).length,
           Math.ceil(Math.max(...pins.map(p=>p.bottom))),[...document.querySelectorAll('.t-column')].map(col=>col.querySelectorAll('.t-section').length)]
        }""")
        print(width,count,bottom,lanes,flush=True)
        if width>=1200:
            assert count==19
        if width==1366:
            assert lanes==[1,2,1] and bottom<590
        assert p.evaluate('state.desktopData.tiles')==before
    p.evaluate("""()=>{
      state.mode='ink'
      state.windowsSettings=true
      state.desktopData.tiles=JSON.stringify({...JSON.parse(state.desktopData.tiles),glass:'liquid'})
      draw()
    }""")
    p.reload()
    p.wait_for_function('ready')
    p.locator('#tileStart').click()
    # Legacy dark glass is restored as ordinary WinUI without icon backplates.
    expect(board).to_have_attribute('data-glass','classic')
    mark=board.locator('.t-mark.is-folder i:has(img,canvas)').first
    expect(mark).to_have_css('background-color','rgba(0, 0, 0, 0)')
    expect(board.locator('.t-folder-symbol').first).to_have_css('color','rgb(53, 65, 82)')
    assert not errors, errors


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('targets',nargs='*',default=['edge','lite-edge','extension'])
    args=parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            lite=target.startswith('lite-')
            root=args.dist.resolve()/'lite' if lite else args.dist.resolve()
            with isolated(pw,target.removeprefix('lite-'),root) as (ctx,url):
                check(ctx,url,lite)
                print(target,'fresh defaults and preference retention OK')
