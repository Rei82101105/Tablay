"""Desktop clipboard regression. Only disposable, offline profiles are used."""
import sys

from directory import ROOT, isolated, open_page, sync_playwright, expect


def check(ctx, url):
    p, errors = open_page(ctx, url)
    p.bring_to_front()
    p.set_viewport_size(dict(width=320, height=740))
    p.evaluate("""async()=>{
        await view(true,'tablet')
        const folder={uid:Core.uid(),name:'folder',items:slots([site('child','https://child.example/')])}
        folder.items[0].bookmarkId='7'
        folder.items[0].bookmarkSource='source'
        state.pages=[{uid:Core.uid(),items:slots([site('A','https://a.example/'),folder])},
          {uid:Core.uid(),items:[]}]
        state.placements=[]
        state.page=0
        state.horizontal=true
        state.snapGrid=true
        state.motion=false
        state.allowRepeats=false
        draw()
        organize(true)
    }""")

    def item(name):
        return p.locator('.editingCurrent .app').get_by_text(name,exact=True).first

    def action(name):
        p.locator('#layoutActions').get_by_role('button',name=name,exact=True).click()

    def screen(n):
        p.evaluate('n=>goPage([...pages.children].findIndex(s=>s.page===n),false)',n)

    def valid():
        assert p.evaluate("""()=>{
          const restored=Core.validate(JSON.parse(saved),TARGET_INDEX)
          return restored.pages.length===state.pages.length
        }""")

    # Right-click copies take snapshots, even if the source changes afterwards.
    item('A').click(button='right')
    action('复制')
    paste=p.locator('#phonePaste')
    expect(paste).to_be_visible()
    assert p.evaluate("$('#phoneTools').scrollWidth<=$('#phoneTools').clientWidth")
    p.mouse.click(142,490,button='right')
    action('粘贴')
    pasted=p.locator('.editingCurrent .app').last.bounding_box()
    assert pasted['x']<=142<=pasted['x']+pasted['width'], pasted
    assert pasted['y']<=490<=pasted['y']+pasted['height'], pasted
    p.keyboard.press('Control+v')
    paste.click()
    assert p.evaluate("current().items.filter(x=>x.name==='A').length") == 4
    assert p.evaluate("current().items.at(-1).url===current().items[0].url&&!state.allowRepeats")
    assert p.evaluate("new Set(current().items.map(x=>x.slot)).size") == 5
    valid()
    p.keyboard.press('Control+z')
    assert p.evaluate('current().items.length') == 4
    p.keyboard.press('Control+Shift+z')
    assert p.evaluate('current().items.length') == 5

    # Keyboard and batch copies stay available after changing desktop.
    item('A').click()
    item('folder').click(modifiers=['Control'])
    p.keyboard.press('Control+c')
    screen(1)
    p.keyboard.press('Control+v')
    paste.click()
    assert p.evaluate("current().items.map(x=>x.name)") == ['A','folder']*2
    assert p.evaluate("""()=>{
        const [a,b,c,d]=current().items
        const old=state.pages[0].items[1]
        return b.items[0]!==old.items[0]&&b.items[0]!==d.items[0]&&
          !('bookmarkId' in b.items[0])&&!('bookmarkSource' in b.items[0])&&old.items[0].bookmarkId==='7'
    }""")
    valid()
    p.locator('.editingCurrent .folderSelect').first.click()
    p.locator('#deskBatch').get_by_role('button',name='复制').click()
    p.evaluate("()=>{current().items[1].items[0].name='changed';state.snapGrid=false;draw()}")
    screen(0)
    expect(paste).to_be_hidden()
    p.keyboard.press('Control+v')
    p.keyboard.press('Control+v')
    assert p.evaluate("current().items.slice(-2).every(f=>f.items[0].name==='child')")
    assert p.evaluate("""()=>{
        const m=pages.children[sheetIndex].firstElementChild.metrics
        const pts=current().items.map(x=>point(x,m))
        return pts.every((p,i)=>pts.slice(0,i).every(q=>!intersects(p,q,m)))
    }""")
    valid()
    p.mouse.click(212,545,button='right')
    action('粘贴')
    pasted=p.locator('#pages .sheet:first-child .app').last.bounding_box()
    assert pasted['x']<212<pasted['x']+pasted['width'] and pasted['y']<545<pasted['y']+pasted['height'],pasted

    # A widget can also be pasted repeatedly on the same screen, then
    # pasted on a different desktop without moving earlier instances.
    p.evaluate("""()=>{
        state.page=1
        state.snapGrid=true
        state.placements=[{uid:Core.uid(),type:'clock',x:50,y:15,page:current().uid,part:0}]
        draw()
    }""")
    clocks=p.locator('[data-placement][data-type=clock]')
    clocks.first.click(button='right')
    action('复制')
    paste.click()
    expect(clocks).to_have_count(2)
    p.keyboard.press('Control+v')
    assert p.evaluate("state.placements.length") == 3
    screen(0)
    p.keyboard.press('Control+v')
    assert p.evaluate("state.placements.length===4&&state.placements.at(-1).page===current().uid")
    locations=p.evaluate("JSON.stringify(state.placements)")
    screen(1)
    p.locator('#phoneHome').click()
    assert p.evaluate("homeIndex()===1&&JSON.stringify(state.placements)") == locations
    valid()

    # The desktop must not handle copy/paste inside an editor, on a draft
    # page, or outside of edit mode.
    before = p.evaluate('saved')
    p.evaluate("""()=>{
      const input=document.createElement('textarea')
      document.body.append(input)
      input.focus()
    }""")
    p.keyboard.press('Control+v')
    p.evaluate("()=>{document.querySelector('body>textarea').remove();goPage(0,false)}")
    p.keyboard.press('Control+v')
    assert p.evaluate('saved') == before
    p.evaluate("()=>{organize(false)}")
    expect(paste).to_be_hidden()
    p.keyboard.press('Control+v')
    assert p.evaluate('saved') == before
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','extension']:
            with isolated(pw,target,ROOT/'dist') as (ctx,url):
                check(ctx,url)
            print(target,'desktop clipboard OK')
