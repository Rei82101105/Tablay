"""Offline checks for page deletion, a separate bookmarks view and wallpaper choices."""
import sys
from playwright.sync_api import expect, sync_playwright
from directory import open_page, command
from integration import isolated, desktop_menu, ROOT


def check(ctx,url):
    p,errors=open_page(ctx,url)
    assert p.evaluate("state.mode")=='silver'
    assert p.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--startup-paper').includes('radial-gradient')")
    p.evaluate("settings('home')")
    expect(p.locator('.wallGrid button')).to_have_count(20)
    expect(p.locator('.wallGrid [data-mode=linen]')).to_have_count(0)
    # Saved cloud-grey selections keep the same ID. Its replacement has
    # an independent, initially transparent shade and a responsive preview.
    paper=p.locator('.wallGrid [data-mode=silver]')
    expect(p.locator('.wallGrid button').first).to_have_attribute('data-mode','silver')
    expect(paper).to_have_attribute('title','青岚')
    paper.click()
    expect(p.locator('#shadeLevel')).to_have_value('0')
    image=p.evaluate("getComputedStyle($('#land')).backgroundImage")
    assert image.count('radial-gradient')==2 and '145deg' in image
    assert paper.evaluate("b=>getComputedStyle(b).backgroundImage")==image
    p.locator('#shadeLevel').press('ArrowRight')
    assert p.evaluate('Core.validate(state,TARGET_INDEX).silverShade===1 && state.shade===12')
    p.click('.wallGrid [data-mode=breeze]')
    assert p.evaluate("getComputedStyle($('#land')).backgroundImage")=='none'
    expect(p.locator('#shadeLevel')).to_have_value('0')
    assert p.evaluate("document.body.classList.contains('darkInk')")
    # Keep sampled colours within a couple of channel values across renderers.
    pixels=p.evaluate("""()=>{
        const ctx=$('#land').getContext('2d')
        const {width,height}=ctx.canvas
        return [[.01,.036],[.006,.94],[.988,.94]].map(([x,y])=>Array.from(ctx.getImageData(x*width,y*height,1,1).data))
    }""")
    for actual,reference in zip(pixels,[[246,250,252],[242,251,252],[250,250,238]]):
        assert all(abs(a-b)<=2 for a,b in zip(actual,reference)),pixels
    p.locator('#shadeLevel').press('ArrowRight')
    expect(p.locator('#shadeValue')).to_have_text('1%')
    p.click('.wallGrid [data-mode=ice]')
    expect(p.locator('#shadeValue')).to_have_text('12%')
    p.click('.wallGrid [data-mode=breeze]')
    expect(p.locator('#shadeValue')).to_have_text('1%')
    for mode in ('ice','ink','mango','white','black','mist'):
        p.click(f'.wallGrid [data-mode={mode}]')
        assert p.evaluate("state.mode")==mode
        assert p.evaluate("document.body.classList.contains('darkInk')")== (mode in ('white','ice','mango'))
        if mode in ('white','black'):
            expect(p.locator('#shadeLevel')).to_have_count(0)
            assert p.evaluate("getComputedStyle($('#shade')).backgroundImage")=='none'
            assert p.evaluate("getComputedStyle($('#shade')).backgroundColor")=='rgba(0, 0, 0, 0)'
            pixels=p.evaluate("Array.from($('#land').getContext('2d').getImageData(0,0,1,1).data)")
            assert pixels==([255]*4 if mode=='white' else [0,0,0,255])
    p.set_viewport_size(dict(width=390,height=750))
    assert p.evaluate("$('#studioContent').scrollWidth<=$('#studioContent').clientWidth")
    p.click('.wallGrid [data-mode=lime]')
    p.reload()
    p.wait_for_function("ready&&state.mode==='lime'")
    p.set_viewport_size(dict(width=1440,height=900))
    p.evaluate("""async()=>{
       state.layout='directory'
       await view(true)
       const make=url=>({uid:Core.uid(),name:url,url:'https://example.org/'+url})
       state.pages.push({uid:Core.uid(),toolbar:true,items:[
         {uid:Core.uid(),name:'甲',items:[make('apple')]},make('one'),
         {uid:Core.uid(),name:'乙',items:[]},make('two')]})
       state.page=2
       state.home={uid:state.pages[1].uid,part:0}
       draw()
    }""")
    before=p.evaluate('state.pages')
    tabs=p.locator('.dirBar nav button')
    expect(tabs).to_have_text(['第 1 页','第 2 页'])
    expect(p.locator('.dirBookmarks .active')).to_have_text('收藏夹栏副本')
    expect(p.locator('.groupLine').first.locator('.siteLink > span:last-child')).to_have_text(['one','two'])
    expect(p.locator('.dirHeading')).to_have_text(['甲','乙'])
    p.keyboard.press('PageDown')
    expect(p.locator('.dirBar .active')).to_have_text('第 1 页')
    p.keyboard.press('PageUp')
    expect(p.locator('.dirBar .active')).to_have_text('收藏夹栏副本')
    tabs.last.focus()
    p.keyboard.press('Shift+F10')
    expect(p.locator('#dirMenu')).to_contain_text('删除页面')
    p.keyboard.press('Escape')
    command(p,'删除页面',tabs.first)
    expect(p.locator('#pageSummary')).to_contain_text('文件夹')
    p.click('#cancelPage')
    assert p.evaluate('state.pages')==before
    command(p,'删除页面',tabs.first)
    p.click('#confirmPage')
    assert p.evaluate('state.pages')==before[1:]
    assert p.evaluate('current().uid')==before[2]['uid']
    assert p.evaluate('state.home.uid')==before[1]['uid']
    p.click('#msg button')
    assert p.evaluate('state.pages')==before
    command(p,'删除页面',tabs.last)
    p.click('#confirmPage')
    assert p.evaluate('homeIndex()')==0
    p.click('#msg button')
    assert p.evaluate('state.home.uid')==before[1]['uid']
    for _ in range(2):
        command(p,'删除页面',tabs.first)
        p.click('#confirmPage')
    expect(tabs).to_have_count(0)
    p.reload()
    expect(p.locator('.dirBookmarks .active')).to_have_text('收藏夹栏副本')
    assert p.evaluate('state.pages')==before[2:]
    command(p,'新建页')
    expect(tabs).to_have_text(['第 1 页'])
    command(p,'移除副本',p.locator('.dirBookmarks button'))
    p.click('#confirmPage')
    expect(p.locator('.dirBookmarks')).to_have_count(0)
    p.click('#msg button')
    assert p.evaluate('state.pages[0]')==before[2]
    p.evaluate("()=>{state.layout='tablet'; state.page=0; draw()}")
    p.locator('#pager button.current').click(button='right')
    p.locator('#dirMenu').get_by_text('移除副本').click()
    p.click('#confirmPage')
    assert p.evaluate('state.pages.length')==1
    p.click('#msg button')
    assert p.evaluate('state.pages[0]')==before[2]
    assert not errors,errors


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome','firefox','extension']:
            with isolated(pw,target,ROOT/'dist') as (ctx,url):
                check(ctx,url)
                print(target,'wallpapers, tabs, deletion and undo OK')
