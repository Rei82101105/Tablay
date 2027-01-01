"""Free layout keeps large bookmark imports on one scrollable desktop."""
import sys
from directory import ROOT, isolated, open_page, expect, sync_playwright

# Browser extension CSP disallows the string eval used by wait_for_function.
def until(p, expression):
    for _ in range(90):
        if p.evaluate(expression):
            return
        p.wait_for_timeout(50)
    raise AssertionError(expression)

def scroll_to_end(p):
    # Firefox limits the distance per physical wheel event to about one
    # viewport. Keep scrolling with the mouse and verify the actual last row.
    for _ in range(60):
        if p.evaluate("pages.scrollTop+pages.clientHeight>=pages.scrollHeight-1"):
            return
        p.mouse.wheel(0, 2400)
        p.wait_for_timeout(100)
    raise AssertionError(p.evaluate("[pages.scrollTop,pages.clientHeight,pages.scrollHeight]"))

def check(p, target):
    p.set_viewport_size(dict(width=1250,height=685))
    p.evaluate("""async()=> {
      await view(true,'tablet')
      state.motion=false
      state.onlineIcons=false
      state.bookmarks=false
      window.loadBar=n=>{
        const items=Array.from({length:n},(_,i)=>({id:'bm'+i,title:'第'+i+'项',url:'https://example.org/'+i}))
        const bar={id:'root',children:[{id:'1',title:'bar',children:items}]}
        if(Core.via){
          const sites=items.map((x,slot)=>({slot,uid:x.id,url:x.url,name:x.title}))
          if(!window.hadSites)state.pages=[{uid:'via',items:sites}]
          else current().items=sites
          window.hadSites=true
        }else state=Core.syncToolbar(state,bar,TARGET_INDEX,'testProfile','manual',['tablet']).state
        draw()
      }
      loadBar(254)
    }""")
    p.wait_for_timeout(260)
    assert p.evaluate("!state.snapGrid && !current().autoArrange && state.pages.length===1")
    expect(p.locator('#pages .sheet')).to_have_count(1)
    expect(p.locator('#pages .app')).to_have_count(254)
    assert p.evaluate("pages.scrollHeight>pages.clientHeight*2")
    p.mouse.move(680,550)
    p.mouse.wheel(0,490)
    until(p, "pages.scrollTop>200")
    p.wait_for_timeout(240)
    y=p.evaluate("pages.scrollTop")
    p.evaluate("loadBar(274)")
    p.wait_for_timeout(160)
    assert abs(p.evaluate("pages.scrollTop")-y)<2,('sync reset scroll', y, p.evaluate("pages.scrollTop"))
    assert p.evaluate("pages.childElementCount===1 && current().items.length===274")
    p.evaluate("""()=>{
        state.pages.push({uid:'second',items:[{uid:'short',name:'short',slot:0,url:'https://example.org/short'}]})
        draw()
    }""")
    p.wait_for_timeout(120)
    assert abs(p.evaluate('pages.scrollTop')-y)<2
    scroll_to_end(p)
    p.wait_for_timeout(150)
    bottom=p.evaluate('pages.scrollTop')
    assert p.evaluate("state.page===0")
    expect(p.locator('.sheet:first-child .app').last).to_be_in_viewport()
    p.mouse.wheel(0,120)
    p.wait_for_timeout(140)
    assert p.evaluate('state.page===0 && state.pages.length===2')
    p.keyboard.press('PageDown')
    until(p, 'state.page===1')
    expect(p.locator('.sheet:nth-child(2) .app')).to_be_in_viewport()
    assert p.evaluate('pages.scrollTop===0')
    p.keyboard.press('PageUp')
    until(p, 'state.page===0')
    p.wait_for_timeout(180)
    assert abs(p.evaluate('pages.scrollTop')-bottom)<2,('return',bottom,p.evaluate('pages.scrollTop'))
    p.keyboard.press('Home')
    until(p, 'state.page===0 && pages.scrollTop===0')
    p.evaluate('pages.scrollTop=pages.scrollHeight')
    p.wait_for_timeout(100)
    p.evaluate('loadBar(4)')
    p.wait_for_timeout(200)
    assert p.evaluate("pages.scrollTop===0 && state.pages.length===2")
    expect(p.locator('.sheet:first-child .app')).to_have_count(4)
    p.evaluate("""()=> {
        state.horizontal=false
        loadBar(160)
    }""")
    p.mouse.wheel(0,350)
    until(p, 'pages.scrollTop>100')
    p.wait_for_timeout(240)
    assert p.evaluate('state.page===0 && pages.scrollTop<pages.clientHeight')
    p.keyboard.press('PageDown')
    until(p, 'state.page===1')
    expect(p.locator('.sheet:nth-child(2) .app')).to_be_in_viewport()
    p.keyboard.press('PageUp')
    until(p, 'state.page===0')
    p.wait_for_timeout(140)
    assert p.evaluate('pages.scrollTop>100 && pages.scrollTop<pages.clientHeight')
    # New toolbar rows must not drag an existing, hand-positioned shortcut
    # from the first viewport to the very end of a much taller document.
    p.evaluate("""()=>{
        state.horizontal=true
        const items=Array.from({length:1000},(_,i)=>({slot:i,uid:'f'+i,name:'S'+i,url:'https://example.org/'+i}))
        items[0].pos=[.68,.7]
        state.page=0
        state.pages=[{uid:'thousand',items:items.slice(0,10)}]
        state.placements=[]
        delete state.home
        draw()
        window.incomingSites=items.slice(10)
    }""")
    first=p.locator('#pages .app').first
    y=first.bounding_box()['y']
    p.evaluate('()=>{current().items.push(...incomingSites);draw()}')
    assert abs(first.bounding_box()['y']-y)<1
    p.mouse.move(720,420)
    scroll_to_end(p)
    expect(p.locator('#pages .app').last).to_be_in_viewport()
    p.evaluate("""()=>{
        current().items.length=10
        current().items[9].slot=3500
        draw()
    }""")
    assert p.evaluate("pages.scrollHeight===pages.clientHeight && current().items[9].slot===3500")
    assert abs(first.bounding_box()['y']-y)<1
    print(target,'free desktop, large toolbar, wheel, return and shrink OK',flush=True)


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome']:
            with isolated(pw,target,ROOT/'dist') as (ctx,url):
                p,errors=open_page(ctx,url)
                try:
                    check(p,target)
                    assert not errors,errors
                except Exception:
                    print(errors,flush=True)
                    raise
