"""Offline workshop, thumbnail controls, ZIP interchange and per-source layout undo."""
from io import BytesIO
from zipfile import ZipFile, ZIP_DEFLATED
import json
import sys
from backup_safety import ROOT, choose, expect, export, isolated, open_page, sync_playwright
from integration import tile_tool

RING = b'''<svg xmlns="http://www.w3.org/2000/svg" width="260" height="260">
<circle fill="none" stroke="#752199" stroke-width="20" cx="130" cy="130" r="100"/></svg>'''


def editor(p):
    return p.locator('dialog.tileWorkshop')


def start(p):
    tile_tool(p, '磁贴工坊').click()
    w = editor(p)
    expect(w.locator('#apply')).to_be_visible()
    return w


def art(p, key='tiles'):
    return p.evaluate("key=>JSON.parse(state.desktopData?.[key]||'{}').art||null", key)


def artwork_tiles(p):
    # Row tiles put the color on their mark. Square tiles color the whole
    # button. Ignore icons inside folder thumbnails and in the catalog.
    return p.locator('.t-board .t-pin:has(> .t-mark.t-art)')


def check_artwork(p, color, layout=None):
    pins = artwork_tiles(p)
    expect(pins).to_have_count(2)
    rgb = 'rgb(%d, %d, %d)' % tuple(int(color[i:i+2], 16) for i in (1, 3, 5))
    for i in range(2):
        pin = pins.nth(i)
        size = pin.get_attribute('data-size')
        if layout:
            assert size == layout
        mark = pin.locator(':scope > .t-mark.t-art')
        expect(mark.locator('img')).to_have_js_property('naturalWidth', 512)
        if size in ('strip', 'full'):
            expect(mark).to_have_css('background-color', rgb)
            expect(pin).not_to_have_css('background-color', rgb)
            expect(pin.locator('.t-name')).to_be_visible()
            expect(pin.locator('.t-detail')).to_be_visible()
        else:
            assert pin.evaluate("el=>el.matches('.t-branded')")
            expect(pin).to_have_css('background-color', rgb)
            assert mark.evaluate("""el=>{
                const pin=el.parentElement.getBoundingClientRect(), icon=el.getBoundingClientRect()
                const scale=Number(getComputedStyle(el).getPropertyValue('--art-scale'))
                return scale>0 && Math.abs(icon.width - Math.min(pin.width,pin.height)*scale)<2
            }""")


def website_layout(p, size):
    trigger = tile_tool(p, '批量调整磁贴')
    trigger.press('Enter')
    option = p.locator(f'.t-batch-menu [data-size="{size}"]')
    expect(option).to_be_visible()
    if option.is_disabled():
        p.keyboard.press('Escape')
    else:
        option.click()
    expect(p.locator('.t-batch-menu')).to_have_count(0)
    if p.locator('.tileHome.expanded .t-rail').is_visible():
        p.locator('.t-rail [aria-label=菜单]').click()


def file(w, data, name='art.zip', mime='application/zip'):
    w.locator('#sourcefile').set_input_files(dict(name=name, mimeType=mime, buffer=data))
    expect(w.locator('.workbench')).not_to_have_attribute('aria-busy', 'true')


def download(p, fmt):
    w = editor(p)
    w.locator('#export').click()
    with p.expect_download() as done:
        w.locator('#' + fmt).click()
    return done.value.path().read_bytes()


def geometry(p, w):
    for size in [(320, 600), (390, 844), (681, 710), (770, 575), (1100, 480), (1440, 900)]:
        p.set_viewport_size(dict(zip(['width', 'height'], size)))
        overflow = w.locator('.workbench,header,.workspace,main,aside,.selection,.list,footer,.pair,.tune,.line').evaluate_all(
            "els=>els.filter(x=>x.clientWidth&&x.scrollWidth>x.clientWidth+1).map(x=>[x.className||x.tagName,x.clientWidth,x.scrollWidth])")
        assert not overflow, (size, overflow)
        rects = w.locator('#close,#export,#apply').evaluate_all(
            "els=>els.map(el=>el.getBoundingClientRect().right)")
        assert max(rects) <= size[0], (size, rects)
        assert w.locator('#size').bounding_box()['width'] >= 60
    # The default gallery and the detail panel fit at desktop size.
    assert w.locator('aside,.list').evaluate_all("els=>els.every(el=>el.scrollHeight<=el.clientHeight+1)")


def trace_batch(p, w):
    # Only explicit domains start checked. Keep uncertain tiny favicons as
    # drafts, and retain the vector candidate instead of tracing its bitmap.
    w.locator('#scan').click()
    expect(w.locator('.workbench')).not_to_have_attribute('aria-busy', 'true', timeout=12000)
    expect(w.locator('[aria-label="选择 cnki.net"]')).not_to_be_checked()
    expect(w.locator('[aria-label="选择 jd.com"]')).to_be_checked()
    w.locator('[aria-label="编辑 zenodo.org"]').click()
    expect(w.locator('#method')).to_contain_text('名称推测')
    w.locator('[aria-label="编辑 cnki.net"]').click()
    expect(w.locator('#mode')).to_have_value('dark')
    expect(w.locator('#method')).to_contain_text('16 px')
    w.locator('[aria-label="编辑 jd.com"]').click()
    expect(w.locator('#mode')).to_have_value('light')
    w.locator('#close').click()
    assert not art(p)


def cold_settings(p):
    # On first launch the user can open settings without having visited a
    # desktop. Preview its sites but do not initialize or write a desktop.
    baseline = p.evaluate('JSON.stringify(state.pages)')
    p.evaluate("settings('tiles')")
    p.locator('#studioContent [aria-label="磁贴工坊"]').click()
    w = editor(p)
    expect(w.locator('[aria-label="编辑 github.com"]')).to_have_count(1)
    expect(w.locator('#imports')).to_be_hidden()
    w.locator('#close').click()
    assert p.evaluate('JSON.stringify(state.pages)') == baseline
    p.evaluate("window.savedInit=state.initialized; state.initialized=true")
    p.locator('#studioContent [aria-label="磁贴工坊"]').click()
    expect(w.locator('#imports')).to_be_visible()
    expect(w.locator('.card')).to_have_count(0)
    w.locator('#close').click()
    p.evaluate("state.initialized=window.savedInit;closeStudio()")


def apply_and_undo(p):
    p.evaluate("async()=>{state.motion=false; Core.setEnabled(state,'tiles',true); await view(true,'tiles'); draw()}")
    original = p.evaluate('JSON.stringify(state.pages)')
    assert not art(p)
    w = start(p)
    geometry(p, w)
    expect(w.locator('#auto')).not_to_be_checked()
    expect(w.locator('.picked')).to_have_count(0)
    w.locator('.card label').first.click()
    w.locator('.card button').nth(3).click(modifiers=['Shift'])
    expect(w.locator('.picked')).to_have_count(4)
    w.locator('#exact').click()
    expect(w.locator('[aria-label="选择 github.com"]')).to_be_checked()
    assert w.locator('.review.picked').count() == 0
    trace_batch(p, w)
    w = start(p)
    expect(w.locator('.picked')).to_have_count(0)
    w.locator('[aria-label="选择 github.com"]').check()
    w.locator('[aria-label="选择 youtube.com"]').check()
    w.locator('#size').press('ArrowRight')
    expect(w.locator('#ratio')).to_have_text('45%')
    assert w.locator('#size').evaluate("el=>el.style.getPropertyValue('--range-fill').length>0")
    w.locator('#hex').fill('#156')
    w.locator('#hex').press('Enter')
    expect(w.locator('#hex')).to_have_value('#115566')
    w.locator('#hex').fill('#ffffff')
    w.locator('#hex').press('Escape')
    expect(w.locator('#hex')).to_have_value('#115566')
    w.locator('#hex').fill('#255473')
    p.evaluate("window.uneditedOriginal=document.querySelector('.t-pin[aria-label=知乎] .t-mark')")
    w.locator('#paintAll').click()
    w.locator('#sizeAll').click()
    w.locator('#apply').click()
    expect(w).to_have_count(0)
    check_artwork(p, '#255473')
    assert p.evaluate("window.uneditedOriginal?.isConnected")
    items = art(p)['items']
    assert sorted(items) == ['github.com', 'youtube.com']
    assert all(x['bg'] == '#255473' and x['size'] == 45 for x in items.values())
    assert p.evaluate('JSON.stringify(state.pages)') == original
    p.keyboard.press('Control+z')
    expect(artwork_tiles(p)).to_have_count(0)
    assert not art(p)
    p.keyboard.press('Control+y')
    check_artwork(p, '#255473')
    assert art(p)['items'] == items
    for size in ('full', 'strip', 'm'):
        website_layout(p, size)
        check_artwork(p, '#255473', size)
        assert art(p)['items'] == items
        assert p.evaluate('JSON.stringify(state.pages)') == original
    p.locator('.t-pin.t-branded').first.click(button='right')
    p.locator('.t-menu [aria-label="磁贴工坊"]').click()
    expect(w.locator('.picked')).to_have_count(1)
    w.locator('#hex').fill('#941234')
    w.locator('#close').click()
    assert art(p)['items'] == items


def artwork(p):
    w = start(p)
    expect(w.locator('.picked')).to_have_count(0)
    w.locator('[aria-label="编辑 github.com"]').click()
    w.locator('#image').set_input_files(dict(name='ring.svg', mimeType='image/svg+xml', buffer=RING))
    expect(w.locator('#method')).to_have_text('图片描摹')
    w.locator('#fine').check()
    expect(w.locator('#method')).to_have_text('矢量描摹')
    assert w.locator('#preview img').evaluate("""async img=>{
       await img.decode()
       const c=document.createElement('canvas').getContext('2d')
       c.drawImage(img,0,0,100,100)
       const pixel=x=>Array.from(c.getImageData(x,50,1,1).data).slice(0,3)
       return pixel(0).join()==pixel(50).join()&&pixel(70).every(v=>v>230)
    }""")
    geometry(p, w)
    w.locator('#export').click()
    w.locator('#clear').check()
    p.keyboard.press('Escape')
    expect(w.locator('#formats')).to_be_hidden()
    assert b'<rect' not in download(p, 'svg')
    png = download(p, 'png')
    assert png.startswith(b'\x89PNG') and int.from_bytes(png[16:20], 'big') == 512
    w.locator('[aria-label="选择 youtube.com"]').check()
    pack = download(p, 'download')
    with ZipFile(BytesIO(pack)) as z:
        assert z.testzip() is None
        assert len(z.namelist()) == 7
        index = json.loads(z.read('tiles.json'))
        assert index['transparent'] is True
        assert [x['host'] for x in index['items']] == ['github.com', 'youtube.com']
        assert index['items'][0]['geometry']['box'] == 560
        assert index['items'][1]['brand'] == 'youtube'
        for x in index['items']:
            assert z.read(x['file']).startswith(b'\x89PNG')
            assert b'<path' in z.read(x['mark'])
            assert b'<rect' not in z.read(x['mark'])
            assert '/' not in x['host']
    source = BytesIO()
    with ZipFile(source, 'w', compression=ZIP_DEFLATED) as z:
        z.writestr('tiles.json', json.dumps(index))
        z.writestr('marks/unused.svg', '<svg onload="window.untrusted=true"></svg>')
    for data in [pack, source.getvalue()]:
        file(w, data)
        expect(w.locator('#method')).to_have_text('素材包')
        expect(w.locator('.picked')).to_have_count(2)
    assert not p.evaluate('window.untrusted')
    file(w, b'invalid')
    expect(w.locator('#notice.error')).to_be_visible()
    expect(w.locator('.picked')).to_have_count(2)
    w.locator('#apply').click()
    expect(w).not_to_be_visible()
    assert art(p)['items']['github.com']['box'] == 560
    assert art(p)['items']['youtube.com']['brand'] == 'youtube'


def imported(p):
    w = start(p)
    w.locator('#import').click()
    w.locator('#urls').fill("https://example.org/private?q=hidden www.example.org example.net")
    w.locator('#add').click()
    expect(w.locator('#domain')).to_contain_text('example.org')
    expect(w.locator('.picked')).to_have_count(0)
    w.locator('#brand').fill('inkscape')
    w.locator('#brand').press('Enter')
    expect(w.locator('#method')).to_contain_text('Inkscape')
    mark = w.locator('#preview img').get_attribute('src')
    w.locator('#apply').click()
    expect(w).not_to_be_visible()
    record = art(p)['items']['example.org']
    assert record['brand'] == 'inkscape' and record['layers']
    assert 'private' not in json.dumps(art(p))
    w = start(p)
    w.locator('#filter').fill('example.org')
    expect(w.locator('#preview img')).to_have_attribute('src', mark)
    w.locator('#filter').fill('')
    file(w, b'''<img src="https://should-not-load.invalid/">
        <a href="https://example.org/one">Site</a>
        <a href="https://example.org/two">Another</a>
        <a href="javascript:alert(1)">Bad</a>
        <a href="https://example.net">&lt;img onload="alert(1)"&gt;</a>''',
         'bookmarks.html', 'text/html')
    expect(w.locator('#notice')).to_contain_text('2 个域名')
    expect(w.locator('[aria-label="编辑 example.org"]')).to_have_count(1)
    w.locator('#close').click()
    assert art(p)['items']['example.org'] == record


def automatic(p):
    previous = art(p)
    w = start(p)
    switch = w.locator('#auto')
    box = switch.bounding_box()
    p.mouse.move(box['x']+10, box['y']+12)
    p.mouse.down()
    p.mouse.move(box['x']+30, box['y']+12, steps=5)
    p.mouse.up()
    expect(switch).to_be_checked()
    w.locator('#apply').click()
    expect(w).not_to_be_visible()
    assert art(p) == {**previous, 'auto': True}
    assert p.locator('.t-pin.t-branded').count() > 2
    w = start(p)
    w.locator('#auto').uncheck()
    w.locator('#apply').click()
    expect(p.locator('.t-pin.t-branded')).to_have_count(2)
    assert art(p) == previous
    w = start(p)
    expect(w.locator('.picked')).to_have_count(0)
    w.locator('[aria-label="选择 github.com"]').click()
    w.locator('#restore').click()
    expect(p.locator('.t-pin.t-branded')).to_have_count(1)
    assert 'github.com' not in art(p)['items']
    data = art(p)
    p.reload()
    p.wait_for_function('ready')
    assert art(p) == data


def settings_and_backup(p, target):
    p.evaluate("async()=>{await view(true,'tablet'); settings('home')}")
    p.select_option('[name=windowsSettings]', '1')
    p.select_option('#accentMode', 'custom')
    p.click('[data-swatch="#7653b7"]')
    p.evaluate("settings('tiles')")
    p.locator('#studioContent [aria-label="磁贴工坊"]').click()
    w = editor(p)
    expect(w.locator('.workbench.win')).to_have_count(1)
    expect(w.locator('#apply')).to_have_css('background-color', 'rgb(118, 83, 183)')
    expect(w.locator('#name')).to_have_css('color', 'rgb(0, 0, 0)')
    expect(w.locator('.picked')).to_have_count(0)
    w.locator('[aria-label="选择 github.com"]').check()
    w.locator('#apply').click()
    expect(w).not_to_be_visible()
    expect(p.locator('#studio')).to_be_visible()
    saved = art(p)
    assert saved['items']['github.com']['brand'] == 'github'
    backup = export(p)
    p.evaluate("state.desktopData.tiles='{}'")
    choose(p, backup)
    p.click('#apply')
    expect(p.locator('#modal')).to_be_hidden()
    assert art(p) == saved
    if target == 'via':
        return
    p.evaluate("""()=>{
       closeStudio()
       const tree={id:'0', children:[{id:'1',title:'收藏夹栏', children:[
        {id:'3',title:'One',url:'https://another.example/a'},
        {id:'4',title:'Same',url:'https://another.example/b'}
       ]}]}
       state=Core.syncToolbar(state,tree,TARGET_INDEX,'test-profile','manual',['tiles']).state
       draw()
       settings('tiles')
    }""")
    p.locator('#studioContent [aria-label="磁贴工坊"]').click()
    expect(w.locator('.card')).to_have_count(1)
    expect(w.locator('#name')).to_have_text('One')
    w.locator('#brand').fill('github')
    w.locator('#brand').press('Enter')
    w.locator('#apply').click()
    expect(w).not_to_be_visible()
    assert art(p, 'tiles-manual')['items']['another.example']['brand'] == 'github'
    assert art(p) == saved


def background_artwork(p):
    # Same URL in all sources. The embedded images have different sizes so
    # the real workshop can identify each by its trace review message.
    p.evaluate("""async()=>{
      await view(true,'tablet')
      state.motion=false
      state.onlineIcons=false
      Core.setEnabled(state,'tiles',true)
      const url='https://source-icons.example/entry'
      const local={uid:Core.uid(),name:'Local',url}
      state.pages=[{uid:Core.uid(),name:'Local',items:[local]}]
      state.initialized=true
      state.page=0
      function png(size){
        const canvas=document.createElement('canvas')
        canvas.width=canvas.height=size
        const ctx=canvas.getContext('2d')
        ctx.fillStyle='#1869ca'
        ctx.fillRect(2,2,size-4,size-4)
        ctx.clearRect(5,5,size-10,size-10)
        return canvas.toDataURL()
      }
      for(const [id,layout,size] of [['book-a','tablet',16],['book-b','tiles',20]]){
        const images=siteIcon.importImages()
        images.add(url,png(size))
        await images.save(id)
        state=Core.copyBook(state,{id,name:id},[{title:id,url}],[layout],TARGET_INDEX).state
      }
      const hit=await iconStore.lookup('book-icon/2/host/https://source-icons.example')
      if(!await iconStore.put(hit.key,png(18),18,86400000,false))throw Error('Missing host artwork')
      draw()
      const active=new Image()
      active.src=await siteIcon.local(local)
      await active.decode()
      if(active.naturalWidth!==16)throw Error('Expected the tablet icon')
    }""")
    w = editor(p)
    for source, pixels in [('book-b', 20), ('Local', 18)]:
        if source == 'Local':
            p.evaluate("Core.setSiteSource(state,'tiles','local')")
        p.evaluate("settings('tiles')")
        p.locator('#studioContent [aria-label="磁贴工坊"]').click()
        expect(w.locator('#name')).to_have_text(source)
        w.locator('#scan').click()
        expect(w.locator('#method')).to_contain_text(f'{pixels} px')
        if source == 'book-b':
            # A user-supplied mark must still take priority on the next visit.
            w.locator('#image').set_input_files(dict(name='ring.svg', mimeType='image/svg+xml', buffer=RING))
            expect(w.locator('#method')).to_have_text('图片描摹')
            w.locator('#apply').click()
            expect(w).not_to_be_visible()
            p.locator('#studioContent [aria-label="磁贴工坊"]').click()
            expect(w.locator('#method')).to_have_text('已应用')
            expect(w.locator('#scan')).to_be_disabled()
        w.locator('#close').click()
        p.locator('#studioClose').click()


def check(pw, target):
    if target == 'extension':
        with isolated(pw, target, ROOT/'dist') as (ctx, url):
            p, errors = open_page(ctx, url)
            background_artwork(p)
            assert not errors, errors
    with isolated(pw, target, ROOT/'dist') as (ctx, url):
        p, errors = open_page(ctx, url)
        requests = []
        p.on('request', lambda r: requests.append(r.url) if r.url.startswith('https://should-not-load.') else None)
        if target != 'via':
            cold_settings(p)
        apply_and_undo(p)
        artwork(p)
        imported(p)
        automatic(p)
        settings_and_backup(p, target)
        assert not requests, requests
        assert not errors, errors
        print(target, 'tile workshop editing, SVG, ZIP, undo, backup and source isolation OK', flush=True)


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'extension', 'via']:
            check(pw, target)
