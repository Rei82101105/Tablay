"""Offline short smoke covering an old flat board, page edits and persistence."""
import argparse
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from directory import open_page
from integration import ROOT
from tile_materials import prepare

def run(page, out):
    page.set_default_timeout(3800)
    page.on('pageerror', lambda e: print('PAGE ERROR', str(e), flush=True))
    prepare(page)
    rail = page.locator('.t-rail')
    find = lambda label: rail.locator('[aria-label="'+label+'"]')
    sections = page.locator('.t-section')
    model = lambda: page.evaluate('JSON.parse(state.desktopData.tiles)')
    pins = lambda: sorted(x['uid'] for g in model()['groups'] for x in g['pins'] if 'uid' in x)
    original = pins()
    assert len(original) == 36
    gear = find('设置')
    gear.hover()
    assert gear.evaluate("""el=>{
      const icon=el.querySelector('svg'),face=getComputedStyle(el,'::before')
      const start=document.querySelector('#tileStart')
      return icon.querySelector('path').getAttribute('d')===icons.cornerSettings.d &&
        icon.getAttribute('stroke-width')===String(icons.cornerSettings.weight) &&
        face.width==='34px' && face.height==='34px' &&
        getComputedStyle(el).backgroundColor==='rgba(0, 0, 0, 0)' &&
        !face.backgroundColor.endsWith(', 0)') &&
        el.getBoundingClientRect().bottom<=start.getBoundingClientRect().top+1
    }""")
    for name in ('小组件市场','磁贴工坊','批量调整磁贴'):
        expect(find(name)).to_be_hidden()
    expect(find('整理磁贴')).to_have_count(0)
    expect(find('完成整理')).to_be_hidden()
    find('已固定').click(button='right')
    page.locator('.t-menu [aria-label=触控整理]').click()
    find('完成整理').click()
    expect(find('完成整理')).to_be_hidden()
    find('更多工具').click()
    expect(find('磁贴工坊')).to_be_visible()
    gear.hover()
    assert gear.evaluate("""el=>{
      const face=getComputedStyle(el,'::before')
      return parseFloat(face.width)<el.offsetWidth && parseFloat(face.width)>34 && face.boxShadow==='none'
    }""")
    page.keyboard.press('Escape')
    def shot(name):
        if out:
            out.mkdir(exist_ok=True, parents=True)
            page.screenshot(path=out / (name+'.png'))
    def submit(name):
        field = page.locator('.t-page-edit input')
        field.fill(name)
        field.press('Enter')
        expect(field).to_have_count(0)
    find('新建页面').click()
    shot('new')
    submit('项目')
    expect(sections).to_have_count(0)
    find('第一页').click()
    expect(sections).to_have_count(8)
    def move(group, target):
        page.locator('.t-header[aria-label="'+group+'"]').click(button='right')
        page.locator('.t-menu [aria-label=移到页面]').click()
        page.locator('.t-flyout [aria-label="'+target+'"]').click()
    move('开发与参考','项目')
    expect(sections).to_have_count(7)
    find('项目').click()
    expect(sections).to_have_count(1)
    expect(page.locator('.t-header')).to_have_text('开发与参考')
    find('项目').click(button='right')
    page.locator('.t-menu [aria-label=重命名页面]').click()
    submit('开发')
    find('全部网站').click()
    expect(page.locator('.t-catalog')).to_be_visible()
    find('开发').click()
    expect(sections).to_have_count(1)
    assert pins() == original
    page.evaluate('configRepository.flush()')
    page.reload()
    expect(page.locator('body.painted')).to_be_attached()
    expect(find('开发')).to_be_visible()
    find('开发').click()
    expect(sections).to_have_count(1)
    assert pins() == original
    move('开发与参考','第一页')
    expect(sections).to_have_count(0)
    find('开发').click(button='right')
    page.locator('.t-menu [aria-label=删除空白页]').click()
    expect(sections).to_have_count(8)
    assert pins() == original
    move('搜索','新建页面')
    submit('收藏')
    expect(page.locator('.t-header')).to_have_text('搜索')
    find('第一页').click()
    page.set_viewport_size({'width':1280,'height':800})
    shot('first')
    page.set_viewport_size({'width':390,'height':540})
    find('菜单').click()
    shot('expanded')
    find('收藏').click()
    expect(sections).to_have_count(1)
    assert pins() == original
    print('PASS create, rename, move, persist, catalog, empty removal, move to new, compact tools, 36 sites preserved')

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--build', type=Path, default=ROOT / 'dist/edge')
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    ext = str(args.build.resolve())
    with sync_playwright() as pw:
        with pw.chromium.launch_persistent_context('',channel='msedge',offline=True,
             headless=True, reduced_motion='reduce', args=['--disable-sync','--disable-background-networking',
             '--disable-extensions-except='+ext,'--load-extension='+ext]) as ctx:
            page, errors = open_page(ctx,'edge://newtab/')
            run(page,args.output)
            assert not errors, errors
