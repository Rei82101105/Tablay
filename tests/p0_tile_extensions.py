"""Offline end-to-end checks for the compact board, widgets and all-page return."""
import argparse
from pathlib import Path
from directory import open_page, expect, sync_playwright
from integration import isolated, ROOT
from tile_materials import prepare
from tile_performance import seed_wallpaper
from p0_settings import long_board
from live_tile_groups import SEED


def gallery(p, out):
    prepare(p)
    seed_wallpaper(p)
    p.evaluate("()=>{state.windowsSettings=true;syncMaterial()}")
    p.locator('.t-rail [aria-label=设置]').click()
    p.locator('select[aria-label=磁贴布局]').select_option('panel')
    p.locator('#studioClose').click()
    panel=p.locator('.tileHome[data-tile-frame=panel]')
    expect(panel).to_be_visible()
    row=panel.locator('.t-side-list .t-row').first
    expect(row).to_be_visible()
    assert p.evaluate("JSON.parse(state.desktopData.tiles).tileFrame==='panel'")
    assert panel.evaluate("el=>getComputedStyle(el,'::before').backdropFilter!=='none'")
    if out:
        p.screenshot(path=out/'window.png')
    row.focus()
    p.keyboard.press('End')
    assert p.evaluate("document.activeElement.closest('.t-side-list')!==null")
    p.keyboard.press('Home')
    expect(panel.locator('.t-side-list [data-row=\"1\"]')).to_be_focused()
    row.click(button='right')
    menu=p.locator('.t-menu:visible').first
    expect(menu).to_be_visible()
    assert menu.evaluate("""el=>{
      const r=el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.x+16,r.y+16))
    }""")
    p.keyboard.press('Escape')
    panel.locator('[aria-label=全部网站]').click()
    expect(p.locator('.t-side-list')).to_have_count(0)
    p.keyboard.press('Escape')
    expect(row).to_be_visible()
    p.set_viewport_size({'width':390,'height':640})
    expect(p.locator('.t-side-list')).to_have_count(0)
    assert panel.locator('.t-scroll').evaluate('el=>el.scrollWidth<=el.clientWidth+1')
    p.set_viewport_size({'width':1440,'height':900})
    expect(row).to_be_visible()
    print('PASS window, side menu and responsive width', flush=True)


def widgets(p):
    p.evaluate("""()=>{const original=window.fetch
      window.calls=[]
      window.fetch=(url,opts)=>{
       if(new URL(url.url||url,location.href).hostname!=='api.open-meteo.com')return original(url,opts)
       const lat=Number(new URL(url).searchParams.get('latitude'))
       calls.push(lat)
       return Promise.resolve(Response.json({current:{temperature_2m:Math.floor(lat),weather_code:1}}))
      }
    }""")
    p.locator('.t-rail [aria-label=更多工具]').click()
    p.locator('.t-rail [aria-label=小组件市场]').click()
    for label in ['添加时间','添加时间','添加天气','添加天气','添加网页搜索','添加网页搜索']:
        p.locator('.t-gallery [aria-label='+label+']').click()
    p.keyboard.press('Escape')
    clocks=p.locator('.t-grid [data-card=timeCard]')
    for i,zone in enumerate(['Asia/Tokyo','America/New_York']):
        clocks.nth(i).click(button='right')
        p.locator('.t-menu [aria-label=选择时区]').click()
        p.locator('.zoneDialog select').select_option(zone)
        p.locator('.zoneDialog [aria-label=保存]').click()
        expect(clocks.nth(i).locator('.t-timecard')).to_have_attribute('data-zone',zone)
    assert clocks.nth(0).locator('.t-digits').text_content()!=clocks.nth(1).locator('.t-digits').text_content()
    weather=p.locator('.t-grid [data-card=weatherCard]')
    for i,(name,degree) in enumerate([('北京','39°'),('上海','31°')]):
        weather.nth(i).click()
        p.locator('.weatherDialog[open]').get_by_role('button',name=name,exact=True).click()
        p.locator('.weatherDialog[open] .weatherSave').click()
        expect(weather.nth(i)).to_contain_text(degree+' · 多云')
    searches=p.locator('.t-grid [data-card=searchCard]')
    for i,engine in enumerate(['Bing','Google']):
        searches.nth(i).click(button='right')
        p.locator('.t-menu [aria-label=搜索引擎]').click()
        p.locator('.t-flyout [aria-label='+engine+']').click()
        expect(searches.nth(i).locator('input')).to_have_attribute('placeholder',engine)
    p.evaluate("async()=>{await configRepository.flush();await view(false);await view(true,'tiles')}")
    expect(weather.nth(0)).to_contain_text('北京')
    expect(weather.nth(1)).to_contain_text('上海')
    expect(clocks.nth(0).locator('.t-zone')).to_have_text('东京')
    expect(clocks.nth(1).locator('.t-zone')).to_have_text('纽约')
    expect(searches.nth(0).locator('input')).to_have_attribute('placeholder','Bing')
    expect(searches.nth(1).locator('input')).to_have_attribute('placeholder','Google')
    assert p.evaluate('calls.length')==2
    print('PASS engine, clock and weather pairs survive remount, 2 offline forecasts',flush=True)


def batch(p,out):
    p.emulate_media(reduced_motion='no-preference')
    p.evaluate(SEED.replace("groups:['Atlas','Boreal']", "tilePages:[{id:'home',name:'第一页'},{id:'p-other',name:'第二页'}],groups:['Atlas','Boreal','Cloud']").replace('name,lane:i,pins:sites.slice(i*8,i*8+8)',"name,lane:i%2,page:i===2?'p-other':undefined,pins:sites.slice(i*6,i*6+6)"))
    tools=p.locator('.t-rail [aria-label=全局动态磁贴]')
    tools.click()
    dlg=p.locator('.t-live-editor[open]')
    assert dlg.locator('[value=media]').count()==0
    expect(dlg.locator('[value=wallpaper]')).to_be_visible()
    dlg.locator('input[aria-label=闲置]').fill('3')
    dlg.locator('[role=switch]').check()
    dlg.locator('input[aria-label=停留]').fill('3')
    dlg.locator('[value=cube]').click()
    dlg.locator('[value=together]').click()
    if out:
        p.screenshot(path=out/'global.png')
    dlg.locator('.t-live-demo').click()
    expect(p.locator('.t-live-layer.is-ready')).to_have_count(2)
    p.locator('.t-live-stop').click()
    expect(p.locator('.t-live-front').first).to_be_attached()
    expect(p.locator('.t-live-layer')).to_have_count(0)
    dlg.locator('.t-live-save').click()
    p.mouse.move(1,1)
    groups=lambda:p.evaluate('JSON.parse(state.desktopData.tiles).groups')
    before=groups()
    assert len(before)==3 and all(g['live']['source']=='wallpaper' and g['live']['loop'] for g in before),before
    assert before[-1]['page']=='p-other'
    expect(p.locator('.t-live-layer.is-ready')).to_have_count(2,timeout=6000)
    seen=p.evaluate("""()=>new Promise(resolve=>{
      const start=performance.now(), frames=[]
      function sample(){
       const els=Array.from(document.querySelectorAll('.t-section'),s=>s.querySelector('.t-live-front'))
       if(els.every(Boolean))frames.push(els.map(el=>el.style.transform))
       if(!document.querySelector('.t-live-layer')||performance.now()-start>5200)return resolve(frames)
       requestAnimationFrame(sample)
      }sample()
    })""")
    assert len(seen)>2 and all('rotateY' in a and a==b for a,b in seen),seen[:2]
    tools.click()
    dlg.locator('.t-live-off').click()
    assert not any('live' in g for g in groups())
    p.keyboard.press('Control+z')
    p.wait_for_function("JSON.parse(state.desktopData.tiles).groups.every(g=>g.live)")
    print('PASS all 3 groups across 2 pages, wallpaper only, synchronized return frames',len(seen),'and undo',flush=True)


def large(p):
    prepare(p)
    long_board(p)
    p.locator('.t-rail [aria-label=设置]').click()
    p.locator('select[aria-label=磁贴布局]').select_option('panel')
    p.locator('#studioClose').click()
    side=p.locator('.t-side-list')
    expect(side).to_be_visible()
    for pct in (1,0,.75,.25,1):
        side.evaluate('(e,p)=>e.scrollTop=e.scrollHeight*p',pct)
        p.wait_for_timeout(60)
        assert 0<side.locator('.t-row').count()<70
    assert side.evaluate('e=>e.scrollHeight')>180000
    print('PASS 5000 entries, mounted side rows',side.locator('.t-row').count(),flush=True)


if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('--target',default='edge')
    ap.add_argument('--out',type=Path)
    ap.add_argument('cases',nargs='*')
    a=ap.parse_args()
    if a.out:
        a.out.mkdir(exist_ok=True,parents=True)
    with sync_playwright() as pw:
        for case in a.cases or ['widgets','batch','large']:
            with isolated(pw,a.target,ROOT/'dist') as (ctx,url):
                page,errors=open_page(ctx,url)
                page.set_default_timeout(4800)
                page.on('pageerror',lambda e: print(str(e),flush=True))
                page.set_viewport_size(dict(width=1440,height=900))
                try:
                    if case=='widgets':
                        gallery(page,a.out)
                        widgets(page)
                    elif case=='batch':
                        batch(page,a.out)
                    elif case=='large':
                        large(page)
                    else:
                        raise ValueError(case)
                    assert not errors,errors
                except Exception:
                    if a.out:
                        page.screenshot(path=a.out/(case+'-error.png'))
                    raise
