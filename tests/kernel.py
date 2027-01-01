"""Offline checks for the standalone package. Run node kernel/build.cjs first."""
import json
import subprocess
import sys

from integration import ROOT, VIEW, desktop_menu, expect, isolated, leave_studio, studio, sync_playwright
from editions import check_packages, standalone
from widget_resize import move, resize, start_edit

DIST = ROOT / 'dist' / 'kernel-dev'


def section(p, name):
    if not p.locator('#studio').is_visible():
        studio(p)
    p.click('#studioNav [data-section=%s]' % name)


def backup(p):
    section(p, 'data')
    with p.expect_download() as event:
        p.click('#export')
    result = json.loads(event.value.path().read_text(encoding='utf-8'))
    leave_studio(p)
    return result


def preview(p, data):
    section(p, 'data')
    p.set_input_files('#backup', dict(name='Tablay.json', mimeType='application/json',
                                      buffer=json.dumps(data).encode()))
    expect(p.locator('#apply')).to_be_visible()


def reload(p):
    p.reload()
    p.wait_for_function('ready')


def check_search(p):
    p.evaluate("() => { window.queries=[]; Platform.search=async text=>queries.push(text) }")
    p.fill('#q', 'ff')
    expect(p.locator('#suggest .tab')).to_have_text('搜索联想')
    expect(p.locator('#suggest .result').first).to_have_text('FFmpeg')
    p.press('#q', 'ArrowDown')
    p.keyboard.press('Tab')
    expect(p.locator('#q')).to_have_value('FFmpeg')
    p.press('#q', 'Enter')
    assert p.evaluate('queries') == ['FFmpeg']
    p.fill('#q', '')
    p.dispatch_event('#q', 'compositionstart')
    # Native fill can synthesize a *second*, completed composition on Firefox.
    p.eval_on_selector('#q', """el=>{
        el.value='搜索'
        el.dispatchEvent(new InputEvent('input',{isComposing:true}))
    }""")
    expect(p.locator('#suggest')).to_be_hidden()
    p.dispatch_event('#q', 'compositionend')
    expect(p.locator('#suggest')).to_be_visible()
    p.press('#q', 'Escape')
    p.click('#engine')
    p.click('#engineRow [data-engine=bing]', button='right')
    quick = p.locator('#quickEngines')
    expect(quick.locator('input').first).to_have_value('Bing')
    quick.locator('input').first.fill('必应')
    quick.get_by_role('button', name='保存').click()
    expect(quick).to_have_count(0)
    assert p.evaluate("state.engine==='browser' && q.value==='搜索'")
    section(p, 'search')
    p.uncheck('[data-toggle=basicSuggestions]')
    leave_studio(p)
    p.fill('#q', '没有联想')
    expect(p.locator('#suggest')).to_be_hidden()
    section(p, 'search')
    p.check('[data-toggle=basicSuggestions]')
    editor = p.locator('#engineSettings')
    editor.get_by_role('button', name='管理备选引擎', exact=True).click()
    editor.get_by_role('button', name='添加引擎', exact=True).click()
    fields = p.locator('.engineEditor input')
    fields.first.fill('<b>安全测试</b>')
    fields.last.fill('javascript:alert("%s")')
    editor.get_by_role('button', name='保存', exact=True).click()
    expect(p.locator('.engineEditor [role=alert]')).to_be_visible()
    section(p, 'home')
    section(p, 'search')
    expect(fields.first).to_have_value('<b>安全测试</b>')
    fields.last.fill('https://example.org/test?q=%s')
    editor.get_by_role('button', name='保存', exact=True).click()
    leave_studio(p)
    p.click('#engine')
    expect(p.locator('#engineRow b')).to_have_count(0)
    p.locator('#engineRow').get_by_role('button', name='<b>安全测试</b>').click()
    reload(p)
    expect(p.locator('#q')).to_have_attribute('placeholder', '<b>安全测试</b>')
    assert p.evaluate("Core.query(Engines.find(state.engine).url, 'A & B')") == 'https://example.org/test?q=A%20%26%20B'
    p.click('#engine')
    p.click('#engineRow [data-engine=browser]')


def check_consent(p):
    # Never contact a provider. A configuration alone cannot grant permission.
    p.evaluate("""() => {
        window.calls=[]
        localStorage.removeItem('tablay.suggestions.provider')
        Platform.extension=true
        Platform.api={permissions:{contains:async()=>true,request:async()=>true}}
        window.fetch=async (url,opts)=>{
            calls.push([url,opts.credentials,opts.referrerPolicy])
            return {ok:true,json:async()=>({AS:{Results:[{Suggests:[
                {Txt:'<img src=x onerror=alert(1)>'}
            ]}]}})}
        }
        state.suggestSource='bing'
        draw()
    }""")
    p.fill('#q', '只有配置')
    p.wait_for_timeout(320)
    assert p.evaluate('calls') == []
    section(p, 'search')
    expect(p.locator('#suggestSource')).to_have_value('local')
    p.select_option('#suggestSource', 'bing')
    p.select_option('#suggestRows', '4')
    leave_studio(p)
    p.fill('#q', 'https://example.org/')
    p.wait_for_timeout(320)
    assert p.evaluate('calls') == []
    p.fill('#q', '中文联想')
    expect(p.locator('#suggest .panelFoot')).to_have_count(0)
    expect(p.locator('#suggest .result').first).to_have_text('<img src=x onerror=alert(1)>')
    expect(p.locator('#suggest img')).to_have_count(0)
    assert p.evaluate('calls.length===1 && calls[0][1]==="omit" && calls[0][2]==="no-referrer"')
    section(p, 'search')
    p.select_option('#suggestSource', 'local')
    leave_studio(p)
    reload(p)
    assert p.evaluate('state.suggestRows===4 && state.suggestSource==="local"')


def check_editing(p):
    start_edit(p)
    move(p, 'form', 880, 410)
    move(p, 'form', 640, 330, cancel=True)
    size = resize(p, 'form', 'e', 50, 0)
    assert size['searchWidth'] > 600
    p.click('#layoutUndo')
    assert p.evaluate('state.minimal.searchWidth') == 600
    p.click('#layoutRedo')
    assert p.evaluate('state.minimal') == size
    p.click('#editWidgets')
    p.click('[data-widget=brand]')
    p.click('[data-mark=google]')
    expect(p.locator('#brand')).to_be_visible()
    p.click('#editWidgets')
    p.click('[data-widget=search]')
    expect(p.locator('form')).to_be_hidden()
    p.click('#msg button')
    expect(p.locator('form')).to_be_visible()
    p.click('#doneEditing')
    reload(p)
    assert p.evaluate('state.minimal') == size
    assert p.evaluate("state.brand.mode==='google'")
    p.set_viewport_size(dict(width=340, height=740))
    for selector in ['form', '#brand']:
        rect = p.locator(selector).bounding_box()
        assert rect['x'] >= -1 and rect['x'] + rect['width'] <= 341, rect
    p.click('#cornerSettings')
    for name in ['search', 'menu', 'data', 'home']:
        section(p, name)
        assert p.evaluate("content.scrollWidth<=content.clientWidth+1"), name
    leave_studio(p)
    p.set_viewport_size(VIEW)


def check_media(p, clip):
    section(p, 'home')
    p.click('[data-scene=tide]')
    p.press('#wallBlur', 'End')
    assert p.evaluate("state.wall==='tide' && state.wallBlur===40")
    p.set_input_files('#wallFile', ROOT / 'assets' / '48.png')
    expect(p.locator('#photo')).to_be_visible()
    reload(p)
    expect(p.locator('#photo')).to_be_visible()
    section(p, 'home')
    p.set_input_files('#wallFile', dict(name='test.webm', mimeType='video/webm', buffer=clip))
    expect(p.locator('#wallMedia video')).to_be_visible()
    reload(p)
    expect(p.locator('#wallMedia video')).to_have_js_property('readyState', 4)
    assert p.evaluate("state.wallBlur===40 && $('#wallMedia video').muted")
    assert 'wall' not in backup(p)


def check_import(p):
    old = p.evaluate("JSON.parse(saved)")
    source = {
        'schemaVersion': 1, 'mode': 'mist', 'engine': 'browser', 'full': True,
        'pages': [{'name': '<script>alert(1)</script>', 'items': [{'id': 'old'}]}],
        'settingsV2': {'saved': [True, None, 42]}, '__proto__': {'unsafe': 'x'},
        'minimal': {'searchWidth': 520, 'other': {'saved': 'yes'}},
        'uninstalled': ['a', 'b'], 'wall': 'f' * 32,
    }
    preview(p, source)
    p.click('#apply')
    expect(p.locator('#studio')).to_be_hidden()
    assert p.evaluate("state.minimal.searchWidth===520 && state.wall===JSON.parse(saved).wall")
    assert p.evaluate("!state.full && !('pages' in state) && !({}).unsafe")
    p.click('#msg button')
    assert p.evaluate("JSON.parse(saved)") == old
    preview(p, source)
    p.click('#apply')
    reload(p)
    assert p.evaluate('state.wall') == old['wall']
    section(p, 'home')
    p.click('#wallClear')
    p.select_option('[name=pinSettings]','1')
    leave_studio(p)
    result = backup(p)
    assert result['kernelVersion'] == 1 and result['full'] is False
    for key in ('settingsV2', '__proto__', 'pages', 'uninstalled'):
        assert result[key] == source[key]
    assert result['minimal']['other'] == source['minimal']['other']
    assert 'wall' not in result and 'bg' not in result
    fresh = p.evaluate('Core.initial()')
    preview(p, fresh)
    p.click('#apply')
    reload(p)
    restored = backup(p)
    assert restored['minimal']['searchWidth'] == fresh['minimal']['searchWidth']
    assert restored['minimal']['other'] == source['minimal']['other']
    for key in ('settingsV2', '__proto__', 'pages', 'uninstalled'):
        assert restored[key] == source[key]


def check_other_tab(ctx, p, url):
    other = ctx.new_page()
    other.goto(url)
    other.wait_for_function('ready')
    p.click('#engine')
    p.click('[data-engine=bing]', button='right')
    quick = p.locator('#quickEngines')
    quick.locator('input').first.fill('草稿')
    other.click('#engine')
    other.click('[data-engine=google]')
    assert p.evaluate('readConfig()!==saved')
    quick.get_by_role('button', name='保存').click()
    expect(p.locator('[data-write-error]')).to_contain_text('其他页面')
    # The unsaved draft must be deliberately discarded before applying the other tab.
    p.once('dialog', lambda dialog: dialog.accept())
    p.click('#close')
    expect(p.locator('#q')).to_have_attribute('placeholder', 'Google')
    assert p.evaluate("state.engine==='google' && readConfig()===saved")
    assert p.evaluate("Engines.find('bing').name") == 'Bing'
    other.close()
    p.click('#engine')
    p.click('[data-engine=browser]')


def check_write_failure(p):
    saved = p.evaluate('saved')
    p.evaluate("""() => {
        const original=Storage.prototype.setItem
        Storage.prototype.setItem=function(key,value){
            if(key===storeKey)throw new DOMException('full','QuotaExceededError')
            return original.call(this,key,value)
        }
    }""")
    p.click('#engine')
    p.click('[data-engine=bing]')
    assert p.evaluate("saved===readConfig() && state.engine==='browser'")
    assert p.evaluate('saved') == saved
    expect(p.locator('#msg')).to_contain_text('保存失败')
    reload(p)
    future = p.evaluate("""() => {
        const raw=JSON.stringify({...JSON.parse(saved),kernelVersion:2})
        localStorage.setItem(storeKey,raw)
        return raw
    }""")
    p.reload()
    expect(p.locator('#msg')).to_contain_text('原数据已保留')
    assert not p.evaluate('ready')
    assert p.evaluate('readConfig()') == future


def check(pw, target, clip):
    browser_dir = ROOT / 'dist' if target == 'firefox' else DIST
    with isolated(pw, target, browser_dir) as (ctx, url):
        if target == 'firefox':
            url = (DIST / 'firefox' / 'index.html').as_uri()
        p = ctx.pages[0] if ctx.pages else ctx.new_page()
        p.set_default_timeout(6500)
        errors = []
        p.on('pageerror', lambda error: errors.append(str(error)))
        p.goto(url)
        p.wait_for_function('ready')
        standalone(p)
        desktop_menu(p)
        assert p.locator('#deskMenu button:visible').evaluate_all('bs=>bs.map(b=>b.id)') == ['editMode', 'settings']
        p.keyboard.press('Escape')
        check_search(p)
        check_consent(p)
        check_editing(p)
        check_media(p, clip)
        check_import(p)
        if target == 'extension':
            check_other_tab(ctx, p, url)
        check_write_failure(p)
        assert not errors, errors
        print(target, 'standalone offline search, editing, media, backup and data protection PASS', flush=True)


if __name__ == '__main__':
    check_packages(DIST)
    clip = subprocess.check_output(['ffmpeg', '-loglevel', 'error', '-f', 'lavfi', '-i',
                                    'color=c=blue:s=96x64:r=12', '-t', '1', '-c:v', 'libvpx',
                                    '-f', 'webm', 'pipe:1'])
    with sync_playwright() as pw:
        for name in sys.argv[1:] or ['edge', 'chrome', 'firefox', 'extension']:
            check(pw, name, clip)
