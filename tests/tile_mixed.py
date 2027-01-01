"""Real browser checks for mixed website and picture tiles in the Full build."""
import sys
import json
from base64 import b64decode
from backup_safety import choose as choose_backup, export
from playwright.sync_api import expect, sync_playwright
from directory import open_page
from integration import ROOT, isolated, tile_tool
from tile_drag_workflow import settle, seed, pin, section, rename, start


def decoded_pictures(p,width,count=1):
    # Use locator assertions across extension reloads. Polling a string of JS
    # on the new document is subject to the extension's script-src policy.
    photos=p.locator('.t-board .t-photo img')
    expect(photos).to_have_count(count)
    for i in range(count):
        expect(photos.nth(i)).to_have_js_property("naturalWidth",width)


def choose(p, owner, size, title='调整大小'):
    owner.click(button='right')
    p.locator(f'.t-menu [aria-label="{title}"]').click()
    p.locator(f'.t-sizes [data-size="{size}"]').click()
    settle(p)


def intact(p):
    problems = p.locator('.t-board .t-grid').evaluate_all("""grids=>{
      const bad=[]
      for(const grid of grids){
        const r=grid.getBoundingClientRect(),seen=[]
        for(const b of grid.querySelectorAll(':scope>.t-pin')){
          const a=b.getBoundingClientRect()
          if(a.left<r.left-1||a.right>r.right+1||a.height<1||
             seen.some(x=>x.right>a.left+1&&x.left<a.right-1&&x.bottom>a.top+1&&x.top<a.bottom-1))
            bad.push(b.title)
          seen.push(a)
        }
      }
      return bad
    }""")
    assert not problems, problems


def bulk_sizes(p):
    trigger=tile_tool(p,'批量调整磁贴')
    menu=p.locator('.t-batch-menu')
    raw=lambda:p.evaluate('state.desktopData.tiles')
    original=raw()
    source=p.evaluate('state.pages')
    def check_size(size):
        groups=json.loads(raw())['groups']
        assert [g['name'] for g in groups]==[g['name'] for g in json.loads(original)['groups']]
        assert all(b['size']==size for g in groups for b in g['pins'] if 'uid' in b)
        assert p.evaluate('state.pages')==source
        expect(p.locator(f'.t-grid > .t-pin[aria-expanded][data-size={size}]')).to_have_count(3)
        intact(p)
    expect(trigger).to_be_visible()
    trigger.hover()
    expect(menu.locator('button[data-size]')).to_have_count(3)
    menu.locator('[data-size=strip]').click()
    expect(menu).to_have_count(0)
    check_size('strip')
    expect(p.locator('#msg button')).to_have_text('撤销')
    p.keyboard.press('Control+z')
    assert raw()==original
    p.keyboard.press('Control+y')
    check_size('strip')
    tile_tool(p,'批量调整磁贴').focus()
    trigger.press('Enter')
    expect(menu.locator('[data-size=strip]')).to_be_disabled()
    menu.locator('[data-size=full]').press('Enter')
    check_size('full')
    p.reload()
    tile_tool(p,'批量调整磁贴')
    expect(trigger).to_be_visible()
    check_size('full')
    p.set_viewport_size(dict(width=320,height=380))
    settle(p)
    trigger.click()
    trigger.click()
    expect(menu).to_have_count(0)
    trigger.click()
    expect(menu).to_be_in_viewport(ratio=1)
    menu.locator('[data-size=m]').click()
    check_size('m')
    tile_tool(p,'批量调整磁贴').click()
    # The previous Undo toast must not intercept a second quick action.
    last=menu.locator('[data-size=full]')
    assert last.evaluate("""b=>{
        const r=b.getBoundingClientRect()
        return b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
    }""")
    p.keyboard.press('Escape')
    p.locator('#msg button').click()
    check_size('full')
    tile_tool(p,'批量调整磁贴').click()
    p.keyboard.press('Escape')
    expect(trigger).to_be_focused()
    expect(menu).to_have_count(0)
    p.locator('.t-rail [aria-label=全部网站]').click()
    p.locator('.t-rail [aria-label=更多工具]').click()
    expect(p.locator('.t-rail [aria-label=磁贴工坊]')).to_be_visible()
    expect(p.locator('.t-rail [aria-label=小组件市场]')).to_be_hidden()
    expect(trigger).to_be_hidden()
    p.locator('.t-rail [aria-label=已固定]').click()
    tile_tool(p,'批量调整磁贴')
    expect(trigger).to_be_visible()
    p.locator('.t-rail [aria-label=菜单]').click()
    expect(trigger).to_be_hidden()


def start_menu(p):
    p.set_viewport_size(dict(width=2002,height=1000))
    p.emulate_media(reduced_motion='reduce')
    p.evaluate("""async()=>{state.motion=false;Core.setEnabled(state,'tiles',true)
        delete state.tileDesktopPinned;await view(false)}""")
    p.locator('#tileStart').click()
    expect(p.locator('.t-board .t-section>.t-head .t-header')).to_have_text(
        ['常用网站','文件夹','开发与参考','学术检索'])
    row=section(p,'开发与参考').locator('.t-pin[data-size=strip]').first
    row.click(button='right')
    p.locator('.t-menu [aria-label=编辑网站]').click()
    p.locator('#description').fill('查找软件包')
    p.locator('#ok').click()
    expect(row.locator('.t-detail')).to_have_text('查找软件包')
    drop_graphic(section(p,'常用网站').locator('.t-header'))
    p.locator('dialog.t-picture-editor .t-photo-save').click()
    expect(p.locator('.t-photo')).to_have_count(1)
    p.locator('#tileStart').click()
    p.reload()
    expect(p.locator('body.painted')).to_be_attached()
    expect(p.locator('.t-board')).to_have_count(0)
    assert p.evaluate("currentStyleId()==='minimal'")
    data=export(p)
    assert len(data['tilePictures'])==1
    assert '查找软件包' in json.dumps(data['pages'],ensure_ascii=False)
    p.evaluate('closeStudio()')
    p.locator('#tileStart').click()
    expect(row.locator('.t-detail')).to_have_text('查找软件包')
    decoded_pictures(p,28)
    p.locator('#tileStart').click()


def starter_lanes(p):
    p.set_viewport_size(dict(width=1366,height=768))
    lanes=p.locator('.t-board .t-column')
    expect(lanes).to_have_count(3)
    settle(p)
    center=lanes.nth(1).locator('.t-head .t-header')
    expect(center).to_have_text(['文件夹','学术检索'])
    # Dropping into the right lane materializes the previous automatic lane
    # choices. The untouched final group must stay below the middle folders.
    last=lanes.last.bounding_box()
    start(p,'GitHub',(last['x']+108,last['y']+last['height']+110))
    expect(p.locator('.t-drop-bar')).to_be_visible()
    p.mouse.up()
    expect(lanes.last.locator('.t-section')).to_have_count(2)
    expect(lanes.last.locator('.t-pin[aria-label=GitHub]')).to_have_count(1)
    expect(center).to_have_text(['文件夹','学术检索'])
    p.reload()
    expect(center).to_have_text(['文件夹','学术检索'])
    expect(lanes.last.locator('.t-pin[aria-label=GitHub]')).to_have_count(1)
    p.set_viewport_size(dict(width=2002,height=1000))


def websites(p):
    p.set_viewport_size(dict(width=2002,height=1000))
    p.emulate_media(reduced_motion='reduce')
    p.evaluate("""async()=>{state.motion=false;Core.setEnabled(state,'tiles',true);
        state.tileDesktopPinned=true;await view(true,'tiles')}""")
    expect(p.locator('.t-column:has(.t-section)')).to_have_count(4)
    # The starter board mixes icons and rows without requiring any action.
    # Preserve a copy of its grouping to exercise an older user's uniform
    # board with no saved mixed positions, then both batch actions below.
    source=p.evaluate('state.pages')
    pins=p.locator('.t-board .t-grid > .t-pin:not(.t-widget)')
    expect(pins).to_have_count(19)
    assert set(pins.evaluate_all('tiles=>tiles.map(el=>el.dataset.size)'))=={'m','short','strip','full'}
    expect(p.locator('.tileHome')).to_have_attribute('data-book-corners','large')
    assert p.evaluate('JSON.parse(state.desktopData.tiles).columns')==4
    original=p.evaluate('JSON.parse(state.desktopData.tiles)')
    starter_lanes(p)
    p.evaluate("""legacy=>{
        legacy.bookCorners='round'
        delete legacy.starter
        delete legacy.mixedPins
        for(const group of legacy.groups)for(const pin of group.pins)if(!pin.card){
          pin.size='full'
          delete pin.x
          delete pin.y
        }
        state.desktopData.tiles=JSON.stringify(legacy)
        draw()
    }""",original)
    p.reload()
    expect(p.locator('.tileHome')).to_have_attribute('data-book-corners','round')
    expect(p.locator('.t-board .t-bookmark[data-size=full]').first).to_be_visible()
    expect(p.locator('.t-board .t-pin:not(.t-widget):not([data-size=full])')).to_have_count(0)
    assert source==p.evaluate('state.pages')
    p.click('.t-rail [aria-label=设置]')
    choice=p.locator('button[aria-label=批量调整网站磁贴]')
    choice.click()
    expect(p.locator('.t-size-choices [data-size=full]')).to_be_disabled()
    p.locator('.t-size-choices [aria-label=自动搭配]').click()
    p.click('#studioClose')
    settle(p)
    assert source==p.evaluate('state.pages')
    expect(p.locator('.t-bookmark[data-size=short]')).to_have_count(2)
    expect(p.locator('.t-bookmark[data-size=strip]').first).to_be_visible()
    expect(p.locator('.t-bookmark:not([aria-expanded])[data-size=full] .t-detail')).to_be_visible()
    expect(p.locator('.t-bookmark[data-size=short] .t-detail').first).to_be_hidden()
    assert p.locator('.t-bookmark:not([aria-expanded])[data-size=full]').evaluate("""el=>{
        const a=el.querySelector('.t-name').getBoundingClientRect()
        const b=el.querySelector('.t-detail').getBoundingClientRect()
        return a.bottom<=b.top && Math.abs(a.left-b.left)<1
    }""")
    assert p.locator('.t-bookmark .t-mark').first.evaluate('el=>el.offsetWidth>15&&el.offsetHeight>15')
    expect(p.locator('.t-pin[data-size=m] .t-label').first).to_be_visible()
    expect(p.locator('.t-pin[aria-expanded].t-bookmark')).to_have_count(3)
    def geometry():
        # The automatic widget positions become explicit when resizing a group.
        # Verify each placement on screen as well as the identities and sizes.
        return p.evaluate("""()=>[
          JSON.parse(state.desktopData.tiles).groups.map(g=>[g.name,g.pins.map(b=>[b.uid||b.card,b.size])]),
          [...document.querySelectorAll('.t-grid > .t-pin')].map(el=>[
            el.style.gridColumn,el.style.gridRow,el.offsetLeft,el.offsetTop,el.offsetWidth,el.offsetHeight])
        ]""")
    varied=geometry()
    p.click('.t-rail [aria-label=设置]')
    choice.click()
    p.locator('.t-size-choices [data-size=full]').click()
    p.click('#studioClose')
    expect(p.locator('.t-board .t-pin:not(.t-widget):not([data-size=full])')).to_have_count(0)
    p.reload()
    p.click('.t-rail [aria-label=设置]')
    choice.click()
    expect(p.locator('.t-size-choices [data-size=full]')).to_be_disabled()
    p.locator('.t-size-choices [aria-label=恢复原有混排]').click()
    p.click('#studioClose')
    settle(p)
    assert geometry()==varied
    assert p.evaluate('state.pages')==source
    initial=p.evaluate('state.desktopData.tiles')
    for width in [2002,1700,1300,900,680,390,320]:
        p.set_viewport_size(dict(width=width,height=800))
        settle(p)
        intact(p)
        assert p.evaluate('state.desktopData.tiles')==initial
    start_only=p.evaluate('!Core.via')
    if start_only:
        start_menu(p)
    p.set_viewport_size(dict(width=1500,height=960))
    p.evaluate("async()=>{state.tileDesktopPinned=true;await view(true,'tiles')}")
    settle(p)
    bulk_sizes(p)
    p.set_viewport_size(dict(width=1500,height=960))
    original=seed(p)
    a=pin(p,'A')
    choose(p,a,'strip')
    expect(a.locator('.t-name')).to_have_text('A')
    expect(a.locator('.t-detail')).to_have_text('github.com')
    rename(p,a,'页面名称')
    expect(pin(p,'页面名称').locator('.t-detail')).to_have_text('github.com')
    choose(p,pin(p,'页面名称'),'m')
    expect(pin(p,'页面名称').locator('.t-label')).to_have_text('页面名称')
    head=section(p,'满行').locator('.t-header')
    for n in (3,4):
        p.evaluate("""n=>{const d=JSON.parse(state.desktopData.tiles);d.columns=n;
          state.desktopData.tiles=JSON.stringify(d);save();renderDesk()}""", n)
        for size in ('short','strip','full','m'):
            choose(p,head,size,'网站布局')
            expect(section(p,'满行').locator(f'.t-pin[data-size={size}]')).to_have_count(4)
            intact(p)
            if size=='short':
                left,right=pin(p,'N').bounding_box(),pin(p,'O').bounding_box()
                assert abs(left['y']-right['y'])<1
                assert abs(right['x']-left['x']-left['width']-4)<1
    choose(p,head,'strip','网站布局')
    p.reload()
    expect(section(p,'满行').locator('.t-bookmark')).to_have_count(4)
    assert p.evaluate('state.pages')==original
    target=pin(p,'N')
    target.click(button='right')
    p.locator('.t-menu [aria-label=编辑网站]').click()
    p.locator('#description').fill('  课程笔记与 <示例>  ')
    p.locator('#ok').click()
    expect(target.locator('.t-name')).to_have_text('N')
    expect(target.locator('.t-detail')).to_have_text('课程笔记与 <示例>')
    expect(pin(p,'O').locator('.t-detail')).to_have_text('github.com')
    alias='特别长的课程网站页面名称用于测试对齐和省略效果'
    rename(p,pin(p,'O'),alias)
    def detail_x(el):
        return el.locator('.t-detail').bounding_box()['x']
    assert abs(detail_x(target)-detail_x(pin(p,alias)))<1
    pin(p,alias).hover()
    expect(p.locator('.t-book-hint')).to_contain_text(alias)
    expect(p.locator('.t-book-hint .t-address')).to_contain_text('github.com')
    p.mouse.move(2,2)
    expect(p.locator('.t-book-hint')).to_have_count(0)
    assert alias in pin(p,alias).get_attribute('title')
    expect(target).to_have_attribute('aria-description','课程笔记与 <示例>')
    assert 'github.com' in target.get_attribute('title')
    p.reload()
    expect(target.locator('.t-detail')).to_have_text('课程笔记与 <示例>')
    target.click(button='right')
    p.locator('.t-menu [aria-label=编辑网站]').click()
    expect(p.locator('#description')).to_have_value('课程笔记与 <示例>')
    p.locator('#description').fill(' ')
    p.locator('#ok').click()
    expect(target.locator('.t-detail')).to_have_text('github.com')
    # Dropping onto a strip creates a folder without changing its footprint.
    before=target.bounding_box()
    pin(p,'页面名称').drag_to(target)
    merged=section(p,'满行').locator('.t-pin[aria-expanded]')
    expect(merged).to_have_attribute('data-size','strip')
    expect(p.locator('.t-content .t-name')).to_have_text('N')
    p.reload()
    expect(merged).to_have_attribute('data-size','strip')
    assert merged.bounding_box()['width']==before['width']
    merged.click()
    expect(p.locator('.t-content .t-name')).to_have_text('N')
    p.keyboard.press('Escape')


def pictures(p):
    original=seed(p)
    head=section(p,'满行').locator('.t-header')
    head.click(button='right')
    p.locator('.t-menu [aria-label=添加图片磁贴]').click()
    dlg=p.locator('dialog.t-picture-editor')
    expect(dlg).to_be_visible()
    file=dlg.locator('input[type=file]')
    add=dlg.get_by_role('button',name='添加',exact=True)
    expect(add).to_be_disabled()
    file.set_input_files(dict(name='bad.png',mimeType='image/png',buffer=b'broken'))
    expect(dlg.locator('[role=status]')).not_to_have_text('')
    expect(add).to_be_disabled()
    raw=p.evaluate("""()=>{const c=document.createElement('canvas')
        c.width=960;c.height=480
        const g=c.getContext('2d')
        g.fillStyle='#0a6978';g.fillRect(0,0,480,480)
        g.fillStyle='#e1caa1';g.fillRect(480,0,480,480)
        return c.toDataURL().split(',')[1]}""")
    file.set_input_files(dict(name='sample.png',mimeType='image/png',buffer=b64decode(raw)))
    expect(add).to_be_enabled()
    dlg.locator('button[data-size=tall]').click()
    frame=dlg.locator('.t-crop')
    frame.press('ArrowLeft')
    link=dlg.locator('input[type=url]')
    link.fill('javascript:alert(1)')
    add.click()
    expect(link).to_have_attribute('aria-invalid','true')
    link.fill('')
    add.click()
    expect(dlg).to_have_count(0)
    tile=p.locator('.t-board .t-photo')
    expect(tile).to_have_count(1)
    assert tile.evaluate("el=>el.group.name==='满行'&&el.entry.fx!==50")
    assert tile.bounding_box()['y']>pin(p,'N').bounding_box()['y']
    decoded_pictures(p,960)
    assert 'data:image' not in p.evaluate('state.desktopData.tiles')
    start=p.url
    tile.click()
    assert p.url==start
    for size in ('l','panorama','w','m','full','tall'):
        choose(p,tile,size)
        expect(tile).to_have_attribute('data-size',size)
        intact(p)
    tile.click(button='right')
    p.locator('.t-menu [aria-label=编辑图片磁贴]').click()
    link.fill('example.org/test')
    dlg.locator('[aria-label=完整显示]').click()
    dlg.get_by_role('button',name='保存',exact=True).click()
    expect(dlg).to_have_count(0)
    p.reload()
    expect(tile).to_be_visible()
    decoded_pictures(p,960)
    assert tile.evaluate("el=>el.entry.href==='https://example.org/test'&&el.entry.fit==='contain'")
    expect(tile.locator('img')).to_have_css('object-fit','contain')
    tile_tool(p,'小组件市场').click()
    expect(p.locator('.t-offer')).to_have_count(5)
    p.keyboard.press('Escape')
    tile.click(button='right')
    p.locator('.t-menu [aria-label=移除图片磁贴]').click()
    expect(tile).to_have_count(0)
    p.keyboard.press('Control+z')
    expect(tile).to_have_count(1)
    decoded_pictures(p,960)
    assert original==p.evaluate('state.pages')
    data=export(p)
    assert len(data.get('tilePictures',{}))==1
    media=next(iter(data['tilePictures']))
    assert data['tilePictures'][media].startswith('data:image/')
    assert 'data:image/' not in data['desktopData']['tiles']
    return data


def contrast_and_shapes(p):
    seed(p)
    p.evaluate("""()=>{
      const next=JSON.parse(state.desktopData.tiles)
      next.columns=3;next.tileBackground='wallpaper';next.shade=0
      next.groups[2].pins[0].size='strip'
      state.desktopData.tiles=JSON.stringify(next);save();renderDesk()
    }""")
    row=section(p,'满行').locator('.t-bookmark').first
    # Worst-case background with no wallpaper wash.
    expect(p.locator('.tileHome')).to_have_attribute('data-tile-background','wallpaper')
    contrast=row.evaluate("""el=>{
        const c=document.createElement('canvas').getContext('2d')
        function luminance(color){
            c.fillStyle=color;c.fillRect(0,0,1,1)
            const [r,g,b]=Array.from(c.getImageData(0,0,1,1).data,n=>{
                const x=n/255
                return x<=.04045?x/12.92:((x+.055)/1.055)**2.4
            })
            return .2126*r+.7152*g+.0722*b
        }
        luminance('black')
        const bg=luminance(getComputedStyle(el).backgroundColor)
        const fg=luminance(getComputedStyle(el.querySelector('.t-detail')).color)
        return (bg+.05)/(fg+.05)
    }""")
    assert contrast>=4.5,contrast
    # A board with no sites pinned still accepts its first decorative picture.
    p.evaluate("""()=>{
      const next=JSON.parse(state.desktopData.tiles)
      next.groups=[]
      state.desktopData.tiles=JSON.stringify(next);save();renderDesk()
    }""")
    expect(p.locator('.t-section')).to_have_count(0)
    drop_graphic(p.locator('.t-scroll'))
    dlg=p.locator('dialog.t-picture-editor')
    expect(dlg.locator('.t-photo-save')).to_be_enabled()
    for name in ('m','l','w','tall','full','panorama'):
        frame=dlg.locator('.t-frames button[data-size='+name+']')
        frame.click()
        icon=frame.locator('i').bounding_box()
        crop=dlg.locator('.t-crop').bounding_box()
        ratio=crop['width']/crop['height']
        assert abs((icon['width']/icon['height'])/ratio-1)<.06,(name,icon,crop)
    dlg.locator('.t-photo-save').click()
    photo=p.locator('.t-board .t-photo')
    expect(photo).to_have_count(1)
    actual=photo.bounding_box()
    assert abs((actual['width']/actual['height'])/ratio-1)<.01
    p.reload()
    expect(photo).to_have_count(1)


def oversized(p):
    # A padded but decodable GIF exercises the original-byte path for animated
    # images. A large photo must not prevent export of other images or sites.
    seed(p)
    tile_tool(p,'添加图片磁贴').click()
    dlg=p.locator('dialog.t-picture-editor')
    picker=dlg.locator('input[type=file]')
    def upload(length):
        picker.evaluate("""(el,length)=>{
          const dt=new DataTransfer()
          const gif=Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='),x=>x.charCodeAt(0))
          dt.items.add(new File([gif,new Uint8Array(length)],'pixel.gif',{type:'image/gif'}))
          el.files=dt.files
          el.dispatchEvent(new Event('change'))
        }""",length)
    upload(32*1024*1024)
    expect(dlg.locator('[role=status]')).to_contain_text('32 MB')
    expect(dlg.locator('.t-photo-save')).to_be_disabled()
    upload(6_100_000)
    dlg.locator('.t-photo-save').click()
    t=p.locator('.t-photo')
    expect(t).to_have_count(1)
    media=t.evaluate('el=>el.entry.media')
    drop_graphic(section(p,'工具').locator('.t-header'))
    dlg.locator('.t-photo-save').click()
    expect(t).to_have_count(2)
    data=export(p)
    assert media in data['desktopData']['tiles']
    assert media not in data['tilePictures'] and len(data['tilePictures'])==1
    expect(p.locator('#savedLabel')).to_contain_text('超出备份容量')
    p.evaluate('closeStudio()')


def backup(p,data):
    # Empty the disposable image store, so the same browser cannot mask
    # a failed import by accidentally reusing the original record.
    p.evaluate("""()=>new Promise((resolve,reject)=>{
        const req=indexedDB.deleteDatabase('tablay.tile-pictures.v1')
        req.onsuccess=()=>resolve()
        req.onerror=req.onblocked=()=>reject(Error('tile database still busy'))
    })""")
    p.reload()
    tile=p.locator('.t-board .t-photo')
    expect(tile).to_have_text('重新选择图片')
    original=p.evaluate('saved')
    def apply(d):
        p.evaluate("settings('data')")
        choose_backup(p,d)
        p.click('#apply')
        expect(p.locator('#modal')).to_be_hidden()
        expect(p.locator('#msg button')).to_have_text('撤销')
    apply(data)
    decoded_pictures(p,960)
    assert tile.evaluate('el=>el.entry.media') not in data['tilePictures']
    assert tile.evaluate("el=>el.entry.href==='https://example.org/test'")
    p.locator('#msg button').click()
    expect(tile).to_have_text('重新选择图片')
    assert p.evaluate('saved')==original
    corrupted=json.loads(json.dumps(data))
    corrupted['tilePictures'][next(iter(data['tilePictures']))]='data:image/png;base64,bm90LXBuZw=='
    apply(corrupted)
    expect(tile).to_have_text('重新选择图片')
    expect(p.locator('#msg')).to_contain_text('无法恢复')
    apply(data)
    p.reload()
    decoded_pictures(p,960)


def drop_graphic(owner):
    # Drop a locally drawn, non-square SVG. The persisted result must be pixels.
    owner.evaluate("""el=>{
        const transfer=new DataTransfer()
        const svg='<svg xmlns="http://www.w3.org/2000/svg" width="28" height="80"><rect width="28" height="80" fill="#396"/></svg>'
        transfer.items.add(new File([svg],'test.svg',{type:'image/svg+xml'}))
        for(const type of ['dragover','drop']){
            const ev=new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:transfer})
            el.dispatchEvent(ev)
            if(!ev.defaultPrevented)throw Error(type+' not handled')
        }
    }""")


def photo_flow(p):
    seed(p)
    group=section(p,'工具')
    dlg=p.locator('dialog.t-picture-editor')
    images=group.locator('.t-photo')
    for i in range(2):
        drop_graphic(group.locator('.t-header'))
        expect(dlg.locator('select option:checked')).to_have_text('工具')
        expect(dlg.locator('.t-photo-save')).to_be_enabled()
        dlg.locator('.t-photo-save').click()
        expect(images).to_have_count(i+1)
    first,second=images.nth(0),images.nth(1)
    left,right=first.bounding_box(),second.bounding_box()
    assert abs(left['y']-right['y'])<1
    assert abs(right['x']-left['x']-left['width']-4)<1
    old=first.evaluate('el=>el.entry.media')
    first.click(button='right')
    p.locator('.t-menu [aria-label=编辑图片磁贴]').click()
    expect(dlg.locator('.t-photo-save')).to_be_enabled()
    drop_graphic(dlg.locator('.t-crop'))
    dlg.locator('[data-size=full]').click()
    dlg.locator('.t-photo-save').click()
    expect(images).to_have_count(2)
    expect(first).to_have_attribute('data-size','full')
    assert first.evaluate('el=>el.entry.media')!=old
    p.keyboard.press('Control+z')
    expect(first).to_have_attribute('data-size','w')
    assert first.evaluate('el=>el.entry.media')==old
    first.drag_to(pin(p,'N'))
    expect(section(p,'满行').locator('.t-photo')).to_have_count(1)
    intact(p)
    # An old picture can still be the only copy used by automatic recovery
    # or another desktop source. Collection must check both before deleting.
    p.evaluate("""()=>{
      state.desktopData['tiles-auto']=JSON.stringify({groups:[{pins:[{card:'imageCard',media:'d'.repeat(32)}]}]})
      save()
    }""")
    # Let the host normalize the new source before installing the recovery fixture.
    p.reload()
    expect(section(p,'满行').locator('.t-photo')).to_have_count(1)
    p.evaluate("""async live=>{
      const old=Date.now()-9*86400000,expired='a'.repeat(32),previous='b'.repeat(32)
      const recent='c'.repeat(32),other='d'.repeat(32)
      const layout=media=>JSON.stringify({groups:[{pins:[{card:'imageCard',media}]}]})
      localStorage.setItem(storeKey+'.previous',JSON.stringify({...state,desktopData:{tiles:layout(previous)}}))
      await new Promise((resolve,reject)=>{
        const req=indexedDB.open('tablay.tile-pictures.v1')
        req.onsuccess=()=>{
          const db=req.result,tx=db.transaction('images','readwrite'),store=tx.objectStore('images')
          for(const id of [expired,previous,recent,other])store.put(new Blob(['data']),id)
          store.put({[live]:old,[expired]:old,[previous]:old,[other]:old,[recent]:Date.now()},'_unused')
          tx.oncomplete=()=>resolve()
          tx.onabort=()=>reject(tx.error)
          db.close()
        }
      })
    }""",old)
    p.reload()
    t=section(p,'满行').locator('.t-photo')
    expect(t).to_have_count(1)
    assert t.evaluate('el=>el.entry.media')==old
    decoded_pictures(p,28,2)
    keys=p.evaluate("""()=>new Promise(resolve=>{
        const req=indexedDB.open('tablay.tile-pictures.v1')
        req.onsuccess=()=>{
          const db=req.result,k=db.transaction('images').objectStore('images').getAllKeys()
          k.onsuccess=()=>resolve(k.result)
          db.close()
        }
    })""")
    assert p.evaluate("localStorage.getItem(storeKey+'.previous').includes('b'.repeat(32))")
    assert 'a'*32 not in keys and all(ch*32 in keys for ch in 'bcd') and old in keys,keys
    assert export(p)['tilePictures'][old].startswith(('data:image/webp','data:image/png'))
    p.evaluate('closeStudio()')
    intact(p)


def book_layout(p):
    # A file sent to tiles owns a separate layout even while the user is
    # viewing local sites. Export and restore both copies, without writeback.
    seed(p)
    slot=p.evaluate("""()=>{
      const {nodes}=Core.parseBook('实验室.html','<DL><DT><A HREF="https://study.invalid/a">课程</A>'+
          '<DD>课程讲义 &amp; 笔记<DT><A HREF="https://study.invalid/b">练习</A></DL>')
      const result=Core.copyBook(state,{id:'sample-tile-test',name:'实验室'},nodes,['tiles'],TARGET_INDEX)
      state=result.state
      if(!draw())throw Error('copy failed')
      return 'tiles-'+result.results[0].key
    }""")
    assert slot.startswith('tiles-file-')
    target=pin(p,'课程')
    choose(p,target,'strip')
    expect(target.locator('.t-detail')).to_have_text('课程讲义 & 笔记')
    target.click(button='right')
    p.locator('.t-menu [aria-label=编辑网站]').click()
    p.locator('#description').fill('我的讲义')
    p.locator('#ok').click()
    expect(target.locator('.t-detail')).to_have_text('我的讲义')
    drop_graphic(target)
    p.locator('.t-photo-save').click()
    picture=p.locator('.t-board .t-photo')
    expect(picture).to_have_count(1)
    media=picture.evaluate('el=>el.entry.media')
    p.evaluate("()=>{Core.setSiteSource(state,'tiles','local');draw()}")
    expect(pin(p,'A')).to_be_visible()
    expect(picture).to_have_count(0)
    data=export(p)
    assert media in data['tilePictures']
    assert media in data['desktopData'][slot] and media not in data['desktopData']['tiles']
    choose_backup(p,data)
    p.click('#apply')
    expect(p.locator('#modal')).to_be_hidden()
    expect(p.locator('#msg button')).to_have_text('撤销')
    p.evaluate('closeStudio()')
    p.evaluate("key=>{Core.setSiteSource(state,'tiles',key);draw()}",slot[len('tiles-'):])
    p.reload()
    expect(target.locator('.t-detail')).to_have_text('我的讲义')
    decoded_pictures(p,28)
    assert picture.evaluate('el=>el.entry.media')!=media
    p.evaluate("()=>{Core.setSiteSource(state,'tiles','local');draw()}")


def check(ctx,url):
    p, errors=open_page(ctx,url)
    websites(p)
    contrast_and_shapes(p)
    photo_flow(p)
    oversized(p)
    book_layout(p)
    backup(p,pictures(p))
    # Firefox's offline fixture blocks the document before route fulfillment.
    # Test the selected navigation destination, independent of network support.
    p.route('https://example.org/test',lambda r:r.fulfill(content_type='text/html',body='tile shortcut'))
    p.locator('.t-board .t-photo').click()
    expect(p).to_have_url('https://example.org/test')
    assert not errors, errors
    p.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','firefox','extension']:
            with isolated(pw,target,ROOT/'dist') as (ctx,url):
                check(ctx,url)
            print(target,'mixed tiles OK')
