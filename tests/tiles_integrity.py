"""Regression coverage for tile workshop edits in disposable, offline browser profiles."""
import sys

from tile_workshop import ROOT, art, editor, expect, isolated, open_page, sync_playwright, website_layout
from integration import tile_tool
from tile_drag_workflow import center, clean, pin, rename, seed as seed_groups, start


def seed(p):
    p.evaluate("""async()=>{
        state.motion=false
        Core.setEnabled(state,'tiles',true)
        state.tileDesktopPinned=true
        await view(true,'tablet')
        const leaf=(name,url)=>({uid:Core.uid(),name,url})
        const folder=(name,...items)=>({uid:Core.uid(),name,items})
        state.pages=[folder('Study',leaf('Root','https://github.com/top'),
            folder('Reading',leaf('Leaf','https://www.github.com/a'),
                folder('Inside',leaf('Depth','https://github.com/b'),leaf('Other','https://gist.github.com'))),
            leaf('Different','https://www.example.org'))]
        state.page=0
        delete state.desktopData?.tiles
        await view(true,'tiles')
    }""")
    expect(p.locator('.t-board')).to_be_visible()
    return p.evaluate('state.pages')


def edit(p, el):
    el.click(button='right')
    p.locator('.t-menu [aria-label="磁贴工坊"]').click()
    w = editor(p)
    expect(w.locator('#apply')).to_be_visible()
    return w


def apply(w, color):
    w.locator('#hex').fill(color)
    w.locator('#hex').press('Enter')
    w.locator('#apply').click()
    expect(w).to_have_count(0)


def inactive(p):
    # Changing tile artwork in Settings must not give another desktop an
    # undo entry for a change that would be invisible on that desktop.
    p.evaluate("""async()=>{
        state.motion=false
        Core.setEnabled(state,'tiles',true)
        await view(true,'tablet')
        settings('tiles')
    }""")
    p.locator('#studioContent [aria-label="磁贴工坊"]').click()
    w = editor(p)
    w.locator('[aria-label="选择 github.com"]').check()
    w.locator('#apply').click()
    p.locator('#studioClose').click()
    assert p.evaluate('currentStyleId()') == 'tablet'
    original = art(p)
    assert original['items']['github.com']['brand'] == 'github'
    p.keyboard.press('Control+z')
    assert art(p) == original, 'A different desktop undid an invisible workshop edit'


def nested(p):
    before = seed(p)
    # Verify full-tile paint and foreground contrast on square icons.
    website_layout(p, 'm')
    pin(p, 'Reading').click()
    pin(p, 'Inside').click()
    target = pin(p, 'Depth')
    rename(p, target, 'Renamed')
    target = pin(p, 'Renamed')
    w = edit(p, target)
    # Multiple bookmarks can share a normalized domain. Start on the
    # particular pin that opened the editor, including its local caption.
    expect(w.locator('#name')).to_have_text('Renamed')
    expect(w.locator('#domain')).to_contain_text('github.com')
    expect(w.locator('.picked')).to_have_count(1)
    apply(w, '#FFFFFF')
    branded = p.locator('.t-pin.t-branded')
    expect(branded).to_have_count(2)
    expect(target).to_be_focused()
    for name in ['Root', 'Renamed']:
        el = pin(p, name)
        expect(el).to_have_css('background-color', 'rgb(255, 255, 255)')
        expect(el.locator('.t-label')).not_to_have_css('color', 'rgb(255, 255, 255)')
    expect(pin(p, 'Reading').locator('.t-mark .t-art')).to_have_count(1)
    expect(pin(p, 'Other').locator('.t-art')).to_have_count(0)
    p.keyboard.press('Control+z')
    expect(branded).to_have_count(0)
    expect(target).to_be_focused()
    p.keyboard.press('Control+y')
    expect(branded).to_have_count(2)
    expect(target).to_be_focused()
    p.reload()
    p.wait_for_function('ready')
    pin(p, 'Reading').click()
    pin(p, 'Inside').click()
    expect(branded).to_have_count(2)
    expect(target).to_be_visible()
    apply(edit(p, target), '#122030')
    expect(target.locator('.t-label')).to_have_css('color', 'rgb(255, 255, 255)')
    edit(p, target).locator('#restore').click()
    expect(branded).to_have_count(0)
    expect(pin(p, 'Reading').locator('.t-mark .t-art')).to_have_count(0)
    assert p.evaluate('state.pages') == before


def catalog(p):
    p.evaluate("""async()=>{
        state.motion=false
        Core.setEnabled(state,'tiles',true)
        await view(true,'tablet')
        const items=Array.from({length:120},(_,i)=>({name:'Result '+i,uid:Core.uid(),
            url:'https://github.com/result/'+i}))
        state.pages=[{name:'Search',uid:Core.uid(),items}]
        state.page=0
        delete state.desktopData?.tiles
        await view(true,'tiles')
    }""")
    p.set_viewport_size(dict(width=900, height=640))
    p.locator('.t-rail [aria-label="全部网站"]').click()
    query = p.locator('.t-catalog input')
    query.fill('Result')
    last = p.locator('.t-row').last
    apply(edit(p, last), '#1D3744')
    scroll = p.locator('.t-scroll')
    top = scroll.evaluate('el=>el.scrollTop')
    assert top > 0
    for key, count in [('z', 0), ('y', 120)]:
        p.keyboard.press('Control+' + key)
        expect(p.locator('.t-catalog')).to_be_visible()
        expect(query).to_have_value('Result')
        expect(p.locator('.t-row .t-art')).to_have_count(count)
        expect(last).to_be_focused()
        assert abs(scroll.evaluate('el=>el.scrollTop') - top) <= 1


def mixed_sizes(p):
    p.set_viewport_size(dict(width=1380, height=820))
    original = seed_groups(p)
    p.evaluate("""()=>{
        const data=JSON.parse(state.desktopData.tiles)
        data.groups[1].pins[0].size='s'
        data.groups[2].pins[0].size='w'
        data.groups[3].pins[0].size='l'
        state.desktopData.tiles=JSON.stringify(data)
        renderDesk()
    }""")

    def sizes():
        return [pin(p, name).get_attribute('data-size') for name in ('J', 'N', 'R')]

    def snapshot():
        clean(p)
        return p.evaluate('JSON.parse(state.desktopData.tiles)')

    states = [snapshot()]
    for source, target in [('J', 'N'), ('R', '文件夹')]:
        start(p, source, center(pin(p, target)))
        expect(p.locator('.t-join')).to_have_count(1)
        p.mouse.up()
        expect(pin(p, '文件夹')).to_have_attribute('aria-expanded', 'true')
        assert sizes() == ['s', 'w', 'l']
        states.append(snapshot())
    for action, expected in [('z', states[-2::-1]), ('y', states[1:])]:
        for state in expected:
            p.keyboard.press('Control+' + action)
            assert snapshot() == state
    p.reload()
    p.wait_for_function('ready')
    folder = pin(p, '文件夹')
    folder.click()
    assert sizes() == ['s', 'w', 'l']
    folder.click(button='right')
    p.locator('.t-menu [aria-label="解散文件夹"]').click()
    assert sizes() == ['s', 'w', 'l']
    assert p.evaluate('state.pages') == original


def short_scroll(p):
    # The target is at the bottom of a second full column. While dragging,
    # the auto-scroll must not carry the last row off the top of the screen.
    p.set_viewport_size(dict(width=1100, height=270))
    encoded = p.evaluate("""async()=>{
        state.motion=false
        Core.setEnabled(state,'tiles',true)
        state.tileDesktopPinned=true
        await view(true,'tablet')
        const items=Array.from({length:48},(_,i)=>({uid:Core.uid(),name:'Site '+i,url:'https://github.com/'+i}))
        const groups=Array.from({length:12},(_,i)=>({name:'Group '+i,lane:i%2,
            pins:items.slice(i*4,i*4+4).map(({uid})=>({uid,size:'m'}))}))
        state.pages=[{name:'Page',uid:Core.uid(),items}]
        state.page=0
        const art={auto:false,items:{'github.com':{bg:'#101820',size:50,box:560,
            layers:[['#ffffff','M0 0L1 1Z'+'M40 40L41 41Z'.repeat(500)]]}}}
        state.desktopData={tiles:JSON.stringify({auto:false,columns:4,size:100,
            timeCard:'off',searchCard:'off',lanes:2,groups,art})}
        // A large custom logo shared by many pages should only be encoded
        // once per display size, even when every tile has a distinct URL.
        const encode=window.encodeURIComponent
        let calls=0
        window.encodeURIComponent=s=>{
            if(typeof s==='string'&&s.includes('M40 40L41 41Z'))calls++
            return encode(s)
        }
        try{await view(true,'tiles')}finally{window.encodeURIComponent=encode}
        return calls
    }""")
    expect(p.locator('.t-board .t-branded')).to_have_count(48)
    assert encoded <= 1, encoded
    before = p.evaluate('state.desktopData.tiles')
    dest = pin(p, 'Site 45')
    start(p, 'Site 1', (center(dest)[0], 268))
    p.wait_for_function("""()=>{
        const el=document.querySelector('.t-scroll')
        if(el.scrollTop<600||el.scrollTop!==el.lastTop){
            el.lastTop=el.scrollTop
            el.stable=0
            return false
        }
        return ++el.stable>5
    }""", timeout=5000)
    x, y = center(dest)
    assert 52 < y < 270 - 52, y
    p.mouse.move(x, y)
    expect(p.locator('.t-join')).to_have_attribute('aria-label', 'Site 45')
    p.mouse.up()
    clean(p)
    expect(p.locator('.t-content .t-pin')).to_have_text(['Site 45', 'Site 1'])
    after = p.evaluate('state.desktopData.tiles')
    for key, expected in [('z', before), ('y', after)] * 2:
        p.keyboard.press('Control+' + key)
        assert p.evaluate('state.desktopData.tiles') == expected


def theme(p):
    p.evaluate("settings('home')")
    p.select_option('#accentMode', 'custom')
    p.click('[data-swatch="#7653b7"]')
    p.click('#studioClose')
    seed(p)
    original_size = pin(p, 'Root').get_attribute('data-size')
    assert original_size
    accent = 'rgb(118, 83, 183)'
    expect(p.locator('#startNE stop:last-child')).to_have_css('stop-color', accent)
    pin(p, 'Reading').click()
    expect(pin(p, 'Reading').locator('.t-fold')).to_have_css('color', accent)
    p.locator('.t-timecard').click()
    p.keyboard.press('Tab')
    current = p.locator('.t-sample button[aria-pressed=true]')
    expect(current).to_be_focused()
    expect(current).to_have_css('outline-color', accent)
    expect(current.locator('svg')).to_have_css('color', accent)
    p.keyboard.press('Escape')
    tile_tool(p, '小组件市场').click()
    expect(p.locator('.t-offer .t-add').first).to_have_css('background-color', accent)
    p.keyboard.press('Escape')
    pin(p, 'Root').focus()
    p.keyboard.press('Shift+F10')
    p.keyboard.press('ArrowDown')
    p.keyboard.press('ArrowRight')
    current = p.locator('.t-sizes [aria-checked="true"]')
    expect(current).to_have_css('color', accent)
    p.keyboard.press('Escape')
    p.keyboard.press('Escape')

    # When the submenu must cover its parent, hovering must not replace
    # the command under the cursor. Leave no exposed, clickable parent row.
    p.set_viewport_size(dict(width=400, height=250))
    expect(p.locator('.t-column')).to_have_count(1)
    pin(p, 'Root').click(button='right')
    branch = p.locator('.t-branch[aria-label="调整大小"]')
    branch.hover()
    p.wait_for_timeout(220)
    expect(p.locator('.t-sizes')).to_have_count(0)
    branch.click()
    expect(p.locator('.t-menu:not(.t-flyout)')).to_be_hidden()
    p.locator('.t-sizes [aria-label="返回"]').click()
    expect(branch).to_be_focused()
    expect(pin(p, 'Root')).to_have_attribute('data-size', original_size)


def check(pw, target):
    for test in [inactive, nested, catalog, mixed_sizes, short_scroll, theme]:
        with isolated(pw, target, ROOT / 'dist') as (ctx, url):
            p, errors = open_page(ctx, url)
            test(p)
            assert not errors, errors
            print(target, test.__name__, 'OK', flush=True)


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'extension', 'via']:
            check(pw, target)
