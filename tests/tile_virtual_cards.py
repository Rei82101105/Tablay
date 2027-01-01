"""Exercise windowed bookmark cards inside a second windowed grid, entirely offline."""
import argparse
import math
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from directory import open_page
from integration import ROOT, isolated
from tile_drag_workflow import center, pin, rename, settle
from tile_mixed import choose


def frames(page):
    page.evaluate("""()=>new Promise(done=>requestAnimationFrame(()=>
        requestAnimationFrame(()=>requestAnimationFrame(done))))""")


def check_bitmap(canvas):
    # The 72×48 fixture is painted with object-fit:contain. A small viewport
    # can decode fewer pixels, but must still cover the physical display area.
    expect(canvas).to_be_visible()
    width, height, needed, color = canvas.evaluate("""el=>{
      const r=el.getBoundingClientRect()
      if(getComputedStyle(el).objectFit!=='contain')throw Error('stretched thumbnail')
      const sample=document.createElement('canvas').getContext('2d')
      sample.drawImage(el,0,0)
      return [el.width,el.height,Math.min(r.width,r.height*1.5)*devicePixelRatio,
        [...sample.getImageData(1,1,1,1).data]]
    }""")
    assert min(72, max(48, math.ceil(needed))) <= width <= 72, (width, height, needed)
    assert abs(height-width*2/3) <= .5, (width, height)
    assert color == [51, 102, 153, 255], color
    return width


def compare_materials(page):
    def sample(windows):
        page.evaluate('on=>{state.windowsSettings=on;syncMaterial()}', windows)
        frames(page)
        return page.evaluate("""()=>{
          const s=document.querySelector('.t-scroll')
          const pins=[...s.querySelectorAll('.t-board .t-pin')].map(b=>{
            const r=b.getBoundingClientRect()
            return [b.site.uid,b.dataset.size,r.x,r.y,r.width,r.height]
          })
          return [s.scrollTop,s.scrollHeight,pins]
        }""")
    baseline = sample(False)
    assert 0 < len(baseline[2]) < 130
    assert sample(True) == baseline


def populate(page, width=1240):
    page.set_viewport_size(dict(width=width, height=680))
    page.evaluate("""async()=>{
      await view(false)
      state.motion=false
      state.onlineIcons=false
      state.tileDesktopPinned=true
      Core.setEnabled(state,'tiles',true)
      const icon=document.createElement('canvas')
      icon.width=72
      icon.height=48
      const ctx=icon.getContext('2d')
      ctx.fillStyle='#369'
      ctx.fillRect(0,0,72,48)
      const cached=await iconStore.lookup('book-icon/2/host/https://cards.example')
      if(!await iconStore.put(cached.key,icon.toDataURL(),48,86400000,true))throw Error('Missing test artwork')
      const site=title=>({title,url:'https://cards.example/'+title})
      const nodes=Array.from({length:660},(_,i)=>i===1?
        {title:'Folder',children:Array.from({length:340},(_,j)=>site('C-'+j))}:
        site('S'+Math.floor(i/330)+'-'+i%330))
      nodes[1].children[175]={title:'Nested',children:Array.from({length:260},(_,i)=>site('Nested-'+i))}
      const data=Core.copyBook(state,{id:'testcards',name:'Test'},nodes,['tiles'],TARGET_INDEX)
      state=data.state
      const key=data.results[0].key,items=state.siteLibraries[key].pages[0].items,folder=items[1]
      const groups=[0,1].map(lane=>({
        lane,name:'G'+lane,pins:items.slice(lane*330,(lane+1)*330).map(({uid},i)=>({
          uid,size:['strip','full','short','short','m','m','m','m','full','strip'][i%10]
        }))
      }))
      const ref=s=>s.items?{uid:s.uid,name:s.name,items:s.items.map(ref)}:s.uid
      const folders=[{...ref(folder),
        cells:folder.items.map(({uid},i)=>({uid,size:i%2?'full':'strip',x:0,y:Math.floor(i*1.5)}))}]
      state.desktopData={['tiles-'+key]:JSON.stringify({auto:true,columns:4,timeCard:'off',searchCard:'off',lanes:2,groups,folders})}
      await view(true,'tiles')
    }""")
    frames(page)


def scroll_folder(page, ratio):
    page.evaluate("""ratio=>{
      const grid=document.querySelector('.t-content .t-grid')
      document.querySelector('.t-scroll').scrollTop+=grid.getBoundingClientRect().top+grid.clientHeight*ratio
    }""", ratio)
    frames(page)


def folder_history(page):
    # A caption-only undo should preserve the live nested grid.
    # At this scroll position the parent button is far outside the paint range.
    pin(page, 'Folder').click()
    scroll_folder(page, .5)
    compare_materials(page)
    before = page.locator('.t-scroll').evaluate('s=>[s.scrollTop,s.scrollHeight]')
    expect(pin(page, 'Folder')).not_to_be_in_viewport()
    for i, size in [(172, 'strip'), (173, 'full')]:
        card = pin(page, f'C-{i}')
        expect(card).to_be_in_viewport()
        expect(card).to_have_attribute('data-size', size)
    rename(page, pin(page, 'C-173'), 'Edited')
    for key, name in [('Control+z', 'C-173'), ('Control+y', 'Edited')]:
        page.keyboard.press(key)
        frames(page)
        expect(page.locator('.t-content')).to_have_count(1)
        expect(pin(page, name)).to_be_in_viewport()
        assert page.locator('.t-scroll').evaluate('s=>[s.scrollTop,s.scrollHeight]') == before
        assert 0 < page.locator('.t-board .t-pin').count() < 130


def folder_drag(page):
    # Keep the source alive while the destination enters the window.
    source, destination = pin(page, 'Edited'), pin(page, 'C-259')
    expect(destination).to_have_count(0)
    canvas = source.locator('.t-mark > canvas.mini')
    check_bitmap(canvas)
    image = canvas.element_handle()
    x, y = center(source)
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x+16, y+11)
    assert page.locator('.t-ghost canvas.mini').evaluate('(el,img)=>el===img', image)
    scroll_folder(page, .75)
    page.mouse.move(*center(destination))
    target = page.locator('.t-target')
    expect(target).to_be_in_viewport()
    preview = target.bounding_box()
    page.mouse.up()
    frames(page)
    assert source.bounding_box() == preview
    assert canvas.evaluate('(el,img)=>el===img', image)
    image.dispose()
    page.keyboard.press('Control+z')
    frames(page)
    expect(source).to_have_count(0)
    scroll_folder(page, .5)
    expect(source).to_be_in_viewport()


def keyboard_return(page):
    child = pin(page, 'Nested')
    # Entering a folder from the middle of a long grid must keep the four
    # decoded thumbnails in the very first paint, in both directions.
    preview = child.locator('.t-mark canvas')
    expect(preview).to_have_count(4)
    original = preview.element_handles()
    try:
        assert child.evaluate("""(button,images)=>{
          button.click()
          return images.every((img,i)=>img.isConnected&&
            img.closest('.t-pin')?.site?.name==='Nested-'+i)
        }""",original)
        assert page.locator('.t-content > .t-header').evaluate("""(button,images)=>{
          button.click()
          return images.every(img=>img.isConnected&&img.closest('.t-pin')?.site?.name==='Nested')
        }""",original)
        expect(child).to_be_in_viewport()
    finally:
        for image in original:
            image.dispose()
    for key in ['Escape', 'Enter']:
        child.press('Enter')
        expect(page.locator('.t-content > .t-header')).to_be_focused()
        page.keyboard.press(key)
        settle(page)
        expect(child).to_be_focused()
        expect(child).to_be_in_viewport()
    # Repainting the board on catalog exit needs the same temporary anchor.
    scroller = page.locator('.t-scroll')
    before = scroller.evaluate('s=>s.scrollTop')
    page.locator('.t-rail [aria-label="全部网站"]').click()
    page.keyboard.press('Escape')
    frames(page)
    assert scroller.evaluate('s=>s.scrollTop') == before
    expect(child).to_be_in_viewport()
    page.keyboard.press('Escape')
    settle(page)
    expect(page.locator('.t-content')).to_have_count(0)
    expect(pin(page, 'Folder')).to_be_focused()
    expect(pin(page, 'Folder')).to_be_in_viewport()
    # After focus leaves a closed folder, there is no reason to keep its
    # entry mounted when scrolling to the opposite end of the board.
    page.locator('.t-rail [aria-label="已固定"]').focus()
    scroller.evaluate('s=>s.scrollTop=s.scrollHeight')
    frames(page)
    expect(pin(page, 'S1-329')).to_be_in_viewport()
    expect(pin(page, 'Folder')).to_have_count(0)


def pointer_return(page):
    # Clicking the gutter dismisses the folder without following the keyboard
    # focus back to its opener. The collapsed board still fits this offset.
    scroller = page.locator('.t-scroll')
    scroller.evaluate('s=>s.scrollTop=0')
    frames(page)
    pin(page, 'Folder').click()
    scroll_folder(page, .5)
    before = scroller.evaluate('s=>s.scrollTop')
    bounds = scroller.bounding_box()
    page.mouse.click(bounds['x']+3, bounds['y']+bounds['height']/2)
    frames(page)
    expect(page.locator('.t-content')).to_have_count(0)
    assert scroller.evaluate('s=>s.scrollTop') == before


def resize_cards(page):
    page.locator('.t-scroll').evaluate('s=>s.scrollTop=0')
    page.set_viewport_size(dict(width=390, height=740))
    frames(page)
    # Start a complete mount at the smaller density. Scrolling and resizing
    # together can otherwise leave a large-board decode already in flight.
    page.evaluate("async()=>{await view(false);await view(true,'tiles')}")
    frames(page)
    card = pin(page, 'S0-2')
    canvas = card.locator('.t-mark > canvas.mini')
    pixels = check_bitmap(canvas)
    image = canvas.element_handle()
    for size in ['strip', 'full', 'm', 'short', 'full']:
        choose(page, card, size)
        expect(card).to_have_attribute('data-size', size)
        assert check_bitmap(canvas) == pixels
        assert canvas.evaluate('(el,img)=>el===img', image)
    for width in (320, 826, 1803):
        page.set_viewport_size(dict(width=width, height=740))
        frames(page)
        compare_materials(page)
        expect(card).to_be_in_viewport()
        current = check_bitmap(canvas)
        if not canvas.evaluate('(el,img)=>el===img', image):
            # A larger viewport may request a higher resolution. Rebuilding
            # an equivalent or smaller bitmap would lose the reuse guarantee.
            assert current > pixels and not image.evaluate('el=>el.isConnected')
            image.dispose()
            image = canvas.element_handle()
            pixels = current
    # The first reopen after upgrading a thumbnail must already use its
    # current resolution. A stale cache key used to miss once per resize.
    page.evaluate("async()=>{await view(false);await view(true,'tiles')}")
    frames(page)
    assert check_bitmap(canvas) == pixels
    assert canvas.evaluate('(el,img)=>el===img', image), 'discarded the upgraded thumbnail on reopen'
    image.dispose()


def drag_between_displays(page):
    # The grabbed mark lives in a fixed ghost outside the scroller. A monitor
    # change must upgrade it as well as the stationary icons in the board.
    source = pin(page, 'S0-2')
    canvas = source.locator('.t-mark > canvas.mini')
    before = check_bitmap(canvas)
    x, y = center(source)
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x+16, y+11)
    ghost = page.locator('.t-ghost canvas.mini')
    expect(ghost).to_have_js_property('width', before)
    dev = page.context.new_cdp_session(page)
    try:
        dev.send('Emulation.setDeviceMetricsOverride',
                 dict(**page.viewport_size, deviceScaleFactor=2, mobile=False))
        # Headless Chromium may omit the resolution event until a scroll.
        page.locator('.t-scroll').evaluate('s=>s.scrollTop+=12')
        page.wait_for_function("""()=>document.querySelector('.t-board canvas.mini[width="72"]')""")
        expect(ghost).to_have_js_property('width', 72)
        upgraded = ghost.element_handle()
        page.keyboard.press('Escape')
        page.mouse.up()
        frames(page)
        assert check_bitmap(canvas) == 72
        assert canvas.evaluate('(el,img)=>el===img', upgraded)
        upgraded.dispose()
    finally:
        dev.detach()


def reverse_density(context, url):
    """Shrink again while the first resolution upgrade is still decoding."""
    page, errors = open_page(context, url)
    populate(page, 320)
    card = pin(page, 'S0-2')
    choose(page, card, 'full')
    canvas = card.locator('.t-mark > canvas.mini')
    before = check_bitmap(canvas)
    image = canvas.element_handle()
    # Decode genuine source pixels. Delay only delivery to the renderer,
    # avoiding assumptions about how fast this machine can resize a PNG.
    page.evaluate("""()=>{
      const original=window.createImageBitmap
      let resume
      const gate=new Promise(done=>{resume=done}),pending=[]
      window.createImageBitmap=(...args)=>{
        const bitmap=original.apply(window,args).then(async image=>{await gate;return image})
        pending.push(bitmap)
        return bitmap
      }
      window.resumeImages=async()=>{
        window.createImageBitmap=original
        resume()
        if(!pending.length)throw Error('resize did not request higher resolution')
        await Promise.all(pending)
      }
    }""")
    for width in (1803, 940):
        page.set_viewport_size(dict(width=width, height=740))
        frames(page)
        assert canvas.evaluate('(el,old)=>old===el', image)
    assert canvas.evaluate('el=>el.getBoundingClientRect().width*devicePixelRatio') > before
    page.evaluate('resumeImages()')
    frames(page)
    assert check_bitmap(canvas)>before
    assert not errors, errors
    image.dispose()
    page.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('targets', nargs='*')
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets or ['edge']:
            with isolated(pw, target, args.dist.resolve()) as (ctx, url):
                page, errors = open_page(ctx, url)
                populate(page)
                folder_history(page)
                folder_drag(page)
                keyboard_return(page)
                pointer_return(page)
                resize_cards(page)
                if target != 'firefox':
                    drag_between_displays(page)
                assert not errors, errors
                if target != 'extension':
                    with ctx.browser.new_context(device_scale_factor=1.5, offline=True,
                                                 reduced_motion='reduce') as high_density:
                        reverse_density(high_density, url)
            print(target, 'virtual bookmark cards OK')
