"""Exercise settings search against real, offline Full and Lite builds."""
import argparse
from pathlib import Path
from directory import ROOT, isolated, open_page, sync_playwright, expect


def tasks(ctx, url, lite, extension):
    p, errors = open_page(ctx, url)
    p.set_viewport_size({'width': 1280, 'height': 720})
    p.evaluate("settings('home')")
    expect(p.locator('#accentMode')).to_be_in_viewport(ratio=0.95)
    field = p.locator('#findSetting')
    results = p.locator('#settingResults [role=option]')
    panel = p.locator('#studioContent')

    def go(word, selector):
        field.fill(word)
        assert results.count(), word
        field.press('Enter')
        target = panel.locator(selector).first
        expect(target).to_be_focused(timeout=2000)
        expect(target).to_be_in_viewport()
        expect(field).to_have_attribute('aria-expanded', 'false')

    # Looking up another result from the same list should not require
    # retyping the query or scrolling past the same options again.
    for width in (1130, 390):
        p.set_viewport_size({'width':width, 'height':465})
        field.fill('搜索')
        field.press('ArrowUp')
        name = results.last.get_attribute('title')
        top = p.locator('.settingMatches').evaluate('el=>el.scrollTop')
        assert top > 0 or lite
        field.press('Enter')
        expect(field).to_have_attribute('aria-expanded', 'false')
        field.focus()
        expect(field).to_have_value('搜索')
        expect(results.last).to_have_attribute('title',name)
        expect(results.last).to_have_attribute('aria-selected','true',timeout=1200)
        assert abs(top-p.locator('.settingMatches').evaluate('el=>el.scrollTop')) <= 2
        field.press('Escape')
        expect(field).to_have_value('')
    p.set_viewport_size({'width':1280, 'height':720})

    for word, selector in [
        ('显示设置','[name=pinSettings]'),
        ('备份桌面','#export'), ('备份 桌面','#export'),
        ('移动搜索框','#editSearch'),
        ('壁纸过渡','#paperEntrance [aria-pressed=true]'),
        ('仅本地','#suggestSource'),
    ]:
        go(word, selector)
    if not lite:
        for word, selector in [
            ('默认主页','#layoutStyles [aria-pressed=true]'),
            ('默认 主页','#layoutStyles [aria-pressed=true]'),
            ('磁贴常驻','#layoutStyles [data-style=tiles]'),
            ('常驻磁贴','#layoutStyles [data-style=tiles]'),
            ('搜索框大小','#sizeSearch'),
            ('开始按钮','#showTileStart'),
            ('隐藏图标','[data-toggle=desktopIconsVisible]'),
            ('Ctrl + Win','#recordShortcut'),
            ('去重','[data-toggle=allowRepeats]'),
            ('换设备','#davRun' if extension else '#import'),
        ]:
            go(word, selector)
        if extension:
            go('同步收藏夹','.copyOnly')
            go('编辑收藏夹','.barCopy')
        go('备份桌面','#export')
        panel.locator('#backupBooks').click()
        expect(panel.locator('#bookFiles')).to_have_attribute('aria-pressed','true')
        for word, target in [('搜索组','groups'),('平台库','library'),('常用引擎','favorites'),('预设中心','presets')]:
            go(word, f'#tablay-omnisearch nav [data-page="{target}"]')
            expect(panel.locator(f'#tablay-omnisearch section[data-page="{target}"]')).to_be_visible()
        go('标签顺序','#suggestTabs input')
        go('默认主页','#layoutStyles [aria-pressed=true]')
    p.set_viewport_size({'width':390, 'height':780})
    p.evaluate("settings('home')")
    presets = panel.locator('#wallPresets')
    expect(presets).to_be_visible(timeout=1600)
    expect(panel.locator('.wallOptions')).to_be_hidden()
    expect(panel.locator('#wallSample')).to_be_visible()
    presets.click()
    expect(panel.locator('.wallOptions')).to_be_visible()
    presets.click()
    field.fill('换壁纸')
    field.press('Enter')
    expect(presets).to_have_attribute('aria-expanded','true')
    expect(panel.locator('.wallGrid [aria-pressed=true]')).to_be_focused()
    panel.get_by_role('button', name='纯白', exact=True).click()
    expect(panel.locator('#shadeLevel')).to_have_count(0)
    field.fill('壁纸遮罩')
    assert results.count() and '壁纸' in results.first.inner_text()
    field.press('Enter')
    expect(panel.locator('.wallGrid [aria-pressed=true]')).to_be_focused()
    expect(panel.locator('[role=status]')).not_to_have_count(0)
    expect(panel.get_by_text('当前为纯色背景，选择壁纸后可调节遮罩。', exact=True)).to_be_visible()
    p.set_viewport_size({'width':1280, 'height':720})
    expect(presets).to_be_hidden()
    expect(panel.locator('.wallOptions')).to_be_visible()
    assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('targets', nargs='*', default=['edge','extension','lite-edge'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            lite = target.startswith('lite-')
            root = args.dist.resolve() / 'lite' if lite else args.dist.resolve()
            with isolated(pw, target.removeprefix('lite-'), root) as (ctx, url):
                tasks(ctx, url, lite, target.endswith('extension'))
            print(target, 'settings tasks OK')
