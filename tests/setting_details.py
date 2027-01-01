"""Settings chrome, control affordances, and undo feedback across desktop layouts."""
import re
import sys
from integration import ROOT, isolated, sync_playwright, studio, expect


def drag(p, item, dx, back=False, cancel=False):
    item.scroll_into_view_if_needed()
    b = item.bounding_box()
    x = b["x"] + (b["width"]-12 if item.is_checked() else 12)
    y = b["y"] + b["height"]/2
    p.mouse.move(x,y)
    p.mouse.down()
    p.mouse.move(x+dx,y,steps=4)
    assert item.evaluate("el=>el.hasAttribute('data-dragging')")
    if back:
        p.mouse.move(x,y,steps=3)
    if cancel:
        p.keyboard.press('Escape')
    p.mouse.up()
    assert item.evaluate("el=>!el.hasAttribute('data-dragging') && !el.style.getPropertyValue('--switch-shift')")


def switches(p):
    p.click('#studioNav [data-section=clock]')
    p.mouse.move(650,80)
    gear = p.locator('#studioContent [data-toggle=seconds]')
    expect(gear).not_to_be_checked()
    p.evaluate("""()=>{ window.changes=0
        document.addEventListener('change',e=>{
            if(e.target.dataset.toggle==='seconds')++changes
        },true)
    }""")
    gear.locator('..').locator('b').click()
    expect(gear).to_be_checked()
    expect(p.locator('#clockPreview .clockDigits')).to_have_text(re.compile(r'^\d+:\d+:\d+'))
    gear.press('Space')
    expect(gear).not_to_be_checked()
    drag(p,gear,24)
    expect(gear).to_be_checked()
    drag(p,gear,-20,back=True)
    expect(gear).to_be_checked()
    drag(p,gear,-22,cancel=True)
    expect(p.locator('#studio')).to_be_visible()
    expect(gear).to_be_checked()
    drag(p,gear,-34)
    expect(gear).not_to_be_checked()
    assert p.evaluate('changes===4 && !state.seconds'),p.evaluate('changes')
    gear.click()
    expect(gear).to_be_checked()
    gear.press('Space')
    expect(gear).not_to_be_checked()
    top = p.locator('#studioPower input')
    top.focus()
    top.press('Space')
    expect(top).to_be_focused()
    top.press('Space')
    expect(top).to_be_focused()
    p.select_option('#timeFont','custom')
    p.fill('#timeFamily','Arial')
    p.locator('#timeFamily').blur()
    p.select_option('#dateFont','mono')
    expect(p.locator('#clockPreview .clockDigits')).to_have_css('font-family',re.compile('Arial'))
    expect(p.locator('#clockPreview .dateCopy')).to_have_css('font-family',re.compile('Consolas'))


def appearance(p):
    p.evaluate("settings('home')")
    theme = p.locator('select[name=windowsSettings]')
    expect(theme).to_have_value('0')
    theme.select_option(label='WinUI')
    expect(p.locator('#studio.winSettings')).to_be_visible()
    p.click('#studioClose')
    p.reload()
    p.wait_for_function('ready')
    p.evaluate("settings('home')")
    expect(theme).to_have_value('1')
    p.click('#studioClose')
    p.evaluate("()=>{Core.setEnabled(state,'tiles',true);draw()}")
    for windows in [True,False]:
        for desktop in ['tiles','tablet','directory','minimal']:
            p.evaluate("m=>view(m!=='minimal',m)",desktop)
            p.evaluate("settings('home')")
            expect(theme).to_have_value('1' if windows else '0')
            assert p.evaluate("studio.classList.contains('winSettings')") == windows
            if desktop=='tiles':
                for width in [1440,870,740,390,320]:
                    p.set_viewport_size(dict(width=width,height=850))
                    for page in ['clock','full','tiles','directory','wallengine','home']:
                        p.evaluate('s=>settings(s)',page)
                        if page=='full':
                            # Free placement omits the grid inspector. Exercise
                            # both layouts through the user-facing control.
                            layout=p.locator('select[name=snapGrid]')
                            layout.select_option('0')
                            expect(p.locator('#gridControls')).to_have_count(0)
                            assert p.evaluate('content.scrollWidth<=content.clientWidth+1'),(windows,width,'free')
                            layout.select_option('1')
                            p.evaluate("$('#gridControls').open=true")
                        if page=='home' and width==1440:
                            mode = p.locator('#tileStartOptions [name=tileStartMode]')
                            previous = mode.input_value()
                            mode.select_option('hide')
                            expect(p.locator('#tileStartHint')).to_be_visible()
                            assert mode.evaluate("""e=>{
                                const b=e.getBoundingClientRect()
                                const hint=document.querySelector('#tileStartHint').getBoundingClientRect()
                                return Math.abs(e.closest('.prefRow').getBoundingClientRect().right-b.right)<2 &&
                                    hint.top>=b.bottom-1
                            }"""), (windows,'start hint alignment')
                            mode.select_option(previous)
                        if page=='clock':
                            for sel in ['#timeFont','#dateFont']:
                                assert p.locator(sel).evaluate("""n=>{
                                    const box=n.getBoundingClientRect()
                                    const row=n.closest('.prefRow').getBoundingClientRect()
                                    return box.width>=95 && Math.abs(row.right-box.right)<2 &&
                                        box.height>=32 && n.selectedOptions[0].text.trim()
                                }"""),(windows,width,sel)
                        assert p.evaluate("content.scrollWidth<=content.clientWidth+1"), (windows,width,page)
                    assert p.evaluate("""()=>{
                        const icons=[...document.querySelectorAll('#studioNav button svg')]
                        const phone=document.querySelector('#studioNav [data-section=full] path')
                        const lookup=document.querySelector('#studioNav [data-section=search] path')
                        return icons.length>=6 && icons.every(el=>{
                            const b=el.getBoundingClientRect()
                            const shape=el.querySelector('path')
                            return Math.abs(b.width-20)<.1 && Math.abs(b.height-20)<.1 &&
                                shape && shape.getTotalLength()>0 && shape.getScreenCTM().a>=.99
                        }) && phone.getAttribute('d')!==lookup.getAttribute('d')
                    }"""), (windows,width,'icon grid')
                p.set_viewport_size(dict(width=1440,height=900))
            p.click('#studioClose')
        if windows:
            p.evaluate("settings('home')")
            theme.select_option(label='Tablay')
            p.click('#studioClose')


def undo_status(p):
    p.evaluate("""async()=>{
        await view(true,'tablet')
        const sites=Array.from({length:12},(_,i)=>site('链接'+i,'https://example.test/'+i))
        Core.setTileHidden(sites[2],'tablet',true)
        const group={uid:Core.uid(),name:'资料',items:slots(sites)}
        state.page=0
        state.horizontal=true
        state.snapGrid=true
        state.motion=false
        state.placements=[]
        state.showLabels=true
        state.pages=[{uid:Core.uid(),items:slots([group,site('收藏','https://other.test'),
            site('相册','https://album.test')])}]
        delete state.otherDesktop
        draw()
    }""")
    folder = p.locator('#pages .app').filter(has=p.locator('.launch[aria-label=资料]')).first
    big = p.locator('#pages .largeFolder')
    folder.locator('.launch').click()
    p.click('#folderSize')
    expect(big).to_have_count(1)
    note=p.locator('#msg')
    expect(note).to_contain_text('已放大文件夹')
    expect(note.locator('button')).to_have_text('撤销')
    assert note.bounding_box()['height']<=36
    assert 'gradient' in note.evaluate('el=>getComputedStyle(el).backgroundImage')
    note.locator('button').click()
    expect(big).to_have_count(0)


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','extension','firefox']:
            with isolated(pw,target,ROOT/'dist') as (ctx,url):
                p=ctx.new_page()
                errors=[]
                p.on('pageerror',lambda e:errors.append(str(e)))
                p.set_default_timeout(4000)
                p.goto(url)
                p.wait_for_function('ready')
                studio(p)
                switches(p)
                appearance(p)
                undo_status(p)
                assert not errors,errors
            print(target,'settings and compact undo OK',flush=True)
