"""WebDAV row in a temporary, offline Full extension. Run after npm run build."""
import argparse
from pathlib import Path

from dav_browser import PROFILE
from directory import ROOT, expect, open_page, sync_playwright


MEASURE = """async () => {
    await document.fonts.ready
    await new Promise(requestAnimationFrame)
    const rect = selector => document.querySelector(selector).getBoundingClientRect()
    const info = document.querySelector('#davInfo')
    const pane = document.querySelector('#studioContent')
    const range = document.createRange()
    range.selectNodeContents(info)
    const lines = [...range.getClientRects()]
    const row = rect('#davPanel .prefRow'), note = rect('#davPanel p')
    const actions = rect('.davButtons'), prefs = rect('#davPrefs'), run = rect('#davRun')
    const box = r => [r.x,r.y,r.width,r.height]
    return {
        viewport:[innerWidth,innerHeight], material:document.documentElement.dataset.ui,
        overflow:pane.scrollWidth-pane.clientWidth,
        clipped:lines.some(r=>r.left<note.left-1 || r.right>note.right+1 ||
                             r.top<note.top-1 || r.bottom>note.bottom+1),
        lines:lines.length, below:actions.top>=note.bottom,
        full:note.width>=row.width-1,
        grouped:prefs.right<=run.left && prefs.top<run.bottom && run.top<prefs.bottom,
        geometry:[row,note,actions,prefs,run,...lines].map(box)
    }
}"""


def check(page, width, height, zoom, shots):
    page.set_viewport_size(dict(width=width, height=height))
    page.evaluate("settings('data')")
    expect(page.locator('#davRun')).to_be_visible()
    viewport = [round(width / zoom), round(height / zoom)]
    narrow = viewport[0] <= 390
    for case, paused in [('new', None), ('connected', ''), ('error', '同步失败，附件 ' + 'a'*100 + ' 无法读取。')]:
        # Exercise the host's normal cross-tab redraw without account access.
        page.evaluate("""([key,paused])=>{
            if (paused===null) localStorage.removeItem(key)
            else localStorage.setItem(key,JSON.stringify({id:'fixture',username:'test',
                url:'http://127.0.0.1/dav/',writable:true,auto:false,paused}))
            dispatchEvent(new StorageEvent('storage',{key}))
        }""", [PROFILE, paused])
        if paused:
            expect(page.locator('#davInfo')).to_contain_text(paused)
        expect(page.locator('#davRun')).to_have_text('连接网盘' if case == 'new' else '立即同步')
        for material in ('modern', 'windows'):
            page.evaluate("win=>{state.windowsSettings=win;syncMaterial()}", material == 'windows')
            result = page.evaluate(MEASURE)
            key = (viewport, zoom, case, material)
            assert (result['viewport'], result['material']) == (viewport, material), (key, result)
            assert result['overflow'] <= 1 and result['lines'] and not result['clipped'], (key, result)
            assert result['below'] == narrow and (not narrow or result['full']), (key, result)
            if case == 'new':
                expect(page.locator('#davRun')).to_be_in_viewport(ratio=.99)
                if viewport[0] >= 320:
                    assert result['lines'] <= (4 if narrow else 1), (key, result)
            elif viewport[0] >= 320:
                assert result['grouped'], (key, result)
            if material == 'modern':
                geometry = result['geometry']
            else:
                assert result['geometry'] == geometry, key
            page.locator('#studioClose').focus()
            for selector in (['#davRun'] if case == 'new' else ['#davPrefs', '#davRun']):
                page.keyboard.press('Tab')
                button = page.locator(selector)
                expect(button).to_be_focused()
                expect(button).to_be_in_viewport(ratio=.99)
                assert button.evaluate("el=>el.matches(':focus-visible')"), key
            if shots:
                page.screenshot(path=shots / f'{viewport[0]}-{zoom:g}-{case}-{material}.png')
    print(viewport, zoom, 'WebDAV layout, materials and keyboard OK')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--target', choices=['edge', 'chrome'], default='edge')
    parser.add_argument('--shots', type=Path)
    args = parser.parse_args()
    ext = ROOT / 'dist' / args.target
    with sync_playwright() as pw, pw.chromium.launch_persistent_context(
        '', channel='msedge' if args.target == 'edge' else 'chromium', headless=True,
        offline=True, reduced_motion='reduce', ignore_default_args=['--hide-scrollbars'],
        args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}']
    ) as ctx:
        page, errors = open_page(ctx, args.target + '://newtab/')
        for width, height in [(320, 540), (390, 844), (1280, 720)]:
            check(page, width, height, 1, args.shots)
        # Edge restricts zoom on edge://newtab. Use the same extension page directly.
        page.goto(page.evaluate("chrome.runtime.getURL('index.html')"))
        page.wait_for_function('ready')
        page.evaluate("async()=>chrome.tabs.setZoom((await chrome.tabs.getCurrent()).id,1.25)")
        page.wait_for_function("devicePixelRatio===1.25")
        check(page, 400, 675, 1.25, args.shots)
        check(page, 320, 540, 1.25, args.shots)
        assert not errors, errors
