"""Windows desktop drag intent, preview parity and legacy coordinates."""
import sys
from desktop_centering import resize as resize_desktop
from directory import ROOT, expect, isolated, open_page, sync_playwright


def seed(p):
    p.set_viewport_size(dict(width=1440,height=900))
    p.evaluate("""async()=>{
        await view(true,'tablet')
        delete state.home
        const link=i=>({uid:'s'+i,name:'S'+i,url:'https://example.test/'+i,slot:i})
        const items=Array.from({length:8},(_,i)=>link(i))
        items.push({uid:'f',name:'Folder',slot:8,items:[link(10)]})
        Object.assign(state,{page:0,snapGrid:false,motion:true,horizontal:true,onlineIcons:false,
          large:false,iconStyle:'soft',iconSpacing:'balanced',showLabels:true,
          pages:[{uid:'desktop',items},{uid:'other',items:[link(20)]}],placements:[]})
        draw()
    }""")
    p.mouse.move(1080,770)


def check(ctx,url):
    p,errors=open_page(ctx,url)
    p.set_default_timeout(4300)
    p.emulate_media(reduced_motion='no-preference')
    seed(p)
    def tile(name):
        return p.locator('#pages .sheet:first-child .app').filter(has=p.locator(f'.launch[aria-label="{name}"]'))
    def center(name):
        box=tile(name).bounding_box()
        return [box['x']+box['width']/2,box['y']+box['height']/2]
    def assert_glyph_at(name,origin):
        box=tile(name).locator('.glyph').bounding_box()
        assert all(abs(box[k]-v)<.5 for k,v in origin.items()),(name,box,origin)
    def grab(name,x,y):
        p.mouse.move(*center(name))
        p.mouse.down()
        p.mouse.move(x,y,steps=7)
    def points():
        return p.evaluate("""()=>Object.fromEntries([...pages.firstChild.querySelectorAll('.app')].map(t=>{
            const r=t.getBoundingClientRect()
            return [t.item.name,[r.left+r.width/2,r.top+r.height/2]]
        }))""")
    def wait_reload():
        p.reload()
        p.wait_for_function('ready')
        expect(tile('S0')).to_be_visible()
    initial=points()
    assert initial['S0'][0]==initial['S1'][0] and initial['S1'][1]>initial['S0'][1],initial
    assert tile('S0').evaluate("""el=>el.querySelector('.glyph').getBoundingClientRect().top-
        el.getBoundingClientRect().top===4""")
    expect(tile('Folder').locator('.stack i')).to_have_count(1)
    # The target appears immediately and stays the same on a long hold.
    for wait in [0,650]:
        origin=tile('S0').locator('.glyph').bounding_box()
        saved_before=p.evaluate('saved')
        grab('S0',*initial['S3'])
        expect(p.locator('#pages .gridPreview.swapTarget')).to_be_visible()
        assert p.locator('.swapTarget').evaluate("el=>getComputedStyle(el,'::after').content")== 'none'
        # The displaced shortcut shows its destination while both grid
        # cells stay fixed. No double image or wrong label under the pointer.
        assert_glyph_at('S3',origin)
        expect(p.locator('#dragItem .caption')).to_be_visible()
        expect(p.locator('#dragItem .caption')).to_have_text('S0')
        expect(p.locator('#pages .merge')).to_have_count(0)
        if wait:p.wait_for_timeout(wait)
        assert points()=={**initial,'S3':initial['S0']}
        assert p.evaluate('saved')==saved_before
        p.mouse.up()
        swapped={**initial,'S3':initial['S0'],'S0':initial['S3']}
        assert points()==swapped,points()
        expect(p.locator('.gridPreview,#dragItem,.app.merge,.app.exchanging')).to_have_count(0)
        p.keyboard.press('Control+z')
        assert points()==initial
    grab('S0',*initial['S3'])
    p.mouse.move(*initial['S2'])
    assert_glyph_at('S2',origin)
    assert tile('S3').locator('.glyph').bounding_box()['y']>origin['y']
    p.mouse.move(*initial['S0'])
    expect(p.locator('.app.exchanging')).to_have_count(0)
    expect(p.locator('#dragItem .caption')).to_be_visible()
    expect(p.locator('#dragItem .caption')).to_have_text('S0')
    assert points()==initial
    p.mouse.move(*initial['S3'])
    p.keyboard.press('Escape')
    p.mouse.up()
    expect(p.locator('.app.exchanging,.app.swapping,.app[style*="--swap-return"]')).to_have_count(0)
    assert points()==initial
    # The pointer is between columns, the preview shows exactly where it lands.
    grab('S0',695,505)
    preview=p.locator('#pages .gridPreview')
    rect=preview.bounding_box()
    dest=[rect['x']+rect['width']/2,rect['y']+rect['height']/2]
    assert dest!=[695,505] and abs(dest[0]-695)<56 and abs(dest[1]-505)<62,dest
    p.mouse.up()
    assert points()=={**initial,'S0':dest},(points(),initial,dest)
    original=points()
    wait_reload()
    assert points()==original
    grab('S3',*dest)
    p.mouse.up()
    wait_reload()
    assert points()=={**initial,'S0':initial['S3'],'S3':dest}
    # The centre cell follows the window centre. A smaller window may
    # temporarily wrap icons but must never edit the backup.
    assert abs(dest[0]-720)<=1,dest
    saved=p.evaluate('saved')
    for width,height in [(1140,765),(1750,1060),(390,640),(1440,900)]:
        resize_desktop(p,width,height)
        x,y=points()['S3']
        assert 0<x<width and p.evaluate('saved')==saved
        assert abs(x-width/2)<=1,(width,height,[x,y],dest)
        if width>=1000:
            assert y==dest[1],(width,height,[x,y],dest)
        else:
            assert p.evaluate("""()=>{const m=pages.firstChild.firstChild.metrics
                const item=current().items.find(t=>t.name==='S3')
                return m.placed.get(item).y===m.top+item.desktopCell[1]*m.pitch}""")
        if width==1440:
            assert [x,y]==dest,(width,height,[x,y],dest)
    assert p.evaluate("""()=>{
        const copy=Core.validate(JSON.parse(saved),TARGET_INDEX)
        Core.switchLayout(copy,'directory')
        Core.switchLayout(copy,'tablet')
        return copy.pages[0].items.find(t=>t.name==='S3').desktopCell?.join()===
            current().items.find(t=>t.name==='S3').desktopCell.join()
    }""")
    grab('S0',*center('Folder'))
    expect(tile('Folder').locator('.stack')).to_be_visible()
    expect(p.locator('#pages .app.merge')).to_have_count(1)
    p.wait_for_timeout(600)
    p.mouse.up()
    expect(tile('Folder').locator('.stack i')).to_have_count(2)
    assert tile('Folder').locator('.stack i').evaluate_all("els=>els.map(el=>el.previewItem.name)")==['S0','S10']
    assert tile('Folder').evaluate("el=>el.item.items.map(x=>x.name)") == ['S10','S0']
    tile('Folder').locator('.launch').click()
    expect(p.locator('#inside .launch')).to_have_count(2)
    expect(p.locator('#tray')).to_have_css('border-radius','25px')
    # The new icon occupies the first empty slot. Keep the hand-placed
    # original on row three and reflect both positions on the cover.
    assert p.locator('#inside').evaluate("""el=>[el.metrics.cols,el.metrics.rows,
        ...opened.items.map(x=>el.metrics.cells.get(x))]""")==[5,3,10,0]
    expect(p.locator('#folderSize')).to_be_hidden()
    p.keyboard.press('Escape')
    p.keyboard.press('Control+z')
    expect(tile('S0')).to_be_visible()
    # The old names should not be user-facing. Both modes use the same data.
    p.evaluate("settings('full')")
    expect(p.locator('#moduleBody [name=horizontal],#moduleBody [name=iconStyle],#gridControls')).to_have_count(0)
    mode=p.get_by_role('combobox',name='桌面风格',exact=True)
    expect(mode.locator('option:checked')).to_have_text('Windows 桌面')
    mode.select_option(label='手机桌面')
    assert p.evaluate('state.snapGrid')
    expect(p.locator('#moduleBody [name=horizontal]')).to_be_visible()
    expect(p.locator('#moduleBody [name=iconStyle]')).to_be_visible()
    mode.select_option(label='Windows 桌面')
    assert not p.evaluate('state.snapGrid')
    p.keyboard.press('Escape')
    commands(p)
    workspaces(p)
    drag_contrast(p)
    assert not errors,errors


def drag_contrast(p):
    seed(p)
    p.evaluate("""()=>{
        state.motion=false
        state.mode='black'
        const sites=()=>slots([site('GitHub','github.com'),site('视频','youtube.com')])
        const hidden={...site('隐藏','example.test'),slot:7,hidden:'tablet'}
        current().items=slots([...sites(),{uid:Core.uid(),name:'收藏',items:[...sites(),hidden]}])
        draw()
        applyWallpaperTone()
        landscape('black')
    }""")
    def center(el):
        r=el.bounding_box()
        return [r['x']+r['width']/2,r['y']+r['height']/2]
    def traits(el):
        return el.evaluate("""tile=>{
            const icon=tile.querySelector('img.darkMark'),cap=tile.querySelector('.caption')
            return [getComputedStyle(icon).filter,getComputedStyle(cap).color,
              Math.round(icon.getBoundingClientRect().y-tile.getBoundingClientRect().y)]
        }""")
    ghost=p.locator('#dragItem')
    def drag_sibling(root):
        pair=p.locator(root+' .app')
        original=traits(pair.first)
        p.mouse.move(*center(pair.first))
        p.mouse.down()
        p.mouse.move(*center(pair.nth(1)),steps=5)
        assert traits(ghost)==original,(root,original,traits(ghost))
        return original
    desktop=drag_sibling('#pages .sheet:first-child')
    folder=p.locator('#pages .sheet:first-child .app').nth(2)
    p.mouse.move(*center(folder))
    expect(ghost.locator('.caption')).to_be_hidden()
    expect(folder.locator('.caption')).to_be_visible()
    p.keyboard.press('Escape')
    p.mouse.up()
    p.evaluate("()=>openFolder(current().items[2])")
    assert p.evaluate('inside.metrics.cols===3 && inside.metrics.rows===1')
    expect(folder.locator('.stack i')).to_have_count(2)
    inside=drag_sibling('#inside')
    assert inside[0]==desktop[0]=='none' and inside[1]!=desktop[1]
    p.mouse.move(860,740,steps=6)
    expect(p.locator('#folderLayer')).to_be_hidden()
    expect(ghost.locator('.caption')).to_be_visible()
    assert traits(ghost)==desktop
    p.keyboard.press('Escape')
    p.mouse.up()
    p.evaluate("()=>{closeFolder();state.showLabels=false;draw()}")
    drag_sibling('#pages .sheet:first-child')
    expect(ghost.locator('.caption')).to_be_hidden()
    p.keyboard.press('Escape')
    p.mouse.up()


def commands(p):
    seed(p)
    p.evaluate('state.motion=false;state.horizontal=false;draw()')
    current=p.locator('#pages .sheet:first-child')
    def tile(name):
        return current.locator(f'.launch[aria-label="{name}"]')
    def select(name):
        tile(name).click(modifiers=['Control'])
    def menu(label):
        p.mouse.click(515,350,button='right')
        p.locator('#layoutActions').get_by_role('button',name=label,exact=True).click()
    def check_size(size,pixels):
        menu('查看')
        p.locator('#layoutActions').get_by_role('button',name=size,exact=True).click()
        assert tile('S0').locator('.glyph').bounding_box()['width']==pixels
    # Phone options, wheel gestures and edge hover must not change desktops.
    assert p.evaluate('pages.classList.contains("horizontal")')
    p.mouse.move(670,330)
    p.mouse.wheel(0,840)
    p.wait_for_timeout(160)
    assert p.evaluate('state.page===0 && pages.scrollTop===0')
    b=tile('S1').bounding_box()
    p.mouse.move(b['x']+20,b['y']+17)
    p.mouse.down()
    p.mouse.move(1437,441,steps=6)
    p.wait_for_timeout(530)
    assert p.evaluate('state.page===0 && !drag.turn && !drag.draft')
    p.keyboard.press('Escape')
    p.mouse.up()
    for label,pixels in [('小图标',32),('大图标',64),('中等图标',48)]:check_size(label,pixels)
    menu('查看')
    p.locator('#layoutActions').get_by_role('button',name='显示桌面图标',exact=True).click()
    expect(tile('S0')).to_be_hidden()
    p.keyboard.press('Control+a')
    expect(p.locator('#pages .batchSelected')).to_have_count(0)
    menu('查看')
    p.locator('#layoutActions').get_by_role('button',name='显示桌面图标',exact=True).click()
    expect(tile('S0')).to_be_visible()
    select('S1')
    p.keyboard.press('F2')
    field=p.locator('input.desktopRename')
    expect(field).to_be_focused()
    field.fill('临时改名')
    field.press('Escape')
    expect(tile('S1')).to_be_visible()
    tile('S1').click(button='right')
    p.locator('#dirMenu').get_by_role('menuitem',name='重命名',exact=True).click()
    field.fill('工作')
    field.press('Enter')
    expect(tile('工作')).to_be_visible()
    p.keyboard.press('Control+z')
    expect(tile('S1')).to_be_visible()
    menu('排序方式')
    p.locator('#layoutActions').get_by_role('button',name='类型',exact=True).click()
    assert tile('Folder').bounding_box()['y']<tile('S0').bounding_box()['y']
    p.keyboard.press('Control+z')
    select('S1')
    p.keyboard.press('Control+c')
    p.keyboard.press('Control+v')
    expect(tile('S1')).to_have_count(2)
    assert p.evaluate('new Set(current().items.map(x=>x.uid)).size===10')
    p.keyboard.press('Control+z')
    expect(tile('S1')).to_have_count(1)
    # Paste follows the open folder, without adding a copy behind the window.
    tile('Folder').click()
    p.keyboard.press('Control+v')
    expect(p.locator('#inside .launch[aria-label="S1"]')).to_have_count(1)
    expect(tile('S1')).to_have_count(1)
    p.keyboard.press('Escape')
    p.keyboard.press('Control+z')
    if p.evaluate('!!opened'):p.keyboard.press('Escape')
    assert tile('Folder').evaluate('el=>el.closest(".app").item.items.length')==1
    select('S2')
    p.keyboard.press('Delete')
    expect(tile('S2')).to_have_count(0)
    assert p.evaluate("!current().items.some(x=>x.uid==='s2')")
    p.keyboard.press('Control+z')
    select('S0')
    p.keyboard.press('Control+x')
    expect(p.locator('.desktopCut')).to_have_count(1)
    p.keyboard.press('Escape')
    expect(p.locator('.desktopCut')).to_have_count(0)
    select('S0')
    select('S1')
    p.keyboard.press('Control+x')
    expect(p.locator('.desktopCut')).to_have_count(2)
    p.keyboard.press('PageDown')
    p.keyboard.press('Control+v')
    assert p.evaluate('state.page===1 && current().items.length===3 && state.pages[0].items.length===7')
    p.keyboard.press('Control+z')
    assert p.evaluate('state.pages[0].items.length===9 && state.pages[1].items.length===1')
    p.keyboard.press('Home')
    tile('Folder').click()
    expect(p.locator('#folderSize')).to_be_hidden()
    p.keyboard.press('Escape')


def workspaces(p):
    seed(p)
    p.mouse.click(740,510,button='right')
    p.locator('#add').click()
    p.get_by_role('button',name='新建桌面',exact=True).click()
    dots=p.locator('#pager button')
    expect(dots).to_have_count(3)
    expect(dots).to_have_text(['1','2','3'])
    assert p.evaluate('state.page===2 && !current().items.length')
    def action(label):
        p.locator('#pager .current').click(button='right')
        p.locator('#dirMenu').get_by_text(label,exact=True).click()
    action('重命名桌面')
    field=p.get_by_role('textbox',name='桌面名称')
    field.fill('工作')
    field.press('Enter')
    expect(dots).to_have_text(['1','2','工作'])
    action('向左移动')
    expect(dots).to_have_text(['1','工作','3'])
    assert p.evaluate("current().name==='工作' && state.page===1 && homeIndex()===0")
    p.keyboard.press('Control+z')
    expect(dots).to_have_text(['1','2','工作'])
    p.keyboard.press('Control+y')
    expect(dots).to_have_text(['1','工作','3'])
    action('向右移动')
    expect(dots).to_have_text(['1','2','工作'])
    p.reload()
    expect(dots).to_have_text(['1','2','工作'])
    expect(dots.first).to_have_attribute('aria-current','true')


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','extension','firefox','via']:
            with isolated(pw,target,ROOT/'dist') as (ctx,url):
                check(ctx,url)
            print(target,'Windows slots, immediate exchange, folder drop and reload OK',flush=True)
