"""Offline home-selection races and tile settings focus in disposable tabs."""
import argparse
from pathlib import Path
import traceback

from config_database import second
from directory import ROOT, expect, isolated, open_page, sync_playwright


def delay_catalog(page):
    # Hold only the first caller. A second click or a different tab's restore
    # must still be able to use the real bundled catalog while this one waits.
    page.evaluate("""()=>{
        delete window.releaseFirstChoice
        const load=ensureCatalog
        ensureCatalog=()=>{
            ensureCatalog=load
            return load().then(()=>new Promise(resolve=>{window.releaseFirstChoice=resolve}))
        }
    }""")


def slow_tiles(page, target):
    delay_catalog(page)
    page.click(target)
    page.wait_for_function("typeof releaseFirstChoice==='function' && requestedStyleId()==='tiles'")


def finish_choice(page, expected):
    page.bring_to_front()
    page.evaluate("releaseFirstChoice()")
    page.wait_for_function('requestedFull===undefined')
    expect(page.locator('#layoutStyles [aria-pressed=true]')).to_have_attribute('data-style', expected)
    check_home(page, expected)
    page.reload()
    page.wait_for_function('ready')
    check_home(page, expected)


def check_home(page, expected, pinned=False):
    result = page.evaluate("""()=>{
        const config=configRepository.value(saved)
        return [currentStyleId(),homeStyleId(),config.full?config.layout:'minimal',
                !!config.tileDesktopPinned,saved===readDesktop()]
    }""")
    assert result == [expected, expected, expected, pinned, True], result


def latest_click(ctx, url):
    page, errors = open_page(ctx, url)
    page.evaluate("settings('home')")
    slow_tiles(page, '#layoutStyles [data-style=tiles]')
    page.click('#layoutStyles [data-style=minimal]')
    finish_choice(page, 'minimal')
    assert not errors, errors


def latest_tab(ctx, url):
    page, errors = open_page(ctx, url)
    other = second(ctx, url, errors)
    page.evaluate("settings('home')")
    slow_tiles(page, '#layoutStyles [data-style=tiles]')
    other.evaluate("settings('home')")
    other.click('#layoutStyles [data-style=directory]')
    for tab in (other, page):
        tab.wait_for_function("homeStyleId()==='directory' && saved===readDesktop()")
    finish_choice(page, 'directory')
    check_home(other, 'directory')
    assert not errors, errors


def change_clock(other, page):
    seconds = other.evaluate("""()=>{
        state.seconds=!state.seconds
        if(!draw())throw Error('Could not save the clock preference')
        return state.seconds
    }""")
    page.wait_for_function('value=>state.seconds===value && saved===readDesktop()', arg=seconds)


def temporary_board(ctx, url):
    # An editor may temporarily visit a pinned board from another home.
    # A concurrent change must not turn this preview into the saved home.
    page, errors = open_page(ctx, url)
    other = second(ctx, url, errors)
    page.bring_to_front()
    page.evaluate("settings('tiles')")
    page.locator('input[aria-label="仅作为开始菜单"]').uncheck()
    other.wait_for_function('state.tileDesktopPinned && saved===readDesktop()')
    check_home(page, 'minimal', pinned=True)
    page.locator('select[aria-label="选择磁贴分组"]').select_option(index=2)
    slow_tiles(page, 'button[aria-label="分组闲置画面"]')
    change_clock(other, page)
    page.evaluate("releaseFirstChoice()")
    page.wait_for_function('requestedFull===undefined')
    check_home(page, 'minimal', pinned=True)
    page.reload()
    page.wait_for_function('ready')
    check_home(page, 'minimal', pinned=True)
    check_home(other, 'minimal', pinned=True)
    assert not errors, errors


def tile_focus(ctx, url):
    page, errors = open_page(ctx, url)
    other = second(ctx, url, errors)
    page.bring_to_front()
    page.evaluate("settings('tiles')")
    group = page.locator('select[aria-label="选择磁贴分组"]')
    group.select_option(index=2)
    label = group.locator('option:checked').inner_text()
    # Only the clock changes. Keep the editor pointed at the chosen group,
    # including when the user has already focused its edit button.
    for target in (group, page.locator('button[aria-label="分组闲置画面"]'),
                   page.locator('button[aria-label="添加媒体磁贴"]')):
        target.focus()
        expect(target).to_be_focused()
        change_clock(other, page)
        expect(target).to_be_focused()
        expect(group).to_have_value('2')
        expect(group.locator('option:checked')).to_have_text(label)
    # Rebuilding the disabled size choice must not drop keyboard focus.
    batch = page.locator('button[aria-label="批量调整网站磁贴"]')
    batch.press('Enter')
    page.locator('.t-size-choices [data-size=strip]').press('Enter')
    undo = page.locator('button[aria-label="撤销本次调整"]')
    expect(undo).to_be_focused()
    undo.press('Enter')
    expect(batch).to_be_focused()
    expect(group).to_have_value('2')
    assert not errors, errors


def pending_groups(ctx, url):
    page, errors = open_page(ctx, url)
    delay_catalog(page)
    page.evaluate("()=>{settings('tiles')}")
    page.wait_for_function("typeof releaseFirstChoice==='function'")
    group = page.locator('select[aria-label="选择磁贴分组"]')
    edit = page.locator('button[aria-label="分组闲置画面"]')
    expect(group).to_be_disabled()
    expect(edit).to_be_disabled()
    # Appearance edits are valid while the initial local preview loads.
    corners = page.locator('select[aria-label="磁贴边角"]')
    corners.select_option('square')
    corners.focus()
    page.evaluate("releaseFirstChoice()")
    expect(group.locator('option')).to_have_count(4)
    expect(corners).to_have_value('square')
    expect(corners).to_be_focused()
    expect(edit).to_be_enabled()
    assert page.evaluate("JSON.parse(state.desktopData.tiles).bookCorners==='square'")
    other = second(ctx, url, errors)
    page.bring_to_front()
    group.select_option(index=2)
    group.focus()
    delay_catalog(page)
    change_clock(other, page)
    page.wait_for_function("typeof releaseFirstChoice==='function'")
    finder = page.locator('#findSetting')
    finder.focus()
    page.evaluate("releaseFirstChoice()")
    expect(group).to_have_value('2')
    expect(finder).to_be_focused()
    # A card change refreshes the preview. Preserve a more recent selection.
    delay_catalog(page)
    page.locator('select[aria-label="时间卡片"]').select_option('off')
    page.wait_for_function("typeof releaseFirstChoice==='function'")
    group.select_option(index=1)
    group.focus()
    page.evaluate("async()=>{releaseFirstChoice();await new Promise(requestAnimationFrame)}")
    expect(group).to_have_value('1')
    expect(group).to_be_focused()
    assert not errors, errors


def group_source(ctx, url):
    page, errors = open_page(ctx, url)
    page.evaluate("async()=>{await view(true,'tiles');await view(false);await settings('tiles')}")
    other = second(ctx, url, errors)
    page.bring_to_front()
    group = page.locator('select[aria-label="选择磁贴分组"]')
    group.select_option(index=2)
    group.focus()
    label = group.locator('option:checked').inner_text()
    # Preserve the same saved group after a reorder, not the array index.
    other.evaluate("""()=>{
        const model=JSON.parse(state.desktopData.tiles)
        model.groups.unshift(model.groups.pop())
        state.desktopData.tiles=JSON.stringify(model)
        if(!draw())throw Error('Could not reorder test groups')
    }""")
    expect(group).to_have_value('3')
    expect(group.locator('option:checked')).to_have_text(label)
    expect(group).to_be_focused()
    # A standalone time card has no website UID to identify its group.
    other.evaluate("""()=>{
        const model=JSON.parse(state.desktopData.tiles)
        const clock=model.groups.flatMap(g=>g.pins).find(p=>p.card==='timeCard')
        for(const g of model.groups)g.pins=g.pins.filter(p=>p!==clock)
        model.groups.push({name:'只放时钟',pins:[clock]})
        state.desktopData.tiles=JSON.stringify(model)
        if(!draw())throw Error('Could not isolate the time card')
    }""")
    group.select_option(label='只放时钟')
    group.focus()
    change_clock(other, page)
    expect(group).to_be_focused()
    expect(group.locator('option:checked')).to_have_text('只放时钟')
    # A separate file source may have the same number of groups.
    other.evaluate("""()=>{
        const links=Array.from({length:5},(_,i)=>({title:'资料'+i,url:'https://source.invalid/'+i}))
        const book={id:'switch-test',name:'另一份资料'}
        const data=Core.copyBook(state,book,links,['tiles'],TARGET_INDEX)
        state=data.state
        const key=data.results[0].key,items=state.siteLibraries[key].pages[0].items
        const groups=items.map((x,i)=>({name:'新分组'+i,pins:[{uid:x.uid,size:'m'}]}))
        state.desktopData['tiles-'+key]=JSON.stringify({groups})
        if(!draw())throw Error('Could not switch test sources')
    }""")
    expect(group.locator('option:checked')).to_have_text('新分组0')
    expect(group).to_have_value('0')
    expect(group).to_be_focused()
    check_home(page, 'minimal')
    assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('--target', default='edge')
    args = parser.parse_args()
    failed = []
    with sync_playwright() as pw:
        for test in (latest_click, latest_tab, temporary_board, tile_focus, pending_groups, group_source):
            with isolated(pw, args.target, args.dist.resolve()) as pair:
                try:
                    test(*pair)
                    print(args.target, test.__name__, 'OK', flush=True)
                except Exception:
                    traceback.print_exc(limit=3)
                    failed.append(test.__name__)
    assert not failed, failed
