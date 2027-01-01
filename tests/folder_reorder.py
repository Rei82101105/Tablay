"""Check real pointer drops with animations enabled in disposable profiles."""
import sys
from directory import ROOT, isolated, open_page, sync_playwright, expect, drop


def watch(p):
    p.evaluate("""async () => {
        await Promise.all(document.getElementById('folderLayer').getAnimations({subtree:true})
            .map(a=>a.finished.catch(()=>{})))
        // Drain animation events from opening the tray before measuring a drop.
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
        window.flashes=[]
        window.tiles=[...inside.querySelectorAll('.app,.mini')]
        window.desktopTiles=[...pages.querySelectorAll('.app,.stack i')]
        window.watcher=new MutationObserver(records=>{
            for(const r of records)flashes.push(r.attributeName)
        })
        watcher.observe(layer,{attributes:true,attributeFilter:['hidden']})
        layer.onanimationstart=e=>flashes.push(e.animationName)
    }""")


def check(p):
    result=p.evaluate("""async () => {
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
        watcher.disconnect()
        return {events:flashes, icons:tiles.every(el=>inside.contains(el)),
            desktop:desktopTiles.every(el=>pages.contains(el))}
    }""")
    assert result==dict(events=[],icons=True,desktop=True),result


def move(p, source, target, cancel=False):
    start,end=p.evaluate("""([n,to])=>{
        const m=inside.metrics,r=inside.getBoundingClientRect()
        return [point(opened.items.find(x=>x.slot===n),m),point({slot:to},m)]
            .map(q=>[r.left+q.x+m.w/2,r.top+q.y+m.h/3])
    }""",[source,target])
    p.mouse.move(*start)
    p.mouse.down()
    p.mouse.move(*end,steps=8)
    if cancel:
        p.keyboard.press('Escape')
    p.mouse.up()


def inline_name(p):
    title=p.locator('#folderTitle')
    field=p.locator('#folderRename')
    expect(p.locator('#folderAdd,#folderTitle svg')).to_have_count(0)
    expect(p.locator('#folderClose')).to_be_visible()
    def centered(el):
        box,frame=el.bounding_box(),p.locator('#tray').bounding_box()
        assert abs(box['x']+box['width']/2-frame['x']-frame['width']/2)<1
    centered(title)
    title.click()
    centered(field)
    expect(field).to_be_focused()
    expect(p.locator('dialog[open],#dest')).to_have_count(0)
    field.fill('学习 / 资料')
    field.dispatch_event('keydown',{'key':'Enter','isComposing':True})
    expect(field).to_be_focused()
    field.press('Enter')
    expect(title).to_have_text('学习 / 资料')
    expect(p.locator('#pages .caption').filter(has_text='学习 / 资料')).to_have_count(1)
    for value,key in [('取消输入','Escape'),('   ','Enter')]:
        title.click()
        field.fill(value)
        field.press(key)
        expect(title).to_have_text('学习 / 资料')
    title.click()
    field.fill('资料')
    p.locator('#tray').click(position={'x':7,'y':9})
    expect(title).to_have_text('资料')
    p.locator('#tray').click(position={'x':7,'y':9},button='right')
    p.locator('#dirMenu').get_by_text('添加网址',exact=True).click()
    expect(p.locator('#dest option:checked')).to_contain_text('资料')
    p.keyboard.press('Escape')
    p.mouse.click(3,3)
    expect(p.locator('#folderLayer')).to_be_hidden()
    p.reload()
    p.wait_for_function('ready')
    p.locator('#pages .caption').filter(has_text='资料').first.click()
    expect(title).to_have_text('资料')


def regression(ctx,url):
    p,errors=open_page(ctx,url)
    p.bring_to_front()
    p.emulate_media(reduced_motion='no-preference')
    p.evaluate("()=>view(true,'tablet')")
    p.evaluate("""()=>{
        state.snapGrid=true
        state.motion=true
        const f=foldersOn(current())[0]
        f.items=slots(f.items.slice(0,2))
        draw()
        openFolder(f)
    }""")
    expect(p.locator('#inside .app')).to_have_count(2)
    inline_name(p)
    p.evaluate("()=>Promise.all(Array.from(inside.querySelectorAll('img'),i=>i.decode()))")
    names=p.evaluate("opened.items.map(x=>x.name)")
    watch(p)
    move(p,0,2)
    assert p.evaluate("inside.metrics.tiles.get(2)?.item===opened.items.at(-1)")
    check(p)
    watch(p)
    move(p,1,0)
    move(p,2,1)
    move(p,0,2,cancel=True)
    check(p)
    assert p.evaluate("opened.items.map(x=>x.slot)")==[0,1]
    p.reload()
    p.wait_for_function("ready")
    assert p.evaluate("foldersOn(current())[0].items.map(x=>x.slot)")==[0,1]
    assert p.evaluate("foldersOn(current())[0].items.map(x=>x.name)")==names[::-1]

    # Dropping onto another site still creates a subfolder, in the same tray.
    p.evaluate("()=>openFolder(foldersOn(current())[0])")
    watch(p)
    move(p,0,1)
    expect(p.locator('#inside .stack i')).to_have_count(2)
    assert p.evaluate("flashes")==[]
    p.locator('#inside .launch').click()
    expect(p.locator('#inside .app')).to_have_count(2)
    watch(p)
    move(p,0,2)
    check(p)
    p.click('#folderBack')
    expect(p.locator('#inside .stack i')).to_have_count(2)

    # A manual gap on a scrolled row must not jump to the start.
    p.evaluate("""()=>{
        const f=opened
        const sample=f.items[0].items[0]
        f.items=Array.from({length:40},(_,slot)=>({...sample,slot,uid:Core.uid()}))
        f.items.splice(13,1)
        draw()
        inside.parentElement.scrollTop=160
    }""")
    watch(p)
    move(p,12,13)
    check(p)
    assert p.evaluate("inside.parentElement.scrollTop===160 && opened.items.at(-1).slot===13")

    # Interrupt a closing tray, then let the next close finish. Only the
    # completed close can discard the controls and their icon grid.
    assert p.evaluate("""async()=>{
        const folder=opened,button=folderButton(pages,folder)
        closeFolder(true)
        trayMotion.pause()
        if(inside.model!==folder||!inside.childElementCount)return false
        openFolder(folder,button)
        await trayMotion.finished
        return inside.model===folder&&inside.parentElement.scrollTop===160
    }""")
    p.click('#folderClose')
    expect(p.locator('#folderLayer')).to_be_hidden()
    expect(p.locator('#inside .app')).to_have_count(0)
    assert p.evaluate('inside.metrics===null && inside.model===null')
    p.keyboard.press('Enter')
    expect(p.locator('#inside .app')).to_have_count(39)
    assert p.evaluate('inside.parentElement.scrollTop===160')

    # Windows uses the same regular slots in the tray and preserves its images.
    p.evaluate("""()=>{
        state.snapGrid=false
        opened.items=opened.items.slice(0,2)
        draw()
        inside.parentElement.scrollTop=0
    }""")
    assert p.evaluate("inside.metrics.cols") == 3
    watch(p)
    move(p,0,2)
    check(p)
    assert p.evaluate("opened.items.at(-1).slot===2 && !opened.items.at(-1).pos")
    # A swap inside the tray must update the cover without remounting images.
    watch(p)
    move(p,2,1)
    check(p)
    assert p.evaluate("""()=>{
        const tile=[...pages.querySelectorAll('.app')].find(t=>t.item===opened)
        return [...tile.querySelectorAll('.stack i')].map(i=>i.previewItem.slot)
    }""")==[1,2]
    p.evaluate("()=>{opened.items[0].slot=0;opened.items[1].slot=4;draw()}")
    assert p.evaluate("inside.metrics.cols") == 5
    watch(p)
    move(p,0,3)
    check(p)
    assert p.evaluate("opened.items.at(-1).slot===3 && !opened.items.at(-1).pos")

    # Local directory rows use native dragging, independent of the tray.
    p.click('#folderClose')
    p.evaluate("()=>view(true,'directory')")
    links=p.locator('.groupLine').nth(1).locator('.dirLinks .siteLink')
    expect(links).to_have_count(2)
    links.first.evaluate("el=>window.firstLink=el")
    drop(p,links.first,links.last)
    assert links.last.evaluate("el=>el===firstLink")
    assert not errors,errors


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome','firefox','extension']:
            with isolated(pw,target,ROOT/'dist') as (ctx,url):
                regression(ctx,url)
            print(target,'folder reorder OK')
