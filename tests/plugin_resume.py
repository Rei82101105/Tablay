"""Restoring availability must leave activation up to the user."""
import argparse
from pathlib import Path
import re

from directory import ROOT, expect, isolated, open_page, sync_playwright


def check(ctx, url):
    requests = []

    def block(route):
        requests.append(route.request.url)
        route.abort()

    ctx.route(re.compile(r'^https?://'), block)
    p, errors = open_page(ctx, url)
    p.evaluate("settings('plugins')")
    panel = p.locator('#studioContent')
    search = panel.locator('#findPlugin')
    selected = panel.locator('#segments [aria-pressed=true]')

    def remove(key):
        panel.locator(f'[data-uninstall={key}]').click()
        panel.locator(f'[data-confirm-remove={key}]').click()
        expect(panel.locator(f'[data-install={key}]')).to_be_visible()

    def restored(key):
        card = panel.locator(f'[data-module={key}]')
        card.locator('[data-install]').click()
        expect(card.locator('input')).to_be_visible()
        expect(card.locator('input')).not_to_be_checked()
        expect(card).to_contain_text('已恢复，尚未启用')
        action = card.get_by_role('button', name='启用并打开')
        expect(action).to_be_focused()
        expect(action).to_be_in_viewport(ratio=.98)
        assert p.evaluate('id=>installed(id)&&!enabled(id)', key)
        assert panel.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
        return action

    remove('clock')
    panel.locator('#segments button').filter(has_text='已移除').click()
    search.fill('日期')
    action = restored('clock')
    expect(selected).to_have_text('已停用')
    expect(search).to_have_value('日期')
    search.fill('不存在的插件')
    expect(action).to_be_hidden()
    panel.locator('[data-activate=clock]').dispatch_event('click')
    assert p.evaluate("!enabled('clock')&&section==='plugins'")
    search.fill('')
    action.press('Enter')
    expect(p.locator('#studioTitle')).to_have_text('时钟与日期')
    expect(p.locator('#studioPower input')).to_be_checked()
    # A different tab may have enabled the plugin while this page reloaded.
    p.evaluate("""sessionStorage.setItem('tablay.install.return.v1', JSON.stringify({
        id:'clock', present:true, tab:'已移除', time:Date.now()
    }))""")
    p.reload()
    expect(selected).to_have_text('已启用')
    expect(panel.locator('[data-toggle=clock]')).to_be_checked()
    expect(panel.locator('[data-activate]')).to_have_count(0)
    expect(p.locator('#savedLabel')).not_to_contain_text('尚未启用')
    panel.locator('#segments button').filter(has_text='全部').click()
    expect(panel.get_by_role('button', name='启用并打开')).to_have_count(0)

    # Ordinary restores retain the All filter and the existing draft guard.
    remove('bookmarks')
    p.evaluate("settings('search')")
    engines = panel.locator('#engineSettings')
    engines.get_by_role('button', name='管理备选引擎', exact=True).click()
    engines.get_by_role('button', name='添加引擎', exact=True).click()
    engines.locator('.engineEditor input').first.fill('待保存的引擎')
    p.evaluate("settings('plugins')")
    p.once('dialog', lambda dialog: dialog.dismiss())
    panel.locator('[data-install=bookmarks]').click()
    assert p.evaluate("Engines.dirty()&&!installed('bookmarks')")
    p.once('dialog', lambda dialog: dialog.accept())
    p.set_viewport_size(dict(width=320, height=530))
    restored('bookmarks')
    expect(selected).to_have_text('全部')
    p.reload()
    p.wait_for_function('ready')
    expect(p.locator('#studio')).to_be_hidden()
    p.evaluate("settings('plugins')")
    expect(panel.locator('[data-toggle=bookmarks]')).not_to_be_checked()
    expect(panel.get_by_role('button', name='启用并打开')).to_have_count(0)
    assert not requests and not errors, (requests, errors)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('targets', nargs='*', default=['edge', 'extension'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            with isolated(pw, target, args.dist.resolve()) as (ctx, url):
                check(ctx, url)
                print(target, 'plugin restore, explicit activation and draft guard OK')
