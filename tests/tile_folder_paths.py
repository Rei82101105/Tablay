"""Offline regression for nested pin identity, folder cleanup and dissolution.

Run after building Full with python -B -X utf8 tests/tile_folder_paths.py edge via.
"""
import sys

from playwright.sync_api import expect, sync_playwright
from directory import open_page
from integration import ROOT, arrange_tiles, isolated
from tile_drag_workflow import center, clean, pin, section, settle, start


def choose(p, target, name):
    target.click(button='right')
    p.locator(f'.t-menu [aria-label="{name}"]').click()
    settle(p)


def reload(p):
    p.reload()
    expect(p.locator('.t-board')).to_be_visible()
    settle(p)


def seed(p, local=False, alias=False):
    p.evaluate("""async ([local,alias])=>{
        await view(true,'tablet')
        Core.setEnabled(state,'tiles',true)
        state.tileDesktopPinned=true
        state.motion=false
        const site=name=>({uid:Core.uid(),name,url:'https://test.example/'+name})
        const [a,b,c,d]=[...'ABCD'].map(site)
        if(alias)d.url=b.url
        const sub={uid:Core.uid(),name:'子目录',items:[a,b]}
        const pin=(site,size='m')=>({uid:site.uid,size})
        state.pages=[{uid:Core.uid(),items:local?[a,b,c,d]:[sub,c,d]}]
        state.page=0
        // Like pinning A independently from All sites while its folder is pinned.
        const pins=local?[pin(a),pin(b),pin(c)]:[pin(sub),pin(a,'s'),pin(c,'w')]
        state.desktopData={tiles:JSON.stringify({
            auto:false,size:100,columns:4,lanes:2,timeCard:'off',searchCard:'off',
            groups:[{name:'组合',lane:0,pins},{name:'目的',lane:1,pins:[pin(d)]}]
        })}
        await view(true,'tiles')
    }""", [local, alias])
    original = p.evaluate('state.pages')
    if local:
        start(p, 'A', center(pin(p, 'B')))
        p.mouse.up()
        expect(p.locator('.t-content .t-label')).to_have_text(['B', 'A'])
        p.keyboard.press('Escape')
    choose(p, section(p, '组合').locator('.t-header'), '转为文件夹')
    reload(p)
    pin(p, '组合').click()
    return original


def contents(p):
    # A custom hover hint temporarily suppresses the native title.
    return p.locator('.t-content .t-pin').evaluate_all("els=>els.map(el=>el.getAttribute('aria-label'))")


def transfer(p, name, merge=False, offset=0):
    x, y = center(pin(p, 'D'))
    start(p, name, (x + offset, y if merge else y + 62))
    expect(p.locator('.t-join' if merge else '.t-target')).to_be_visible()
    p.mouse.up()
    clean(p)
    if merge:
        assert contents(p) == ['D', name]
        p.keyboard.press('Escape')
    else:
        expect(section(p, '目的').locator(f'.t-pin[aria-label="{name}"]')).to_be_visible()


def separate_references(p, nested, merge):
    original = seed(p)
    assert contents(p) == ['子目录', 'A', 'C']
    pin(p, '子目录').click()
    assert contents(p) == ['A', 'B']
    if not nested:
        p.keyboard.press('Escape')
    transfer(p, 'A', merge)
    for repeat in (False, True):
        if repeat:
            reload(p)
        parent = pin(p, '组合')
        expect(parent.locator('.is-folder i')).to_have_count(3 if nested else 2)
        parent.click()
        assert contents(p) == (['子目录', 'A', 'C'] if nested else ['子目录', 'C']), contents(p)
        pin(p, '子目录').click()
        assert contents(p) == (['B'] if nested else ['A', 'B']), contents(p)
    assert p.evaluate('state.pages') == original


def empty_local_folder(p):
    original = seed(p, local=True)
    for i, name in enumerate(('A', 'B')):
        assert contents(p) == ['文件夹', 'C']
        pin(p, '文件夹').click()
        transfer(p, name, offset=i*104)
        reload(p)
        pin(p, '组合').click()
    assert contents(p) == ['C'], contents(p)
    expect(pin(p, '组合').locator('.is-folder i')).to_have_count(1)
    assert p.evaluate('state.pages') == original


def dissolve(p, nested, convert=False):
    original = seed(p)
    expected = [['A', 's'], ['C', 'w']]
    if nested:
        choose(p, pin(p, '子目录'), '解散文件夹')
        assert sorted(contents(p)) == ['A', 'B', 'C'], contents(p)
        expect(pin(p, '组合').locator('.is-folder i')).to_have_count(3)
        expected.insert(1, ['B', 'm'])
    else:
        expected.append(['子目录', 'm'])
    p.keyboard.press('Escape')
    choose(p, pin(p, '组合'), '转为分组' if convert else '解散文件夹')
    for repeat in (False, True):
        if repeat:
            reload(p)
        tiles = p.locator('.t-column').first.locator('.t-grid > .t-pin')
        actual = tiles.evaluate_all("els=>els.map(el=>[el.getAttribute('aria-label'),el.dataset.size])")
        assert sorted(actual) == expected, actual
    assert p.evaluate('state.pages') == original


def arrange_nested_site(p):
    original = seed(p)
    done = arrange_tiles(p)
    pin(p, '子目录').click()
    before = p.url
    pin(p, 'B').click()
    assert p.url == before, p.url
    expect(p.locator('.t-menu [aria-label=重命名]')).to_be_visible()
    expect(p.locator('.t-menu [aria-label=从文件夹移除]')).not_to_be_focused()
    p.keyboard.press('Escape')
    expect(done).to_be_visible()
    transfer(p, 'B')
    expect(p.locator('.t-menu')).to_be_hidden()
    reload(p)
    expect(section(p, '目的').locator('[aria-label=B]')).to_be_visible()
    pin(p, '组合').click()
    pin(p, '子目录').click()
    assert contents(p) == ['A']
    assert p.evaluate('state.pages') == original


def remove_nested_site(p):
    original = seed(p, alias=True)
    pin(p, '子目录').click()
    choose(p, pin(p, 'A'), '固定到“开始”屏幕')
    reload(p)
    standalone = section(p, '目的').locator('[aria-label=A]')
    expect(standalone).to_be_visible()
    pin(p, '组合').click()
    pin(p, '子目录').click()
    child = p.locator('.t-content .t-pin[aria-label=A]')
    child.click(button='right')
    menu = p.locator('.t-menu')
    expect(menu.locator('[aria-label="从“开始”屏幕取消固定"]')).to_have_count(0)
    menu.locator('[aria-label=从文件夹移除]').click()
    expect(standalone).to_be_visible()
    reload(p)
    expect(standalone).to_be_visible()
    pin(p, '组合').click()
    assert contents(p) == ['子目录', 'A', 'C']
    pin(p, '子目录').click()
    assert contents(p) == ['B']
    # B and D are distinct bookmarks of the same URL. Removing B must keep D
    # and the now-empty source folder, which can later receive new bookmarks.
    choose(p, pin(p, 'B'), '从文件夹移除')
    reload(p)
    expect(pin(p, 'D')).to_be_visible()
    pin(p, '组合').click()
    pin(p, '子目录').click()
    assert contents(p) == []
    assert p.evaluate('state.pages') == original


def rejoin_dissolved(p):
    original = seed(p)
    pin(p, '子目录').click()
    choose(p, pin(p, 'B'), '固定到“开始”屏幕')
    reload(p)
    pin(p, '组合').click()
    choose(p, pin(p, '子目录'), '解散文件夹')
    p.keyboard.press('Escape')
    start(p, 'B', center(pin(p, '组合')))
    p.mouse.up()
    for repeat in (False, True):
        if repeat:
            reload(p)
            pin(p, '组合').click()
        assert sorted(contents(p)) == ['A', 'B', 'C'], contents(p)
        expect(pin(p, '组合').locator('.is-folder i')).to_have_count(3)
    assert p.evaluate('state.pages') == original


def dissolved_path(p):
    original = seed(p)
    choose(p, pin(p, '子目录'), '解散文件夹')
    reload(p)
    pin(p, '组合').click()
    transfer(p, 'B')
    reload(p)
    pin(p, '组合').click()
    assert sorted(contents(p)) == ['A', 'C'], contents(p)
    assert p.evaluate('state.pages') == original


def nested_sizes(p):
    original = seed(p)
    p.keyboard.press('Escape')
    header = p.locator('.t-column').first.locator('.t-head .t-header')
    header.click()
    p.locator('.t-head input').fill('外层')
    p.keyboard.press('Enter')
    choose(p, header, '转为文件夹')
    pin(p, '外层').click()
    choose(p, pin(p, '组合'), '解散文件夹')
    for repeat in (False, True):
        if repeat:
            reload(p)
            pin(p, '外层').click()
        assert pin(p, 'A').get_attribute('data-size') == 's'
        assert pin(p, 'C').get_attribute('data-size') == 'w'
    assert p.evaluate('state.pages') == original


def check(ctx, url):
    p, errors = open_page(ctx, url)
    for nested in (False, True):
        for merge in (False, True):
            separate_references(p, nested, merge)
    empty_local_folder(p)
    dissolve(p, nested=False)
    dissolve(p, nested=True)
    dissolve(p, nested=True, convert=True)
    arrange_nested_site(p)
    remove_nested_site(p)
    rejoin_dissolved(p)
    dissolved_path(p)
    nested_sizes(p)
    assert not errors, errors
    p.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge']:
            with isolated(pw, target, ROOT / 'dist') as (context, url):
                check(context, url)
            print(target, 'nested tile folder paths OK')
