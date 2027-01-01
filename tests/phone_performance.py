"""Guard the phone launcher's hot paths without relying on wall-clock timings."""
import sys
from directory import ROOT, isolated, open_page, sync_playwright, expect


def check(ctx, url):
    p, errors = open_page(ctx, url)
    p.set_viewport_size(dict(width=390, height=844))
    p.bring_to_front()
    p.emulate_media(reduced_motion='no-preference')
    p.evaluate("""async()=>{
        await view(true,'tablet')
        state.snapGrid=true
        state.motion=true
        state.omni=state.desktopSearch=true
        state.horizontal=true
        state.page=0
        const item={id:'github',url:'https://github.com/',name:'GitHub'}
        state.pages=[{uid:'phone',items:Array.from({length:1000},(_,i)=>({...item,slot:i,uid:'item'+i}))}]
        state.placements=state.placements.map(row=>({...row,page:'phone',part:0}))
        draw()
    }""")
    p.wait_for_timeout(420)
    assert p.evaluate("pageWidgets.length===2&&pageWidgets.every(([id])=>widgetScreen(id)===pages.children[0])")
    # A resize notification may arrive after the first edit-mode layout
    # already used the final window size. Keep the actual hit targets alive.
    p.evaluate("""()=>{
        organize(true)
        window.editTarget=pages.querySelector('.editingCurrent .glyph')
        window.dispatchEvent(new Event('resize'))
    }""")
    p.wait_for_timeout(220)
    assert p.evaluate("editTarget.isConnected && editTarget===pages.querySelector('.editingCurrent .glyph')"),'redundant editor rebuild'
    p.evaluate('organize(false)')
    count=p.evaluate("pages.children[1].firstChild.metrics.items.length")
    expect(p.locator('#pages .sheet').nth(1).locator('.app')).to_have_count(count)
    assert p.evaluate("""()=>{
        const stringify=JSON.stringify
        let snapshots=0
        JSON.stringify=(value,...args)=>{
            if(value?.pages===state.pages)snapshots++
            return stringify(value,...args)
        }
        try{
            goPage(1)
            goPage(0)
            goPage(1,false)
        }finally{JSON.stringify=stringify}
        return snapshots
    }""") == 0
    p.wait_for_timeout(300)
    p.evaluate("""async()=>{
        window.activePage=pages.children[sheetIndex]
        window.firstLink=activePage.querySelector('a')
        window.mark=firstLink.querySelector('img')
        await view(false)
        q.value='tablay'
    }""")
    p.wait_for_timeout(240)
    result=p.evaluate("""async()=>{
        await view(true)
        return [activePage===pages.children[sheetIndex],firstLink.isConnected,mark.isConnected,
            firstLink.href.includes('tablay'),pages.querySelectorAll('.launch').length<150,
            $('#pager .current')===$('#pager').children[sheetIndex]]
    }""")
    assert all(result),result
    p.evaluate("()=>view(false)")
    p.set_viewport_size(dict(width=844,height=390))
    p.evaluate("()=>view(true)")
    assert p.evaluate("!firstLink.isConnected && widgetSheet.firstChild.metrics.height===390")
    p.evaluate("""async()=>{
        await view(false)
        current().items[0].name='Changed'
        draw()
        await view(true)
        goPage(0,false)
    }""")
    assert p.locator('#pages .caption').first.inner_text()=='Changed'
    assert not errors, errors


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome','extension']:
            with isolated(pw,target,ROOT/'dist') as (ctx,url):
                check(ctx,url)
            print(target,'phone page reuse and invalidation OK')
