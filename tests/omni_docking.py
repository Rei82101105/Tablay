"""Exercise the optional OmniSearch website toolbar in an isolated Full build."""
import json
import re
import shutil
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from directory import ROOT, expect, open_page, sync_playwright
from integration import workspace


def state(settings, page):
    expect(page.locator('#tablay-omni-sidebar')).to_have_count(1)
    return settings.evaluate("""async url => {
        const tab = (await chrome.tabs.query({})).find(t=>t.url===url)
        const [status] = await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>{
            const host = document.getElementById('tablay-omni-sidebar')
            const root = chrome.dom.openOrClosedShadowRoot(host)
            const rect = sel => root.querySelector(sel).getBoundingClientRect().toJSON()
            return {
                side:root.querySelector('#dock').dataset.side, rail:rect('#rail'),
                tab:rect('#tab'), mark:rect('#rail .mark'), quick:rect('#quick'),
                name:root.querySelector('.rail-group .group-name').textContent,
                group:rect('.rail-group .group-name'), open:root.querySelector('#dock').classList.contains('open')
            }
        }})
        return status.result
    }""", page.url)


def click(page, rect):
    page.mouse.click(rect['x']+rect['width']/2, rect['y']+rect['height']/2)


def check(ctx):
    ctx.route(re.compile('^https?://'),lambda route:route.fulfill(
        content_type='text/html',body='<!doctype html><body style="margin:0;background:#eef2f8"></body>'))
    p, errors = open_page(ctx,'chrome://newtab/')
    p.evaluate("""async()=>{
        await chrome.storage.local.set({
            omnisearch_switcher_collapsed:false,
            omnisearch_groups:[{id:'g_test',name:'学术检索',visible:true,onRail:true,icon:'book',ids:['bing','google']}]
        })
        settings('omni')
    }""")
    manager = workspace(p)
    manager.locator('nav [data-page=preferences]').click()
    choices = manager.locator('.sides')
    expect(choices.locator('[data-side]')).to_have_count(4)
    original = p.viewport_size
    for width in (320,390,768,1280):
        p.set_viewport_size(dict(width=width,height=800))
        assert choices.locator('[data-side]').evaluate_all("""buttons =>
            buttons.every(b=>b.offsetHeight<=38 && b.scrollWidth<=b.clientWidth+1)"""),width
        assert manager.locator('section').evaluate('node=>node.scrollWidth<=node.clientWidth+1')
    p.set_viewport_size(original)
    switch = p.locator('#omniSidebar')
    expect(switch).to_be_enabled()
    expect(switch).not_to_be_checked()
    switch.check()
    p.wait_for_function("""async()=> (await chrome.scripting.getRegisteredContentScripts())
        .some(s=>s.id==='omnisearch-gate')""")
    page = ctx.new_page()
    page.on('pageerror',lambda exc:errors.append(str(exc)))
    page.goto('https://www.baidu.com/s?wd=Tablay')
    for side in ('top','right','bottom'):
        choices.locator(f'[data-side={side}]').click()
        p.wait_for_function("""async side=>(await chrome.storage.local.get('omnisearch_switcher_pos'))
            .omnisearch_switcher_pos?.side===side""",arg=side)
        current = state(p,page)
        assert current['side']==side and current['open'],current
        assert current['name']=='学术检索'
        if side=='right':
            assert current['group']['width']==0 and current['rail']['width']<current['rail']['height']
            continue
        rail = current['rail']
        assert current['group']['width']>0 and rail['width']>rail['height']
        assert (rail['y']<12 if side=='top' else rail['bottom']>page.viewport_size['height']-12),rail
        click(page,current['mark'])
        quick = state(p,page)['quick']
        assert quick['height']>0
        assert (quick['y']>rail['bottom'] if side=='top' else quick['bottom']<rail['y']),quick
        page.keyboard.press('Escape')
    manager.get_by_text('自动隐藏',exact=True).click()
    p.wait_for_function("async()=> (await chrome.storage.local.get('omnisearch_switcher_collapsed')).omnisearch_switcher_collapsed")
    page.reload()
    folded = state(p,page)
    assert not folded['open'] and folded['tab']['bottom']==page.viewport_size['height'],folded
    click(page,folded['tab'])
    assert state(p,page)['open']
    switch.uncheck()
    expect(page.locator('#tablay-omni-sidebar')).to_have_count(0)
    assert not errors,errors


def run(pw, target):
    # Only the disposable copy receives pre-approved site access. No file scope is granted.
    with TemporaryDirectory(prefix='tablay-omni-dock-') as tmp:
        folder = Path(tmp)
        extension = folder/'extension'
        shutil.copytree(ROOT/'dist'/target,extension)
        path = extension/'manifest.json'
        manifest = json.loads(path.read_text(encoding='utf-8'))
        for origin in ('http://*/*','https://*/*'):
            manifest['optional_host_permissions'].remove(origin)
            manifest.setdefault('host_permissions',[]).append(origin)
        path.write_text(json.dumps(manifest,ensure_ascii=False),encoding='utf-8')
        ctx = pw.chromium.launch_persistent_context(
            str(folder/'profile'),channel='msedge' if target=='edge' else 'chromium',
            headless=True,reduced_motion='reduce',
            args=['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND',
                  f'--disable-extensions-except={extension}',f'--load-extension={extension}'])
        try:
            check(ctx)
            print(target,'OmniSearch dock, group names, quick search and auto-hide OK',flush=True)
        finally:
            ctx.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['chrome','edge']:
            run(pw,target)
