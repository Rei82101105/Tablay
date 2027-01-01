"""Optional tile desktop in the installed extension and the single-page Via build."""
import sys
from playwright.sync_api import sync_playwright, expect
from integration import ROOT, arrange_tiles, isolated, tile_tool


def fill_alpha(element):
    # Compare the rendered opacity independently of the theme's RGB color
    # and the browser's choice of CSS color serialization.
    return element.evaluate("""el=>{
      const canvas=document.createElement('canvas')
      canvas.width=canvas.height=1
      const ctx=canvas.getContext('2d')
      ctx.fillStyle=getComputedStyle(el).backgroundColor
      ctx.fillRect(0,0,1,1)
      return ctx.getImageData(0,0,1,1).data[3]
    }""")


def folder_motion(p):
    # Sample one transition deterministically, even on a slow test host.
    p.emulate_media(reduced_motion='no-preference')
    p.evaluate("""()=>{state.motion=true}""")
    p.evaluate("""()=>{
      const tile=document.querySelector('.t-board .t-pin[aria-expanded]')
      const preview=tile.querySelector('.is-folder')
      const header=()=>document.querySelector('.t-content .t-header')
      function check(ok,why){if(!ok)throw Error(why)}
      function seek(t){
        for(const a of document.querySelector('.t-board').getAnimations({subtree:true})){
          a.pause()
          a.currentTime=t
        }
      }
      const top=el=>el.getBoundingClientRect().top
      const y=top(preview)
      tile.click()
      const arrow=tile.querySelector('.t-fold')
      check(arrow,'missing collapse arrow')
      const pins=[...document.querySelectorAll('.t-content .t-pin')]
      seek(85)
      check(top(preview)>y+1,'preview should slide down')
      seek(190)
      check(top(pins[0])<top(pins[3]),'right side drops first')
      seek(450)
      check(Math.abs(top(pins[0])-top(pins[3]))<1,'row should settle level')
      check(getComputedStyle(preview).opacity==='0' && getComputedStyle(arrow).opacity==='1','show only chevron')
      check(header().getBoundingClientRect().bottom<=top(pins[0])+1,'header overlaps row')
      tile.click()
      seek(70)
      check(top(preview)>y+1,'preview should rise back')
      const panel=header().parentElement
      check(panel.inert&&getComputedStyle(panel).visibility!=='hidden','close should keep the contents in motion')
      check(+getComputedStyle(panel).opacity>0&&+getComputedStyle(panel).opacity<1,'content should fade while closing')
      tile.click()
      tile.click()
      tile.click()
    }""")
    p.wait_for_timeout(500)
    expect(p.locator('.t-content')).to_have_count(1)
    p.keyboard.press('Escape')
    expect(p.locator('.t-content')).to_have_count(0)
    p.wait_for_timeout(300)
    assert p.evaluate("""()=>document.querySelector('.t-board').getAnimations({subtree:true}).length===0""")
    p.emulate_media(reduced_motion='reduce')
    p.evaluate("""()=>{
       const tile=document.querySelector('.t-board .t-pin[aria-expanded]')
       tile.click()
       if(document.querySelector('.t-board').getAnimations({subtree:true}).length)throw Error('reduced motion')
       tile.click()
       state.motion=false
    }""")


def cards(p,touch):
    board=p.locator('.t-board')
    clock=board.locator('.t-pin[data-card=timeCard]')
    search=board.locator('.t-pin[data-card=searchCard]')
    expect(clock).to_have_count(1)
    expect(search).to_have_count(1)
    assert clock.evaluate("el=>el.parentElement.matches('.t-grid')")
    original=p.evaluate('state.pages')
    def resize(tile,size):
        tile.click(button='right',position={'x':6,'y':6})
        p.click('.t-branch[aria-label=调整大小]')
        p.click('.t-sizes [data-size='+size+']')
        expect(tile).to_have_attribute('data-size',size)
    clock.click()
    p.click('[aria-label=使用夜色时间磁贴]')
    expect(clock.locator('.t-dial')).to_be_visible()
    expect(search.locator('.t-searchcard')).to_have_attribute('data-skin','classic')
    resize(search,'full')
    assert abs(search.bounding_box()['width']-board.locator('.t-grid').first.bounding_box()['width'])<1
    field=search.locator('input')
    field.fill('Tablay')
    field.press('/')
    expect(field).to_have_value('Tablay/')
    p.evaluate("()=>{window.testQueries=[];window.oldSearch=search;search=(id,text)=>testQueries.push([id,text])}")
    field.dispatch_event('keydown',dict(key='Enter',isComposing=True))
    assert p.evaluate('testQueries.length')==0
    field.press('Enter')
    assert p.evaluate("testQueries[0][0]===state.engine && testQueries[0][1]==='Tablay/'")
    expect(search.locator('select')).to_have_count(0)
    search.click(button='right',position={'x':6,'y':6})
    p.click('.t-branch[aria-label=搜索引擎]')
    p.locator('.t-enginelist [role=menuitemradio]').last.click()
    field.press('Enter')
    assert p.evaluate("testQueries[1][0]===Engines.list().at(-1).id && testQueries[1][1]==='Tablay/'")
    p.evaluate("()=>{search=oldSearch}")
    resize(clock,'m')
    expect(field).to_have_value('Tablay/')
    resize(search,'s')
    search.click()
    expect(p.locator('.t-gallery .t-query input')).to_have_value('Tablay/')
    p.keyboard.press('Escape')
    expect(p.locator('.t-gallery')).to_be_hidden()
    resize(search,'w')
    if not touch:
        field.fill('')
        other=board.locator('.t-section').nth(1)
        # The query input keeps focus during a drag. Esc must cancel the
        # move before the native search field handles the key.
        before=p.evaluate('readDesktop()')
        field.hover()
        p.mouse.down()
        target=other.locator('.t-pin').first.bounding_box()
        p.mouse.move(target['x']+28,target['y']+30,steps=6)
        expect(p.locator('.t-ghost')).to_be_visible()
        p.keyboard.press('Escape')
        expect(p.locator('.t-ghost,.t-moving,.t-drop-bar')).to_have_count(0)
        p.mouse.up()
        assert p.evaluate('readDesktop()')==before
        search.drag_to(other.locator('.t-pin').first)
        expect(other.locator('.t-pin').first).to_have_attribute('data-card','searchCard')
        # Four starter groups may wrap into a second row. Aim below the
        # actual last group instead of a fixed pixel inside that group.
        empty=board.locator('.t-column').last
        end=empty.locator('.t-section').last.bounding_box()
        bounds=board.bounding_box()
        clock.drag_to(board,target_position=dict(x=end['x']-bounds['x']+60,y=end['y']+end['height']-bounds['y']+100))
        expect(board.locator('.t-section:has([data-card=timeCard]) .t-pin')).to_have_count(1)
    saved=p.evaluate('JSON.parse(state.desktopData.tiles).groups')
    p.reload()
    expect(clock).to_have_attribute('data-size','m')
    expect(search).to_have_attribute('data-size','w')
    assert p.evaluate('JSON.parse(state.desktopData.tiles).groups')==saved
    assert p.evaluate('state.pages')==original
    clock.click(button='right')
    p.click('.t-menu [role=menuitem]')
    expect(clock).to_have_count(0)
    expect(search).to_have_count(1)
    tile_tool(p,'小组件市场').click()
    offers=p.locator('.t-offer')
    expect(offers).to_have_count(5)
    expect(offers.filter(has_text='天气')).to_have_count(1)
    find=p.locator('.t-market-tools input')
    find.fill('词条')
    expect(offers).to_have_count(1)
    p.click('[aria-label=添加每日一词]')
    find.fill('')
    p.click('[aria-label=添加本周日历]')
    p.click('[aria-label="时间 · 日历"]')
    p.click('[aria-label=添加时间]')
    p.click('[aria-label=添加网页搜索]')
    p.click('[aria-label=已添加]')
    expect(offers).to_have_count(5)
    p.locator('.t-offer[data-type=searchCard]').first.locator('[data-style=night]').click()
    p.locator('.t-offer[data-type=wordCard] .t-locate').click()
    expect(board.locator('[data-card=wordCard]')).to_be_focused()
    expect(search.first.locator('.t-searchcard')).to_have_attribute('data-skin','night')
    expect(search.last.locator('.t-searchcard')).to_have_attribute('data-skin','classic')
    expect(clock.locator('.t-page')).to_be_visible()
    expect(search).to_have_count(2)
    expect(board.locator('.t-week [aria-current=date]')).to_have_count(1)
    word=board.locator('.t-word')
    before=word.text_content()
    board.locator('[data-card=wordCard]').click()
    assert word.text_content()!=before
    p.reload()
    expect(search).to_have_count(2)
    expect(clock.locator('.t-page')).to_be_visible()
    expect(word).to_be_visible()
    expect(search.first.locator('.t-searchcard')).to_have_attribute('data-skin','night')
    expect(search.last.locator('.t-searchcard')).to_have_attribute('data-skin','classic')
    assert search.evaluate_all("els=>els[0].entry.engine!==els[1].entry.engine")
    tile_tool(p,'小组件市场').click()
    p.click('[aria-label=已添加]')
    p.locator('[aria-label=移除网页搜索]').first.click()
    expect(offers).to_have_count(4)
    p.keyboard.press('Escape')
    expect(search).to_have_count(1)
    expect(clock).to_have_count(1)
    assert p.evaluate('state.pages')==original
    # Restore the square grid these drag coordinates and size menus exercise.
    p.evaluate("""async()=>{
      await view(true,'tablet')
      state.desktopData.tiles=JSON.stringify({timeCard:'off',searchCard:'off',sitePreset:'m'})
      await view(true,'tiles')
    }""")
    expect(board.locator('.t-widget')).to_have_count(0)


def geometry(p, touch):
    p.evaluate("""async()=>{
      await view(true,'tablet')
      const make=()=>({uid:Core.uid(),name:'Example',url:'https://example.org/'})
      const folder=n=>({uid:Core.uid(),name:'Folder',items:Array.from({length:n},make)})
      state.pages=Array.from({length:12},()=>folder(10))
      const first=state.pages[0].items
      first[1]=folder(11)
      first[1].items[0]=folder(2)
      first[2]=folder(4)
      state.desktopData.tiles=JSON.stringify({timeCard:'off',searchCard:'off',sitePreset:'m'})
      await view(true,'tiles')
    }""")
    root=p.locator('.t-board')
    group=root.locator('.t-section').first
    pins=group.locator(':scope > .t-grid > .t-pin')
    folder=pins.nth(1)
    preview=folder.locator('.is-folder i')
    expect(preview).to_have_count(9)
    assert preview.evaluate_all("""a=>['x','y'].every(k=>
        new Set(a.map(el=>Math.round(el.getBoundingClientRect()[k]))).size===3)""")
    expect(pins.nth(2).locator('.is-folder i')).to_have_count(4)
    scroller=p.locator('.t-scroll')
    assert scroller.evaluate('s=>s.scrollWidth===s.clientWidth && s.scrollHeight>s.clientHeight')
    other=root.locator('.t-column').nth(1)
    below=root.locator('.t-column').first.locator('.t-section').nth(1)

    def y(el):
        return el.bounding_box()['y']

    def check_layout():
        assert root.evaluate("""b=>[...b.querySelectorAll('.t-grid')].every(grid=>{
          const rectangles=[...grid.children].map(c=>c.getBoundingClientRect())
          return rectangles.every((a,i)=>rectangles.slice(i+1).every(r=>
             r.top>=a.bottom || r.bottom<=a.top || r.left>=a.right || r.right<=a.left))
        })""")

    same,following,later=y(pins.nth(3)),y(pins.nth(4)),y(below)
    if not touch:
        adjacent=y(other)
    folder.click()
    area=group.locator('.t-content')
    expect(area).to_be_visible()
    delta=area.bounding_box()['height']+4
    assert abs(y(pins.nth(3))-same)<1 and abs(y(pins.nth(4))-following-delta)<1
    assert abs(y(below)-later-delta)<1 and (touch or abs(y(other)-adjacent)<1)
    check_layout()
    area.locator('.t-pin').first.click()
    expect(area.locator('.t-pin')).to_have_count(2)
    check_layout()
    p.keyboard.press('Escape')
    expect(area.locator('.t-pin')).to_have_count(11)
    p.keyboard.press('Escape')
    assert abs(y(below)-later)<1
    folder_motion(p)
    for i,size in [(0,'l'),(4,'w'),(5,'s')]:
        pins.nth(i).click(button='right')
        p.click('.t-branch[aria-label=调整大小]')
        p.click('.t-sizes [data-size='+size+']')
    folder.click()
    check_layout()
    for width in (2002,1440,810,390,320):
        p.set_viewport_size(dict(width=width,height=1107 if width==2002 else 844))
        p.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())))')
        expect(area).to_be_visible()
        assert scroller.evaluate('s=>s.scrollWidth===s.clientWidth')
        assert root.evaluate("""b=>b.lastChild.getBoundingClientRect().right>=b.getBoundingClientRect().right-2"""),width
        if width==2002:
            assert abs(folder.bounding_box()['width']-100)<1
            assert pins.first.locator('.t-mark').bounding_box()['width']==32
        check_layout()
    p.keyboard.press('Escape')
    scroller.evaluate('s=>s.scrollTop=s.scrollHeight')
    assert scroller.evaluate('s=>s.scrollTop>0')
    scroller.evaluate('s=>s.scrollTop=0')
    p.set_viewport_size(dict(width=390 if touch else 1440,height=844))
    p.click('.t-rail [aria-label=设置]')
    expect(p.locator('.t-size')).to_be_hidden()
    p.select_option('select[aria-label=磁贴大小]',label='手动')
    length=p.locator('.t-size input')
    length.press('Home')
    assert abs(folder.bounding_box()['width']-48)<1
    length.press('End')
    assert abs(folder.bounding_box()['width']-int(length.input_value()))<1
    check_layout()
    p.select_option('select[aria-label=磁贴大小]',label='自适应')
    icon=pins.first.locator('.t-mark')
    normal=icon.bounding_box()['width']
    side=folder.bounding_box()['width']
    p.locator('.t-scale input').press('End')
    assert icon.bounding_box()['width']>normal and folder.bounding_box()['width']==side
    p.select_option('select[aria-label=磁贴背景]',label='显示壁纸')
    expect(p.locator('.tileHome')).to_have_attribute('data-tile-background','wallpaper')
    shade=p.locator('.t-shade input')
    expect(shade).to_have_value('80')
    shade.press('Home')
    p.click('#studioClose')
    p.reload()
    expect(p.locator('.tileHome.is-clear')).to_be_visible()
    assert p.evaluate("getComputedStyle(document.querySelector('#shade')).opacity==='0'")
    assert p.evaluate("()=>{const d=JSON.parse(state.desktopData.tiles);return d.auto&&d.scale===160&&d.shade===0}")
    assert icon.bounding_box()['width']>normal
    check_layout()
    # The library and its letter index keep the default wash across the
    # entire viewport. Only the pinned view follows the opacity slider.
    def check_wash(n):
        alpha=fill_alpha(p.locator('.tileHome'))
        assert abs(alpha-n*255/100)<=1, (n,alpha)
        for selector in ('.t-rail','.t-scroll','.t-catalog','.t-results','.t-keys'):
            expect(p.locator(selector)).to_have_css('background-color','rgba(0, 0, 0, 0)')

    check_wash(0)
    p.click('.t-rail [aria-label=全部网站]')
    check_wash(80)
    expect(p.locator('#shade')).to_have_css('opacity','1')
    p.locator('.t-initial').first.click()
    check_wash(80)
    p.keyboard.press('Escape')
    p.click('.t-rail [aria-label=已固定]')
    check_wash(0)
    expect(p.locator('#shade')).to_have_css('opacity','0')
    p.click('.t-rail [aria-label=设置]')
    reset=p.locator('.t-shade').get_by_role('button',name='恢复默认')
    expect(reset).to_be_enabled()
    assert reset.evaluate("""el=>{
        const row=el.parentElement,button=el.getBoundingClientRect()
        const value=row.querySelector('output').getBoundingClientRect()
        const slider=row.querySelector('input').getBoundingClientRect()
        return row.scrollWidth<=row.clientWidth+1&&slider.right<=value.left&&
            button.right<slider.left&&slider.left-button.right<=15&&slider.width>=64&&
            Math.abs(row.getBoundingClientRect().right-value.right)<2
    }"""), 'reset belongs next to the left end of the slider, percentage on the right'
    before=p.evaluate('JSON.parse(state.desktopData.tiles)')
    reset.click()
    expect(shade).to_have_value('80')
    expect(p.locator('.t-shade output')).to_have_text('80%')
    expect(reset).to_be_disabled()
    check_wash(80)
    assert p.evaluate('JSON.parse(state.desktopData.tiles)')==dict(before,shade=80)
    p.click('#studioClose')
    p.reload()
    expect(p.locator('.tileHome')).to_be_visible()
    check_wash(80)
    assert p.evaluate('JSON.parse(state.desktopData.tiles)')==dict(before,shade=80)
    p.click('.t-rail [aria-label=设置]')
    for n in (20,41,42,80):
        shade.evaluate("""(el,n)=>{
          el.value=n
          el.dispatchEvent(new Event('input',{bubbles:true}))
        }""",n)
        check_wash(n)
    shade.dispatch_event('change')
    p.click('#studioClose')


def disband_and_drag(p,touch):
    p.evaluate("""async()=>{
      await view(true,'tablet')
      const site=name=>({uid:Core.uid(),name,url:'https://example.org/'+name})
      const folder=(name,...items)=>({uid:Core.uid(),name,items})
      state.pages=[
       folder('Page',site('A'),folder('Outer',folder('Empty'),folder('Pair',site('B'),site('C')),site('D')),folder('Blank'),site('E')),
       folder('Other',site('F'),site('G'))
      ]
      state.desktopData.tiles=JSON.stringify({timeCard:'off',searchCard:'off',sitePreset:'m'})
      await view(true,'tiles')
    }""")
    original=p.evaluate('state.pages')
    def tile(name):
        return p.locator('.t-board .t-pin[aria-label="'+name+'"]')
    def disband(name):
        tile(name).click(button='right')
        expect(p.locator('#deskMenu')).to_be_hidden()
        p.click('.t-menu [aria-label=解散文件夹]')
        expect(tile(name)).to_have_count(0)
    tile('Outer').click()
    disband('Empty')
    expect(p.locator('.t-content .t-pin')).to_have_count(2)
    disband('Pair')
    expect(p.locator('.t-content .t-pin')).to_have_count(3)
    p.evaluate("async()=>{await view(true,'tablet');await view(true,'tiles')}")
    tile('Outer').click()
    expect(tile('B')).to_be_visible()
    expect(tile('Empty')).to_have_count(0)
    expect(tile('Pair')).to_have_count(0)
    p.keyboard.press('Escape')
    disband('Outer')
    disband('Blank')
    assert p.locator('.t-section').first.locator('.t-pin').evaluate_all("els=>els.map(el=>el.getAttribute('aria-label'))")==list('ABCDE')
    assert p.evaluate('state.pages')==original
    if touch:return
    target=tile('G').bounding_box()
    tile('A').hover()
    p.mouse.down()
    p.mouse.move(target['x']+15,target['y']+20,steps=6)
    bar=p.locator('.t-drop-bar')
    # In-grid moves now preview the actual free slot. Only a split gets a bar.
    expect(bar).to_be_hidden()
    expect(p.locator('.t-ghost')).to_be_visible()
    expect(tile('G')).to_have_css('outline-style','none')
    expect(p.locator('.t-target')).to_be_visible()
    moved=tile('G').bounding_box()
    assert abs(target['x']-moved['x'])+abs(target['y']-moved['y'])>25
    p.keyboard.press('Escape')
    p.mouse.up()
    expect(bar).to_have_count(0)
    expect(p.locator('.t-moving,.t-ghost,.t-target')).to_have_count(0)
    expect(p.locator('.t-section').first.locator('.t-pin')).to_have_count(5)
    # A group drag carries the title and grip only. Both layers use the same accent.
    home=p.locator('.tileHome')
    home.evaluate("el=>el.style.setProperty('--accent','#9148cb')")
    head=p.locator('.t-head').first
    for handle in ('.t-header','.t-grip'):
        head.hover()
        head.locator(handle).hover()
        grab=head.locator(handle).bounding_box()
        dy=grab['y']+grab['height']/2-head.bounding_box()['y']
        p.mouse.down()
        p.mouse.move(target['x']+15,target['y']+20,steps=5)
        floating=p.locator('.t-group-ghost')
        expect(floating).to_have_text('Page')
        expect(floating.locator('.t-pin,.t-grid,img')).to_have_count(0)
        expect(floating.locator('.t-grip')).to_be_visible()
        for dimension in ('width','height'):
            assert abs(floating.bounding_box()[dimension]-head.bounding_box()[dimension])<1
        expect(bar).to_have_css('background-color','rgb(145, 72, 203)')
        assert floating.evaluate("el=>getComputedStyle(el).backgroundColor!=='rgb(255, 255, 255)'")
        marker=bar.bounding_box()
        p.mouse.move(marker['x']+50,marker['y']+12)
        ghost=floating.bounding_box()
        assert abs(ghost['y']+dy-marker['y']-12)<1.5, (ghost,marker,dy)
        p.keyboard.press('Escape')
        p.mouse.up()
        expect(p.locator('.t-moving,.t-ghost,.t-drop-bar')).to_have_count(0)
    home.evaluate("el=>el.style.removeProperty('--accent')")
    # Split off a tile in the second lane, not the next round-robin lane.
    p.set_viewport_size(dict(width=1900,height=890))
    lanes=p.locator('.t-column')
    expect(lanes).to_have_count(2)
    def drop_below(name,lane):
        box=lanes.nth(lane).bounding_box()
        tile(name).hover()
        p.mouse.down()
        p.mouse.move(box['x']+75,box['y']+box['height']+100,steps=8)
        expect(p.locator('.t-scroll .t-new')).to_have_count(0)
        marker=bar.bounding_box()
        assert abs(marker['x']-box['x'])<1 and marker['y']>=box['y']+box['height']
        p.mouse.up()
        expect(bar).to_have_count(0)
        assert abs(tile(name).bounding_box()['x']-marker['x'])<1
    drop_below('A',1)
    expect(lanes).to_have_count(2)
    expect(lanes.nth(1).locator('.t-section')).to_have_count(2)
    drop_below('A',0)
    expect(lanes.first.locator('.t-section')).to_have_count(2)
    expect(lanes.nth(1).locator('.t-section')).to_have_count(1)
    p.evaluate("async()=>{await view(true,'tablet');await view(true,'tiles')}")
    expect(lanes.first.locator('.t-section').last.locator('[aria-label=A]')).to_be_visible()
    assert p.evaluate('state.pages')==original


def library(p,touch):
    p.evaluate("""async()=>{
      await view(true,'tablet')
      const link=(name,url,hidden=false)=>({uid:Core.uid(),name,url,hidden})
      const folder=(...items)=>({uid:Core.uid(),name:'Folder',items})
      const sites=Array.from('ABCDEFGHIJKLMNOPQRSTUVWYZ',name=>link(name+' Site','https://example.org/'+name))
      state.pages=[folder(
        folder(...sites.slice(0,9)),folder(...sites.slice(9),folder(
         link('Google 学术','https://scholar.google.com'),
         link('another name','https://www.example.org/A/?utm_campaign=ref'),
         link('百分百','https://example.org/C?q=1'),
         link('中文','https://example.org/C?q=2'),
         link('7-Zip','https://example.org/7'),
         link('@Test','https://example.org/at'),
         link('Xinvisible','https://example.org/hidden',true)
        )))]
      state.pages[0].items.push({...folder(link('Xsecret','https://example.org/secret')),hidden:true})
      delete state.desktopData.tiles
      await view(true,'tiles')
    }""")
    original=p.evaluate('state.pages')
    p.click('.t-rail [aria-label=全部网站]')
    rows=p.locator('.t-row')
    expect(rows).to_have_count(30)
    expect(p.locator('.t-row .is-folder')).to_have_count(0)
    groups=p.locator('.t-initial')
    assert groups.all_text_contents()==list('&#ABCDEFGHIJKLMNOPQRSTUVWYZ')
    expect(p.locator('.t-letter:has([aria-label="B"])')).to_contain_text('百分百')
    expect(p.locator('.t-letter:has([aria-label="Z"])')).to_contain_text('中文')
    scroller=p.locator('.t-scroll')
    viewport=p.viewport_size
    for width in (320,390,498,570,820,1180):
        p.set_viewport_size(dict(width=width,height=820))
        p.evaluate('()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))')
        columns=p.locator('.t-links').first.evaluate("el=>getComputedStyle(el).gridTemplateColumns.split(' ').length")
        results=p.locator('.t-results').bounding_box()
        search=p.locator('.t-catalog input').bounding_box()
        if width<=570:
            assert columns==1
            assert abs(results['x']-search['x'])<1 and abs(results['width']-search['width'])<1
            assert abs(results['width']-p.locator('.t-catalog').bounding_box()['width'])<1
        else:
            assert columns>=2 and search['width']==460
            assert results['width']<=columns*280+64
        assert scroller.evaluate('el=>el.scrollWidth===el.clientWidth')
    p.set_viewport_size(viewport)
    def hit(el):
        el.tap() if touch else el.click()
    hit(groups.first)
    keys=p.locator('.t-keys button')
    expect(keys).to_have_count(30)
    expect(p.locator('.t-keys [aria-label=X]')).to_be_disabled()
    hit(p.locator('.t-keys [aria-label=G]'))
    target=p.locator('.t-initial[aria-label=G]')
    expect(target).to_be_focused()
    assert abs(target.bounding_box()['y']-18)<1
    hit(target)
    p.keyboard.press('Escape')
    assert abs(target.bounding_box()['y']-18)<1
    hit(target)
    hit(p.locator('.t-keys [aria-label=Z]'))
    last=p.locator('.t-chosen')
    expect(last).to_have_text('Z')
    expect(last).to_be_in_viewport()
    hit(last)
    p.keyboard.press('A')
    expect(p.locator('.t-chosen')).to_have_text('A')
    p.fill('.t-catalog input','another name')
    expect(rows).to_have_count(1)
    expect(rows.first).to_contain_text('A Site')
    hit(groups.first)
    expect(p.locator('.t-keys button:enabled')).to_have_count(1)
    hit(p.locator('.t-keys [aria-label=A]'))
    expect(rows.locator('button')).to_have_count(0)
    menu=p.locator('.t-menu')
    def context():
        if touch:
            rows.first.evaluate("""b=>{
              b.dispatchEvent(new PointerEvent('pointerdown',{pointerType:'touch',isPrimary:true}))
            }""")
            p.wait_for_timeout(500)
            rows.first.dispatch_event('pointerup')
        else:
            rows.first.click(button='right',position={'x':18,'y':18})
        expect(menu).to_be_visible()
        expect(p.locator('#deskMenu')).to_be_hidden()
        expect(menu).to_have_css('border-radius','11px')
        assert menu.evaluate("""e=>{
            const r=e.getBoundingClientRect()
            return r.left>=0 && r.top>=0 && r.right<=innerWidth && r.bottom<=innerHeight
        }""")
    context()
    add=menu.get_by_text('固定到“开始”屏幕',exact=True)
    remove=menu.get_by_text('从“开始”屏幕取消固定',exact=True)
    hit(add)
    expect(menu).to_be_hidden()
    expect(p.locator('.t-catalog input')).to_have_value('another name')
    context()
    hit(remove)
    rows.first.focus()
    p.keyboard.press('Shift+F10')
    expect(add.locator('..')).to_be_focused()
    p.keyboard.press('ArrowDown')
    expect(menu.locator('button').nth(1)).to_be_focused()
    p.keyboard.press('Escape')
    expect(rows.first).to_be_focused()
    context()
    hit(add)
    context()
    expect(remove).to_be_visible()
    p.keyboard.press('Escape')
    assert p.evaluate('state.pages')==original
    p.fill('.t-catalog input','Xinvisible')
    expect(rows).to_have_count(0)
    p.fill('.t-catalog input','')
    p.click('.t-rail [aria-label=设置]')
    p.select_option('select[aria-label=每行网站]','2')
    p.select_option('select[aria-label=排列方式]',label='靠左')
    p.click('#studioClose')
    expect(p.locator('.t-results')).to_be_visible()
    assert p.evaluate("JSON.parse(state.desktopData.tiles).left")
    assert p.locator('.t-links').first.evaluate("e=>getComputedStyle(e).gridTemplateColumns.split(' ').length")==(1 if touch else 2)
    assert scroller.evaluate('s=>s.scrollWidth===s.clientWidth')
    p.click('.t-rail [aria-label=已固定]')
    expect(p.locator('.t-pin[aria-label="A Site"]')).to_have_count(1)


def tile_names(p,touch):
    # A legacy layout could contain labels:false even without a user choice.
    p.evaluate("""async()=>{
      await view(true,'tablet')
      const make=(name,i)=>({uid:Core.uid(),name,url:'https://example.org/'+i})
      const items=['小磁贴','DeepSeek Harness','宽磁贴名称','大磁贴名称','长名称测试用于验证磁贴中英文混排与自动省略'].map(make)
      items.push({uid:Core.uid(),name:'学习资料文件夹',items:Array.from({length:9},(_,i)=>make('资料'+i,20+i))})
      state.pages=[{uid:Core.uid(),items}]
      state.page=0
      const pins=items.map((x,i)=>({uid:x.uid,size:['s','m','w','l','m','m'][i]}))
      state.desktopData.tiles=JSON.stringify({labels:false,timeCard:'off',searchCard:'off',groups:[{pins}]})
      await view(true,'tiles')
    }""")
    def check(align):
        assert p.evaluate("""align=>Array.from(document.querySelectorAll('.t-board .t-pin')).every(b=>{
          const label=b.querySelector('.t-label')
          if(b.dataset.size==='s')return !label&&!!b.title
          if(!label||label.textContent!==b.title||getComputedStyle(label).textAlign!==align)return false
          const text=label.getBoundingClientRect(),icon=b.querySelector('.t-mark').getBoundingClientRect(),tile=b.getBoundingClientRect()
          return text.height>0&&text.bottom<=tile.bottom&&text.left>=tile.left&&text.right<=tile.right&&
            icon.top>=tile.top-.5&&icon.bottom<=text.top+.5
        })""",align)
    check('left')
    p.locator('.t-pin[aria-expanded]').click()
    expect(p.locator('.t-content .t-label')).to_have_count(9)
    check('left')
    p.click('.t-rail [aria-label=设置]')
    p.select_option('select[aria-label=名称对齐]',label='居中')
    p.click('#studioClose')
    expect(p.locator('.t-content')).to_be_visible()
    check('center')
    p.click('.t-rail [aria-label=设置]')
    p.locator('input[aria-label=图标下方的名称]').uncheck()
    p.click('#studioClose')
    expect(p.locator('.t-label')).to_have_count(0)
    p.reload()
    expect(p.locator('.t-pin[data-size=s]')).to_be_visible()
    expect(p.locator('.t-label')).to_have_count(0)
    p.click('.t-rail [aria-label=设置]')
    p.locator('input[aria-label=图标下方的名称]').check()
    p.select_option('select[aria-label=磁贴大小]',label='手动')
    p.locator('.t-scale input').press('End')
    p.locator('.t-size input').press('Home')
    p.click('#studioClose')
    check('center')
    p.reload()
    expect(p.locator('.t-label').first).to_be_visible()
    check('center')
    if not touch:
        p.evaluate("""async()=>{
          await view(true,'tablet')
          const bar={id:'1',children:[{id:'203',title:'导入的名称',url:'https://example.org/saved'}]}
          state=Core.importToolbar(state,{children:[bar]},TARGET_INDEX).state
          const page=state.pages.find(x=>x.toolbar)
          const pins=[{uid:page.items[0].uid,size:'m'}]
          state.desktopData.tiles=JSON.stringify({timeCard:'off',searchCard:'off',groups:[{pins}]})
          await view(true,'tiles')
        }""")
        expect(p.locator('.t-label')).to_have_text('导入的名称')
        p.evaluate("""()=>{const page=state.pages.find(x=>x.toolbar);editItem(page,page.items[0])}""")
        p.fill('#title','修改后的名称')
        p.click('#ok')
        expect(p.locator('.t-label')).to_have_text('修改后的名称')
        p.reload()
        expect(p.locator('.t-label')).to_have_text('修改后的名称')


def independent_folders(p):
    p.evaluate("""async()=>{
      await view(true,'tablet')
      const site=name=>({uid:Core.uid(),name,url:'https://test.example/'+name})
      const a=site('Alpha'),b=site('Bravo'),c=site('Charlie'),d=site('Delta')
      const inner={uid:Core.uid(),name:'子组',items:[c]}
      const folder={uid:Core.uid(),name:'常用资料',items:[a,b,inner]}
      const root={uid:Core.uid(),items:[folder,d]}
      state.pages=[root]
      state.page=0
      delete state.otherDesktop
      delete state.home
      state.placements=[]
      state.desktopData.tiles=JSON.stringify({timeCard:'off',searchCard:'off',
        groups:[{name:'保留',pins:[{uid:folder.uid},{uid:d.uid},{uid:b.uid,size:'w'}]}]})
      state.showLabels=false
      state.snapGrid=true
      state.iconStyle='glass'
      Core.setTileHidden(a,'tablet',true)
      Core.setTileHidden(folder,'tablet',true)
      await view(true,'tiles')
    }""")
    p.locator('.t-pin[aria-expanded]').click()
    expect(p.locator('.t-content .t-label')).to_have_text(['Alpha','Bravo','子组'])
    p.keyboard.press('Escape')
    p.evaluate("""async()=>{
      await view(true,'tablet')
      const f=current().items[0]
      f.items.reverse()
      await view(true,'directory')
    }""")
    assert p.evaluate("current().items[0].items.map(x=>x.name)")==['Alpha','Bravo','子组']
    assert p.evaluate("!document.body.classList.contains('hideLabels') && document.body.dataset.iconStyle==='soft'")
    p.evaluate("settings('full')")
    p.click('#unhide')
    p.get_by_role('button',name='恢复常用资料').click()
    p.click('#undoRestore')
    p.click('#studioClose')
    p.evaluate("""async()=>{
      current().items.reverse()
      current().items[1].name='导航专用'
      await view(true,'tiles')
    }""")
    p.locator('.t-pin[aria-expanded]').click()
    expect(p.locator('.t-content .t-label')).to_have_text(['Alpha','Bravo','子组'])
    p.keyboard.press('Escape')
    before=p.evaluate('state.pages')
    p.click('.t-rail [aria-label=设置]')
    start=p.get_by_role('button',name='将文件夹转为分组')
    start.click()
    p.get_by_role('button',name='取消',exact=True).click()
    assert p.evaluate('JSON.parse(state.desktopData.tiles).groups.length')==1
    for _ in range(2):
        start.click()
        p.get_by_role('button',name='确认转换').click()
    p.click('#studioClose')
    p.reload()
    expect(p.locator('.t-board .t-pin')).to_have_count(4)
    expect(p.locator('.t-pin[aria-expanded]')).to_have_count(0)
    expect(p.locator('.t-pin[data-size=w] .t-label')).to_have_text('Bravo')
    assert p.evaluate('JSON.parse(state.desktopData.tiles).groups.map(g=>g.name)')==['保留','常用资料','子组']
    assert p.evaluate('state.pages')==before
    p.evaluate("""async()=>{
      await view(true,'directory')
      if(current().items[1].name!=='导航专用')throw Error('lost directory order')
      current().items[1].items.shift()
      await view(true,'tiles')
    }""")
    expect(p.locator('.t-board .t-pin')).to_have_count(3)
    p.click('[aria-label=全部网站]')
    expect(p.locator('.t-results .t-row')).to_have_count(3)
    p.evaluate("()=>view(true,'tablet')")
    assert p.evaluate("current().items[0].items.map(x=>x.name)")==['子组','Bravo']
    assert p.evaluate("current().items[0].hidden")=='tablet'
    assert p.evaluate("document.body.classList.contains('hideLabels') && document.body.dataset.iconStyle==='glass'")
    # Windows shows native marks but must not replace the phone preference.
    p.evaluate("settings('full')")
    style=p.locator('select[name=snapGrid]')
    for name,value in [('Windows 桌面','native'),('手机桌面','glass')]:
        style.select_option(label=name)
        expect(p.locator('body')).to_have_attribute('data-icon-style',value)
        assert p.evaluate("state.iconStyle==='glass' && document.body.classList.contains('hideLabels')")
    p.click('#studioClose')


def check(ctx, url, touch):
    p = ctx.pages[0] if ctx.pages else ctx.new_page()
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.set_default_timeout(4500)
    p.goto(url)
    p.wait_for_function('ready')
    # Exercise an existing user's explicit two-line preference through
    # disable/enable. The fresh mixed starter board is covered in tile_mixed.
    p.evaluate("""async()=>{
        state.motion=false
        Core.setEnabled(state,'tiles',false)
        await view(true,'tablet')
        state.desktopData={...state.desktopData,tiles:JSON.stringify({sitePreset:'full'})}
        settings('plugins')
    }""")
    original = p.evaluate('state.pages')
    assert not p.evaluate("enabled('tiles')")
    p.click('[data-plugin=tiles]')
    p.locator('input[aria-label=仅作为开始菜单]').uncheck()
    p.get_by_role('button',name='使用磁贴桌面').click()
    expect(p.locator('.tileHome')).to_be_visible()
    assert p.evaluate("currentStyleId()==='tiles' && enabled('tiles')")
    expect(p.locator('.t-board .t-pin:not(.t-widget):not([data-size=full])')).to_have_count(0)
    first_site=p.locator('.t-pin:not(.t-widget)').first
    expect(first_site).to_have_attribute('data-size','full')
    expect(first_site.locator('.t-name')).to_be_visible()
    expect(first_site.locator('.t-name')).to_have_text(first_site.get_attribute('aria-label'))
    expect(first_site.locator('.t-detail')).to_be_visible()
    expect(p.locator('.t-widget :is(.t-label,.t-name)')).to_have_count(0)
    expect(p.locator('html')).to_have_attribute('data-ui','modern')
    assert fill_alpha(first_site)==255
    cards(p,touch)
    folder = p.locator('.t-pin:has(.is-folder)').first
    folder.click()
    expect(p.locator('.t-content .t-pin').first).to_be_visible()
    p.keyboard.press('Escape')
    pins = p.locator('.t-pin')
    groups = p.locator('.t-section')
    initial = groups.count()
    first = pins.first.get_attribute('aria-label')
    if touch:
        done = arrange_tiles(p,touch=True)
        pins.first.tap()
    else:
        pins.first.click(button='right')
    resize=p.locator('.t-branch[aria-label=调整大小]')
    expect(p.locator('.t-sizes')).to_have_count(0)
    expect(p.locator('.t-menu').first.locator('button').first).to_have_text('从“开始”屏幕取消固定')
    if touch:
        resize.tap()
    else:
        resize.hover()
    sizes=p.locator('.t-sizes')
    expect(sizes).to_be_visible()
    expect(sizes.locator('[aria-checked=true]')).to_have_text('中')
    assert sizes.evaluate('s=>{const r=s.getBoundingClientRect();return r.right<=innerWidth && r.bottom<=innerHeight && r.left>=0 && r.top>=0}')
    if not touch:
        p.locator('.t-branch[aria-label=更多]').hover()
        expect(p.locator('.t-flyout [aria-label=打开]')).to_be_visible()
        expect(sizes).to_have_count(0)
        p.keyboard.press('Escape')
        expect(resize).to_be_visible()
        p.keyboard.press('ArrowUp')
        p.keyboard.press('ArrowRight')
        expect(sizes.locator('[data-size=m]')).to_be_focused()
        p.keyboard.press('ArrowLeft')
        expect(resize).to_be_focused()
        p.keyboard.press('Enter')
    p.click('.t-sizes [data-size=w]')
    expect(p.locator('.t-menu')).to_have_count(1)
    expect(p.locator('.t-menu')).to_be_hidden()
    expect(pins.first).to_have_attribute('data-size','w')
    if touch:
        done.tap()
        expect(done).to_be_hidden()
    pins.first.drag_to(groups.nth(1).locator('.t-pin').first,target_position={'x':8,'y':8})
    expect(groups.nth(1).locator('.t-pin').first).to_have_attribute('aria-label',first)
    groups.nth(1).locator('.t-header').drag_to(groups.first.locator('.t-header'))
    expect(pins.first).to_have_attribute('aria-label',first)
    if not touch:
        # The first lane now contains both groups. Aim below a short lane,
        # not at a fixed coordinate which may be occupied by the second grid.
        lane=p.locator('.t-column').last.bounding_box()
        pins.first.hover()
        p.mouse.down()
        p.mouse.move(lane['x']+108,lane['y']+lane['height']+120,steps=6)
        expect(p.locator('.t-drop-bar')).to_be_visible()
        p.mouse.up()
        expect(groups).to_have_count(initial+1)
    groups.first.locator('.t-header').click()
    p.fill('.t-head input','常用')
    p.keyboard.press('Enter')
    p.click('[aria-label=全部网站]')
    p.fill('.t-catalog input', 'GitHub')
    expect(p.locator('.t-results .t-row').first).to_be_visible()
    p.click('[aria-label=已固定]')
    p.reload()
    expect(p.locator('.t-pin[data-size=w]')).to_have_count(1)
    expect(p.locator('.t-header').first).to_have_text('常用')
    assert p.evaluate('state.pages') == original
    p.click('.t-rail [aria-label=设置]')
    p.select_option('select[aria-label=每组列数]',label='3 列')
    p.locator('input[aria-label=图标下方的名称]').check()
    p.click('#studioClose')
    expect(p.locator('.t-label').first).to_be_visible()
    p.evaluate("()=>view(true,'tablet')")
    expect(p.locator('.tileHome')).to_have_count(0)
    expect(p.locator('.plane .launch').first).to_be_visible()
    assert p.evaluate('state.pages') == original
    p.evaluate("()=>view(true,'tiles')")
    expect(p.locator('.t-pin[data-size=w]')).to_have_count(1)
    p.evaluate("()=>{Core.setEnabled(state,'tiles',false);draw()}")
    expect(p.locator('.tileHome')).to_have_count(0)
    p.evaluate("()=>Core.setEnabled(state,'tiles',true)")
    geometry(p,touch)
    disband_and_drag(p,touch)
    library(p,touch)
    tile_names(p,touch)
    independent_folders(p)
    assert not errors, errors
    p.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','extension','via']:
            with isolated(pw,'edge' if target=='via' else target,ROOT/'dist') as (ctx,url):
                if target=='via':
                    phone=ctx.browser.new_context(has_touch=True, viewport=dict(width=390,height=844),offline=True)
                    check(phone,(ROOT/'dist/via/Tablay.html').as_uri(),True)
                    phone.close()
                else:
                    check(ctx,url,False)
            print(target,'independent tile layout OK')
