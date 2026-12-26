"""Linked typography is reversible and does not merge layouts or widget options."""
import re
import sys
from directory import ROOT, open_page, expect, sync_playwright
from integration import isolated
from widget_resize import resize, start_edit


def check(ctx, url, target):
    p, errors = open_page(ctx, url)
    p.set_default_timeout(4300)
    p.evaluate("""async()=>{
        state.motion=false
        await view(false)
        Object.assign(state.minimal,{timeSize:64,dateSize:16,timeFont:'serif',dateFont:'kai',clockX:51})
        await view(true,'directory')
        Object.assign(state.desktopStyle,{timeSize:60,dateSize:15,timeFont:'sans'})
        state.desktopPosition.clockX=44
        await view(true,'tablet')
        const first=state.placements.find(it=>it.type==='clock')
        Object.assign(first,{timeSize:58,dateSize:17,x:33,seconds:true,use24:false})
        state.placements.push({...first,uid:Core.uid(),x:77,timeSize:36,dateSize:12,clockDisplay:'date'})
        state.desktopStyle.timeFont='light'
        state.desktopStyle.dateFont='mono'
        draw()
        await view(false)
    }""")
    link = p.locator('#linkClockStyle')
    clock = p.locator('#clock')
    actions = p.locator('#layoutActions')
    def close():
        p.click('#studioClose')
        expect(p.locator('#studio')).to_be_hidden()

    def check_style(size, date):
        for el in p.locator('main .miniClock').all():
            expect(el.locator('time')).to_have_css('font-size', str(size)+'px')
            expect(el.locator('#date,.dateCopy')).to_have_css('font-size', str(date)+'px')
            expect(el.locator('time')).to_have_css('font-family', re.compile('Consolas'))
            expect(el.locator('#date,.dateCopy')).to_have_css('font-family', re.compile('Arial'))

    def local():
        return p.evaluate("""()=>{
            const parts={minimal:state.minimal}
            for(const item of [state,state.otherDesktop]){
                const name=item===state?state.layout:item.layout
                parts[name]=[item.desktopStyle,item.desktopPosition,item.placements]
            }
            return parts
        }""")
    baseline = local()
    p.evaluate("settings('home')")
    search = p.locator('#findSetting')
    search.fill('统一字号')
    search.press('Enter')
    expect(link).to_be_focused()
    expect(link).not_to_be_checked()
    expect(p.locator('#timeSize')).to_have_value('64')
    expect(p.locator('#timeFont')).to_have_value('serif')
    link.press('Space')
    expect(link).to_be_checked()
    assert p.evaluate('state.sharedClockStyle.timeSize===64 && state.sharedClockStyle.dateFont==="kai"')
    p.fill('#timeSize', '70')
    p.fill('#dateSize', '18')
    p.select_option('#timeFont','mono')
    p.select_option('#dateFont','custom')
    p.fill('#dateFamily', 'Arial')
    p.locator('#dateFamily').blur()
    expect(p.locator('#clockPreview .clockDigits')).to_have_css('font-family',re.compile('Consolas'))
    close()
    check_style(70,18)
    assert baseline == local()
    p.reload()
    p.wait_for_function('ready')
    check_style(70,18)
    p.evaluate("view(true,'directory')")
    check_style(70,18)
    clock.click(button='right')
    actions.get_by_text('字号与字体',exact=True).click()
    expect(link).to_be_checked()
    p.fill('#dateSize','19')
    close()
    p.evaluate("view(true,'tablet')")
    expect(p.locator('main .miniClock')).to_have_count(2)
    check_style(70,19)
    expect(p.locator('main .miniClock').last.locator('time')).to_be_hidden()
    expect(clock.locator('time')).to_have_text(re.compile(r'\d\d:\d\d:\d\d[AP]M'))
    assert baseline == local()
    for save in [False, True]:
        clock.click(button='right')
        actions.get_by_text('时钟设置',exact=True).click()
        size = p.locator('#widgetEditor [name=timeSize]')
        expect(size).to_have_value('70')
        size.fill('63')
        p.click('#widgetApply' if save else '#widgetCancel')
        check_style(63 if save else 70,19)
    assert p.evaluate('state.placements.filter(r=>r.type==="clock").map(r=>r.timeSize)') == [58,36]
    # One edit replaces only the shared values. History can undo it in place.
    if target != 'via':
        for mode in ['minimal','directory','tablet']:
            p.evaluate("m=>view(m!=='minimal',m)",mode)
            check_style(63,19)
            start_edit(p)
            resize(p,'#clock','e',15,0)
            assert p.evaluate('state.sharedClockStyle.timeSize>63')
            p.click('#layoutUndo')
            check_style(63,19)
            p.click('#doneEditing')
    p.evaluate("view(true,'tablet')")
    copy = p.locator('main .miniClock').last
    copy.click(button='right')
    actions.get_by_text('字号与字体',exact=True).click()
    link.uncheck()
    expect(p.locator('#timeSize')).to_have_value('36')
    expect(p.locator('#dateSize')).to_have_value('12')
    expect(p.locator('#timeFont')).to_have_value('light')
    link.check()
    assert p.evaluate("state.sharedClockStyle.timeSize===36&&state.sharedClockStyle.dateSize===12")
    link.uncheck()
    close()
    expect(clock.locator('time')).to_have_css('font-size','58px')
    expect(copy.locator('.dateCopy')).to_have_css('font-size','12px')
    assert not p.evaluate("Object.hasOwn(state,'sharedClockStyle')")
    p.evaluate("view(true,'directory')")
    expect(clock.locator('time')).to_have_css('font-size','60px')
    p.evaluate("view(false)")
    expect(clock.locator('time')).to_have_css('font-size','64px')
    expect(clock.locator('time')).to_have_css('font-family',re.compile('Georgia'))
    assert p.evaluate("state.minimal.clockX===51")
    assert not errors, errors
    p.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','extension','firefox','via']:
            with isolated(pw,'edge' if target=='via' else target,ROOT/'dist') as (ctx,url):
                check(ctx, (ROOT/'dist/via/Tablay.html').as_uri() if target=='via' else url, target)
            print(target,'clock typography and local restoration OK',flush=True)
