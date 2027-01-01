"""Batch editing keeps the user's selection, background and scale."""
from io import BytesIO
import json
import sys
from zipfile import ZipFile, ZIP_DEFLATED

from tile_workshop import ROOT, RING, art, download, expect, file, isolated, open_page, start, sync_playwright


def picked(w):
    return w.locator('.card').evaluate_all(
        "rows=>rows.flatMap((r,i)=>r.querySelector('input').checked?[i]:[])")


def ranges(p):
    w = start(p)
    labels = w.locator('.card label')
    labels.nth(7).click()
    labels.nth(0).click()
    labels.nth(4).click(modifiers=['Shift'])
    assert picked(w) == [0, 1, 2, 3, 4, 7]
    labels.nth(2).click(modifiers=['Shift'])
    assert picked(w) == [0, 1, 2, 7]
    expect(w.locator('#apply')).to_have_text('应用 4 枚')
    # Start by unchecking, then shorten an exclusion range too.
    w.locator('#all').check()
    labels.nth(0).click()
    labels.nth(4).click(modifiers=['Shift'])
    assert picked(w) == list(range(5, labels.count()))
    labels.nth(2).click(modifiers=['Shift'])
    assert picked(w) == list(range(3, labels.count()))
    w.locator('#close').click()


def replace(w):
    w.locator('#image').set_input_files(dict(name='ring.svg', mimeType='image/svg+xml', buffer=RING))
    expect(w.locator('#method')).to_have_text('图片描摹')


def retrace(p):
    w = start(p)
    replace(w)
    # Change the selection within the debounce interval. A later result
    # must not re-select the edited icon or clobber a different checkbox.
    w.locator('#fine').evaluate("""fine=>{
      const root=fine.getRootNode()
      fine.click()
      root.querySelector('#deselect').click()
      root.querySelector('[aria-label="选择 youtube.com"]').click()
    }""")
    expect(w.locator('#undo')).to_be_enabled()
    expect(w.locator('.picked')).to_have_count(1)
    expect(w.locator('[aria-label="选择 youtube.com"]')).to_be_checked()
    expect(w.locator('[aria-label="选择 github.com"]')).not_to_be_checked()
    w.locator('[aria-label="编辑 github.com"]').click()
    expect(w.locator('#method')).to_have_text('矢量描摹')
    w.locator('#fine').evaluate("""fine=>{
      fine.click()
      const field=fine.getRootNode().querySelector('#hex')
      field.focus()
      field.value='#CC3344'
      field.dispatchEvent(new Event('input',{bubbles:true}))
    }""")
    expect(w.locator('#undo')).to_be_enabled()
    expect(w.locator('#hex')).to_have_value('#CC3344')
    w.locator('#hex').press('Enter')
    expect(w.locator('#color')).to_have_value('#cc3344')
    w.locator('#close').click()


def change_color(w):
    w.locator('#hex').fill('ED3224')
    w.locator('#hex').press('Enter')


def brand(w):
    w.locator('#brand').fill('YouTube')
    w.locator('#brand').press('Enter')
    expect(w.locator('#method')).to_contain_text('手动匹配')


def history(p):
    w = start(p)
    change_color(w)
    w.locator('#undo').click()
    brand(w)
    expect(w.locator('#hex')).to_have_value('#EA3525')
    change_color(w)
    w.locator('#undo').click()
    w.locator('#redo').click()
    replace(w)
    expect(w.locator('#hex')).to_have_value('#ED3224')
    w.locator('#reset').click()
    brand(w)
    expect(w.locator('#hex')).to_have_value('#EA3525')
    w.locator('#close').click()


def save(w):
    w.locator('#apply').click()
    expect(w).not_to_be_visible()


def undo_saves(p, count):
    for _ in range(count):
        p.keyboard.press('Control+z')
    assert not art(p), art(p)


def local_brand_names(p):
    w = start(p)
    field = w.locator('#brand')
    rows = w.locator('#matches button')
    p.mouse.move(2, 2)
    for query, name in [('Ｂ 站', 'Bilibili'), ('哔哩', 'Bilibili'), ('知乎', 'Zhihu'),
                        ('网易云', 'NetEase Cloud Music'), ('谷歌学术', 'Google Scholar'),
                        ('微信', 'WeChat'), ('谷歌', 'Google')]:
        field.fill(query)
        expect(rows.first.locator('span')).to_have_text(name)
        expect(rows.first.locator('small')).to_contain_text(query.replace('Ｂ ', 'B'))
    assert rows.count() >= 3
    assert rows.first.evaluate("b=>getComputedStyle(b).backgroundColor") != rows.nth(1).evaluate(
        "b=>getComputedStyle(b).backgroundColor")
    field.press('Enter')
    expect(w.locator('.picked')).to_have_count(1)
    expect(w.locator('#method')).to_have_text('手动匹配 · Google')
    expect(w.locator('#matches')).to_be_hidden()
    p.keyboard.press('Control+z')
    expect(w.locator('.picked')).to_have_count(0)
    field.fill('https://scholar.google.com/')
    expect(rows.first.locator('span')).to_have_text('Google Scholar')
    field.fill('完全不存在的品牌')
    expect(rows).to_have_count(0)
    field.press('Enter')
    expect(w.locator('.picked')).to_have_count(0)
    w.locator('#close').click()


def modal_history(p):
    # Keep a real desktop action under the dialog. A key leaking through
    # after a disabled button loses focus used to undo that saved action.
    w = start(p)
    w.locator('#size').press('ArrowRight')
    save(w)
    saved = art(p)
    assert saved
    w = start(p)
    size = w.locator('#size')
    expect(size).to_have_value('45')
    size.press('ArrowRight')
    download(p, 'png')
    p.keyboard.press('Control+z')
    assert art(p) == saved, 'Export left desktop undo active behind the workshop'
    expect(size).to_have_value('45')
    w.locator('h2').click()
    p.keyboard.press('Control+Shift+z')
    expect(size).to_have_value('46')
    w.locator('#preview img').click()
    p.keyboard.press('Control+z')
    expect(size).to_have_value('45')
    p.keyboard.press('Control+z')
    assert art(p) == saved
    expect(w).to_be_visible()
    w.locator('#filter').press('g')
    expect(w.locator('#filter')).to_have_value('g')
    p.keyboard.press('Control+z')
    expect(w.locator('#filter')).to_have_value('')
    expect(w.locator('#redo')).to_be_enabled()
    w.locator('#close').click()
    undo_saves(p, 1)


def size_only(p):
    w = start(p)
    w.locator('#size').press('ArrowRight')
    save(w)
    w = start(p)
    brand(w)
    expect(w.locator('#size')).to_have_value('45')
    assert w.locator('#hex').input_value() == '#EA3525', 'Resizing pinned the previous brand color'
    w.locator('#reset').click()
    brand(w)
    expect(w.locator('#hex')).to_have_value('#EA3525')
    w.locator('#close').click()
    undo_saves(p, 1)


def same_color(p):
    w = start(p)
    w.locator('#auto').check()
    save(w)
    w = start(p)
    color = w.locator('#hex')
    expect(color).to_have_value('#162743')
    color.click()
    color.press('Tab')
    expect(w.locator('#apply')).to_be_disabled()
    color.fill('162743')
    color.press('Escape')
    expect(w.locator('#undo')).to_be_disabled()
    # Explicitly entering the suggested swatch is different from tabbing
    # through the field. Clicking Apply should also work without Enter.
    color.fill('162743')
    assert w.locator('#apply').is_enabled(), 'Explicit color input was ignored'
    save(w)
    w = start(p)
    brand(w)
    expect(w.locator('#hex')).to_have_value('#162743')
    w.locator('#close').click()
    undo_saves(p, 2)


def matching_kit(p):
    # The standalone sample ZIP uses exactly the default brand colors.
    rows = [('github.com', 'github', '#162743'), ('bilibili.com', 'bilibili', '#E24A7B'),
            ('obsidian.md', 'obsidian', '#7745CA'), ('youtube.com', 'youtube', '#EA3525')]
    items = [dict(host=host, brand=key, background=bg, size=44) for host, key, bg in rows]
    archive = BytesIO()
    with ZipFile(archive, 'w', compression=ZIP_DEFLATED) as z:
        z.writestr('tiles.json', json.dumps(dict(format='tablay-tile-assets-v1', items=items)))
    w = start(p)
    w.locator('#auto').check()
    file(w, archive.getvalue())
    expect(w.locator('#apply')).to_have_text('应用 4 枚')
    save(w)
    explicit = art(p)['items']
    assert set(explicit) == {r[0] for r in rows}, ('Dropped matching ZIP entries', explicit)
    w = start(p)
    w.locator('#auto').uncheck()
    save(w)
    assert art(p)['items'] == explicit
    w = start(p)
    w.locator('[aria-label="选择 github.com"]').check()
    with ZipFile(BytesIO(download(p, 'download'))) as z:
        entry = json.loads(z.read('tiles.json'))['items'][0]
        assert set(entry) == {'file', 'mark', 'host', 'brand', 'background', 'size'}, entry
    brand(w)
    expect(w.locator('#hex')).to_have_value('#162743')
    w.locator('#close').click()
    undo_saves(p, 2)


def batch(p):
    w = start(p)
    change_color(w)
    w.locator('#size').press('ArrowRight')
    w.locator('[aria-label="选择 jd.com"]').check()
    w.locator('[aria-label="编辑 github.com"]').click()
    w.locator('#sizeAll').click()
    w.locator('#paintAll').click()
    w.locator('#scope').select_option('checked')
    w.locator('[aria-label="编辑 jd.com"]').click()
    w.locator('#scan').click()
    expect(w.locator('.workbench')).not_to_have_attribute('aria-busy', 'true')
    expect(w.locator('#method')).to_have_text('网站图标描摹')
    expect(w.locator('#hex')).to_have_value('#ED3224')
    expect(w.locator('#size')).to_have_value('45')
    w.locator('#undo').click()
    w.locator('#redo').click()
    replace(w)
    brand(w)
    expect(w.locator('#hex')).to_have_value('#ED3224')
    expect(w.locator('#size')).to_have_value('45')
    w.locator('#apply').click()
    expect(w).not_to_be_visible()
    saved = art(p)['items']
    assert set(saved) == {'github.com', 'jd.com'}, saved
    assert saved['jd.com']['brand'] == 'youtube'
    assert all(x['bg'] == '#ED3224' and x['size'] == 45 for x in saved.values()), saved
    w = start(p)
    w.locator('[aria-label="编辑 jd.com"]').click()
    w.locator('#cached').click()
    expect(w.locator('#method')).to_have_text('网站图标描摹')
    expect(w.locator('#hex')).to_have_value('#ED3224')
    expect(w.locator('#size')).to_have_value('45')
    w.locator('#close').click()


def run(pw, target):
    with isolated(pw, target, ROOT / 'dist') as (ctx, url):
        p, errors = open_page(ctx, url)
        p.evaluate("async()=>{state.motion=false;Core.setEnabled(state,'tiles',true);await view(true,'tiles');draw()}")
        ranges(p)
        retrace(p)
        history(p)
        local_brand_names(p)
        modal_history(p)
        size_only(p)
        same_color(p)
        matching_kit(p)
        batch(p)
        assert not errors, errors
        print(target, 'workshop range, retrace, color and scale OK', flush=True)


if __name__ == '__main__':
    with sync_playwright() as pw:
        for platform in sys.argv[1:] or ['edge', 'extension', 'via']:
            run(pw, platform)
