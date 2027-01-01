"""Offline studio handoffs, including interrupted entry, exit and plugin startup."""
from directory import ROOT, expect, isolated, open_page, sync_playwright
from setting_switch_race import delay_catalog


def find(p, word):
    field = p.locator('#findSetting')
    field.fill(word)
    field.press('Enter')


def settle(p):
    p.evaluate("""async()=>{
        await new Promise(requestAnimationFrame)
        await Promise.allSettled(studio.getAnimations().map(a=>a.finished))
    }""")


def finder_races(p):
    for case in ('same', 'typing', 'scroll', 'reopen', 'disabled'):
        p.evaluate("settings('home')")
        delay_catalog(p)
        find(p, '磁贴边角' if case == 'disabled' else '每行网站')
        p.wait_for_function("typeof releaseFirstChoice==='function'")
        field = p.locator('#findSetting')
        corners = p.locator('#studioContent [aria-label="磁贴边角"]')
        if case == 'same':
            find(p, '磁贴边角')
            expect(corners).to_be_focused()
        elif case == 'typing':
            field.fill('数据')
        elif case == 'scroll':
            p.mouse.move(800, 480)
            p.mouse.wheel(0, 180)
            p.wait_for_function('content.scrollTop>0')
        elif case == 'reopen':
            p.keyboard.press('Escape')
            p.wait_for_function('!studio.open')
            p.evaluate("settings('tiles')")
            field.focus()
        else:
            find(p, '分组闲置画面')
            expect(p.locator('#studioTitle')).to_be_focused()
        top = p.evaluate("content.scrollTop")
        p.evaluate("""async()=>{
            releaseFirstChoice()
            await $('#moduleBody').layoutReady
            await new Promise(requestAnimationFrame)
        }""")
        if case == 'disabled':
            expect(p.locator('#studioContent [aria-label="分组闲置画面"]')).to_be_focused()
        else:
            if case != 'scroll':
                expect(corners if case == 'same' else field).to_be_focused()
            assert p.evaluate("content.scrollTop") == top, case
        if case == 'typing':
            expect(field).to_have_value('数据')
            field.press('Escape')


def entries(p):
    p.locator('#tileStart').press('Enter')
    rail = p.locator('.t-rail [aria-label="设置"]')
    rail.press('Enter')
    expect(p.locator('#studioClose')).to_be_focused()
    assert p.evaluate("section==='tiles'")
    p.keyboard.press('Escape')
    expect(rail).to_be_focused()
    p.click('#tileStart')
    p.wait_for_function("currentStyleId()==='minimal'")

    corner = p.locator('#cornerSettings')
    corner.press('Enter')
    close = p.locator('#studioClose')
    expect(close).to_be_focused()
    assert close.evaluate("b=>b.matches(':focus-visible')&&getComputedStyle(b).outlineStyle!=='none'")
    p.keyboard.press('Escape')
    expect(corner).to_be_focused()
    x = p.viewport_size['width'] - 140
    p.mouse.click(x, 12)
    p.mouse.click(x, 12, button='right')
    p.click('#deskMenu #settings')
    expect(close).to_be_focused()
    assert p.evaluate("section==='home'")
    p.keyboard.press('Escape')
    expect(corner).to_be_focused()

    field = p.locator('#q')
    field.fill('audit14-查询')
    p.click('#suggest .panelSettings')
    expect(p.locator('#studio #workspace section[data-page=preferences]')).to_be_visible()
    p.keyboard.press('Escape')
    expect(field).to_be_focused()
    expect(field).to_have_value('audit14-查询')
    field.fill('')

    narrow = dict(width=320, height=540) if p.evaluate('reducedMotion.matches') else dict(width=390, height=844)
    p.set_viewport_size(narrow)
    corner.press('Enter')
    p.fill('#findSetting', '备份')
    expect(p.locator('.studioBody')).to_have_attribute('inert', '')
    p.mouse.click(1, 1)
    p.wait_for_function('!studio.open')
    corner.press('Enter')
    expect(close).to_be_focused()
    expect(p.locator('#findSetting')).to_have_value('')
    corner.evaluate('b=>b.disabled=true')
    p.keyboard.press('Escape')
    expect(p.locator('#tileStart')).to_be_focused()
    corner.evaluate('b=>b.disabled=false')
    p.set_viewport_size(dict(width=1280, height=720))


def reverse(p, reduced):
    p.wait_for_function('!studio.open && !studio.offsetWidth && !content.firstChild')
    # Seek real CSS transitions instead of racing wall-clock time on CI.
    for fraction in (.3, .7):
        result = p.evaluate("""async t=>{
            const seek=()=>{
                const list=studio.getAnimations().filter(a=>!a.effect.pseudoElement)
                for(const a of list){
                    a.pause()
                    a.currentTime=t*a.effect.getTiming().duration
                }
                return list.length
            }
            $('#cornerSettings').focus()
            $('#cornerSettings').click()
            const entry=seek()
            $('#studioNav [data-section=search]').click()
            $('#studioNav [data-section=data]').click()
            // Cover both a queued close event and an already registered exit cleanup.
            const closed=new Promise(resolve=>studio.addEventListener('close',resolve,{once:true}))
            closeStudio()
            const exit=seek()
            if(t>.5)await closed
            const released=!studio.open&&!document.elementFromPoint(innerWidth/2,innerHeight/2)?.closest('#studio')
            $('#cornerSettings').click()
            await settings('omni','groups')
            for(const a of studio.getAnimations())if(a.playState==='paused')a.play()
            return [entry,exit,released]
        }""", fraction)
        entry, exit_count, released = result
        assert released and bool(entry) == bool(exit_count) == (not reduced), result
        settle(p)
        expect(p.locator('#studio #workspace section[data-page=groups]')).to_be_visible()
        expect(p.locator('#studioClose')).to_be_focused()
        p.keyboard.press('Escape')
        p.wait_for_function('!studio.open && !studio.offsetWidth && !content.firstChild')


def navigation(p):
    p.locator('#studioClose').press('Enter')
    p.wait_for_function('!studio.open')
    p.locator('#cornerSettings').press('Enter')
    assert p.evaluate("()=>{content.scrollTop=207;return content.scrollTop}") == 207
    find(p, '搜索联想')
    expect(p.locator('#studioContent [data-toggle=basicSuggestions]')).to_be_focused()
    p.locator('#findSetting').press('Escape')
    assert p.evaluate("section==='home' && content.scrollTop===207")
    expect(p.locator('#findSetting')).to_be_focused()

    # In-flight home changes still commit. Their old buttons no longer own focus.
    delay_catalog(p)
    p.click('#layoutStyles [data-style=tiles]')
    p.wait_for_function("typeof releaseFirstChoice==='function'")
    p.keyboard.press('Escape')
    p.wait_for_function('!studio.open')
    p.locator('#cornerSettings').press('Enter')
    p.fill('#findSetting', '备份')
    p.evaluate('releaseFirstChoice()')
    p.wait_for_function('requestedFull===undefined')
    expect(p.locator('#layoutStyles [data-style=tiles]')).to_have_attribute('aria-pressed', 'true')
    expect(p.locator('#findSetting')).to_be_focused()
    p.keyboard.press('Escape')
    p.click('#layoutStyles [data-style=minimal]')
    p.wait_for_function("currentStyleId()==='minimal'")

    p.locator('#studioNav [data-section=search]').press('Enter')
    p.get_by_role('button', name='管理备选引擎', exact=True).click()
    p.get_by_role('button', name='添加引擎', exact=True).click()
    draft = p.locator('.engineEditor input').first
    draft.fill('未保存14')
    p.once('dialog', lambda dlg: dlg.dismiss())
    p.keyboard.press('Escape')
    expect(draft).to_be_focused()
    p.locator('#studioNav [data-section=data]').press('Enter')
    p.locator('#studioNav [data-section=search]').press('Enter')
    expect(draft).to_have_value('未保存14')
    p.once('dialog', lambda dlg: dlg.accept())
    p.keyboard.press('Escape')
    p.wait_for_function('!studio.open')

    p.evaluate("settings('data')")
    p.locator('#omniBackup').press('Enter')
    manager = p.locator('#studio #workspace')
    expect(manager.locator('section[data-page=data]')).to_be_visible()
    expect(p.locator('#studioTitle')).to_be_focused()
    find(p, '搜索组')
    expect(manager.locator('nav [data-page=groups]')).to_be_focused()
    manager.get_by_role('button', name='新建搜索组', exact=True).click()
    group = manager.locator('input.g-name')
    group.fill('组草稿14')
    p.once('dialog', lambda dlg: dlg.dismiss())
    p.keyboard.press('Escape')
    expect(group).to_be_focused()
    expect(group).to_have_value('组草稿14')
    p.once('dialog', lambda dlg: dlg.accept())
    p.click('#studioClose')
    p.wait_for_function('!studio.open')


def cold_start(ctx, url):
    # Gate the actual bundled factory, leaving the bridge and its mount checks intact.
    ctx.add_init_script("""{
        let factory
        const ready=new Promise(resolve=>window.resumeOmni=resolve)
        Object.defineProperty(window,'createTablayOmni',{configurable:true,
            get:()=>factory,set:fn=>{factory=async(...args)=>{
                window.omniWaiting=true
                await ready
                return fn(...args)
            }}
        })
    }""")
    p, errors = open_page(ctx, url)
    p.emulate_media(reduced_motion='no-preference')
    p.locator('#cornerSettings').press('Enter')
    settle(p)
    p.evaluate("()=>{window.pendingOmni=settings('omni','groups')}")
    p.wait_for_function('window.omniWaiting')
    p.evaluate("""async()=>{
        closeStudio()
        const animations=studio.getAnimations()
        if(!animations.some(a=>a.transitionProperty==='display'))throw Error('missing exit')
        for(const a of animations){
            a.pause()
            a.currentTime=.7*a.effect.getTiming().duration
        }
        resumeOmni()
        await pendingOmni
        for(const a of animations)a.play()
    }""")
    settle(p)
    assert p.evaluate("!studio.open && !TablayOmni.active()")
    p.mouse.click(1200, 18, button='right')
    expect(p.locator('#deskMenu')).to_be_visible()
    p.keyboard.press('Escape')
    p.evaluate("settings('omni','data')")
    expect(p.locator('#studio #workspace section[data-page=data]')).to_be_visible()
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        with isolated(pw, 'edge', ROOT / 'dist') as pair:
            cold_start(*pair)
            print('edge cold OmniSearch close OK', flush=True)
        for windows in (False, True):
            with isolated(pw, 'edge', ROOT / 'dist') as (ctx, url):
                page, errors = open_page(ctx, url)
                page.evaluate("""win=>{
                    state.windowsSettings=win
                    state.motion=state.pinSettings=true
                    draw()
                }""", windows)
                for reduced in (False, True):
                    page.emulate_media(reduced_motion='reduce' if reduced else 'no-preference')
                    entries(page)
                    reverse(page, reduced)
                    finder_races(page)
                    navigation(page)
                    assert not errors, errors
                    print('edge', 'windows' if windows else 'modern', 'reduced', reduced, 'OK', flush=True)
