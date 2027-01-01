"""Offline Full installation. Compare the saved material with actual board paint."""
import argparse
import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from directory import ROOT, open_page
from tile_materials import prepare
from tile_performance import seed_wallpaper


def long_board(page):
    from audit11_writes import SEED
    page.evaluate('view(false)')
    page.evaluate(SEED, 5000)
    page.evaluate("""async()=>{
      const data=JSON.parse(state.desktopData[fixture.key])
      data.groups=Array.from({length:125},(_,i)=>({name:'常用网站 '+(i+1),lane:i%4,
        pins:state.pages[0].items.slice(i*40,i*40+40).map(({uid})=>({uid,size:'m'}))}))
      data.lanes=4
      data.auto=true
      state.desktopData[fixture.key]=JSON.stringify(data)
      if(!save())throw Error('failed to prepare long board')
      await configRepository.flush()
      await view(true,'tiles')
    }""")


def exercise(p, report, output, large):
    prepare(p)
    seed_wallpaper(p)
    if large:
        long_board(p)
    rail = p.locator('.t-rail [aria-label=设置]')
    close = p.locator('#studioClose')
    home = p.locator('#studioNav [data-section=home]')
    style = p.locator('select[name=windowsSettings]')
    background = p.locator('select[aria-label=磁贴背景]')
    glass = p.locator('input[aria-label=半透明磁贴]')
    style_link = p.locator('button.t-style-link')
    status = p.locator('#tileGlassState span:visible')
    search = p.locator('#findSetting')
    expect(rail).to_be_visible()
    p.evaluate("""()=>{window.board=document.querySelector('.tileHome')
      window.original=JSON.parse(state.desktopData[typeof fixture==='object'?fixture.key:'tiles']).groups}""")

    def shot(name):
        p.mouse.move(1, 1)
        p.evaluate("document.fonts.ready")
        p.evaluate("new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))")
        readout = p.evaluate("""()=>{
          const root=document.querySelector('.tileHome')
          const source=state.siteSources?.tiles||'local',key=source==='local'?'tiles':'tiles-'+source
          const saved=JSON.parse(state.desktopData[key])
          const pin=root.querySelector('.t-grid>.t-pin[data-size=m]:not(.t-widget,.t-photo,.t-branded)')
          const rect=pin?.getBoundingClientRect()
          const label=document.querySelector('#tileGlassState')
          const css=getComputedStyle(root)
          const probe=document.createElement('canvas').getContext('2d')
          const alpha=color=>{
            probe.clearRect(0,0,1,1)
            probe.fillStyle=color
            probe.fillRect(0,0,1,1)
            return probe.getImageData(0,0,1,1).data[3]
          }
          return {style:document.documentElement.dataset.ui, chosen:saved.glass, material:root.dataset.glass,
            background:root.dataset.tileBackground, color:css.backgroundColor, image:css.backgroundImage,
            alpha:alpha(css.backgroundColor), tileAlpha:pin&&alpha(getComputedStyle(pin).backgroundColor),
            blurPx:parseFloat(css.backdropFilter.split('blur(')[1])||0,
            blur:css.backdropFilter, fill:pin&&getComputedStyle(pin).backgroundColor,
            dense:root.classList.contains('t-dense'), sites:state.pages[0].items.length,
            groups:saved.groups.length, width:rect?.width, height:rect?.height,
            status:label?.innerText, hidden:document.querySelector('#studioContent').scrollWidth>document.querySelector('#studioContent').clientWidth+1}
        }""")
        report[name] = readout
        assert not readout['hidden'], readout
        if output:
            p.screenshot(path=output / (name+'.png'), animations='disabled')
        return readout

    def find(term, target):
        search.fill(term)
        search.press('Enter')
        expect(target).to_be_focused()
        expect(target).to_be_in_viewport()

    start = shot('01-tablay')
    assert start['dense'] == large and start['sites'] == (5000 if large else 36)
    assert start['background'] == 'auto' and start['alpha'] == 255 and start['image'] == 'none', start
    rail.click()
    expect(style).to_have_count(0)
    expect(p.locator('[aria-label=玻璃效果]')).to_have_count(0)
    expect(glass).to_be_disabled()
    expect(glass).not_to_be_checked()
    find('磁贴材质', style_link)
    shot('02-solid-control')
    style_link.press('Enter')
    expect(style).to_be_focused()
    expect(style.locator('option')).to_have_text(['Tablay', 'WinUI'])
    expect(style).to_have_value('0')
    style.press('ArrowDown')
    if style.evaluate("s=>CSS.supports('appearance','base-select') && s.matches(':open')"):
        p.keyboard.press('ArrowDown')
        p.keyboard.press('Enter')
    expect(style).to_have_value('1')
    shot('03-home')
    p.locator('#tileMaterialLink').press('Enter')
    expect(glass).to_be_focused()
    expect(glass).not_to_be_checked()
    expect(glass).to_be_enabled()
    expect(status).to_contain_text('毛玻璃')
    shot('04-standard-control')
    close.click()
    standard = shot('05-standard')
    assert standard['style'] == 'windows' and standard['blur'] != 'none', standard
    assert standard['chosen'] == standard['material'] == 'classic'
    assert standard['background'] == 'auto' and standard['alpha'] < 255, standard
    assert standard['fill'] != start['fill']
    variants = [standard]
    for mode in ('clear', 'classic', 'clear'):
        rail.click()
        glass.press('Space')
        assert glass.is_checked() == (mode == 'clear')
        expect(style).to_have_count(0)
        close.click()
        paint = shot('06-'+mode)
        assert paint['material'] == paint['chosen'] == mode and paint['style'] == 'windows'
        assert (paint['blur'] == standard['blur']) == (mode == 'classic')
        variants.append(paint)
    active = variants[-1]
    assert 0 < active['blurPx'] < standard['blurPx'], variants
    assert 0 < active['tileAlpha'] < standard['tileAlpha'] < start['tileAlpha'] == 255, variants
    assert len({(item['width'], item['height']) for item in variants+[start]}) == 1
    assert p.evaluate("""()=>board===document.querySelector('.tileHome')&&
        JSON.stringify(original)===JSON.stringify(JSON.parse(state.desktopData[typeof fixture==='object'?fixture.key:'tiles']).groups)""")
    p.locator('.t-rail [aria-label=全部网站]').click()
    rail.click()
    expect(glass).to_be_checked()
    preview = p.locator('[aria-label="查看已固定的磁贴"]')
    expect(preview).to_be_visible()
    preview.evaluate("el=>el.scrollIntoView({block:'center'})")
    assert shot('07-catalog')['material'] == 'classic'
    preview.press('Enter')
    expect(p.locator('#studio')).to_be_hidden()
    assert shot('08-pinned')['material'] == 'clear'
    p.evaluate('configRepository.flush()')
    p.reload()
    expect(rail).to_be_visible(timeout=15000)
    reload = shot('09-reload')
    for key in ('style', 'material', 'chosen', 'width', 'height', 'groups', 'sites', 'fill', 'blur', 'background', 'alpha', 'image'):
        assert reload[key] == active[key], (key, reload, active)
    # The background and tile finish are separate choices. Switching back
    # to a solid UI must keep the saved WinUI preference for next time.
    rail.click()
    expect(background).to_have_value('auto')
    background.select_option('solid')
    expect(glass).to_be_checked()
    solid = shot('09a-winui-solid')
    assert solid['background'] == 'solid' and solid['style'] == 'windows' and solid['chosen'] == 'clear', solid
    assert solid['alpha'] == 255 and solid['image'] == 'none' and solid['blur'] == 'none', solid
    glass.uncheck()
    opaque = shot('09a-winui-solid-frosted')
    assert opaque['alpha'] == 255 and solid['tileAlpha'] < opaque['tileAlpha'] < 255, opaque
    glass.check()
    style_link.click()
    style.select_option('0')
    p.locator('#tileMaterialLink').press('Enter')
    expect(style_link).to_be_focused()
    expect(glass).to_be_disabled()
    expect(glass).not_to_be_checked()
    expect(background).to_have_value('solid')
    background.select_option('wallpaper')
    close.click()
    paper = shot('09b-tablay-wallpaper')
    assert paper['background'] == 'wallpaper' and paper['style'] == 'modern' and paper['alpha'] < 255, paper
    assert paper['fill'] == start['fill'] and paper['chosen'] == 'clear' and paper['blur'] == 'none', paper
    p.evaluate('configRepository.flush()')
    p.reload()
    expect(rail).to_be_visible(timeout=15000)
    restored = shot('09c-wallpaper-reload')
    for key in ('style', 'chosen', 'background', 'color', 'image', 'alpha'):
        assert restored[key] == paper[key], (key, restored, paper)
    rail.click()
    expect(background).to_have_value('wallpaper')
    background.select_option('auto')
    reset = shot('09d-follow-tablay')
    assert reset['background'] == 'auto' and reset['alpha'] == 255 and reset['image'] == 'none', reset
    home.click()
    style.select_option('1')
    p.locator('#tileMaterialLink').press('Enter')
    expect(glass).to_be_checked()
    expect(background).to_have_value('auto')
    assert shot('09e-follow-winui')['alpha'] < 255
    p.set_viewport_size({'width': 320, 'height': 640})
    find('半透明磁贴', glass)
    expect(status).to_contain_text('毛玻璃')
    shot('10-narrow-winui')
    p.emulate_media(forced_colors='active')
    expect(status).to_contain_text('高对比度')
    assert shot('11-forced')['blur'] == 'none'
    p.emulate_media(forced_colors='none')
    cdp = p.context.new_cdp_session(p)
    cdp.send('Emulation.setEmulatedMedia', {'features': [{'name': 'prefers-reduced-transparency', 'value': 'reduce'}]})
    expect(status).to_contain_text('减少透明度')
    assert shot('11-reduced-transparency')['blur'] == 'none'
    cdp.send('Emulation.setEmulatedMedia', {'features': []})
    cdp.detach()
    expect(status).to_contain_text('毛玻璃')
    style_link.click()
    style.select_option('0')
    p.locator('#tileMaterialLink').press('Enter')
    expect(glass).to_be_disabled()
    shot('12-narrow-tablay')
    find('磁贴边长', p.locator('select[aria-label=磁贴大小]'))
    p.locator('select[aria-label=磁贴大小]').select_option('false')
    size = p.locator('#tileRange-size')
    find('磁贴边长', size)
    p.locator('[aria-label=每组列数]').select_option('3')
    wider = int(size.get_attribute('max'))
    p.locator('[aria-label=每组列数]').select_option('4')
    assert int(size.get_attribute('max')) < wider
    labels = p.locator('input[aria-label=图标下方的名称]')
    labels.uncheck()
    find('名称对齐', labels)
    labels.check()
    find('名称对齐', p.locator('select[aria-label=名称对齐]'))
    p.keyboard.press('Escape')
    expect(p.locator('#studio')).to_be_hidden()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--build', type=Path, default=ROOT/'dist'/'edge')
    parser.add_argument('--output', type=Path)
    parser.add_argument('--large', action='store_true')
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    ext = str(args.build.resolve())
    flags = ['--disable-extensions-except='+ext, '--load-extension='+ext, '--disable-background-networking',
             '--disable-sync', '--disable-component-update', '--host-resolver-rules=MAP * ~NOTFOUND',
             '--proxy-server=http://127.0.0.1:9']
    report = {}
    with sync_playwright() as pw, pw.chromium.launch_persistent_context(
            '', headless=True, channel='msedge', offline=True, args=flags, ignore_default_args=['--disable-extensions'],
            viewport={'width': 1370, 'height': 860}, reduced_motion='reduce') as ctx:
        p, errors = open_page(ctx, 'edge://newtab/')
        p.set_default_timeout(9000)
        assert p.evaluate("!navigator.onLine && location.href===chrome.runtime.getURL('index.html')")
        report['browser'] = ctx.browser.version
        try:
            exercise(p, report, args.output, args.large)
            assert not errors, errors
            report['ok'] = True
        finally:
            if args.output:
                if not report.get('ok'):
                    p.screenshot(path=args.output/'failure.png', timeout=4000)
                (args.output/'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf8')
    print('Edge settings, background, material, catalog, keyboard, narrow window and reload OK', flush=True)


if __name__ == '__main__':
    main()
