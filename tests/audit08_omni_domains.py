"""Keep the offline domain observations and require readable favorites.

Run after npm run build. Two processes can pass --material modern and
--material windows separately. Each writes its own files under dist.
"""
import argparse
import json

from directory import ROOT, expect, open_page, sync_playwright


VIEWPORTS = [(320, 540), (390, 844), (1280, 720)]
PREFIX = 'research.shared-directory.catalog.'
SAMPLES = [dict(id='user_' + key, name='检索',
                url=f'https://{PREFIX}{key}.invalid/?q=%s') for key in ('alpha', 'beta')]
OUTPUT = ROOT / 'dist' / 'audit08-favorites'


# Use a Range for the common prefix, not a count of characters. The first
# different letter cannot be seen if even the prefix overflows the text box.
MEASURE = """(el, prefix) => {
    const css = getComputedStyle(el)
    const r = document.createRange()
    r.selectNodeContents(el)
    const width = r.getBoundingClientRect().width
    const host = el.textContent
    if (host.startsWith(prefix)) r.setEnd(el.firstChild, prefix.length)
    const root = el.getRootNode()
    return {
        host, available:el.clientWidth, text:width,
        prefix:host.startsWith(prefix) ? r.getBoundingClientRect().width : null,
        clipped:el.scrollWidth > el.clientWidth && css.overflowX === 'hidden' &&
            css.whiteSpace === 'nowrap' && css.textOverflow === 'ellipsis',
        title:el.closest('[title]')?.title || null, selectable:css.userSelect !== 'none',
        tooltips:[...root.querySelectorAll('[role=tooltip],:popover-open,#tip')]
            .filter(x=>x.getClientRects().length).map(x=>x.innerText)
    }
}"""


def measure(label):
    return label.evaluate(MEASURE, PREFIX)


def check_row(row):
    # A wrapped range can have the same bounding width as a clipped label.
    # Check every line against its own box and the actual action hit areas.
    size = row.evaluate("""row=>{
        const domain = row.querySelector('.fav-name small')
        const name = row.querySelector('.fav-name span')
        const range = document.createRange()
        range.selectNodeContents(domain)
        const lines = [...range.getClientRects()]
        const box = domain.getBoundingClientRect()
        const bounds = row.getBoundingClientRect()
        const actions = [...row.querySelectorAll('button')].map(b=>b.getBoundingClientRect())
        const key = row.querySelector('kbd').getBoundingClientRect()
        const inside = (a,b) => a.left >= b.left-1 && a.right <= b.right+1 &&
            a.top >= b.top-1 && a.bottom <= b.bottom+1
        const separate = (a,b) => a.right <= b.left || b.right <= a.left ||
            a.bottom <= b.top || b.bottom <= a.top
        return {
            width:innerWidth, height:bounds.height, lines:lines.length, host:domain.textContent,
            shortcut:key.width > 0,
            fits:inside(box,bounds) && lines.every(r=>inside(r,box)) &&
                domain.scrollWidth <= domain.clientWidth+1 && domain.scrollHeight <= domain.clientHeight+1 &&
                name.scrollWidth <= name.clientWidth+1 && row.parentNode.scrollWidth <= row.parentNode.clientWidth+1,
            clear:actions.every(a=>inside(a,bounds) && separate(a,box) &&
                separate(a,name.getBoundingClientRect()) && separate(a,key)),
            buttons:actions.map(b=>[b.x-bounds.x,b.y-bounds.y,b.width,b.height])
        }
    }""")
    assert size['fits'] and size['clear'], size
    limit = 2 if size['host'].startswith(PREFIX) and size['width'] < 1280 else 1
    assert 1 <= size['lines'] <= limit, size
    assert size['shortcut'] == (size['width'] > 490), size
    buttons = size['buttons']
    assert len(buttons) == 3 and len({b[1] for b in buttons}) == 1, size
    for i, (x, _, width, height) in enumerate(buttons):
        assert width >= (24 if size['width'] <= 490 else 26) and height >= 30, size
        if i:
            assert x >= buttons[i-1][0] + buttons[i-1][2] + 4, size
    return size


def keyboard(page, row):
    label = row.locator('.fav-name small')
    initial = measure(label)
    result = dict(initial=initial, geometry=check_row(row), aria=row.aria_snapshot(), keyboard=[],
                  id=row.locator('.logo').get_attribute('data-id'))
    assert initial['host'] in result['aria']
    # Traverse the actual tab order, without activating sort/remove controls.
    for _ in range(row.locator('button:enabled').count()):
        page.keyboard.press('Tab')
        active = row.locator(':focus')
        expect(active).to_be_visible()
        result['keyboard'].append(dict(control=active.get_attribute('aria-label'), **measure(label)))
    return result


def pointers(page, session, row, result):
    label = row.locator('.fav-name small')
    label.hover()
    page.wait_for_timeout(650)  # allow a delayed hover hint
    result['hover'] = measure(label)
    label.click()
    result['click'] = measure(label)
    page.mouse.move(0, 0)
    label.tap()
    result['tap'] = measure(label)
    box = label.bounding_box()
    point = dict(x=box['x'] + box['width']/2, y=box['y'] + box['height']/2)
    session.send('Input.dispatchTouchEvent', dict(type='touchStart', touchPoints=[point]))
    try:
        page.wait_for_timeout(700)
        result['hold'] = measure(label)
    finally:
        session.send('Input.dispatchTouchEvent', dict(type='touchEnd', touchPoints=[]))
    result['release'] = measure(label)


def favorites(page, manager, session, path, custom):
    page.evaluate("settings('omni')")
    rows = manager.locator('section[data-page=favorites] .fav-list .row')
    expect(rows).to_have_count(4)
    expect(rows.first).to_be_visible()
    page.evaluate('async()=>{await document.fonts.ready; await new Promise(requestAnimationFrame)}')
    page.screenshot(path=path, animations='disabled')
    count = len(SAMPLES) if custom else rows.count()
    manager.locator('.page-head button').first.focus()
    records = [keyboard(page, rows.nth(i)) for i in range(count)]
    for i, record in enumerate(records):
        pointers(page, session, rows.nth(i), record)
        assert check_row(rows.nth(i)) == record['geometry']
    if custom:
        names = rows.locator('.fav-name span').all_text_contents()
        for i, sample in enumerate(SAMPLES):
            assert names[i] == sample['name']
            assert sample['url'] == 'https://' + records[i]['initial']['host'] + '/?q=%s'
        # Exercise the buttons after wrapping, including their focus handoff.
        rows.nth(1).get_by_role('button', name='上移').tap()
        expect(rows.first.locator('.logo')).to_have_attribute('data-id', SAMPLES[1]['id'])
        page.keyboard.press('Tab')
        expect(rows.first.get_by_role('button', name='下移')).to_be_focused()
        page.keyboard.press('Enter')
        expect(rows.first.locator('.logo')).to_have_attribute('data-id', SAMPLES[0]['id'])
    return records


def check(context, url, material, path, width, height):
    page, errors = open_page(context, url)
    session = context.new_cdp_session(page)
    page.evaluate("settings('home')")
    page.locator('select[name=windowsSettings]').select_option('1' if material == 'windows' else '0')
    expect(page.locator('html')).to_have_attribute('data-ui', material)
    assert page.evaluate('[innerWidth,innerHeight]') == [width, height]
    manager = page.locator('#workspace[open]')
    defaults = favorites(page, manager, session, path + '-defaults.png', False)
    page.evaluate("settings('home')")
    # Keep four visible rows to avoid an extra scrollbar in only one sample.
    page.evaluate("""async ({samples, replace})=>{
        const backup = await TablayOmni.exportBackup()
        backup.config.engines.push(...samples)
        backup.config.hidden.push(...replace)
        backup.config.order = [...samples.map(s=>s.id), ...(backup.config.order || [])]
        await TablayOmni.restoreBackup(await TablayOmni.restorePlan(backup), false)
    }""", dict(samples=SAMPLES, replace=[item['id'] for item in defaults[-2:]]))
    custom = favorites(page, manager, session, path + '-same-name.png', True)

    # The manager uses the pane width, while shortcut visibility depends on
    # the viewport. The settings sidebar also changes width at 741px.
    edges = []
    if width == 320:
        for edge in (490, 491, 620, 740, 741, 760):
            page.set_viewport_size(dict(width=edge, height=height))
            edges.append([check_row(row) for row in manager.locator('.fav-list .row').all()])
        page.set_viewport_size(dict(width=width, height=height))

    # Separately verify the indirect route when the user knows the suffix.
    manager.locator('nav [data-page=library]').tap()
    search = manager.locator('#platformSearch')
    for item in defaults:
        search.fill(item['initial']['host'])
        info = manager.locator(f'.platform[data-platform="{item["id"]}"] .platform-info small')
        expect(info).to_be_visible()
        item['library'] = measure(info)
        assert item['initial']['host'] in item['library']['title']
    search.fill('alpha.invalid')
    result = manager.locator('.platform[data-platform=user_alpha]')
    expect(result).to_be_visible()
    expect(manager.locator('.platform[data-platform=user_beta]')).to_have_count(0)
    library = measure(result.locator('.platform-info small'))
    assert library['title'] == SAMPLES[0]['url']
    page.screenshot(path=path + '-library.png', animations='disabled')
    result.locator('button[title=编辑]').tap()
    field = manager.get_by_label('搜索网址', exact=True)
    expect(field).to_have_value(SAMPLES[0]['url'])
    field.tap()
    page.keyboard.press('End')
    library['end'] = field.evaluate('x=>x.selectionStart === x.value.length')
    assert library['end']
    assert not errors, errors
    return dict(viewport=[width, height], defaults=defaults, same_name=custom, library=library, edges=edges)


def run(pw, target, material):
    # As in the 01 baseline, keep native scrollbars even in headless mode.
    launch = dict(headless=True, ignore_default_args=['--hide-scrollbars'])
    stem = f'{target}-{material}'
    results = []
    for width, height in VIEWPORTS:
        options = dict(offline=True, has_touch=True, reduced_motion='reduce',
                       viewport=dict(width=width, height=height))
        if target == 'extension':
            ext = ROOT / 'dist' / 'chrome'
            ctx = pw.chromium.launch_persistent_context(
                '', channel='chromium', **launch, **options,
                args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}'])
            url = 'chrome://newtab/'
        else:
            browser = pw.chromium.launch(channel='msedge', **launch)
            ctx = browser.new_context(**options)
            url = (ROOT / 'dist' / 'edge' / 'index.html').as_uri()
        try:
            data = check(ctx, url, material, str(OUTPUT / f'{stem}-{width}'), width, height)
            data['browser'] = ctx.browser.version
            results.append(data)
            for group in ('defaults', 'same_name'):
                labels = [r['initial'] for r in data[group]]
                print(stem, width, group, [(r['host'], r['available'], r['clipped']) for r in labels])
        finally:
            ctx.close()
            if target == 'edge':
                browser.close()
    (OUTPUT / f'{stem}.json').write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--target', choices=['edge', 'extension'], default='edge')
    parser.add_argument('--material', choices=['modern', 'windows'])
    args = parser.parse_args()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        for material in ([args.material] if args.material else ['modern', 'windows']):
            run(pw, args.target, material)
