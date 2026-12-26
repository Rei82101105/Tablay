"""A long browser tree must be usable before scrolling through desktop preferences."""
from bookmarks import ROOT, expect, seed, sync_playwright, test_extension, tree
import sys


def check(ctx, capture=False):
    p = ctx.new_page()
    p.goto('chrome://newtab/')
    p.wait_for_function('ready')
    bar = seed(p)
    p.evaluate("""async id=>{
      for(let i=1;i<51;i++)await chrome.bookmarks.create({parentId:id,title:'资料库 · '+i,
          ...(i%4?{url:'https://example.org/work/'+i}:{})})
      await view(true,'tablet')
      settings('bookmarks')
    }""",bar)
    shelf=p.locator('#bookmarkPanel .shelf')
    expect(shelf.locator('.bookmark')).to_have_count(52)
    before=tree(p)
    for mode in (False, True):
        p.evaluate("w=>{state.windowsSettings=w;renderStudio()}",mode)
        expect(shelf.locator('.bookmark')).to_have_count(52)
        for width,height in [(1960,1020),(1280,720),(1024,740),(800,890),(390,844),(320,660)]:
            p.set_viewport_size({'width':width,'height':height})
            p.evaluate("()=>{content.scrollTop=0}")
            metrics=p.evaluate("""()=>{
             const s=document.querySelector('#bookmarkPanel .shelf'),box=s.getBoundingClientRect()
             const end=Math.min(box.bottom,content.getBoundingClientRect().bottom)
             const rows=[...s.querySelectorAll('.bookmark')].map(e=>e.getBoundingClientRect())
             const count=rows.filter(b=>b.top>=box.top-0.5&&b.bottom<=end+0.5).length
             const options=document.querySelector('.bookmarkOptions')
             return [count,Math.round(box.height),Math.round(box.width),options.scrollWidth-options.clientWidth,content.scrollWidth-content.clientWidth]
            }""")
            print('Windows' if mode else 'Standard',width,metrics,flush=True)
            if capture and not mode and width in (1960,390,1280):
                p.locator('#studio').screenshot(path=str(ROOT/'dist'/f'bookmarks-{width}.png'))
            assert metrics[0]>=(10 if width>=1900 else 4),metrics
            assert max(metrics[3:])<=1,metrics
        p.set_viewport_size({'width':1440,'height':900})
        p.locator('#lookup').fill('example.org/work/27')
        expect(shelf.locator('.bookmark')).to_have_count(1)
        p.locator('#lookup').fill('')
        expect(shelf.locator('.bookmark')).to_have_count(52)
        assert tree(p)==before


if __name__=='__main__':
    with sync_playwright() as pw, test_extension(pw,ROOT/'dist/chrome') as ctx:
        check(ctx,'--capture' in sys.argv)
