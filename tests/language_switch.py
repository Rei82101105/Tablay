"""Exercise the real language preference, including OmniSearch's shadow UI."""
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
EXTENSIONS = ('edge', 'chrome')


def check_scoped_shadow(pw, scratch):
    """The content-script runtime must not touch its host page outside the shadow root."""
    ctx = pw.chromium.launch_persistent_context(
        str(Path(scratch) / 'scoped'), headless=True, offline=True, reduced_motion='reduce')
    try:
        page = ctx.new_page()
        page.set_content('<p id="outside">设置</p><div id="host"></div>')
        catalog = (ROOT / 'kernel/i18n-en.js').read_text(encoding='utf-8')
        runtime = (ROOT / 'kernel/i18n.js').read_text(encoding='utf-8')
        page.add_script_tag(content='const TABLAY_I18N_SCOPED = true;\n' + catalog + '\n' + runtime)
        state = page.evaluate('''() => {
            const host=document.querySelector('#host');
            const root=host.attachShadow({mode:'closed'});
            root.innerHTML='<button title="取消" aria-label="取消">关闭</button><span>设置</span>';
            I18n.apply('en');
            I18n.bind(root);
            const outside=document.querySelector('#outside');
            return {
                page:outside.textContent,
                inside:root.querySelector('span').textContent,
                button:root.querySelector('button').textContent,
                title:root.querySelector('button').getAttribute('title'),
                label:root.querySelector('button').getAttribute('aria-label')
            };
        }''')
        assert state == {'page': '设置', 'inside': 'Settings', 'button': 'Close', 'title': 'Cancel', 'label': 'Cancel'}, state
        print('scoped shadow runtime leaves the host page untouched and translates the shadow UI OK')
    finally:
        ctx.close()


def check(pw, target, locale, scratch):
    extension = ROOT / 'dist' / target
    ctx = pw.chromium.launch_persistent_context(
        str(Path(scratch) / (target + '-' + locale)),
        channel='msedge' if target == 'edge' else 'chromium',
        headless=True, offline=True, reduced_motion='reduce', locale=locale,
        args=['--disable-extensions-except=' + str(extension), '--load-extension=' + str(extension)])
    try:
        page = ctx.pages[0] if ctx.pages else ctx.new_page()
        page.set_default_timeout(15000)
        page.goto(target + '://newtab/')
        page.wait_for_function("typeof ready!=='undefined'&&ready")
        expected = 'zh-CN' if locale.startswith('zh') else 'en'
        assert page.locator('html').get_attribute('lang') == expected, (locale, page.locator('html').get_attribute('lang'))
        page.evaluate("settings('home')")
        page.locator('#studio').wait_for(state='visible')
        assert page.locator('#studioTitle').inner_text() == ('主页外观' if expected == 'zh-CN' else 'Appearance')

        select = page.locator('select[name=language]')
        assert select.input_value() == 'system'
        assert select.locator('option').all_inner_texts() == [
            '跟随系统' if expected == 'zh-CN' else 'Follow system', '简体中文', 'English']

        select.select_option('en')
        page.wait_for_function("document.documentElement.lang==='en'")
        page.wait_for_timeout(250)
        assert page.locator('#studioTitle').inner_text() == 'Appearance'
        assert 'Appearance' in page.locator('#studioNav').inner_text()
        assert page.locator('#settings').inner_text() == 'Settings'
        assert select.locator('option[value=zh]').inner_text() == '简体中文'
        assert page.evaluate("state.language") == 'en'

        page.evaluate("settings('omni')")
        page.wait_for_function("document.querySelector('#tablay-omnisearch')?.shadowRoot?.querySelector('#omni')")
        page.wait_for_timeout(700)
        shadow = page.evaluate(r'''() => {
            const root=document.querySelector('#tablay-omnisearch').shadowRoot;
            const chinese=[];
            const walker=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{
                acceptNode(node){
                    if(node.nodeType===1&&['STYLE','SCRIPT'].includes(node.tagName))return NodeFilter.FILTER_REJECT;
                    return NodeFilter.FILTER_ACCEPT;
                }
            });
            for(let node=walker.nextNode();node;node=walker.nextNode()){
                if(node.nodeType===3&&/[\u4e00-\u9fff]/.test(node.nodeValue.trim()))chinese.push(node.nodeValue.trim());
                else if(node.nodeType===1)for(const name of ['title','aria-label','placeholder']){
                    const value=node.getAttribute(name);
                    if(value&&/[\u4e00-\u9fff]/.test(value))chinese.push(name+': '+value);
                }
            }
            return {lang:root.querySelector('#omni')?.lang,chinese:[...new Set(chinese)].slice(0,20)};
        }''')
        assert shadow['lang'] == 'en', shadow
        assert not shadow['chinese'], shadow

        page.evaluate("settings('home')")
        page.wait_for_timeout(250)
        page.locator('select[name=language]').select_option('zh')
        page.wait_for_function("document.documentElement.lang==='zh-CN'")
        page.wait_for_timeout(250)
        assert page.locator('#studioTitle').inner_text() == '主页外观'
        assert page.locator('#settings').inner_text() == '设置'

        page.locator('select[name=language]').select_option('system')
        page.wait_for_function("document.documentElement.lang===" + repr(expected))
        stored = page.evaluate("chrome.storage.local.get('tablay.language').then(value=>value['tablay.language'])")
        assert stored == 'system', stored
        page.reload()
        page.wait_for_function("typeof ready!=='undefined'&&ready")
        assert page.locator('html').get_attribute('lang') == expected
        print(target, locale, 'language preference and shadow UI OK')
    finally:
        ctx.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        with TemporaryDirectory(prefix='Tablay language ') as scratch:
            for target in EXTENSIONS:
                check(pw, target, 'zh-CN', scratch)
            check(pw, 'edge', 'en-US', scratch)
            check_scoped_shadow(pw, scratch)
