"""Real pointer checks for merging, delayed insertion and empty folder cleanup."""
import sys
from directory import ROOT, isolated, open_page, sync_playwright, expect


def check(ctx, url):
    p, errors = open_page(ctx, url)
    p.evaluate("()=>view(true,'tablet')")
    p.evaluate("""()=>{
        state.snapGrid=true
        state.hiddenWidgets=['tablet.clock','tablet.search']
        state.pages=[{uid:Core.uid(),items:slots(['A','B','C'].map(
            name=>site(name,'https://'+name+'.example.org/')))}]
        state.page=0
        draw()
    }""")

    def start(src, dst):
        points = p.evaluate("""([src,dst])=>{
            const m=(opened?inside:pages.children[sheetIndex].firstElementChild).metrics
            return [src,dst].map(n=>{
                const tile=m.tiles?m.tiles.get(n):[...pages.querySelectorAll('.app')][n]
                const r=tile.querySelector('.glyph').getBoundingClientRect()
                return [r.x+r.width/2,r.y+r.height/2]
            })
        }""",[src,dst])
        p.mouse.move(*points[0])
        p.mouse.down()
        p.mouse.move(*points[1],steps=6)

    def order():
        return p.evaluate("""()=>{
            const m=(opened?inside:pages.children[sheetIndex].firstElementChild).metrics
            return [...m.cells].sort((a,b)=>a[1]-b[1]).map(([item])=>item.name).join('')
        }""")

    # Immediate drop merges; prolonged hover only projects movement until release.
    start(0,2)
    p.mouse.up()
    expect(p.locator('#pages .stack i')).to_have_count(2)
    p.click('#msg button')
    assert order()=='ABC'
    start(0,2)
    expect(p.locator('#pages .app[style*="translate:"]')).to_have_count(2)
    expect(p.locator('.gridPreview')).to_be_visible()
    expect(p.locator('.app.merge')).to_have_count(0)
    assert order()=='ABC'
    p.keyboard.press('Escape')
    p.mouse.up()
    assert order()=='ABC'
    assert p.evaluate("[...pages.querySelectorAll('.app')].every(t=>!t.style.translate)")
    start(0,2)
    expect(p.locator(".gridPreview")).to_be_visible()
    assert p.evaluate("drag.drop.shift.moves.every(({tile})=>!!tile.style.translate)")
    p.evaluate("window.beforeDrop=[...pages.querySelectorAll('.app,.mini')]")
    p.mouse.up()
    assert order()=='BCA'
    assert p.evaluate("beforeDrop.every(node=>pages.contains(node))")
    assert p.evaluate("drag===null && !pages.querySelector('.gridPreview')")
    p.keyboard.press('Control+z')
    assert order()=='ABC'
    start(2,0)
    expect(p.locator(".gridPreview")).to_be_visible()
    p.mouse.up()
    assert order()=='CAB'
    p.reload()
    expect(p.locator('#pages .app')).to_have_count(3)
    assert order()=='CAB'

    # Windows lends the source cell to the peer without changing saved slots.
    p.evaluate("()=>{state.snapGrid=false;draw()}")
    original=p.evaluate('saved')
    start(0,1)
    expect(p.locator('#pages .gridPreview.swapTarget')).to_be_visible()
    expect(p.locator('#pages .app.exchanging')).to_have_count(1)
    assert p.evaluate('saved')==original
    p.mouse.up()
    assert p.evaluate("current().items.filter(item=>item.pos).length===2")
    p.keyboard.press('Control+z')
    p.evaluate("()=>{state.snapGrid=true;draw()}")

    # The same gesture reuses the tray's tiles.
    p.evaluate("""()=>{
        const f={name:'Group',uid:Core.uid(),slot:0,items:slots(current().items)}
        current().items=[f]
        draw()
        openFolder(f)
        window.tilesBefore=[...inside.children]
    }""")
    before=order()
    start(0,2)
    expect(p.locator(".gridPreview")).to_be_visible()
    p.mouse.up()
    assert order()==before[1:]+before[0]
    assert p.evaluate("tilesBefore.every(tile=>tile.isConnected)")
    p.click('#folderClose')

    # Pull the last item out of a nested folder, including undo. An unrelated
    # empty sibling survives, and a hidden child still keeps its parent alive.
    for hidden in [False,True]:
        p.evaluate("""hidden=>{
            closeFolder()
            const only=site('Only','https://only.example.org/')
            const inner={name:'Inner',uid:Core.uid(),slot:0,items:[{...only,slot:0}]}
            if(hidden)inner.items.push({...site('Hidden','https://h.example.org/'),hidden:'tablet',slot:1})
            const outer={name:'Outer',uid:Core.uid(),slot:0,items:[inner]}
            current().items=[outer,{name:'Empty',uid:Core.uid(),slot:1,items:[]}]
            draw()
            openFolder(inner)
        }""",hidden)
        glyph=p.locator('#inside .glyph').first.bounding_box()
        p.mouse.move(glyph['x']+25,glyph['y']+25)
        p.mouse.down()
        p.mouse.move(300,340,steps=10)
        assert p.evaluate("!opened && !drag.drop.invalid && !drag.drop.other")
        p.mouse.up()
        assert p.evaluate("current().items.some(x=>x.name==='Only')")
        assert p.evaluate("current().items.some(x=>x.name==='Empty')")
        assert p.evaluate("current().items.some(x=>x.name==='Outer')")==hidden
        p.keyboard.press('Control+z')
        assert p.evaluate("opened?.name==='Inner' && opened.items[0].name==='Only'")
    # When the destination is full, the displaced icon gets the vacated slot.
    p.evaluate("""()=>{
        closeFolder()
        state.gridColumns=4
        state.gridRows=3
        state.pages=[['A'],Array.from('BCDEFGHIJKLM')].map(names=>({
            uid:Core.uid(),items:slots(names.map(n=>site(n,'https://'+n+'.example.org/')))
        }))
        state.page=0
        draw()
    }""")
    x,y=p.locator('#pages .glyph').first.evaluate("el=>{const r=el.getBoundingClientRect();return [r.left+24,r.top+24]}")
    p.mouse.move(x,y)
    p.mouse.down()
    p.mouse.move(x+15,y)
    p.evaluate("goPage(1,false)")
    p.mouse.move(x,y)
    expect(p.locator(".gridPreview")).to_be_visible()
    assert p.evaluate("drag.drop.shift.moves[0].swap")
    p.mouse.up()
    assert order()=='ACDEFGHIJKLM'
    assert p.evaluate("state.pages[0].items.map(x=>x.name)")==['B']
    p.keyboard.press('Control+z')
    assert order()=='A'
    assert not errors,errors


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','extension']:
            with isolated(pw,target,ROOT/'dist') as (ctx,url):
                check(ctx,url)
            print(target,'drag intent and folder cleanup OK')
