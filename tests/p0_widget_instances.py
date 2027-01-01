"""Offline search/clock/weather placement checks with synthetic responses."""
import sys
from directory import ROOT, expect, open_page, sync_playwright


def check(browser, target, touch):
    size = (390, 844) if touch else (1440, 900)
    ctx = browser.new_context(offline=True, is_mobile=touch, has_touch=touch,
                              reduced_motion='reduce', viewport=dict(width=size[0], height=size[1]))
    ctx.add_init_script("""{
      const base=window.fetch
      window.forecasts=[]
      window.fetch=(input,options)=>{
        const u=new URL(input.url||input,location.href)
        if(u.hostname!=='api.open-meteo.com')return base(input,options)
        const lat=Number(u.searchParams.get('latitude'))
        forecasts.push(lat)
        return Promise.resolve(Response.json({current:{temperature_2m:Math.trunc(lat),weather_code:0}}))
      }
    }""")
    p, errors = open_page(ctx, (ROOT / 'dist' / target / 'index.html').as_uri())
    p.evaluate("""async()=>{
      await view(true,'tablet')
      state.snapGrid=true
      state.basicSuggestions=false
      state.omni=false
      state.suggestSource='local'
      state.engineOptions.push({id:'option-example',name:'示例',url:'https://example.invalid/?q=%s'})
      draw()
      organize(true)
    }""")
    market, editor = p.locator('#widgetPicker'), p.locator('#widgetEditor')

    def press(el):
        el.tap() if touch else el.click()

    def row(uid):
        return p.evaluate('uid=>state.placements.find(r=>r.uid===uid)', uid)

    def rows(kind):
        return p.evaluate('kind=>state.placements.filter(r=>r.type===kind)', kind)

    def card(uid):
        return p.locator(f'main [data-placement="{uid}"]')

    def show(uid):
        p.evaluate('uid=>goPage([...pages.children].indexOf(widgetScreen(uid)),false)', uid)
        expect(card(uid)).to_be_visible()

    def edit(kind, uid=None):
        press(p.locator('#phoneWidgets'))
        if uid:
            press(market.locator('#widgetAdded'))
            wrapper = market.locator(f'.widgetInstance[data-uid="{uid}"]')
        else:
            wrapper = market.locator(f'.widgetCard:has([data-widget="{kind}"])')
        press(wrapper.locator('[data-configure]'))

    def apply():
        press(editor.locator('#widgetApply'))
        expect(market).to_be_hidden()

    def city(name):
        weather = p.locator('.weatherDialog[open]')
        press(weather.get_by_role('button', name=name, exact=True))
        press(weather.locator('.weatherSave'))
        expect(weather).to_be_hidden()

    first, here = rows('search')[0]['uid'], rows('clock')[0]['uid']
    defaults = p.evaluate('[state.engine,state.clock,state.date,state.use24,state.seconds]')
    edit('search', first)
    editor.locator('[name=engine]').select_option('bing')
    expect(editor.locator('.widgetSearch')).to_have_text('Bing')
    apply()
    edit('search')
    editor.locator('[name=engine]').select_option('option-example')
    apply()
    second = rows('search')[-1]['uid']
    edit('clock', here)
    editor.locator('[name=timeZone]').select_option('Asia/Shanghai')
    expect(editor.locator('[data-clock-city]')).to_have_attribute('data-time-zone', 'Asia/Shanghai')
    apply()
    edit('clock')
    editor.locator('[name=timeZone]').select_option('America/New_York')
    apply()
    there = rows('clock')[-1]['uid']
    edit('clock', there)
    press(editor.locator('#widgetReset'))
    expect(editor.locator('[name=timeZone]')).to_have_value('')
    press(editor.locator('#widgetCancel'))
    press(p.locator('#close'))
    assert row(there)['timeZone'] == 'America/New_York'
    edit('weather')
    expect(p.locator('.weatherDialog[open]')).to_be_visible()
    assert not p.evaluate('forecasts')
    city('北京')
    edit('weather')
    city('上海')
    west, east = [w['uid'] for w in rows('weather')]
    press(p.locator('#doneEditing'))
    show(west)
    expect(card(west).locator('.weatherNow')).to_have_text('39° · 晴')
    before_cancel = p.evaluate("localStorage.getItem('tablay.weather.allowed.v1')")
    press(card(west).locator('button'))
    weather = p.locator('.weatherDialog[open]')
    press(weather.get_by_role('button', name='悉尼', exact=True))
    press(weather.get_by_role('button', name='取消', exact=True))
    assert row(west)['weather']['name'] == '北京'
    assert p.evaluate("localStorage.getItem('tablay.weather.allowed.v1')") == before_cancel
    press(card(west).locator('button'))
    city('东京')
    assert [r['weather']['name'] for r in rows('weather')] == ['东京', '上海']
    assert row(first)['engine'] == 'bing' and row(second)['engine'] == 'option-example'
    assert p.evaluate('[state.engine,state.clock,state.date,state.use24,state.seconds]') == defaults
    before = p.evaluate('state.placements')
    p.reload()
    p.wait_for_function('ready')
    assert p.evaluate('state.placements') == before
    for uid, value in [(west, '35° · 晴'), (east, '31° · 晴')]:
        show(uid)
        expect(card(uid).locator('.weatherNow')).to_have_text(value)
    assert p.evaluate("""ids=>{
      DesktopWidgets.clocks(new Date('2025-12-31T16:00:00Z'))
      return ids.map(uid=>{
        const el=pageWidgets.find(([id])=>id===uid)[1]
        return [el.querySelector('time').textContent,el.querySelector('#date,.dateCopy').textContent]
      })
    }""", [here, there]) == [['00:00', '1月1日　星期四'], ['11:00', '12月31日　星期三']]

    # Intercept before navigation, so neither the input nor its URL leaves the page.
    p.evaluate("""()=>{
      window.sent=[]
      Core.query=(url,word)=>{sent.push([url,word]);throw Error('offline')}
    }""")
    for uid, name in [(first, 'Bing'), (second, '示例')]:
        show(uid)
        expect(card(uid).locator('input[type=search]')).to_have_attribute('placeholder', name)
        press(card(uid).locator('input[type=search]'))
        expect(card(uid).locator('#q')).to_be_focused()
        p.fill('#q', name)
        p.keyboard.press('Enter')
        assert p.evaluate('sent.at(-1)') == [p.evaluate('Engines.find(Engines.current()).url'), name]
    assert p.evaluate("sent[0][0]!==sent[1][0]&&sent[1][0]==='https://example.invalid/?q=%s'")
    show(first)
    press(card(first).locator('#engine,.engineCopy'))
    expect(p.locator('#engineRow [aria-pressed=true]')).to_have_attribute('data-engine', 'bing')
    press(p.locator('#engineRow [data-engine=google]'))
    expect(p.locator('#q')).to_have_value('Bing')
    assert row(first)['engine'] == 'google' and row(second)['engine'] == 'option-example'
    assert p.evaluate('state.engine') == defaults[0]
    p.reload()
    p.wait_for_function('ready')
    assert [r['engine'] for r in rows('search')] == ['google', 'option-example']
    assert [r['timeZone'] for r in rows('clock')] == ['Asia/Shanghai', 'America/New_York']
    show(first)
    # A failed picker save must leave the logo, query target and other copies intact.
    p.evaluate("()=>{window.realSave=save;save=()=>false}")
    press(card(first).locator('#engine,.engineCopy'))
    press(p.locator('#engineRow [data-engine=bing]'))
    assert p.evaluate("Engines.current()") == 'google'
    assert row(first)['engine'] == 'google'
    p.evaluate("()=>{save=realSave}")
    if not touch:
        # Editing a built-in makes a custom engine. Follow its new ID and
        # then release just that reference if the engine is removed.
        p.locator('#engine').click(button='right')
        quick = p.locator('#quickEngines')
        quick.locator('input').first.fill('改名示例')
        quick.get_by_role('button', name='保存').click()
        assert row(first)['engine'].startswith('option-')
        expect(p.locator('#q')).to_have_attribute('placeholder', '改名示例')
        p.click('#engine')
        p.click('#manageEngines')
        quick.get_by_role('button', name='移除改名示例').click()
        quick.get_by_role('button', name='确认移除').click()
        p.keyboard.press('Escape')
        assert 'engine' not in row(first)
        assert row(second)['engine'] == 'option-example'
        assert p.evaluate('Engines.current()') == defaults[0]
    p.evaluate('async()=>await view(false)')
    expect(p.locator('main .miniWeather')).to_have_count(0)
    assert p.evaluate("!document.querySelector('#clock').dataset.timeZone&&Engines.current()===state.engine")
    assert not errors, errors
    ctx.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'chrome']:
            browser = pw.chromium.launch(channel='msedge' if target == 'edge' else target)
            for touch in [False, True]:
                check(browser, target, touch)
                print(target, 'touch' if touch else 'mouse', 'independent widgets OK')
            browser.close()
