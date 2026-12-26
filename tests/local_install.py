"""Run python -B -X utf8 tests/local_install.py with Playwright Chromium and Node.js.

Everything, including the old unpacked extension and browser profile, lives in
a temporary project. No installed copy, existing browser or network is used.
"""

import json
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

from integration import ROOT, STORE, VIEW, studio


def read_json(file):
    return json.loads(file.read_text(encoding='utf-8'))


def run(root, *args, answers=''):
    result = subprocess.run(args, cwd=root, input=answers, encoding='utf-8',
                            capture_output=True, timeout=60)
    assert result.returncode == 0, result.stdout + result.stderr


def fixture(root):
    (root / 'tools').mkdir()
    (root / 'kernel').mkdir()
    shutil.copyfile(ROOT / 'kernel/output.cjs', root / 'kernel/output.cjs')
    shutil.copyfile(ROOT / 'tools/plugin-manager.cjs', root / 'tools/plugin-manager.cjs')
    shutil.copyfile(ROOT / 'Tablay-Plugins.cmd', root / 'Tablay-Plugins.cmd')
    # Use today's real compiler, with its output explicitly redirected to the fixture.
    (root / 'build.cjs').write_text(
        'module.exports = require(' + json.dumps(str(ROOT / 'build.cjs')) + ')', encoding='utf-8')
    run(root, 'node', '-e', """
        const fs=require('node:fs'), path=require('node:path')
        const {buildProfile,listPlugins}=require('./build.cjs')
        const dir=path.resolve('dist/chrome')
        fs.mkdirSync(dir,{recursive:true})
        buildProfile({dir,browser:'chrome',plugins:listPlugins().map(m=>m.id)})
        fs.appendFileSync(path.join(dir,'index.html'),'<!-- previous unpacked release -->')
        fs.copyFileSync(path.join(dir,'plugins/music/player.js'),path.join(dir,'music.js'))
    """)


def publish(root):
    run(root, 'node', '-e', """
        require('./tools/plugin-manager.cjs').publishDistribution({
            root:process.cwd(),browser:'chrome',...require('./build.cjs')
        })
    """)


def manage(root, *args):
    run(root, 'node', 'tools/plugin-manager.cjs', '--browser', 'chrome', '--in-place', *args)


def plugin_page(page):
    studio(page)
    page.locator('#studioNav [data-section="plugins"]').click()


def uninstall(page):
    page.locator('[data-uninstall=clock]').click()
    page.locator('[data-confirm-remove=clock]').click()
    expect(page.locator('[data-install=clock]')).to_be_visible()
    assert page.evaluate("!installed('clock') && !feature('clock') && state.uninstalled.includes('clock')")


def check(root, ctx):
    folder = root / 'dist/chrome'
    receipt = root / 'dist/.chrome.tablay.json'
    errors = []
    host = ctx.pages[0]
    host.goto('chrome://extensions/')
    dev = host.locator('#devMode')
    if dev.get_attribute('aria-pressed') != 'true' and dev.get_attribute('aria-checked') != 'true':
        dev.click()
    reload_button = host.locator('extensions-item').filter(has_text='Tablay').locator('#dev-reload-button')
    expect(reload_button).to_be_visible()
    extension_id = None

    def new_tab(old_page=None):
        if old_page is not None:
            if not old_page.is_closed():
                old_page.close()
            reload_button.click()
            # Chromium switches the new-tab override asynchronously.
            host.wait_for_timeout(700)
        page = ctx.new_page()
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto('chrome://newtab/')
        expect(page.locator('body.painted')).to_have_count(1)
        assert page.evaluate('ready')
        if not page.evaluate('state.full'):
            expect(page.locator('#q')).to_be_visible()
        if extension_id:
            assert page.evaluate('chrome.runtime.id') == extension_id
            assert page.evaluate('state.engine') == 'bing'
            assert page.evaluate('key => JSON.parse(localStorage.getItem(key)).engine', STORE) == 'bing'
            actual = page.evaluate("typeof TablayBundle==='undefined'?[]:TablayBundle.plugins.map(m=>m.id)")
            assert actual == read_json(receipt)['plugins']
        assert not errors, errors
        return page

    page = new_tab()
    extension_id = page.evaluate('chrome.runtime.id')
    assert extension_id and not receipt.exists()
    page.click('#engine')
    page.click('#engineRow [data-engine=bing]')
    page.wait_for_function("state.engine==='bing'")
    # Preserve actual phone placements and an independent named tile group
    # through both partial and complete physical removal, including a kernel edit.
    before = page.evaluate('''async()=>{
        state.motion=false
        await view(true,'tablet')
        const items=state.pages[0].items.filter(item=>item.url).slice(0,2)
        items[0].name='我的离线站点'
        const pins=items.reverse().map(x=>({uid:x.uid,size:'m'}))
        state.desktopData={...state.desktopData,tiles:JSON.stringify({
            auto:false,size:100,columns:4,timeCard:'off',searchCard:'off',
            groups:[{name:'离线工具',pins}]
        })}
        state.desktopShortcut={from:'minimal',to:'tablet',keys:['Alt','KeyJ']}
        state.widgetTargets={'minimal.clock':'tablet'}
        Core.setEnabled(state,'tiles',true)
        await view(true,'tiles')
        return {pages:state.pages, placements:state.placements, tiles:state.desktopData.tiles}
    }''')
    expect(page.locator('.t-board .t-pin')).to_have_count(2)
    assert before['placements']
    publish(root)
    assert read_json(receipt)['mode'] == 'distribution'
    assert len(list(folder.parent.glob('chrome.before-tablay-*/original/music.js'))) == 1
    assert not (folder / 'music.js').exists()
    manage(root, 'set', 'clock', 'tiles')
    page = new_tab(page)
    assert page.evaluate('''()=>{
        const manifest=chrome.runtime.getManifest()
        return !manifest.background && !manifest.optional_permissions &&
          manifest.permissions.join(',')==='search' && typeof TablayOmni==='undefined' &&
          typeof DesktopWidgets==='undefined' && state.full && state.layout==='tiles'
    }''')
    expect(page.locator('.t-board .t-pin')).to_have_count(2)
    assert page.evaluate('state.desktopData.tiles') == before['tiles']
    # Removing a bound desktop hides its choices and deactivates its shortcut
    # without reassigning it or erasing the preference.
    assert page.evaluate('''()=>{
        const select=document.createElement('select'),group=document.createElement('div')
        WidgetSwitch.fill(select,WidgetSwitch.source('minimal','clock'))
        DesktopShortcut.settings(group)
        return select.value==='-' && !select.querySelector('[value=tablet]') &&
            !group.querySelector('[value=tablet]') && !group.textContent.includes('tablet') &&
            group.querySelector('#clearShortcut').disabled
    }''')
    manage(root, 'uninstall', 'tiles')
    page = new_tab(page)
    assert not (folder / 'catalog.js').exists()
    assert page.evaluate('!state.full && typeof desktopSession==="undefined"')
    assert page.evaluate('state.pages') == before['pages']
    assert read_json(receipt)['plugins'] == ['clock']
    assert page.evaluate("installed('clock') && feature('clock')")
    plugin_page(page)
    uninstall(page)

    recipe = root / 'Tablay-plugins.json'
    with page.expect_download() as download:
        page.locator('#exportInstallation').click()
    download.value.save_as(recipe)
    assert read_json(recipe) == dict(format='tablay-plugin-selection', version=1, plugins=[])
    if os.name == 'nt':
        run(root, 'cmd.exe', '/d', '/v:off', '/c', 'Tablay-Plugins.cmd', recipe.name, answers='5\r\n\r\n')
    else:
        manage(root, 'apply', recipe.name)

    page = new_tab(page)
    assert read_json(receipt)['plugins'] == [] and 'installTokens' not in read_json(receipt)
    assert page.evaluate("typeof TablayBundle==='undefined'")
    assert page.evaluate("key => JSON.parse(localStorage.getItem(key)).uninstalled.includes('clock')", STORE)
    for name in ['plugins', 'styles', 'omni', 'plugins.js', 'startup.js', 'plugin-catalog.json']:
        assert not (folder / name).exists(), name
    assert read_json(folder / 'manifest.json')['permissions'] == ['search']

    assert page.evaluate('()=>{state.suggestRows=8;return save()}')
    previous_token = None
    for attempt in range(2):
        manage(root, 'install', 'clock')
        page = new_tab(page)
        record = read_json(receipt)
        assert record['plugins'] == ['clock']
        token = record['installTokens']['clock']
        assert token != previous_token
        assert page.evaluate('TablayBundle.installTokens.clock') == token
        assert page.evaluate("installed('clock') && feature('clock') && !state.uninstalled.includes('clock')")
        plugin_page(page)
        expect(page.locator('[data-uninstall=clock]')).to_be_visible()
        expect(page.locator('[data-install=clock]')).to_have_count(0)
        if attempt:
            break
        # A normal build must respect a later uninstall in the browser. Only
        # an actual removal followed by a new disk install may override it.
        previous_token = token
        uninstall(page)
        publish(root)
        page = new_tab(page)
        assert read_json(receipt)['installTokens']['clock'] == token
        assert page.evaluate("!installed('clock') && !feature('clock')")
        manage(root, 'apply', recipe.name)
        page = new_tab(page)
        assert read_json(receipt)['plugins'] == []
    manage(root, 'all')
    page = new_tab(page)
    assert page.evaluate('state.suggestRows') == 8
    assert page.evaluate('state.pages') == before['pages']
    assert page.evaluate('state.placements') == before['placements']
    assert page.evaluate('state.desktopShortcut') == {'from':'minimal', 'to':'tablet', 'keys':['Alt','KeyJ']}
    assert page.evaluate('state.widgetTargets') == {'minimal.clock':'tablet'}
    assert page.evaluate('state.desktopData.tiles') == before['tiles']
    page.evaluate('''async()=>{
        Core.setEnabled(state,'tiles',true)
        await view(true,'tiles')
    }''')
    expect(page.locator('.t-board .t-pin')).to_have_count(2)
    expect(page.locator('.t-header').first).to_contain_text('离线工具')
    expect(page.locator('.t-board .t-pin').last).to_contain_text('我的离线站点')
    assert not errors, errors


def main():
    with TemporaryDirectory(prefix='tablay-local-install-') as directory, sync_playwright() as pw:
        root = Path(directory).resolve()
        fixture(root)
        folder = root / 'dist/chrome'
        ctx = pw.chromium.launch_persistent_context(
            str(root / 'profile'), headless=True, channel='chromium', offline=True,
            viewport=VIEW, reduced_motion='reduce', ignore_default_args=['--disable-extensions'],
            args=[f'--load-extension={folder}'])
        ctx.set_default_timeout(8000)
        try:
            check(root, ctx)
        finally:
            ctx.close()
    print('Chromium kept the extension ID, search settings, sites, phone placements and tile groups through reinstall.')


if __name__ == '__main__':
    main()
