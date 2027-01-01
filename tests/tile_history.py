"""Transient Start must not replay another desktop's history or end tile editing."""
import sys
from directory import ROOT, expect, isolated, open_page, sync_playwright
from integration import arrange_tiles
from tile_drag_workflow import pin


def start(p):
    p.click('#tileStart')
    expect(p.locator('.t-board')).to_be_visible()


def close(p):
    p.click('#tileStart')
    expect(p.locator('.t-board')).to_have_count(0)


def unpin(p):
    p.locator('.t-menu [aria-label="从“开始”屏幕取消固定"]').click()


def history_scope(p, desk, manual):
    # The first Start open initializes tile data. Later opens leave the saved
    # version unchanged even if the active source changes from local to manual.
    p.evaluate("""async ([desk,manual])=>{
      Core.setEnabled(state,'tiles',true)
      delete state.tileDesktopPinned
      state.motion=false
      await view(true,desk)
      if(manual){
        const tree={id:'0',children:[{id:'1',title:'收藏夹栏',children:[
          {id:'2',title:'外部A',url:'https://example.org/a'},
          {id:'3',title:'外部B',url:'https://example.org/b'}
        ]}]}
        state=Core.syncToolbar(state,tree,TARGET_INDEX,'test-profile','manual',['tiles']).state
        draw()
      }
    }""", [desk, manual])
    start(p)
    close(p)
    link = p.locator('.launch:visible' if desk == 'tablet' else '.siteLink:visible').first
    link.click(button='right')
    p.locator('#dirMenu [aria-label=在此布局隐藏]').click()
    before = p.evaluate('readDesktop()')
    start(p)
    assert p.evaluate('readDesktop()') == before
    p.keyboard.press('Control+z')
    assert p.evaluate('readDesktop()') == before, 'Start replayed a hidden desktop edit'
    if manual:
        assert p.evaluate('state.pages[0].items.map(x=>x.name)') == ['外部A', '外部B']
    close(p)
    # The originating desktop still owns that entry when nothing was edited.
    p.keyboard.press('Control+z')
    restored = p.evaluate('readDesktop()')
    assert restored != before
    start(p)
    p.keyboard.press('Control+y')
    assert p.evaluate('readDesktop()') == restored, 'Start replayed a hidden desktop redo'
    close(p)
    p.keyboard.press('Control+y')
    assert p.evaluate('readDesktop()') == before
    start(p)
    tile = p.locator('.t-pin:not(.t-widget,[aria-expanded])').first
    tile.click(button='right')
    unpin(p)
    assert p.evaluate('readDesktop()') != before
    p.keyboard.press('Control+z')
    assert p.evaluate('readDesktop()') == before
    p.keyboard.press('Control+z')
    assert p.evaluate('readDesktop()') == before, 'Repeated undo crossed into the home desktop'
    close(p)
    p.keyboard.press('Control+y')
    assert p.evaluate('readDesktop()') == before, 'Home redid an invisible tile change'
    if manual:
        p.reload()
        p.wait_for_function('ready')
        assert p.evaluate('state.siteLibraries.manual.pages[0].items.map(x=>x.name)') == ['外部A', '外部B']


def editing(p):
    p.evaluate("""async()=>{
      Core.setEnabled(state,'tiles',true)
      delete state.tileDesktopPinned
      state.motion=false
      await view(true,'tablet')
      const site=name=>({uid:Core.uid(),name,url:'https://example.org/'+name})
      state.pages=[{uid:Core.uid(),items:[site('A'),{uid:Core.uid(),name:'文件夹',items:[site('B'),site('C')]}]}]
      state.page=0
      delete state.desktopData?.tiles
      draw()
    }""")
    start(p)
    done = arrange_tiles(p)
    pin(p, 'A').click()
    unpin(p)
    expect(pin(p, 'A')).to_have_count(0)
    p.locator('#msg button').click()
    expect(pin(p, 'A')).to_be_visible()
    assert done.is_visible(), 'Undo exited tile editing'
    p.keyboard.press('Control+y')
    expect(pin(p, 'A')).to_have_count(0)
    expect(done).to_be_visible()
    p.keyboard.press('Control+z')
    expect(done).to_be_visible()
    pin(p, 'A').click()
    expect(p.locator('.t-menu')).to_be_visible()
    p.keyboard.press('Escape')
    done.click()
    expect(done).to_be_hidden()
    pin(p, '文件夹').click()
    arrange_tiles(p)
    pin(p, 'B').click()
    p.locator('.t-menu [aria-label=从文件夹移除]').click()
    expect(pin(p, 'C')).to_be_visible()
    p.keyboard.press('Control+z')
    expect(done).to_be_visible()
    expect(pin(p, 'B')).to_be_visible()
    pin(p, 'B').click()
    expect(p.locator('.t-menu [aria-label=从文件夹移除]')).to_be_visible()
    p.keyboard.press('Escape')
    close(p)
    start(p)
    assert not done.is_visible(), 'Edit state leaked to a new Start session'
    expect(p.locator('.tileHome.editing')).to_have_count(0)


def check(pw, target):
    cases = [editing, lambda p: history_scope(p, 'tablet', False)]
    if target != 'via':
        cases.extend([lambda p: history_scope(p, 'tablet', True),
                      lambda p: history_scope(p, 'directory', True)])
    for case in cases:
        with isolated(pw, target, ROOT / 'dist') as (ctx, url):
            page, errors = open_page(ctx, url)
            case(page)
            assert not errors, errors
            page.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'via']:
            check(pw, target)
            print(target, 'tile history OK')
