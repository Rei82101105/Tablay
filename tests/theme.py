"""Accent, neutral hover, contrast and portable settings in disposable profiles."""
import sys
from backup_safety import ROOT, choose, expect, export, isolated, open_page, sync_playwright


def css(p, selector, name='color', pseudo=None):
    return p.locator(selector).first.evaluate(
        '(node,[k,pseudo])=>getComputedStyle(node,pseudo).getPropertyValue(k).trim()', [name, pseudo])


def check_selection(p):
    p.evaluate("async()=>{await view(true,'tablet');state.motion=false;draw()}")
    icons=p.locator('#pages .app .launch')
    icons.first.click(modifiers=['Control'])
    icons.nth(1).click(modifiers=['Control'])
    expect(p.locator('#pages .batchSelected')).to_have_count(2)
    color=css(p,'#pages .batchSelected','background-color','::before')
    assert css(p,'#pages .batchSelected','--marker')=='#3269d9',color
    assert css(p,'#pages .batchSelected .caption')=='rgb(0, 0, 0)'
    p.mouse.click(20,240)
    p.wait_for_function("!document.querySelector('.batchSelected')")
    icons.nth(2).hover()
    return color,css(p,'#pages .app .launch:hover .glyph','box-shadow')


def browser_mode(p):
    # Firefox's optional theme API can return arrays or strings. Late
    # responses from the previous window must not override a manual choice.
    p.evaluate("""()=>{
      window.themeCallbacks=new Set()
      window.testTheme={tab_line:[32,80,64]}
      window.waiting=false
      window.browser={windows:{getCurrent:async()=>({id:41})},theme:{
       getCurrent:async id=>{
        if(id!==41)throw Error('wrong window')
        if(waiting)return new Promise(done=>window.lateColor=done)
        return {colors:testTheme}
       },
       onUpdated:{addListener:f=>themeCallbacks.add(f),removeListener:f=>themeCallbacks.delete(f)}
      }}
    }""")
    mode=p.locator('#accentMode')
    mode.select_option('browser')
    expect(p.locator('#accentHint')).to_contain_text('浏览器主题')
    assert css(p,'body','--theme-fill')=='#205040'
    p.evaluate("""()=>{window.testTheme={tab_line:'transparent',frame:'rgb(94, 54, 114)'}
      themeCallbacks.forEach(f=>f())}""")
    p.wait_for_function("document.documentElement.style.getPropertyValue('--theme-fill')==='#5e3672'")
    assert p.evaluate("state.uiAccent")=={'mode':'browser','color':'#7653b7'}
    p.evaluate("()=>{window.waiting=true;themeCallbacks.forEach(f=>f())}")
    p.wait_for_function("typeof window.lateColor==='function'")
    mode.select_option('custom')
    p.evaluate("lateColor({colors:{tab_line:'#f05020'}})")
    assert p.evaluate('themeCallbacks.size')==0
    assert css(p,'body','--theme-fill')=='#7653b7'
    p.evaluate("delete window.browser")


def check(p,full):
    if full:
        default,hover=check_selection(p)
    p.evaluate("settings('home')")
    mode=p.locator('#accentMode')
    expect(mode).to_have_value('default')
    current='#studioNav button[aria-current=page]'
    ordinary='#studioNav button:not([aria-current=page])'
    assert css(p,current)!=css(p,ordinary)
    assert css(p,'#accentRow b')=='rgb(0, 0, 0)'
    assert css(p,ordinary)=='rgb(0, 0, 0)'
    mode.select_option('browser')
    expect(p.locator('#accentHint')).to_be_visible()
    assert p.evaluate("state.uiAccent")=={'mode':'browser','color':'#3269d9'}
    mode.select_option('custom')
    field=p.locator('#accentHex')
    # A live system preference change must leave this draft and its focus alone.
    field.fill('abc')
    note=p.locator('[data-toggle=motion]').locator('..').locator('small')
    for preference in ['no-preference','reduce','no-preference','reduce']:
        p.emulate_media(reduced_motion=preference)
        if preference=='reduce':
            expect(note).to_be_visible()
        else:
            expect(note).to_be_hidden()
        expect(field).to_be_focused()
        expect(field).to_have_value('abc')
    field.fill('fff')
    field.press('Enter')
    expect(field).to_have_value('#FFFFFF')
    assert css(p,'body','--theme-fill')!='#ffffff'
    field.fill('def')
    field.press('Escape')
    expect(field).to_have_value('#FFFFFF')
    expect(p.locator('#studio')).to_be_visible()
    field.fill('#xx')
    field.press('Enter')
    expect(field).to_have_value('#FFFFFF')
    p.click('[data-swatch="#7653b7"]')
    expect(field).to_have_value('#7653B7')
    assert css(p,current)=='rgb(118, 83, 183)'
    assert css(p,'#accentRow b')=='rgb(0, 0, 0)'
    assert css(p,'#studioContent .soft')=='rgb(0, 0, 0)'
    if full:
        assert css(p,'#layoutStyles [aria-pressed=true]')==css(p,current)
    for windows in ['1','0']:
        p.select_option('[name=windowsSettings]',windows)
        assert css(p,current)=='rgb(118, 83, 183)'
        p.locator(ordinary).first.hover()
        assert css(p,ordinary)=='rgb(0, 0, 0)'
        for width in [320,390,900,1440]:
            p.set_viewport_size(dict(width=width,height=900))
            assert p.evaluate("""()=>['#accentRow','#accentTools','#studioContent'].every(s=>{
              const el=document.querySelector(s);return el.scrollWidth<=el.clientWidth+1
            })"""),(windows,width)
            if width in (320,390):
                swatch=p.locator('[data-swatch="#7653b7"]')
                field.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                before=swatch.bounding_box()
                for value in ('fff','xyz'):
                    field.fill(value)
                    field.press('Enter')
                    after=swatch.bounding_box()
                    assert abs(before['y']-after['y'])<=1,(before,after)
                p.mouse.click(before['x']+before['width']/2,before['y']+before['height']/2)
                expect(field).to_have_value('#7653B7')
    if full and p.locator('#studioNav [data-section=omni]').count():
        p.evaluate("settings('omni')")
        nav='#workspace nav .page'
        expect(p.locator(nav+'[aria-pressed=true]')).to_be_visible()
        assert css(p,nav+'[aria-pressed=true]')=='rgb(118, 83, 183)'
        p.locator(nav+':not([aria-pressed=true])').first.hover()
        assert css(p,nav+':not([aria-pressed=true])')!='rgb(118, 83, 183)'
        p.evaluate("settings('home')")
    # No capture in the test. Exercise cancel and success with a stub.
    p.evaluate("""()=>{
      window.EyeDropper=class {async open(){
        if(!window.sampleHex)throw new DOMException('Cancel','AbortError')
        return {sRGBHex:window.sampleHex}
      }}
      settings('search')
      settings('home')
    }""")
    p.click('#accentDropper')
    expect(field).to_have_value('#7653B7')
    p.evaluate("window.sampleHex='#005851'")
    p.click('#accentDropper')
    expect(field).to_have_value('#005851')
    p.click('[data-swatch="#7653b7"]')
    browser_mode(p)
    p.click('#studioClose')
    p.reload()
    p.wait_for_function('ready')
    assert css(p,'body','--theme-fill')=='#7653b7'
    if full:
        icons=p.locator('#pages .app .launch')
        icons.first.click(modifiers=['Control'])
        icons.nth(2).hover()
        assert css(p,'#pages .batchSelected','--marker')=='#7653b7'
        assert css(p,'#pages .batchSelected','background-color','::before')!=default
        assert css(p,'#pages .batchSelected .caption')=='rgb(0, 0, 0)'
        assert css(p,'#pages .app .launch:hover .glyph','box-shadow')==hover
        p.mouse.click(20,240)
    data=export(p)
    assert data['uiAccent']=={'mode':'custom','color':'#7653b7'}
    p.evaluate("settings('home')")
    mode.select_option('default')
    assert not css(p,'body','--theme-fill')
    p.evaluate("settings('data')")
    choose(p,data)
    p.click('#apply')
    expect(p.locator('#modal')).to_be_hidden()
    p.wait_for_function("document.documentElement.style.getPropertyValue('--theme-fill')==='#7653b7'")


if __name__=='__main__':
    with sync_playwright() as pw:
        for name in sys.argv[1:] or ['edge','lite-edge','via','extension']:
            lite=name.startswith('lite-') or name=='via-core'
            root=ROOT/'dist'
            target='via' if name=='via-core' else name.removeprefix('lite-')
            with isolated(pw,target,root/'lite' if name.startswith('lite-') else root) as (ctx,url):
                if name=='via-core':url=(root/'via-core'/'Tablay.html').as_uri()
                p,errors=open_page(ctx,url)
                check(p,not lite)
                assert not errors,errors
                print(name,'theme and selection OK',flush=True)
