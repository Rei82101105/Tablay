"""Preferences should remain usable after peer edits and narrow list filtering."""
import sys
from directory import ROOT, expect, isolated, open_page, sync_playwright


def check_finder(p,sync,lite):
    field=p.locator('#findSetting')
    panel=p.locator('.settingMatches')
    options=panel.get_by_role('option')
    query='引擎' if lite else '图标'
    title='管理备选引擎' if lite else '磁贴工坊'
    target=options.filter(has_text=title)
    for width in (1020,498):
        p.set_viewport_size(dict(width=width,height=532))
        for tab in (False,True):
            p.evaluate("settings('home')")
            field.fill(query)
            # Keep the keyboard path through the bottom of the list. Other
            # settings can also match "图标" after the workbench entry.
            expect(target).to_have_count(1)
            for _ in range(options.count()):
                field.press('ArrowUp')
                if target.get_attribute('aria-selected') == 'true':
                    break
            if tab:
                field.press('Tab')
            expect(target).to_have_attribute('aria-selected','true')
            offset=panel.evaluate('el=>el.scrollTop')
            key=target.get_attribute('id')
            # Switching desktop style reorders the icon results without
            # removing the workbench. Its old index is no longer valid.
            sync(tab if not lite else None)
            assert target.get_attribute('aria-selected')=='true',(width,tab,title)
            expect(target if tab else field).to_be_focused()
            expect(field).to_have_attribute('aria-activedescendant',target.get_attribute('id'))
            if not lite and tab:
                assert key!=target.get_attribute('id')
            elif not lite:
                assert offset>0 and abs(panel.evaluate('el=>el.scrollTop')-offset)<=2
            p.keyboard.press('Enter')
            expect(panel).to_be_hidden()
            expect(p.locator('#studioContent .settingMatch:focus')).to_have_count(1)
            assert p.evaluate('section')==('search' if lite else 'tiles')
        if lite:
            continue
        sync(False)
        p.evaluate("settings('home')")
        field.fill(query)
        field.press('Tab')
        removed=options.filter(has_text='显示桌面图标')
        removed.focus()
        expect(removed).to_have_attribute('aria-selected','true')
        sync(True)
        expect(removed).to_have_count(0)
        expect(field).to_be_focused()
        assert not field.get_attribute('aria-activedescendant')
        # Even another peer update must not silently arm the first option.
        sync()
        field.press('Enter')
        expect(panel).to_be_visible()
        expect(options.first).to_have_attribute('aria-selected','false')
        field.press('ArrowDown')
        field.press('Enter')
        expect(p.locator('#showTileStart')).to_be_focused()
        sync(False)


def check(ctx,url,lite):
    p,errors=open_page(ctx,url)
    peer,peer_errors=ctx.new_page(),[]
    peer.on('pageerror',lambda error:peer_errors.append(str(error)))
    peer.goto(url)
    expect(peer.locator('body.painted')).to_be_attached()
    p.bring_to_front()
    p.set_viewport_size(dict(width=1020,height=532))
    issues=[]
    def sync(phone=None):
        value=peer.evaluate("""phone=>{
          if(phone!==null)state.snapGrid=phone
          state.motion=!state.motion
          if(!save())throw Error('write failed')
          return state.motion
        }""",phone)
        p.wait_for_function("value=>state.motion===value", arg=value)
        p.evaluate("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))")

    p.evaluate("settings('home')")
    offset=p.evaluate("()=>{content.scrollTop=207;return content.scrollTop}")
    assert offset>50
    sync()
    if abs(offset-p.evaluate("content.scrollTop"))>2:
        issues.append('external update lost scroll')
    p.evaluate("settings('search')")
    p.get_by_role('button',name='管理备选引擎',exact=True).click()
    p.get_by_role('button',name='添加引擎',exact=True).click()
    field=p.locator('.engineEditor input').nth(1)
    query='https://example.org/?q=%s'
    field.fill(query)
    field.evaluate("el=>el.setSelectionRange(8,15,'backward')")
    sync()
    expect(field).to_have_value(query)
    if not field.evaluate("el=>document.activeElement===el&&el.selectionStart===8&&el.selectionEnd===15&&el.selectionDirection==='backward'"):
        issues.append('engine draft lost focus/selection')
    p.locator('.engineEditor').get_by_role('button',name='取消').click()
    if not lite:
        p.evaluate("settings('plugins')")
        f=p.locator('#findPlugin')
        f.fill('桌面 图标大小')
        if not p.locator('.pluginGrid [data-module=full]').is_visible():
            issues.append('multi-term plugin search failed')
        f.fill('ＯｍｎｉＳｅａｒｃｈ')
        if not p.locator('.pluginGrid [data-module=omni]').is_visible():
            issues.append('normalization differs between search boxes')
        f.fill('磁贴')
        buttons=p.locator('#segments button')
        buttons.first.focus()
        p.keyboard.press('ArrowRight')
        if buttons.nth(1).get_attribute('aria-pressed')!='true':
            issues.append('keyboard filter lost focus')
        buttons.last.click()
        if p.locator('#noModule button').count():
            p.locator('#noModule button').click()
            expect(f).to_have_value('磁贴')
            expect(p.locator('.pluginGrid [data-module=tiles]')).to_be_visible()
        else:
            issues.append('no way out of conflicting filters')
        f.fill('abcdefXYZ')
        f.press('Escape')
        expect(f).to_have_value('')
        expect(p.locator('#studio')).to_be_visible()
        p.evaluate("settings('full')")
        power=p.locator('#studioPower')
        if '已启用' not in power.inner_text():
            issues.append('unlabelled plug-in control')
        for size in [320,390,741,840,1120]:
            p.set_viewport_size(dict(width=size,height=580))
            p.wait_for_timeout(80)
            assert p.evaluate("()=>{const b=studio.querySelector('.studioBar');return b.scrollWidth<=b.clientWidth+2}"),size
    check_finder(p,sync,lite)
    assert not errors+peer_errors,errors+peer_errors
    assert not issues,issues


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','lite-edge','extension']:
            lite=target.startswith('lite-')
            with isolated(pw,target.removeprefix('lite-'),ROOT/('dist/lite' if lite else 'dist')) as (ctx,url):
                check(ctx,url,lite)
            print(target,'peer changes, preserved editing and plugin filters OK')
