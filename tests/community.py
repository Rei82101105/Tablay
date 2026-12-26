"""Build with npm run build:example. Only the example build contains Reading."""
import sys
from directory import ROOT, isolated, open_page, sync_playwright, expect
from integration import plugin_list, leave_studio, desktop_menu


def check(ctx,url):
    p,errors=open_page(ctx,url)
    plugin_list(p)
    card=p.locator('[data-module=reading]')
    power=card.locator('[data-toggle]')
    expect(power).not_to_be_checked()
    power.check()
    p.click('[data-section=home]')
    p.click('[data-style=reading]')
    leave_studio(p)
    expect(p.locator('.communityDesktop button').first).to_be_visible()
    p.reload()
    expect(p.locator('.communityDesktop button').first).to_be_visible()
    p.evaluate('window.oldSession=desktopSession')
    desktop_menu(p)
    p.click('#deskModes')
    p.click('[data-view-mode=tablet]')
    expect(p.locator('.communityDesktop')).to_have_count(0)
    assert p.evaluate('oldSession.controller.signal.aborted')
    desktop_menu(p)
    p.click('#deskModes')
    p.click('[data-view-mode=reading]')
    expect(p.locator('.communityDesktop')).to_be_visible()
    before=p.evaluate('state.pages')
    plugin_list(p)
    card.locator('[data-uninstall]').click()
    card.locator('[data-confirm-remove]').click()
    expect(card.locator('[data-install]')).to_be_visible()
    assert p.evaluate("!feature('reading') && ready && !PluginLifecycle.pending")
    expect(p.locator('.communityDesktop')).to_have_count(0)
    assert p.evaluate('!state.full && !installed("reading")')
    assert p.evaluate('state.pages')==before
    p.click('[data-section=home]')
    expect(p.locator('[data-style=reading]')).to_have_count(0)
    assert not errors,errors


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','extension']:
            with isolated(pw,target,ROOT/'dist'/'example') as (ctx,url):
                check(ctx,url)
            print(target,'community desktop OK')
