"""Offline Via package matrix. Run with python -X utf8 tests/via_profiles.py.

Build every nonempty HTML selection in a temporary directory. Exercise each
single-plugin user script and a sample of combinations in fresh mobile tabs.
"""
from contextlib import contextmanager
from itertools import combinations
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
SCRIPT_SAMPLES = {frozenset(ids) for ids in [
    ('directory', 'bookmarks'), ('full', 'directory'), ('full', 'bookmarks'),
    ('clock', 'bookmarks'), ('full', 'clock', 'wallpaper'), ('wallengine', 'wallpaper')
]}


@contextmanager
def mobile_page(browser, kind, ids):
    context = browser.new_context(offline=True, is_mobile=True, has_touch=True,
                                  viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
    page = context.new_page()
    page.set_default_timeout(4500)
    errors = []
    page.on('pageerror', lambda error: errors.append(error.stack))
    try:
        yield page
        assert not errors, errors
    except Exception as exc:
        raise AssertionError(f"Via {kind} {'+'.join(ids)} {errors}") from exc
    finally:
        context.close()


def surfaces(page, ids):
    folders = 'full' in ids or 'directory' in ids
    expected = {
        '#pages': 'full' in ids, '#pager': 'full' in ids, '#folderLayer': folders,
        '#directory': 'directory' in ids, '#bookmarks': 'bookmarks' in ids,
        '#clock': 'clock' in ids, '#connectToolbar': False, '#cornerSettings': False,
        '#dirMenu': folders or 'bookmarks' in ids or 'tiles' in ids,
    }
    actual = page.evaluate("""selectors=>Object.fromEntries(
        selectors.map(s=>[s,!!document.querySelector(s)]))""", list(expected))
    assert actual == expected, (actual, expected)


def standalone(page, root, ids):
    page.goto((root / 'Tablay.html').as_uri())
    page.wait_for_function("typeof ready!=='undefined' && ready")
    surfaces(page, ids)
    assert set(page.evaluate("Core.plugins.map(m=>m.id)")) == set(ids)
    assert page.evaluate("typeof LiveBar==='undefined'")
    assert page.evaluate("typeof renderNavigation==='function'") == ('directory' in ids)
    assert page.evaluate("typeof renderPhone==='function'") == ('full' in ids)
    page.evaluate("""async()=>{
        for(const {id,layout} of Core.plugins){
            if(layout){
                if(!enabled(id)){Core.setEnabled(state,id,true);draw()}
                await view(true,layout)
                if(currentStyleId()!==layout)throw Error('Failed to enter '+layout)
                organize(true)
                if(!organizing)throw Error('Failed to edit '+layout)
                organize(false)
                await view(false)
            }
            await settings(id)
            if(!studio.open||section!==id)throw Error('Missing settings for '+id)
            $('#studioClose').click()
        }
        settings('plugins')
        $('#studioClose').click()
    }""")


def userscript(page, root, ids):
    page.goto('about:blank#tablay')
    page.evaluate("""()=>{
        window.kv={}
        window.GM_getValue=(k,d)=>kv[k]??d
        window.GM_setValue=(k,v)=>{kv[k]=v}
        window.GM_deleteValue=k=>{delete kv[k]}
    }""")
    page.evaluate((root / 'Tablay.user.js').read_text(encoding='utf8'))
    page.wait_for_function("!!document.querySelector('body.painted')")
    surfaces(page, ids)
    if 'full' in ids:
        page.locator('#pages .launch:has(.stack)').first.tap()
        page.locator('#folderClose').tap()
    page.locator('#engine').tap()
    page.locator('#engineRow [data-engine=bing]').tap()
    assert page.evaluate("JSON.parse(kv['tablay.config.v1']).engine") == 'bing'


def run(browser):
    supported = json.loads(subprocess.check_output(
        ['node', '-p', "JSON.stringify(require('./via-build.cjs').supported)"], cwd=ROOT))
    assert supported
    packages = scripts = 0
    for size in range(1, len(supported) + 1):
        for ids in combinations(supported, size):
            with TemporaryDirectory(prefix='tablay-via-') as temp:
                root = Path(temp)
                subprocess.run(['node', '-e', """
                    const [dir,...plugins]=process.argv.slice(1)
                    require('./via-build.cjs').buildVia({dir,plugins})
                """, str(root), *ids], cwd=ROOT, check=True)
                with mobile_page(browser, 'HTML', ids) as page:
                    standalone(page, root, ids)
                packages += 1
                if size == 1 or frozenset(ids) in SCRIPT_SAMPLES:
                    with mobile_page(browser, 'script', ids) as page:
                        userscript(page, root, ids)
                    scripts += 1
    print(f'Via {packages} HTML packages and {scripts} user scripts OK')


if __name__ == '__main__':
    with sync_playwright() as pw:
        edge = pw.chromium.launch(channel='msedge', headless=True)
        try:
            run(edge)
        finally:
            edge.close()
