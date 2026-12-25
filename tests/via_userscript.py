"""Test the script body after injection. Via controls URL matching on Android."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

code=(Path(__file__).resolve().parents[1]/'dist/via/Tablay.user.js').read_text(encoding='utf8')
assert '// @include      about:blank*' in code and '://*/*' not in code.split('// ==/UserScript==')[0]
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='msedge',headless=True)
    ctx=browser.new_context(offline=True,is_mobile=True,has_touch=True,viewport={'width':390,'height':844})
    p=ctx.new_page()
    errors=[]
    p.on('pageerror',lambda exc: errors.append(str(exc)))
    def inject(url, storage=None):
        p.goto(url)
        p.evaluate("""data=>{
            window.kv=data
            window.GM_getValue=(k,d)=>kv[k]??d
            window.GM_setValue=(k,v)=>{kv[k]=v}
            window.GM_deleteValue=k=>{delete kv[k]}
        }""",storage or {})
        p.evaluate(code)
    for url in ['about:blank','about:blank#unrelated','data:text/html,<main>hello</main>']:
        inject(url)
        assert not p.locator('#pages').count()
    url='about:blank#tablay'
    inject(url)
    expect(p.locator('#pages .launch').first).to_be_visible()
    p.locator('#engine').tap()
    p.locator('#engineRow [data-engine=bing]').tap()
    p.locator('#pages .launch:has(.stack)').first.tap()
    p.locator('#folderTitle').tap()
    p.locator('#folderRename').fill('移动收藏')
    p.locator('#folderRename').press('Enter')
    p.evaluate(code)
    expect(p.locator('#folderTitle')).to_have_text('移动收藏')
    saved=p.evaluate('kv')
    assert '移动收藏' in saved['tablay.config.v1']
    p.close()
    p=ctx.new_page()
    p.on('pageerror',lambda exc: errors.append(str(exc)))
    inject(url,saved)
    expect(p.locator('#pages .launch:has(.stack)').first).to_contain_text('移动收藏')
    assert not errors, errors
    browser.close()
print('Via script: guard, offline boot, touch, persistence and duplicate injection OK')
