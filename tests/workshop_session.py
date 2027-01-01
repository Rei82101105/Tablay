"""Reproduce editing, filtering, keyboard and import edge cases in a fresh tab."""
import sys
from tile_workshop import ROOT, expect, art, start, isolated, open_page, sync_playwright, RING


def one(p):
    """Filtering to one tile and changing it must never touch the other 20."""
    w = start(p)
    expect(w.locator('.picked')).to_have_count(0)
    expect(w.locator('#exact')).to_be_enabled()
    w.locator('#filter').fill('YouTube')
    expect(w.locator('.card')).to_have_count(1)
    w.locator('#size').press('ArrowRight')
    expect(w.locator('.picked')).to_have_count(1)
    w.locator('#apply').click()
    expect(w).not_to_be_visible()
    assert list(art(p)['items']) == ['youtube.com']
    w = start(p)
    w.locator('#scope').select_option('applied')
    expect(w.locator('.picked')).to_have_count(0)
    expect(w.locator('#restore')).to_be_visible()
    expect(w.locator('#apply')).to_have_text('已应用')
    expect(w.locator('#apply')).to_be_disabled()
    w.locator('#restore').click()
    expect(w).not_to_be_visible()
    assert not art(p)
    p.keyboard.press('Control+z')
    assert list(art(p)['items']) == ['youtube.com']
    p.keyboard.press('Control+z')
    assert not art(p)


def filtering(p):
    w = start(p)
    w.locator('#exact').click()
    count = w.locator('.picked').count()
    assert count > 2
    w.locator('#filter').fill('github')
    expect(w.locator('#outside')).to_be_visible()
    expect(w.locator('#outside')).to_contain_text(str(count-1))
    w.locator('#outside').click()
    expect(w.locator('#scope')).to_have_value('checked')
    expect(w.locator('.card')).to_have_count(count)
    w.locator('#filter').fill('no-matches.invalid')
    expect(w.locator('#emptyEditor')).to_be_visible()
    expect(w.locator('#reviewPicks img')).to_have_count(4)
    expect(w.locator('#reviewPicks')).to_contain_text(str(count))
    expect(w.locator('#outside')).to_contain_text(str(count))
    w.locator('#reviewPicks').click()
    expect(w.locator('.card')).to_have_count(count)
    expect(w.locator('.card button').first).to_be_focused()
    w.locator('#filter').fill('no-matches.invalid')
    w.locator('#filter').press('Escape')
    expect(w.locator('#filter')).to_have_value('')
    expect(w.locator('.card')).to_have_count(count)
    w.locator('#deselect').click()
    expect(w.locator('#scope')).to_have_value('all')
    expect(w.locator('.picked')).to_have_count(0)
    w.locator('#scope').select_option('review')
    expect(w.locator('.card:not(.review)')).to_have_count(0)
    first = w.locator('#domain').text_content()
    w.locator('#brand').fill('github')
    w.locator('#brand').press('Enter')
    # The edited item leaves "review" but its inspector stays available.
    expect(w.locator('.card:not(.review)')).to_have_count(0)
    assert w.locator('#domain').text_content() == first
    expect(w.locator('#outside')).to_be_visible()
    # The inspector can legitimately point outside the filtered gallery.
    # Reversing a second edit must not retarget the next unconfirmed site.
    size = w.locator('#size')
    initial = int(size.input_value())
    size.press('ArrowRight')
    p.keyboard.press('Control+z')
    expect(w.locator('#domain')).to_have_text(first)
    expect(size).to_have_value(str(initial))
    p.keyboard.press('Control+y')
    expect(w.locator('#domain')).to_have_text(first)
    expect(size).to_have_value(str(initial + 1))
    expect(w.locator('.picked')).to_have_count(0)
    expect(w.locator('#outside')).to_contain_text('1')
    w.locator('#close').click()
    assert not art(p)


def history(p):
    w = start(p)
    field = w.locator('#hex')
    original = field.input_value()
    field.fill('5a1f87')
    field.press('Escape')
    expect(field).to_have_value(original)
    expect(w.locator('.picked')).to_have_count(0)
    expect(w.locator('#undo')).to_be_disabled()
    field.fill('zzz')
    field.press('Enter')
    expect(w.locator('#notice.error')).to_be_visible()
    expect(field).to_have_value(original)
    field.fill('123')
    field.press('Enter')
    expect(field).to_have_value('#112233')
    expect(w.locator('.picked')).to_have_count(1)
    w.locator('#undo').click()
    expect(field).to_have_value(original)
    expect(w.locator('.picked')).to_have_count(0)
    w.locator('#redo').click()
    expect(field).to_have_value('#112233')
    w.locator('#exact').click()
    second=w.locator('[aria-label="编辑 youtube.com"]')
    prev=second.locator('img').get_attribute('src')
    w.locator('#paintAll').click()
    assert second.locator('img').get_attribute('src')!=prev
    p.keyboard.press('Control+z')
    expect(second.locator('img')).to_have_attribute('src',prev)
    p.keyboard.press('Control+Shift+z')
    assert second.locator('img').get_attribute('src')!=prev
    w.locator('#import').click()
    w.locator('#urls').fill('example.org hosted.example')
    w.locator('#add').click()
    expect(w.locator('[aria-label="编辑 example.org"]')).to_have_count(1)
    w.locator('#undo').click()
    expect(w.locator('[aria-label="编辑 example.org"]')).to_have_count(0)
    w.locator('#redo').click()
    expect(w.locator('[aria-label="编辑 hosted.example"]')).to_have_count(1)
    w.locator('#close').click()
    assert not art(p)


def inspector(p):
    w = start(p)
    for x,y in [(320,375),(360,600),(690,520),(888,420),(1024,576),(1100,610),(1440,900)]:
        p.set_viewport_size(dict(width=x,height=y))
        w.locator('#filter').focus()
        w.locator('.workspace').evaluate('el=>el.scrollTop=0')
        box = w.locator('#brand')
        box.fill('gi')
        expect(w.locator('#matches')).to_be_visible()
        field=w.locator('.lookup').bounding_box()
        rect=w.locator('#matches').bounding_box()
        a=w.locator('aside').bounding_box()
        work=w.locator('.workspace').bounding_box()
        top=max(work['y'],a['y'])
        bottom=min(work['y']+work['height'],a['y']+a['height'])
        assert field['y']>=top+3 and field['y']+field['height']<=bottom-3,(x,y,field,top,bottom)
        assert rect['y']>=top-1 and rect['y']+rect['height']<=bottom+1,(x,y,rect,top,bottom)
        assert rect['height']>=104,(x,y,rect)
        # The last row of the popup must be completely legible on open.
        assert w.locator('#matches').evaluate("""m=>{
            const bottom=m.getBoundingClientRect().top+m.clientTop+m.clientHeight
            return [...m.children].every(item=>{
                const r=item.getBoundingClientRect()
                return r.top>=bottom-1||r.bottom<=bottom+1
            })
        }"""),(x,y,rect)
        box.press('Escape')
        expect(w.locator('#matches')).not_to_be_visible()
        expect(w).to_be_visible()
    w.locator('#brand').fill('GitHub')
    w.locator('#brand').press('ArrowDown')
    p.keyboard.press('Enter')
    expect(w.locator('#matches')).to_be_hidden()
    w.locator('#brand').fill('g')
    p.keyboard.press('Tab')
    expect(w.locator('#clearBrand')).to_be_focused()
    p.keyboard.press('Tab')
    expect(w.locator('#matches')).to_be_hidden()
    expect(w.locator('#cached')).to_be_focused()
    w.locator('#export').click()
    w.locator('#svg').focus()
    p.keyboard.press('Tab')
    expect(w.locator('#formats')).to_be_hidden()
    expect(w.locator('#apply')).to_be_focused()
    w.locator('#close').click()


def keyboard(p):
    w=start(p)
    first=w.locator('.card button').first
    first.focus()
    p.keyboard.press('ArrowRight')
    second=w.locator('.card button').nth(1)
    expect(second).to_be_focused()
    expect(w.locator('.picked')).to_have_count(0)
    p.keyboard.press('Space')
    expect(w.locator('.picked')).to_have_count(1)
    p.keyboard.press('Shift+ArrowRight')
    p.keyboard.press('Shift+ArrowRight')
    expect(w.locator('.picked')).to_have_count(3)
    p.keyboard.press('Shift+ArrowLeft')
    expect(w.locator('.picked')).to_have_count(2)
    p.keyboard.press('End')
    expect(w.locator('.card button').last).to_be_focused()
    p.keyboard.press('Home')
    expect(first).to_be_focused()
    p.keyboard.press('ArrowDown')
    assert w.locator('.card button:focus').bounding_box()['y'] > first.bounding_box()['y']
    p.keyboard.press('ArrowUp')
    expect(first).to_be_focused()
    p.keyboard.press('Control+a')
    expect(w.locator('.picked')).to_have_count(21)
    w.locator('#deselect').click()
    expect(w.locator('#guide')).to_be_visible()
    # A name click changes the selection. Keyboard focus must not be
    # trapped behind forty more tab stops in a gallery of suggestions.
    first.focus()
    p.keyboard.press('Tab')
    p.keyboard.press('Tab')
    expect(w.locator('#auto')).to_be_focused()
    w.locator('#close').click()


def keyboard_edits(p):
    w = start(p)
    brand = w.locator('#brand')
    original = w.locator('#method').text_content()
    # Enter can accept either the first match or a keyboard-highlighted one.
    # Closing the results should not leave focus on a hidden result button.
    for highlight in [False, True]:
        brand.fill('apple')
        if highlight:
            p.keyboard.press('ArrowDown')
        p.keyboard.press('Enter')
        expect(brand).to_be_focused()
        expect(w.locator('#method')).to_contain_text('Apple')
        p.keyboard.press('Control+z')
        expect(w.locator('#method')).to_have_text(original)
        p.keyboard.press('Control+y')
        expect(w.locator('#method')).to_contain_text('Apple')
        p.keyboard.press('Control+z')
    # Undo restores the search and removes the focused card. Keep keyboard
    # history working across the change, including the previous preview.
    w.locator('#filter').fill('youtube')
    w.locator('#size').press('ArrowRight')
    w.locator('#clearFilter').click()
    w.locator('[aria-label="编辑 github.com"]').click()
    p.keyboard.press('Control+z')
    expect(w.locator('#filter')).to_have_value('youtube')
    expect(w.locator('#domain')).to_contain_text('youtube.com')
    expect(w.locator('[aria-label="编辑 youtube.com"]')).to_be_focused()
    p.keyboard.press('Control+y')
    expect(w.locator('#filter')).to_have_value('')
    expect(w.locator('#domain')).to_contain_text('github.com')
    expect(w.locator('[aria-label="编辑 github.com"]')).to_be_focused()
    expect(w.locator('[aria-label="选择 youtube.com"]')).to_be_checked()
    w.locator('#deselect').click()
    # Remove successive items from a filtered list without leaving the grid.
    w.locator('.card input').first.check()
    w.locator('.card input').nth(1).check()
    w.locator('.card input').nth(2).check()
    w.locator('#scope').select_option('checked')
    w.locator('.card input').nth(1).focus()
    for length in (2, 1, 0):
        p.keyboard.press('Space')
        expect(w.locator('.card')).to_have_count(length)
        if length:
            expect(w.locator('.card input').last).to_be_focused()
            expect(w.locator('.card.focused input')).to_be_focused()
    expect(w.locator('#unfilter')).to_be_focused()
    p.keyboard.press('Enter')
    expect(w.locator('.card')).to_have_count(21)
    expect(w.locator('.card button').first).to_be_focused()
    w.locator('#close').click()


def cancel_scan(p):
    w=start(p)
    # Stop during the first decode. Preserve any completed item and let
    # one step undo it. Cancellation never touches the active desktop.
    w.locator('#scan').evaluate("""el=>{
        const end=el.getRootNode().querySelector('#stopScan')
        const pending=new MutationObserver(()=>{
            if(!end.hidden){
                pending.disconnect()
                end.click()
            }
        })
        pending.observe(end,{attributes:true})
        el.click()
    }""")
    expect(w.locator('#notice')).to_contain_text('已停止')
    expect(w.locator('#stopScan')).to_be_hidden()
    expect(w.locator('#scan')).to_be_enabled()
    w.locator('#scan').click()
    expect(w.locator('.workbench')).not_to_have_attribute('aria-busy','true')
    expect(w.locator('#notice')).to_contain_text('描摹')
    w.locator('#close').click()
    assert not art(p)


def theme_and_bounds(p):
    original = p.evaluate("state.uiAccent")
    p.evaluate("""()=>{state.uiAccent={mode:'custom',color:'#008579'};draw()}""")
    w = start(p)
    w.locator('#theme').click()
    expect(w.locator('#hex')).to_have_value('#008579')
    expect(w.locator('.picked')).to_have_count(1)
    w.locator('#exact').click()
    w.locator('#paintAll').click()
    w.locator('#undo').click()
    expect(w.locator('#hex')).to_have_value('#008579')
    # Do not force users to scroll an inspector just to reach the bulk row
    # on common laptops. Use a real traced icon with all controls visible.
    for trace in [False,True]:
        if trace:
            w.locator('#image').set_input_files(dict(name='ring.svg',mimeType='image/svg+xml',buffer=RING))
            expect(w.locator('#method')).to_have_text('图片描摹')
        for x,y in [(1440,900),(1440,700),(1110,686),(1024,600),(1024,576),(768,710)]:
            p.set_viewport_size(dict(width=x,height=y))
            bounds=w.locator('#paintAll').evaluate("""el=>{
              const a=el.closest('aside'),rect=el.getBoundingClientRect(),b=a.getBoundingClientRect()
              return [rect.bottom,b.bottom,a.scrollHeight,a.clientHeight]
            }""")
            assert bounds[0]<=bounds[1]+1,(x,y,trace,bounds)
            expect(w.locator('#paintAll')).to_be_in_viewport()
    for x,y in [(320,520),(360,670),(390,780)]:
        p.set_viewport_size(dict(width=x,height=y))
        title=w.locator('h2').bounding_box()
        close=w.locator('#close').bounding_box()
        assert abs(title['y']-close['y'])<=9,(title,close)
        w.locator('#brand').fill('go')
        w.locator('#clearBrand').click()
        w.locator('#filter').fill('github')
        expect(w.locator('.card').first).to_be_in_viewport()
        w.locator('#clearFilter').click()
        expect(w.locator('#filter')).to_be_focused()
        expect(w.locator('.card').first).to_be_in_viewport()
    p.set_viewport_size(dict(width=1440,height=900))
    w.locator('#close').click()
    p.evaluate("original=>{state.uiAccent=original;draw()}",original)


def direct_edits(p):
    w = start(p)
    # An initial click sets the beginning of a range even without a checkbox.
    w.locator('.card button').nth(4).click()
    w.locator('.card button').nth(8).click(modifiers=['Shift'])
    expect(w.locator('.picked')).to_have_count(5)
    w.locator('#deselect').click()
    w.locator('#image').set_input_files(dict(name='ring.svg',mimeType='image/svg+xml',buffer=RING))
    expect(w.locator('#method')).to_have_text('图片描摹')
    # Capture a change inside the debounce period for retracing.
    w.locator('#fine').evaluate("""el=>{
      el.click()
      const slider=el.getRootNode().querySelector('#size')
      slider.value=+slider.value+2
      slider.dispatchEvent(new Event('input',{bubbles:true}))
      slider.dispatchEvent(new Event('change',{bubbles:true}))
    }""")
    expect(w.locator('#undo')).to_be_enabled()
    w.locator('#undo').click()
    expect(w.locator('#method')).to_have_text('矢量描摹')
    expect(w.locator('#apply')).to_be_enabled()
    w.locator('#undo').click()
    expect(w.locator('#method')).to_have_text('图片描摹')
    w.locator('#close').click()
    w = start(p)
    w.locator('#apply').click()
    expect(w).not_to_be_visible()
    w = start(p)
    w.locator('#hex').fill('672239')
    # The current domain already has artwork. No manual blur/Enter required.
    expect(w.locator('#apply')).to_be_enabled()
    w.locator('#apply').click()
    expect(w).not_to_be_visible()
    assert art(p)['items']['github.com']['bg'].upper()=='#672239'
    w = start(p)
    w.locator('#hex').fill('bad-hex')
    expect(w.locator('#apply')).to_be_disabled()
    w.locator('#hex').press('Enter')
    expect(w.locator('#notice.error')).to_be_visible()
    expect(w).to_be_visible()
    w.locator('#close').click()
    p.keyboard.press('Control+z')
    p.keyboard.press('Control+z')
    assert not art(p)


def quota(p):
    """A failed commit must leave the draft intact and remain retryable."""
    w=start(p)
    w.locator('#filter').fill('github')
    field=w.locator('#hex')
    field.fill('98315A')
    field.press('Enter')
    before=p.evaluate('readDesktop()')
    try:
        p.evaluate("""()=>{
            window.put=Storage.prototype.setItem
            Storage.prototype.setItem=function(key,value){
                if(key===storeKey)throw new DOMException('full','QuotaExceededError')
                return window.put.call(this,key,value)
            }
        }""")
        w.locator('#apply').click()
        expect(w.locator('#notice.error')).to_contain_text('保存失败')
        expect(w.locator('#export')).to_be_enabled()
        expect(field).to_have_value('#98315A')
        assert not art(p) and before==p.evaluate('readDesktop()')
    finally:
        p.evaluate('Storage.prototype.setItem=window.put; delete window.put')
    w.locator('#apply').click()
    expect(w).not_to_be_visible()
    assert art(p)['items']['github.com']['bg'].upper()=='#98315A'
    p.keyboard.press('Control+z')
    assert not art(p)


def long_list(p):
    # A large, local set of domain overrides should not require thousands of
    # images in memory. Filters and range selections still cover the whole data.
    p.evaluate("""()=>{
        window.savedTiles=state.desktopData?.tiles
        const items=Object.fromEntries(Array.from({length:5000},(_,i)=>
          ['demo'+i+'.example',{letter:'A',size:43,bg:'#124875'}]))
        state.desktopData={...state.desktopData,tiles:JSON.stringify({art:{items}})}
        draw()
    }""")
    w = start(p)
    expect(w.locator('#total')).to_contain_text('5021')
    cards=w.locator('.card')
    gallery=w.locator('.list')
    w.locator('.card button').first.focus()
    p.keyboard.press('End')
    expect(w.locator('[aria-label="编辑 demo4999.example"]')).to_be_focused()
    p.keyboard.press('Home')
    expect(w.locator('.card button').first).to_be_focused()
    w.locator('#all').check()
    expect(w.locator('#apply')).to_contain_text('5021')
    for width,height in [(1440,900),(861,644),(506,688),(1440,900)]:
        p.set_viewport_size(dict(width=width,height=height))
        gallery.evaluate('x=>x.scrollTop=x.scrollHeight')
        last=w.locator('[aria-label="选择 demo4999.example"]')
        expect(last).to_be_in_viewport()
        expect(last).to_be_checked()
        assert 1 < cards.count() < 200, cards.count()
        gallery.evaluate('x=>x.scrollTop=x.scrollHeight/2')
        expect(last).to_have_count(0)
        assert gallery.evaluate("""x=>{
            const b=x.getBoundingClientRect()
            return [...x.querySelectorAll('.card')].some(n=>{
                const r=n.getBoundingClientRect()
                return r.top>=b.top&&r.bottom<=b.bottom
            })
        }""")
    w.locator('#scope').select_option('checked')
    gallery.evaluate('x=>x.scrollTop=x.scrollHeight')
    last=w.locator('[aria-label="选择 demo4999.example"]')
    expect(last).to_be_visible()
    last.click()
    expect(last).to_have_count(0)
    expect(w.locator('[aria-label="选择 demo4998.example"]')).to_be_in_viewport()
    w.locator('#filter').fill('demo253.example')
    expect(cards).to_have_count(1)
    expect(w.locator('#outside')).to_contain_text('5019')
    for width in (550,512,481,400,320):
        p.set_viewport_size(dict(width=width,height=704))
        expect(w.locator('#apply')).to_be_in_viewport(ratio=0.99)
        expect(w.locator('#restore')).to_be_in_viewport(ratio=0.99)
        assert w.locator('footer').evaluate('el=>el.scrollWidth<=el.clientWidth+1'),width
        # Filtering down to one card should free space for the inspector.
        expect(w.locator('#preview')).to_be_in_viewport(ratio=0.95)
    w.locator('#export').click()
    expect(w.locator('#download')).to_be_disabled()
    expect(w.locator('#download')).to_contain_text('200')
    expect(w.locator('#svg')).to_be_in_viewport(ratio=0.99)
    p.set_viewport_size(dict(width=1440,height=900))
    w.locator('#close').click()
    p.evaluate("""()=>{
        if(window.savedTiles===undefined)delete state.desktopData.tiles
        else state.desktopData.tiles=window.savedTiles
        draw()
    }""")


def start_menu(p):
    # A workshop may belong to the transient Start menu over another home.
    # Loading someone else's preferences must not dismiss it or drop Undo.
    for home in ('minimal','tablet','directory'):
        p.evaluate("s=>view(s!=='minimal',s)",home)
        p.evaluate("delete state.tileDesktopPinned;state.motion=false;draw()")
        p.locator('#tileStart').click()
        expect(p.locator('#tileStart')).to_have_attribute('aria-pressed','true')
        if home=='directory':
            p.locator('.t-rail [aria-label="全部网站"]').click()
            p.locator('.t-catalog input').fill('github')
        w=start(p)
        w.locator('#filter').fill('github')
        w.locator('#theme').click()
        other=p.context.new_page()
        try:
            other.goto(p.url)
            expect(other.locator('body.painted')).to_be_attached()
            assert other.evaluate('currentStyleId()')==home
            assert other.evaluate('state.motion=true;save()')
            p.bring_to_front()
            w.locator('#apply').click()
            expect(w).not_to_be_visible()
            p.wait_for_function('readDesktop()===saved')
            assert p.evaluate("currentStyleId()")=='tiles',home
            assert p.evaluate("homeStyleId()") == home
            if home=='directory':
                expect(p.locator('.t-catalog')).to_be_visible()
                expect(p.locator('.t-catalog input')).to_have_value('github')
            assert list(art(p)['items'])==['github.com']
            p.keyboard.press('Control+z')
            assert not art(p) and p.evaluate('state.motion')
            p.keyboard.press('Control+y')
            assert list(art(p)['items'])==['github.com']
            p.keyboard.press('Control+z')
            other.wait_for_function('readDesktop()===saved')
            assert not art(other) and other.evaluate('currentStyleId()')==home
            p.locator('#tileStart').click()
            p.wait_for_function('s=>currentStyleId()===s',arg=home)
        finally:
            other.close()
    p.evaluate("async()=>{state.motion=false;await view(true,'tiles')}")


def concurrent(p):
    # A settings write from another tab must not dismiss an unsaved editor,
    # nor be overwritten by applying independent domain edits.
    p.evaluate("state.tileDesktopPinned=true; draw()")
    other = p.context.new_page()
    other.set_default_timeout(5000)
    errors = []
    other.on('pageerror',lambda e: errors.append(str(e)))
    try:
        other.goto(p.url)
        expect(other.locator('body.painted')).to_be_attached()

        def edit(page, site, value):
            w = start(page)
            w.locator('#filter').fill(site)
            field = w.locator('#hex')
            field.fill(value)
            field.press('Enter')
            expect(field).to_have_value('#'+value)
            return w

        # Queue two real Apply operations behind the same writer. The second
        # one must re-read the first one's edit when the queue drains.
        if p.evaluate("!!navigator.locks"):
            first=edit(p,'github','1F447A')
            second=edit(other,'youtube','B9273D')
            other.evaluate("""()=>new Promise(start=>{
                navigator.locks.request('tablay.tiles.artwork',()=>new Promise(finish=>{
                    window.unlockArt=finish
                    start()
                }))
            })""")
            try:
                first.locator('#apply').click()
                second.locator('#apply').click()
                for draft in (first,second):
                    expect(draft.locator('#apply')).to_be_disabled()
                assert not art(p) and not art(other)
            finally:
                other.evaluate("window.unlockArt()")
            for draft in (first,second):
                expect(draft).not_to_be_visible()
            for tab in (p,other):
                tab.wait_for_function("saved===readDesktop()")
                assert set(art(tab)['items'])=={'github.com','youtube.com'}
            # Return to an empty fixture for the independent checks below.
            p.bring_to_front()
            w=start(p)
            w.locator('#scope').select_option('applied')
            w.locator('#all').check()
            w.locator('#restore').click()
            expect(w).not_to_be_visible()
            other.wait_for_function("saved===readDesktop()")
            assert not art(other)

        first = edit(p,'github','8643A4')
        original = other.evaluate('state.motion')
        assert other.evaluate("state.motion=!state.motion; save()")
        second = edit(other,'youtube','93321F')
        second.locator('#apply').click()
        expect(second).not_to_be_visible()
        p.bring_to_front()
        expect(first.locator('#hex')).to_have_value('#8643A4')
        first.locator('#apply').click()
        expect(first).not_to_be_visible()
        for tab in (p, other):
            tab.wait_for_function("saved===readDesktop()")
            items = art(tab)['items']
            assert items['github.com']['bg'].upper() == '#8643A4', items
            assert items['youtube.com']['bg'].upper() == '#93321F', items
            assert tab.evaluate("state.motion") != original

        # The global history captures just our own contribution, on top of
        # the other page's version. Never step back across the source switch.
        p.keyboard.press('Control+z')
        assert set(art(p)['items'])=={'youtube.com'},art(p)
        assert p.evaluate('state.motion') != original
        p.keyboard.press('Control+z')
        assert set(art(p)['items'])=={'youtube.com'}
        p.keyboard.press('Control+y')
        assert set(art(p)['items'])=={'github.com','youtube.com'}
        other.wait_for_function("readDesktop()===saved")

        # Two different edits to one domain remain recoverable via export.
        first = edit(p,'github','227763')
        second = edit(other,'github','923519')
        second.locator('#apply').click()
        expect(second).not_to_be_visible()
        p.bring_to_front()
        first.locator('#apply').click()
        expect(first.locator('#notice.error')).to_contain_text('github.com')
        expect(first.locator('#hex')).to_have_value('#227763')
        expect(first.locator('#export')).to_be_enabled()
        assert art(other)['items']['github.com']['bg'].upper() == '#923519'
        first.locator('#close').click()
        p.wait_for_function('saved===readDesktop()')
        assert art(p) == art(other)
        if not p.evaluate("Core.via"):
            # Never promote a stale draft to another bookmark source.
            first = edit(p,'github','462119')
            other.evaluate("""()=>{const tree={id:'0',children:[{id:'1',title:'收藏夹栏',
                children:[{id:'3',title:'Other',url:'https://example.test'}]}]}
                state=Core.syncToolbar(state,tree,TARGET_INDEX,'another-profile','manual',['tiles']).state
                draw()
            }""")
            expect(first).to_be_visible()
            p.bring_to_front()
            first.locator('#apply').click()
            expect(first.locator('#notice.error')).to_contain_text('来源')
            assert not art(other,'tiles-manual')
            first.locator('#close').click()
            p.wait_for_function("readDesktop()===saved")
            assert p.evaluate("Core.siteSource(state,'tiles')")=='manual'
            assert art(p)['items']['github.com']['bg'].upper() == '#923519'
        assert not errors, errors
    finally:
        other.close()


def run(pw,target):
    with isolated(pw,target,ROOT/'dist') as (ctx,url):
        p,errors=open_page(ctx,url)
        p.evaluate("async()=>{state.motion=false; Core.setEnabled(state,'tiles',true); await view(true,'tiles'); draw()}")
        for fn in (one,filtering,history,inspector,direct_edits,keyboard,keyboard_edits,cancel_scan,theme_and_bounds,quota,long_list,start_menu,concurrent):
            fn(p)
            assert not errors,errors
            print(target,fn.__name__,'OK',flush=True)


if __name__=='__main__':
    with sync_playwright() as pw:
        for t in sys.argv[1:] or ['edge','extension','firefox','via']:
            run(pw,t)
