"""Touch, keyboard and mouse actions on phone folders stay within the editor."""
import sys
from directory import ROOT, open_page, sync_playwright, expect


def check(pw, target):
    browser = pw.chromium.launch(channel='msedge' if target == 'edge' else target)
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True,
                              has_touch=True, offline=True, reduced_motion='reduce')
    url = (ROOT/'dist'/target/'index.html').as_uri()
    p, errors = open_page(ctx, url)
    p.evaluate("""async()=>{
        await view(true,'tablet')
        const folder=(name,items)=>({uid:Core.uid(),name,items:slots(items)})
        const sub=folder('子目录',[site('child','https://child.example/')])
        const root=folder('资料',[sub,site('sibling','https://sibling.example/')])
        state.pages=[{uid:Core.uid(),items:slots([root,site('A','https://a.example/')])}]
        state.placements=[]
        state.horizontal=true
        state.snapGrid=true
        state.motion=false
        state.page=0
        draw()
    }""")
    folder = p.locator('#pages .app:has(.folderSelect) .launch')
    corner = p.locator('#pages .folderSelect')
    layer = p.locator('#folderLayer')
    title = p.locator('#folderTitle')
    size = p.locator('#folderSize')
    expect(corner).to_be_hidden()
    p.evaluate('organize(true)')
    expect(corner).to_be_visible()
    corner.tap()
    expect(corner).to_have_attribute('aria-pressed', 'true')
    expect(layer).to_be_hidden()
    folder.tap()
    expect(layer).to_be_visible()
    expect(title).to_have_text('资料')
    expect(size).to_have_accessible_name('放大文件夹')
    expect(corner).to_have_attribute('aria-pressed', 'false')
    expect(p.locator('#phoneTools')).to_be_hidden()
    expect(p.locator('#doneEditing')).to_be_hidden()
    assert layer.evaluate("""el=>{
        const r=el.getBoundingClientRect()
        return r.left<=.5&&r.top<=.5&&r.right>=innerWidth-.5&&r.bottom>=innerHeight-.5
    }""")
    expect(p.locator('#deskBatch')).to_be_hidden()
    assert p.evaluate('organizing&&!DeskBatch.active()')
    p.locator('#inside .launch[aria-label="子目录"]').tap()
    expect(title).to_have_text('子目录')
    expect(size).to_be_hidden()
    p.locator('#inside .launch').tap()
    p.locator('#inside .launch').click(button='middle')
    assert p.url == url and len(ctx.pages) == 1
    assert p.evaluate('opened.name==="子目录"&&organizing')
    p.locator('#folderBack').tap()
    expect(title).to_have_text('资料')
    title.tap()
    rename = p.locator('#folderRename')
    rename.fill('常用')
    rename.press('Enter')
    expect(title).to_have_text('常用')
    p.keyboard.press('Escape')
    expect(layer).to_be_hidden()
    expect(folder).to_have_accessible_name('常用')
    expect(corner).to_have_accessible_name('选择文件夹 · 常用')
    expect(p.locator('#phoneTools')).to_be_visible()
    expect(p.locator('#doneEditing')).to_be_visible()
    assert p.evaluate('organizing')
    folder.focus()
    p.keyboard.press('Enter')
    expect(layer).to_be_visible()
    size.tap()
    expect(layer).to_be_hidden()
    expect(p.locator('#pages .largeFolder')).to_have_count(1)
    assert p.evaluate('organizing&&current().items[0].largeFolder')
    folder.tap()
    expect(title).to_have_text('常用')
    expect(size).to_have_accessible_name('缩小文件夹')
    size.tap()
    expect(p.locator('#pages .largeFolder')).to_have_count(0)
    folder.click(modifiers=['Control'])
    expect(corner).to_have_attribute('aria-pressed', 'true')
    corner.tap()
    expect(corner).to_have_attribute('aria-pressed', 'false')

    # Lifting and cancelling a drag must not synthesize a folder tap.
    box = folder.bounding_box()
    x, y = box['x'] + box['width']/2, box['y'] + box['height']/2
    p.mouse.move(x, y)
    p.mouse.down()
    p.mouse.move(x, y + 52, steps=6)
    expect(p.locator('#dragItem')).to_be_visible()
    p.keyboard.press('Escape')
    p.mouse.up()
    expect(layer).to_be_hidden()
    assert p.evaluate('organizing&&!drag')
    # Mouse and keyboard can re-open after a cancelled drag. Moving an
    # inner site out dismisses the overlay, keeping desktop editing live.
    folder.focus()
    p.keyboard.press('Enter')
    child = p.locator('#inside .launch[aria-label="sibling"]')
    for cancel in (True, False):
        box = child.bounding_box()
        p.mouse.move(box['x'] + box['width']/2, box['y'] + box['height']/2)
        p.mouse.down()
        p.mouse.move(169, 616, steps=12)
        expect(layer).to_be_hidden()
        assert p.evaluate('drag.el===inside && inside.model===drag.src && !!inside.metrics')
        if cancel:
            p.keyboard.press('Escape')
        p.mouse.up()
        if cancel:
            expect(child).to_be_visible()
            assert p.evaluate('inside.model===opened && !drag')
    assert p.evaluate('!inside.childElementCount && !inside.model && !inside.metrics')
    expect(p.locator('#pages .launch[aria-label="sibling"]')).to_be_visible()
    expect(p.locator('#doneEditing')).to_be_visible()
    assert p.evaluate('organizing&&!drag&&!opened')
    folder.tap()
    expect(layer).to_be_visible()
    p.touchscreen.tap(8, 18)
    expect(layer).to_be_hidden()
    assert p.evaluate('organizing')
    p.locator('#doneEditing').tap()
    expect(corner).to_be_hidden()
    folder.focus()
    p.keyboard.press('Enter')
    expect(title).to_have_text('常用')
    expect(size).to_be_visible()
    p.locator('#folderClose').tap()
    assert not errors, errors
    browser.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'chrome']:
            check(pw, target)
            print(target, 'phone folder edit navigation OK')
