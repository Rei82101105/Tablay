"""Check Win10 tile group naming on desktop, with touch, and at 125% display scaling."""
import sys
from playwright.sync_api import expect, sync_playwright
from integration import ROOT, arrange_tiles, isolated
from directory import open_page


def geometry(head, narrow=False):
    # The native 515 x 55 px selection strip at 125% is 412 x 44 CSS px.
    sizes = head.evaluate("""h=>{
        const input=h.querySelector('input'),grip=h.querySelector('.t-grip')
        const bar=h.getBoundingClientRect(),box=input.getBoundingClientRect(),handle=grip.getBoundingClientRect()
        const line=getComputedStyle(grip,'::before')
        const grid=h.parentElement.querySelector('.t-grid').getBoundingClientRect()
        return {
            width:bar.width,height:bar.height,gap:grid.top-bar.bottom,
            start:box.left-bar.left,end:bar.right-box.right,top:box.top-bar.top,field:box.height,
            grip:handle.width,right:bar.right-handle.right,space:handle.left-box.right,
            strokes:[line.borderTopStyle,line.borderBottomStyle],line:parseFloat(line.width),
            overflow:h.closest('.t-scroll').scrollWidth-h.closest('.t-scroll').clientWidth
        }
    }""")
    expected = dict(height=44, gap=4, start=9, end=49, top=9, field=28, grip=48, right=0, line=16)
    if narrow:
        assert 130 < sizes['width'] < 412, sizes
    else:
        expected['width'] = 412
    for key, value in expected.items():
        assert abs(sizes[key] - value) <= 1, (key, sizes)
    assert sizes['strokes'] == ['solid', 'solid'], sizes
    assert sizes['space'] >= 0 and sizes['overflow'] <= 1, sizes
    expect(head.locator('input')).to_have_css('background-color', 'rgb(255, 255, 255)')
    expect(head.locator('.t-grip')).to_have_css('opacity', '1')
    expect(head.locator('.t-grip')).to_have_css('color', 'rgb(255, 255, 255)')


def check(ctx, url, touch):
    p, errors = open_page(ctx, url)
    p.evaluate("""async()=>{
        state.motion=false
        await view(true,'tablet')
        Core.setEnabled(state,'tiles',true)
        state.tileDesktopPinned=true
        const items=Array.from({length:7},(_,i)=>({uid:Core.uid(),name:'站点'+i,url:'https://test.example/'+i}))
        state.pages=[{uid:Core.uid(),items}]
        state.page=0
        state.placements=[]
        delete state.otherDesktop
        delete state.home
        const pins=items.map(x=>({uid:x.uid,size:'m'}))
        state.desktopData={...state.desktopData,tiles:JSON.stringify({
            auto:false,size:100,columns:4,timeCard:'off',searchCard:'off',
            groups:[{name:'',pins:pins.slice(0,5)},{name:'工具',pins:pins.slice(5)}]
        })}
        await view(true,'tiles')
    }""")
    heads = p.locator('.t-section > .t-head')
    first, second = heads.first, heads.nth(1)
    def color(token):
        return first.evaluate("""(el,token)=>{
        const span=document.createElement('span')
        span.style.color='var('+token+')'
        el.append(span)
        const color=getComputedStyle(span).color
        span.remove()
        return color
    }""",token)
    title = first.locator('.t-header')
    field = first.get_by_role('textbox', name='分组名称')
    def choose(el):
        el.tap() if touch else el.click()

    pins = p.locator('.t-board .t-grid > .t-pin')
    expect(pins).to_have_count(7)
    before = pins.first.bounding_box()
    original = p.evaluate('state.pages')
    choose(first.locator('.t-grip'))
    expect(field).to_have_count(0)
    assert p.evaluate('state.pages') == original
    if touch:
        choose(title)
    else:
        first.locator('.t-grip').press('Enter')
        expect(p.locator('.t-menu [aria-label=重命名]')).to_be_visible()
        p.keyboard.press('Escape')
        expect(field).to_have_count(0)
        title.hover()
        expect(title).to_have_accessible_name('命名组')
        assert title.locator('span').evaluate("el=>getComputedStyle(el,'::before').content.includes('未命名分组')")
        p.mouse.down()
        expect(title).to_have_css('color', color('--active-ink'))
        p.mouse.up()
    expect(field).to_be_focused()
    expect(field).to_have_value('')
    assert not field.get_attribute('placeholder')
    expect(first).to_have_css('background-color', color('--tile-title-fill'))
    geometry(first, touch)
    assert pins.first.bounding_box() == before

    # Choosing a Chinese IME candidate must not submit or discard the draft.
    field.fill('  学习资料  ')
    for key in ['Enter', 'Escape']:
        field.dispatch_event('keydown', dict(key=key, isComposing=True, bubbles=True))
        expect(field).to_be_focused()
    field.press('Enter')
    expect(field).to_have_count(0)
    expect(title).to_have_text('学习资料')
    assert pins.first.bounding_box() == before
    p.reload()
    expect(title).to_have_text('学习资料')

    # A single click on the next group commits the current field and opens its own.
    choose(title)
    field.fill('学习与工作')
    choose(second.locator('.t-header'))
    other = second.locator('input')
    expect(other).to_be_focused()
    expect(other).to_have_value('工具')
    expect(title).to_have_text('学习与工作')
    other.fill('取消此更改')
    other.press('Escape')
    expect(second.locator('.t-header')).to_have_text('工具')
    expect(heads.locator('input')).to_have_count(0)

    # Escape while naming must not also leave tile arrangement mode.
    done = arrange_tiles(p, touch)
    choose(title)
    field.fill('尚未提交')
    field.press('Escape')
    expect(done).to_be_visible()
    expect(title).to_have_text('学习与工作')
    choose(done)
    expect(done).to_be_hidden()

    p.set_viewport_size(dict(width=320, height=730))
    expect(p.locator('.t-board > .t-column')).to_have_count(1)
    p.evaluate("()=>{state.uiAccent={mode:'custom',color:'#8037AC'};draw()}")
    choose(title)
    expect(first).to_have_css('background-color', 'rgb(128, 55, 172)')
    field.fill('宽度测试' * 30)
    geometry(first, True)
    field.fill('')
    field.press('Enter')
    p.reload()
    expect(title).to_be_visible()
    assert p.evaluate('JSON.parse(state.desktopData.tiles).groups.map(g=>g.name)') == ['', '工具']
    assert p.evaluate('state.pages') == original
    assert not errors, errors
    p.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'via']:
            touch = target == 'via'
            with isolated(pw, 'edge' if touch else target, ROOT / 'dist') as (context, url):
                if target == 'extension':
                    check(context, url, False)
                else:
                    viewport = dict(width=390, height=844) if touch else dict(width=1440, height=900)
                    ctx = context.browser.new_context(viewport=viewport, has_touch=touch, device_scale_factor=1.25,
                                                      offline=True, reduced_motion='reduce')
                    check(ctx, (ROOT / 'dist/via/Tablay.html').as_uri() if touch else url, touch)
                    ctx.close()
            print(target, 'tile group header OK')
