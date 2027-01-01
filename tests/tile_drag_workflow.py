"""Drag through full groups, rename pins and combine folders in an isolated build.

Run after building Full with python -B -X utf8 tests/tile_drag_workflow.py [edge firefox extension].
"""
import sys

from playwright.sync_api import expect, sync_playwright

from directory import open_page
from integration import ROOT, isolated


def seed(p, animate=False):
    p.emulate_media(reduced_motion='no-preference' if animate else 'reduce')
    p.evaluate("""async motion=>{
      await view(true,'tablet')
      Core.setEnabled(state,'tiles',true)
      state.tileDesktopPinned=true
      state.motion=motion
      const items=[]
      const group=(lane,name,letters)=>{
        const pins=[...letters].map(name=>{
          const site={name,uid:Core.uid(),id:'github',url:'https://github.com/example/'+name}
          items.push(site)
          return {uid:site.uid,size:'m'}
        })
        return {lane,name,pins}
      }
      const groups=[group(0,'来源','ABCDEFGHI'),group(0,'下方','JKLM'),
                    group(1,'满行','NOPQ'),group(1,'工具','RSTU')]
      // A single centred tile in row 2. Rows 1 and 3 are both occupied.
      groups[0].pins.forEach((pin,i)=>{
        pin.x=i<4?i*2:i===4?3:(i-5)*2
        pin.y=i<4?0:i===4?2:4
      })
      state.pages=[{uid:Core.uid(),name:'收藏',items}]
      state.page=0
      state.desktopData={tiles:JSON.stringify({
        auto:false,size:100,columns:4,timeCard:'off',searchCard:'off',lanes:2,groups
      })}
      await view(true,'tiles')
    }""", animate)
    expect(p.locator('.t-section')).to_have_count(4)
    settle(p)
    return p.evaluate('state.pages')


def pin(p, name):
    return p.locator(f'.t-board .t-pin[aria-label="{name}"]')


def section(p, name):
    return p.locator(f'.t-section:has(>.t-head .t-header[aria-label="{name}"])')


def center(el):
    box = el.bounding_box()
    return box['x'] + box['width']/2, box['y'] + box['height']/2


def settle(p):
    p.wait_for_function("""()=>!document.querySelector('.t-board').getAnimations({subtree:true})
        .some(a=>a.playState==='running')""")


def start(p, name, to, steps=6):
    p.mouse.move(*center(pin(p, name)))
    p.mouse.down()
    p.mouse.move(*to, steps=steps)


def rename(p, el, name, group=False):
    el.click(button='right')
    expect(p.locator('#deskMenu')).to_be_hidden()
    p.locator('.t-menu [aria-label=重命名]').click()
    field = p.get_by_role('textbox', name='分组名称' if group else '磁贴名称')
    expect(field).to_be_focused()
    field.fill(name)
    field.dispatch_event('keydown', dict(key='Enter', isComposing=True, bubbles=True))
    expect(field).to_be_focused()
    field.press('Enter')
    expect(field).to_have_count(0)


def clean(p):
    expect(p.locator('.t-ghost,.t-moving,.t-drop-bar,.t-target,.t-join,.t-join-preview,.t-join-hint,.t-spacer')).to_have_count(0)


def merging(p, count):
    target = p.locator('.t-pin.t-join')
    expect(target).to_have_count(1)
    expect(p.locator('.t-ghost')).to_be_visible()
    expect(p.locator('.t-join-hint,.t-join-preview,.t-target')).to_have_count(0)
    expect(target.locator('.t-mark > *')).to_have_count(count-1)


def transfer(p, animate):
    original = seed(p, animate)
    full = section(p, '满行')
    tools = section(p, '工具')
    box = full.locator('.t-grid').bounding_box()
    left, bottom = box['x'], box['y'] + box['height']
    top = tools.bounding_box()['y']
    before = p.evaluate('readDesktop()')
    # Watch real DOM identity, not just image URLs, while crossing grid boundaries.
    p.evaluate("""()=>{
      window.nodes=[...document.querySelectorAll('.t-board .t-pin')].map(b=>
        [b,b.querySelector('.t-mark'),b.querySelector('img')])
    }""")
    assert p.evaluate('nodes.some(([b,mark,img])=>!!img)')
    start(p, 'E', (left + 50, bottom + 12))
    marker = p.locator('.t-drop-bar')
    target = full.locator('.t-target')
    expect(marker).to_be_hidden()
    if animate:
        # Freeze the slide mid-flight. A horizontal move must keep that same
        # animation alive when moving horizontally along the bottom edge.
        tools.evaluate("""el=>{
          window.slide=el.getAnimations().find(a=>a.effect.getKeyframes().some(f=>f.translate))
          slide.pause()
          slide.currentTime=85
        }""")
    for dx, dy in [(50, 9), (102, 12), (387, 8), (155, 10)]:
        p.mouse.move(left + dx, bottom + dy)
        expect(marker).to_be_hidden()
        expect(target).to_be_visible()
    if animate:
        assert tools.evaluate('el=>el.getAnimations().includes(slide)')
        p.evaluate('slide.play()')
    settle(p)
    assert abs(tools.bounding_box()['y'] - top - 104) < 1
    expected = target.bounding_box()
    assert abs(expected['x'] - left - 104) < 1 and abs(expected['y'] - bottom - 4) < 1
    assert p.evaluate('readDesktop()') == before
    p.mouse.up()
    settle(p)
    clean(p)
    expect(full.locator('.t-pin')).to_have_count(5)
    assert pin(p, 'E').bounding_box() == expected
    assert center(pin(p, 'F'))[1] - center(pin(p, 'A'))[1] == 104
    assert p.evaluate("""()=>nodes.every(([b,mark,img])=>b.isConnected&&
        b.querySelector('.t-mark')===mark&&b.querySelector('img')===img)""")
    assert p.evaluate('state.pages') == original
    p.reload()
    expect(full.locator('.t-pin')).to_have_count(5)
    settle(p)
    assert abs(pin(p, 'E').bounding_box()['y'] - expected['y']) < 1
    assert abs(center(pin(p, 'F'))[1] - center(pin(p, 'A'))[1] - 104) < 1
    # An edge release inserts, even when the pointer goes straight there.
    x,y = center(pin(p,'R'))
    start(p, 'I', (x+42, y), 1)
    p.mouse.up()
    settle(p)
    expect(tools.locator('.t-pin')).to_have_count(5)
    expect(tools.locator('.is-folder')).to_have_count(0)
    assert abs(center(pin(p, 'R'))[1] - center(pin(p, 'I'))[1] - 104) < 1
    # A full row may preview an append before crossing into the split band.
    box = full.locator('.t-grid').bounding_box()
    bottom = box['y'] + box['height']
    start(p, 'A', (left + 40, bottom + 8), 1)
    expect(target).to_be_visible()
    for dx in (40, 205, 390):
        p.mouse.move(left + dx, bottom + 28)
        expect(marker).to_be_visible()
        expect(marker).to_have_text('')
        expect(target).to_have_count(0)
        assert tools.locator('.t-grip').evaluate("g=>getComputedStyle(g,'::before').content") != '"+"'
    p.mouse.move(left + 205, bottom + 8)
    expect(target).to_be_visible()
    expect(marker).to_be_hidden()
    p.mouse.move(left + 205, bottom + 28)
    expect(marker).to_be_visible()
    p.mouse.up()
    settle(p)
    expect(p.locator('.t-column').last.locator('.t-section')).to_have_count(3)
    expect(p.locator('.t-column').last.locator('.t-section').nth(1).locator('.t-pin')).to_have_attribute('title', 'A')
    assert p.evaluate('state.pages') == original


def folders(p):
    original = seed(p)
    rename(p, section(p, '满行').locator('.t-head .t-header'), '  工作区  ', True)
    rename(p, pin(p, 'E'), '  我的站点  ')
    expect(pin(p, '我的站点').locator('.t-label')).to_have_text('我的站点')
    p.reload()
    expect(section(p, '工作区')).to_be_visible()
    expect(pin(p, '我的站点')).to_be_visible()
    pin(p, '我的站点').click(button='right')
    p.locator('.t-menu [aria-label=重命名]').click()
    field = p.get_by_role('textbox', name='磁贴名称')
    field.fill('取消修改')
    field.press('Escape')
    expect(pin(p, '我的站点')).to_be_focused()
    before = p.evaluate('readDesktop()')
    p.evaluate("""()=>{
      window.joinIcons=['N','我的站点','A'].map(name=>
        document.querySelector('.t-board .t-pin[aria-label="'+name+'"] .t-mark img'))
      if(joinIcons.some(img=>!img))throw Error('expected bundled icons')
    }""")
    dest = center(pin(p, 'N'))
    start(p, '我的站点', dest)
    merging(p, 2)
    assert p.evaluate("""()=>joinIcons[0].closest('.t-join')!==null&&joinIcons[1].closest('.t-ghost')!==null""")
    # Reaching the centre must not move the target or hide the dragged tile.
    for dx, dy in ((24,0), (26,0), (23,2), (0,27), (-26,1), (0,-26)):
        p.mouse.move(dest[0] + dx, dest[1] + dy)
        assert p.evaluate("joinIcons[0].closest('.t-join')!==null")
    p.wait_for_timeout(430)
    assert center(pin(p,'N')) == dest
    merging(p, 2)
    p.mouse.move(dest[0] + 42, dest[1])
    expect(p.locator('.t-join')).to_have_count(0)
    p.keyboard.press('Escape')
    p.mouse.up()
    clean(p)
    assert p.evaluate("()=>joinIcons.every(img=>img.isConnected&&img.closest('.t-board'))")
    assert p.evaluate('readDesktop()') == before
    start(p, '我的站点', dest)
    merging(p, 2)
    p.mouse.up()
    clean(p)
    folder = p.locator('.t-board .t-pin[aria-expanded]')
    expect(folder).to_have_count(1)
    expect(folder.locator('.is-folder i')).to_have_count(2)
    assert center(folder) == dest
    expect(folder).to_have_attribute('aria-expanded', 'true')
    heading = p.locator('.t-content > .t-header')
    expect(heading).to_have_text('命名文件夹')
    expect(p.locator('.t-content .t-label')).to_have_text(['N','我的站点'])
    heading.click()
    field=p.get_by_role('textbox', name='文件夹名称')
    expect(field).to_be_focused()
    expect(field).to_have_value('')
    field.fill('临时名称')
    field.press('Escape')
    expect(heading).to_have_text('命名文件夹')
    heading.click()
    field.fill('开发工具')
    field.press('Enter')
    expect(heading).to_have_text('开发工具')
    expect(folder).to_have_attribute('title', '开发工具')
    rename(p, folder, '常用资料')
    expect(heading).to_have_text('常用资料')
    folder.click()
    expect(p.locator('.t-content')).to_have_count(0)
    start(p, 'A', center(folder))
    merging(p, 3)
    assert p.evaluate("""()=>joinIcons.every(img=>img.closest('.t-join,.t-ghost'))""")
    p.keyboard.press('Escape')
    p.mouse.up()
    clean(p)
    expect(folder.locator('.is-folder i')).to_have_count(2)
    assert p.evaluate("()=>joinIcons.every(img=>img.isConnected&&img.closest('.t-board'))")
    start(p, 'A', center(folder))
    merging(p, 3)
    p.mouse.up()
    clean(p)
    expect(folder.locator('.is-folder i')).to_have_count(3)
    expect(folder).to_have_attribute('aria-expanded', 'true')
    expect(heading).to_have_text('常用资料')
    expect(p.locator('.t-content .t-label')).to_have_text(['N', '我的站点', 'A'])
    assert p.evaluate("""()=>joinIcons.every(img=>img.closest('.is-folder'))""")
    p.reload()
    expect(folder).to_have_attribute('title', '常用资料')
    folder.click()
    expect(p.locator('.t-content .t-pin .t-label')).to_have_text(['N', '我的站点', 'A'])
    rename(p, pin(p, '我的站点'), '')
    expect(pin(p, 'E')).to_be_visible()
    p.keyboard.press('Escape')
    folder.click(button='right')
    p.locator('.t-menu [aria-label=解散文件夹]').click()
    expect(folder).to_have_count(0)
    expect(p.locator('.t-board .t-pin')).to_have_count(21)
    p.reload()
    expect(pin(p, 'E')).to_be_visible()
    expect(p.locator('.t-board .t-pin')).to_have_count(21)
    assert p.evaluate('state.pages') == original


def mixed_conversion(p):
    p.evaluate("""async()=>{
      await view(true,'tablet')
      const site=name=>({uid:Core.uid(),name,url:'https://example.org/'+name})
      const a=site('A'),b=site('B'),c=site('C')
      const sub={uid:Core.uid(),name:'子目录',items:[a,b]}
      state.pages=[{uid:Core.uid(),items:[sub,c]}]
      state.page=0
      const pins=[{card:'timeCard',size:'w'}, {uid:a.uid,size:'s'}, {uid:sub.uid,size:'m'}, {uid:c.uid,size:'w'}]
      state.desktopData={tiles:JSON.stringify({auto:false,size:100,searchCard:'off',groups:[{name:'组合',pins}]})}
      await view(true,'tiles')
    }""")
    original = p.evaluate('state.pages')
    section(p,'组合').locator('.t-header').click(button='right')
    p.locator('.t-menu [aria-label=转为文件夹]').click()
    p.reload()
    expect(p.locator('.t-board .t-widget')).to_have_count(1)
    pin(p,'组合').click()
    expect(p.locator('.t-content .t-pin')).to_have_count(3)
    pin(p,'子目录').click()
    expect(p.locator('.t-content .t-label')).to_have_text(['A','B'])
    p.keyboard.press('Escape')
    pin(p,'子目录').click(button='right')
    p.locator('.t-menu [aria-label=转为分组]').click()
    p.reload()
    expect(section(p,'子目录').locator('.t-label')).to_have_text(['A','B'])
    pin(p,'组合').click(button='right')
    p.locator('.t-menu [aria-label=转为分组]').click()
    expect(section(p,'组合').locator('.t-label')).to_have_text(['C'])
    expect(pin(p,'C')).to_have_attribute('data-size','w')
    expect(p.locator('.t-board .t-widget')).to_have_count(1)
    assert p.evaluate('state.pages') == original


def duplicate_pin(p):
    # A site inside a pinned source folder may also be pinned independently
    # from All sites. Both references must survive combining that second pin.
    p.evaluate("""async()=>{
      await view(true,'tablet')
      const site=name=>({uid:Core.uid(),name,url:'https://example.org/'+name})
      const a=site('A'),b=site('B'),c=site('C'),d=site('D')
      const sub={uid:Core.uid(),name:'子目录',items:[b,c]}
      const folder={uid:Core.uid(),name:'原始目录',items:[a,sub]}
      state.pages=[{uid:Core.uid(),items:[folder,d]}]
      state.page=0
      const pins=[folder,a,d].map(item=>({uid:item.uid,size:'m'}))
      state.desktopData={tiles:JSON.stringify({
        auto:false,size:100,timeCard:'off',searchCard:'off',groups:[{name:'固定',pins}]
      })}
      await view(true,'tiles')
    }""")
    original = p.evaluate('state.pages')
    start(p, 'A', center(pin(p, 'D')))
    merging(p, 2)
    p.mouse.up()
    expect(p.locator('.t-content .t-label')).to_have_text(['D', 'A'])
    p.reload()
    pin(p, '文件夹').click()
    expect(p.locator('.t-content .t-label')).to_have_text(['D', 'A'])
    p.keyboard.press('Escape')
    parent = pin(p, '原始目录')
    parent.click()
    expect(p.locator('.t-content .t-label')).to_have_text(['A', '子目录'])
    pin(p, '子目录').click(button='right')
    p.locator('.t-menu [aria-label=解散文件夹]').click()
    expect(p.locator('.t-content .t-label')).to_have_text(['A', 'B', 'C'])
    expect(parent.locator('.is-folder i')).to_have_count(3)
    assert p.evaluate('state.pages') == original


def conversion(p):
    original = seed(p)
    def choose(el, title):
        el.click(button='right')
        p.locator(f'.t-menu [aria-label="{title}"]').click()
        settle(p)

    choose(section(p, '满行').locator('.t-header'), '转为文件夹')
    folder = pin(p, '满行')
    expect(folder.locator('.is-folder i')).to_have_count(4)
    p.reload()
    folder.click()
    expect(p.locator('.t-content .t-label')).to_have_text(list('NOPQ'))
    p.keyboard.press('Escape')
    rename(p, folder, '学习')
    choose(pin(p, '学习'), '转为分组')
    expect(section(p, '学习').locator('.t-label')).to_have_text(list('NOPQ'))
    expect(p.locator('.t-column').last.locator('.t-head .t-header')).to_have_text(['学习','工具'])
    p.reload()
    expect(section(p, '学习').locator('.t-label')).to_have_text(list('NOPQ'))
    start(p, 'O', center(pin(p, 'N')))
    p.mouse.up()
    expect(p.locator('.t-content .t-label')).to_have_text(['N','O'])
    p.keyboard.press('Escape')
    choose(pin(p,'文件夹'), '转为分组')
    expect(section(p,'学习').locator('.t-label')).to_have_text(['P','Q'])
    expect(section(p,'文件夹').locator('.t-label')).to_have_text(['N','O'])
    assert p.evaluate('state.pages') == original


def check(ctx, url):
    p, errors = open_page(ctx, url)
    for motion in (False, True):
        transfer(p, motion)
    folders(p)
    conversion(p)
    mixed_conversion(p)
    duplicate_pin(p)
    assert not errors, errors
    p.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'firefox', 'extension']:
            with isolated(pw, target, ROOT / 'dist') as (ctx, url):
                check(ctx, url)
            print(target, 'tile transfer, icons, folders and names OK')
