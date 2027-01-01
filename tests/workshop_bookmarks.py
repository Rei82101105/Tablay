"""A background bookmark refresh must not discard a tile workshop draft."""
from bookmarks import ROOT, expect, seed, sync_playwright, test_extension, tree
from tile_drag_workflow import pin
from tile_workshop import art, editor, start


def check(ctx):
    p = ctx.new_page()
    errors = []
    p.on('pageerror', lambda error: errors.append(str(error)))
    p.set_default_timeout(6000)
    p.goto('chrome://newtab/')
    p.wait_for_function('ready')
    bar = seed(p)
    site = p.evaluate("""bar=>chrome.bookmarks.create({
        parentId:bar, title:'Project', url:'https://github.com/test'})""", bar)
    p.evaluate("async()=>{await view(true,'tablet');settings('bookmarks')}")
    p.locator('.copyOnly').click()
    p.locator('#bookmarkAll').check()
    p.locator('#previewSource').click()
    p.locator('#applySource').click()
    expect(p.locator('#modal')).to_be_hidden()
    p.evaluate("async()=>{if(studio.open)closeStudio();await view(true,'tiles')}")
    assert p.evaluate("Core.siteSource(state,'tiles')") == 'auto'

    def rename(title):
        p.evaluate("([id,title])=>chrome.bookmarks.update(id,{title})", [site['id'], title])
        return tree(p)

    def paint(w, color):
        field = w.locator('#hex')
        field.fill(color)
        field.press('Enter')
        expect(field).to_have_value(color)
        return field

    # Start the change after opening the standalone editor, not Settings.
    pin(p, 'Project').click(button='right')
    p.locator('.t-menu [aria-label="磁贴工坊"]').click()
    w = editor(p)
    field = paint(w, '#8643A4')
    after = rename('Project A')
    p.wait_for_timeout(700)  # Beyond both the bookmark debounce and normal read.
    expect(w).to_be_visible()
    expect(field).to_have_value('#8643A4')
    assert not art(p, 'tiles-auto')
    w.locator('#apply').click()
    expect(pin(p, 'Project A')).to_be_visible()
    assert tree(p) == after
    applied = art(p, 'tiles-auto')
    assert applied['items']['github.com']['bg'].upper() == '#8643A4'
    assert not art(p)
    print('Bookmark change during workshop, apply and resume OK', flush=True)

    # Force a real read to complete after the editor opens, then discard.
    p.evaluate("""()=>{
        const api=Platform.api.bookmarks, getTree=api.getTree
        api.getTree=async()=>{
            api.getTree=getTree
            const tree=await getTree.call(api)
            await new Promise(resolve=>{
                window.finishRead=resolve
                document.documentElement.dataset.readPending='yes'
            })
            return tree
        }
    }""")
    p.evaluate("id=>chrome.bookmarks.update(id,{title:'Project B'})", site['id'])
    expect(p.locator('html')).to_have_attribute('data-read-pending', 'yes')
    after = tree(p)
    w = start(p)
    w.locator('#filter').fill('github')
    field = paint(w, '#234567')
    p.evaluate('window.finishRead()')
    p.wait_for_timeout(550)
    expect(w).to_be_visible()
    expect(field).to_have_value('#234567')
    w.locator('#close').click()
    expect(pin(p, 'Project B')).to_be_visible()
    assert art(p, 'tiles-auto') == applied
    assert tree(p) == after
    p.reload()
    p.wait_for_function('ready')
    p.evaluate("()=>view(true,'tiles')")
    expect(pin(p, 'Project B')).to_be_visible()
    assert art(p, 'tiles-auto') == applied
    assert not errors, errors
    print('Already running read, discard, resume and reload OK', flush=True)


if __name__ == '__main__':
    with sync_playwright() as pw, test_extension(pw, ROOT / 'dist' / 'chrome') as ctx:
        check(ctx)
