"""Resize widgets on the live new tab, including a reversed directory layout."""
import sys
from directory import ROOT, isolated, open_page, sync_playwright, expect
from grid import check_obstacles, geometry
from integration import desktop_menu


def start_edit(p):
    expect(p.locator('.sizeEdge:visible,.dirResize:visible,#doneEditing:visible')).to_have_count(0)
    desktop_menu(p)
    expect(p.locator('#editMode')).to_have_text('编辑小组件' if p.locator('body.windowsDesktop').count() else '编辑模式')
    p.click('#editMode')
    expect(p.locator('#doneEditing')).to_be_visible()
    expect(p.locator('form .sizeEdge.w')).to_be_visible()


def point(p, part, edge):
    handle = p.locator(f'{part} > .sizeEdge.{edge}')
    handle.hover()
    rect = handle.bounding_box()
    return rect['x'] + rect['width']/2, rect['y'] + rect['height']/2


def resize(p, part, edge, dx, dy, cancel=False):
    x, y = point(p, part, edge)
    before = p.evaluate("localStorage.getItem(storeKey)")
    p.mouse.down()
    p.mouse.move(x + dx, y + dy, steps=6)
    assert p.evaluate("localStorage.getItem(storeKey)") == before
    assert p.locator(part).evaluate("el=>getComputedStyle(el,'::after').opacity") == '1'
    if cancel:
        p.keyboard.press('Escape')
    p.mouse.up()
    expect(p.locator('.sizing')).to_have_count(0)
    if cancel:
        assert p.evaluate("localStorage.getItem(storeKey)") == before
    return p.locator(part).evaluate("el=>(!Core.lite&&DesktopWidgets.item(el))||(state.full?state.desktopStyle:state.minimal)")


def center(p, selector):
    r = p.locator(selector).first.bounding_box()
    return r['x'] + r['width']/2, r['y'] + r['height']/2


def move(p, part, x, y, cancel=False):
    initial = p.evaluate("saved")
    p.mouse.move(*center(p, part))
    p.mouse.down()
    p.mouse.move(x, y, steps=8)
    assert p.evaluate("saved") == initial
    if cancel:
        p.keyboard.press('Escape')
    p.mouse.up()
    if cancel:
        assert p.evaluate("saved") == initial
        expect(p.locator('#doneEditing')).to_be_visible()
    else:
        a, b = center(p, part)
        assert abs(x-a) <= 8 and abs(y-b) <= 6, (part, x, y, a, b)


def check_move(p):
    start_edit(p)
    # Hit the actual coordinates, even when the controls underneath are inert.
    for selector in ['#clock', '#engine', '#q', '#go']:
        p.mouse.click(*center(p, selector))
    p.keyboard.press('Alt+m')
    p.keyboard.press('/')
    assert p.evaluate("!state.full && document.activeElement!==q && engineRow.hidden && sug.hidden")
    move(p, '#clock', 350, 180)
    move(p, 'form', 985, 410)
    move(p, 'form', 600, 470, cancel=True)
    assert p.evaluate("state.minimal.searchX") == 68
    move(p, 'form', 726, 410)
    assert p.evaluate("state.minimal.searchX") == 50
    minimal = p.evaluate('state.minimal')
    p.click('#doneEditing')
    p.reload()
    p.wait_for_function('ready')
    assert p.evaluate('state.minimal') == minimal
    p.evaluate("async()=>{state.motion=false;state.snapGrid=true;await view(true,'tablet')}")
    start_edit(p)
    desktop = p.evaluate('state.desktopPosition')
    move(p, '#clock', 465, 202)
    move(p, 'form', 800, 380)
    assert p.evaluate('state.minimal') == minimal
    tablet = p.evaluate('state.placements')
    clock,search = [next(row for row in tablet if row['type']==kind) for kind in ('clock','search')]
    scale=p.evaluate('PhoneEdit.scale()')
    assert abs(clock['x']-(50+(465-720)/scale/14.4))<.2
    assert abs(search['y']-(50+(380+14-450)/scale/9))<.2
    assert p.evaluate('state.desktopPosition') == desktop
    expect(p.locator('.app .edit')).to_have_count(0)
    pages = p.evaluate('state.pages')
    p.locator('#pages a.launch').first.click()
    expect(p.locator('dialog[open],#folderLayer:visible')).to_have_count(0)
    p.locator('#pages .app:has(.folderSelect) button.launch').first.click()
    expect(p.locator('#folderLayer')).to_be_visible()
    p.locator('#folderClose').click()
    expect(p.locator('#folderLayer')).to_be_hidden()
    assert p.evaluate('organizing')
    assert p.evaluate('state.pages') == pages
    p.locator('#pages a.launch').first.click(button='right')
    expect(p.locator('#deskMenu button:visible')).to_have_text(['复制','在此布局隐藏','移除','退出编辑模式'])
    p.keyboard.press('Escape')
    p.keyboard.press('Escape')
    expect(p.locator('#doneEditing')).to_be_hidden()
    p.evaluate("()=>view(true,'directory')")
    start_edit(p)
    p.locator('.dirLinks a').first.click()
    expect(p.locator('dialog[open]')).to_have_count(0)
    assert p.evaluate("[state.otherDesktop.desktopPosition,state.otherDesktop.placements]") == [desktop,tablet]
    p.click('#doneEditing')


def check(ctx, url):
    p, errors = open_page(ctx, url)
    p.set_viewport_size(dict(width=1440, height=900))
    p.evaluate("state.motion=false")
    check_move(p)
    p.evaluate("async()=>{state.minimal=Core.minimalDefaults();state.desktopPosition=Core.desktopDefaults();await view(false)}")
    initial = p.evaluate('state.minimal')
    start_edit(p)
    spots = [point(p, part, 'w') for part in ('#clock', 'form')]
    p.keyboard.press('Escape')
    for x, y in spots:
        p.mouse.move(x, y)
        assert p.evaluate("([x,y])=>!document.elementFromPoint(x,y).closest('.sizeEdge')", [x,y])
        p.mouse.down()
        p.mouse.move(x-60, y, steps=5)
        p.mouse.up()
    assert p.evaluate('state.minimal') == initial
    p.fill('#q', 'c语言')
    expect(p.locator('#suggest')).to_be_visible()
    start_edit(p)
    expect(p.locator('#suggest')).to_be_hidden()
    new = resize(p, 'form', 'w', -90, 0)
    assert new['searchWidth'] == 780 and new['searchHeight'] == 46, new
    expect(p.locator('#q')).to_have_value('c语言')
    new = resize(p, 'form', 'se', -40, 11)
    assert new['searchWidth'] == 700 and new['searchHeight'] == 68, new
    assert resize(p, 'form', 'n', 0, -10, True) == new
    assert p.locator('form').bounding_box()['height'] == 68
    new = resize(p, '#clock', 'e', 75, 0)
    assert new['timeSize'] > 110 and new['dateSize'] > 20, new
    assert not p.evaluate('state.full')
    p.reload()
    p.wait_for_function('ready')
    assert p.evaluate('state.minimal') == new
    start_edit(p)
    x, y = point(p, '#clock', 'w')
    p.mouse.down()
    p.mouse.move(x+30, y)
    p.evaluate('organize(false)')
    p.mouse.up()
    assert p.evaluate('state.minimal') == new and not p.evaluate('state.full')
    start_edit(p)
    p.mouse.dblclick(*point(p, '#clock', 's'))
    assert not p.evaluate('state.full')
    p.mouse.dblclick(*point(p, 'form', 'e'))
    assert p.evaluate('state.minimal') == initial
    p.evaluate("""async()=>{
        Object.assign(state.desktopPosition,{clockY:19,searchY:8})
        await view(true,'directory')
    }""")
    expect(p.locator('#directory')).to_be_visible()
    start_edit(p)
    assert resize(p, 'form', 's', 0, 65)['searchHeight'] == 100
    assert resize(p, '#clock', 'w', -300, 0)['timeSize'] == 240
    bar, clock, directory = [p.locator(s).bounding_box() for s in ('form','#clock','#directory')]
    assert bar['y']+bar['height'] <= clock['y']
    assert clock['y']+clock['height'] <= directory['y']
    assert resize(p, '#clock', 'e', -310, 0)['timeSize'] == 32
    assert resize(p, 'form', 'e', -300, 0)['searchWidth'] == 280
    p.set_viewport_size(dict(width=360, height=560))
    resize(p, 'form', 'w', -32, 0)
    bar = p.locator('form').bounding_box()
    assert bar['x'] > 0 and bar['x']+bar['width'] < 360 and bar['width'] == 334, bar
    # Simulate a release outside the window. The next move is already unpressed.
    x, y = point(p, 'form', 'e')
    p.evaluate("window.addEventListener('pointerdown',e=>window.testId=e.pointerId,{once:true,capture:true})")
    p.mouse.down()
    p.mouse.move(x-15, y)
    p.evaluate("""() => {
        const edge=document.querySelector('form .sizeEdge.e')
        edge.dispatchEvent(new PointerEvent('pointermove',{pointerId:window.testId,buttons:0,bubbles:true}))
    }""")
    expect(p.locator('.sizing')).to_have_count(0)
    p.mouse.up()
    assert p.evaluate("state.desktopStyle.searchWidth") == 304
    p.click('#doneEditing')
    p.click('#engine')
    expect(p.locator('#engineRow')).to_be_visible()
    p.keyboard.press('Escape')
    expect(p.locator('.sizeEdge:visible,.dirResize:visible')).to_have_count(0)
    p.click('#clock')
    p.wait_for_function('!state.full')
    p.set_viewport_size(dict(width=1920, height=1080))
    p.evaluate('state.snapGrid=true')
    p.evaluate("()=>view(true,'tablet')")
    expect(p.locator('#pages .plane').first).to_be_visible()
    start_edit(p)
    style = p.evaluate('state.desktopStyle')
    resized = resize(p, 'form', 'e', 530, 0)
    assert resized['searchWidth']>1000
    timer = resize(p, '#clock', 'e', 160, 0)
    assert timer['timeSize']>style['timeSize']
    assert p.evaluate('state.desktopStyle') == style
    check_obstacles(geometry(p))
    assert p.evaluate("layoutKey===gridKey(desktopGrid())")
    p.mouse.click(8, 80, button='right')
    expect(p.locator('#editMode')).to_have_text('退出编辑模式')
    p.click('#editMode')
    expect(p.locator('#doneEditing')).to_be_hidden()
    p.locator('form .sizeEdge.e').dispatch_event('dblclick')
    assert p.evaluate("state.placements.find(p=>p.type==='search')")==resized
    assert p.evaluate('state.minimal') == initial
    # Each command copies exactly one pair of dimensions, never positions or fonts.
    p.evaluate("""()=>{
        Object.assign(state.minimal,{timeSize:80,dateSize:18,searchWidth:724,searchHeight:57,timeFont:'mono'})
        state.placements.find(p=>p.type==='clock').x=29
        state.placements.find(p=>p.type==='search').x=60
        draw()
    }""")
    pos, minimal, style, tablet = p.evaluate('[state.desktopPosition,state.minimal,state.desktopStyle,state.placements]')
    start_edit(p)
    def sync(part):
        p.mouse.click(*center(p,part),button='right')
        expect(p.locator('#syncSize')).to_be_visible()
        p.click('#syncSize')
        assert p.evaluate('[state.desktopPosition,state.minimal]') == [pos,minimal]
    sync('#clock')
    next(row for row in tablet if row['type']=='clock').update(timeSize=80,dateSize=18)
    assert p.evaluate('state.placements') == tablet
    assert p.evaluate('state.desktopStyle') == style
    p.click('#doneEditing')
    p.keyboard.press('Alt+m')
    p.wait_for_function('!state.full')
    start_edit(p)
    sync('form')
    style.update(searchWidth=724,searchHeight=57)
    assert p.evaluate('state.desktopStyle') == style
    resize(p, 'form', 'e', 31, 0)
    p.reload()
    p.wait_for_function('ready')
    assert p.evaluate('[state.desktopPosition,state.desktopStyle,state.placements]') == [pos,style,tablet]
    assert p.evaluate('state.minimal.searchWidth') != style['searchWidth']
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome','firefox','extension']:
            with isolated(pw, target, ROOT/'dist') as (ctx, url):
                check(ctx, url)
                print(target, 'widget resizing OK')
