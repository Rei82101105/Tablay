"""Offline Chrome builds in [dist]/chrome and [dist]/lite/chrome."""
from pathlib import Path
import sys

from directory import ROOT, expect, isolated, open_page, sync_playwright
from theme_surfaces import themed


def readable(p, selector, panel):
    """Composite small text and all local fills over the darkest and lightest papers."""
    minimum = p.locator(selector).evaluate_all("""(els,panel)=>{
        const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
        function luminance(...layers){
            for(const color of layers){
                ctx.fillStyle=color
                ctx.fillRect(0,0,1,1)
            }
            const [r,g,b]=ctx.getImageData(0,0,1,1).data
            const linear=v=>v<=10?v/3294.6:((v/255+.055)/1.055)**2.4
            return .2126*linear(r)+.7152*linear(g)+.0722*linear(b)
        }
        const scores=[]
        for(const el of els.filter(e=>e.offsetWidth)){
            const layers=[]
            for(let n=el;n;n=n.parentElement){
                layers.unshift(getComputedStyle(n).backgroundColor)
                if(n.matches(panel))break
            }
            for(const paper of ['#000','#fff']){
                const bg=luminance(paper,...layers)
                const fg=luminance(paper,...layers,getComputedStyle(el).color)
                scores.push((Math.max(bg,fg)+.05)/(Math.min(bg,fg)+.05))
            }
        }
        return Math.min(...scores)
    }""", panel)
    assert 4.5 <= minimum <= 21, (selector, minimum)


def compare(p, panel, items, blur=True):
    """Switch materials in place, leaving focus, selection and scroll untouched."""
    before = None
    for material in ('modern', 'windows'):
        p.evaluate("win=>{state.windowsSettings=win;syncMaterial()}", material == 'windows')
        expect(p.locator('html')).to_have_attribute('data-ui', material)
        boxes = p.locator(items).evaluate_all("""els=>els.filter(e=>e.offsetWidth).map(e=>{
            const s=getComputedStyle(e),r=e.getBoundingClientRect()
            return [e.id||e.className,r.x,r.y,r.width,r.height,s.font,s.borderRadius]
        })""")
        assert boxes, panel
        if before is not None:
            assert boxes == before, (panel, before, boxes)
        before = boxes
        info = p.locator(panel).first.evaluate("""el=>{
            const s=getComputedStyle(el), pseudo=getComputedStyle(el,'::before')
            const ctx=document.createElement('canvas').getContext('2d')
            ctx.fillStyle=s.backgroundColor
            ctx.fillRect(0,0,1,1)
            const alpha=ctx.getImageData(0,0,1,1).data[3]
            const filters=[s,pseudo].filter(x=>x.backdropFilter.includes('blur(')).length
            return [alpha,filters,el.scrollWidth-el.clientWidth]
        }""")
        alpha, filters, overflow = info
        assert overflow <= 1, (panel, material, info)
        glass = material == 'windows' and p.evaluate("""CSS.supports('backdrop-filter','blur(1px)')
            && !matchMedia('(prefers-reduced-transparency:reduce),(forced-colors:active)').matches""")
        assert (0 < alpha < 255 if glass else alpha == 255), (panel, material, info)
        assert filters == int(blur and glass), (panel, material, info)


def search(p, lite):
    q = p.locator('#q')
    field = 'form.miniSearch,#engine,#q,#go'
    compare(p, 'form.miniSearch', field)
    p.click('#engine')
    compare(p, '#engineBar', field + ',#engineBar,#engineRow button,#manageEngines')
    themed(p, '#engineRow [aria-pressed=true]', 'color', '--active-ink')
    p.keyboard.press('Escape')
    q.fill('gta6')
    q.press('ArrowDown')
    focused = '#suggest .wordLine:has(.result:focus-visible)'
    themed(p, focused, 'background-color', '--select-bg')
    themed(p, focused + ' b', 'color', '--active-ink')
    results = field + ',#suggest,.panelHead,.tab,.result,.panelFoot'
    compare(p, '#suggest', results)
    readable(p, '#suggest .tab,#suggest .suggestParts b', '#suggest')
    expect(p.locator(focused)).to_have_count(1)
    if not lite:
        q.fill('GitHub')
        expect(p.locator('.localHit').first).to_be_visible()
        compare(p, '#suggest', results + ',.localHit small,.localHit em')
        readable(p, '.localHit small,.localHit em', '#suggest')
        p.click('#suggest [data-tab=groups]')
        p.locator('.groupHit').first.wait_for()
        compare(p, '#suggest', results + ',.groupHit i')
        readable(p, '.panelFoot button,.groupHit i span', '#suggest')
        p.locator('.groupHit').first.click()
        choice = p.locator('#choices input').first
        expect(choice).to_be_checked()
        compare(p, '#choices .choice', '.query,#choices,.choice,.choice small,#run', blur=False)
        choice.uncheck()
        expect(choice).not_to_be_checked()
        p.keyboard.press('Escape')
        expect(p.locator('.groupHit:focus')).to_have_count(1)
    p.keyboard.press('Escape')
    q.fill('')


def directory(p):
    p.evaluate("async()=>{await view(true,'directory')}")
    for style in ['rows', 'groups', 'icons', 'cards']:
        p.evaluate('style=>{state.directoryStyle=style;draw()}', style)
        controls = '#directory,.dirBar,.dirBar button,.dirControls input'
        groups = '.groupLine,.dirLabel,.dirFold,.dirLinks,.siteLink'
        compare(p, '.dirBar' if style == 'cards' else '#directory', controls + ',' + groups)
        if style == 'cards':
            compare(p, '.groupLine', groups, blur=False)
            expect(p.locator('#directory')).to_have_css('backdrop-filter', 'none')
            assert p.locator('.dirList').evaluate("""el=>getComputedStyle(el).backdropFilter===
                getComputedStyle(document.querySelector('.dirBar')).backdropFilter""")
        assert p.locator('.groupLine,.siteLink').evaluate_all(
            "els=>els.every(e=>getComputedStyle(e).backdropFilter==='none')")
        themed(p, '.dirBar .active', 'color', '--active-ink')
        readable(p, '.dirBar button:enabled,.dirLabel small,.dirLinks .siteLink', '#directory')
    p.locator('.dirControls input').fill('github')
    expect(p.locator('.dirLinks a:visible').first).to_contain_text('GitHub')
    p.keyboard.press('Escape')
    for pref, enabled in [('reduce', True), ('no-preference', False), ('no-preference', True)]:
        p.emulate_media(reduced_motion=pref)
        p.evaluate('v=>{state.motion=v;UIMotion.sync()}', enabled)
        moving = p.locator('.dirFold:enabled').first.evaluate("""async fold=>{
            const icon=fold.querySelector('svg')
            fold.focus()
            getComputedStyle(icon).transform
            fold.click()
            const all=fold.closest('.groupLine').getAnimations({subtree:true})
            const turn=all.some(a=>a.transitionProperty==='transform' &&
                a.effect.target===icon && a.effect.getTiming().duration===UIMotion.time.move)
            await Promise.allSettled(all.map(a=>a.finished))
            return turn
        }""")
        assert moving == (enabled and pref == 'no-preference'), (pref, enabled)
    p.emulate_media(reduced_motion='reduce')


def omni(p):
    p.evaluate("settings('omni')")
    manager = p.locator('#workspace[open]')
    expect(manager).to_be_visible()
    pages = manager.locator('nav .page')
    for width, height in [(1220, 785), (320, 568)]:
        p.set_viewport_size(dict(width=width, height=height))
        for theme in ['light', 'dark']:
            p.emulate_media(color_scheme=theme, reduced_motion='reduce')
            for page in pages.all():
                page.click()
                p.mouse.move(0, 0)
                compare(p, '#workspace section', '#workspace nav,#workspace .page,#workspace section,'
                        '#workspace .page-head,#workspace .setting,#workspace .btn,.prefRow', blur=False)
                assert manager.locator('nav .page,.setting select,.backup-action,.library-footer .grow').evaluate_all(
                    'els=>els.every(el=>el.scrollWidth<=el.clientWidth+1)'), page.get_attribute('data-page')
                if page.get_attribute('data-page') == 'preferences':
                    themed(p, '#tablay-omnisearch .prefRow b', 'color', '--ink')
                    themed(p, '#suggestTabs input:checked', 'background-color', '--control')
                    readable(p, '#tablay-omnisearch .prefRow :is(b,select,small)', '.prefRow')
                if page.get_attribute('data-page') == 'library':
                    count = manager.locator('.library-footer .grow')
                    assert count.evaluate('el=>el.clientHeight<=parseFloat(getComputedStyle(el).lineHeight)+1')
    p.set_viewport_size(dict(width=1220, height=785))
    for pref, enabled in [('reduce', True), ('no-preference', False), ('no-preference', True)]:
        p.emulate_media(reduced_motion=pref)
        p.evaluate('v=>{state.motion=v;UIMotion.sync()}', enabled)
        moving = manager.locator('nav .page[aria-pressed=false]').first.evaluate("""async button=>{
            const nav=button.parentElement
            button.click()
            const mark=nav.querySelector('.selectionGlide')
            const effects=nav.nextElementSibling.getAnimations()
            await Promise.allSettled(effects.map(a=>a.finished))
            return !!mark && !!effects.length
        }""")
        assert moving == (enabled and pref == 'no-preference'), (pref, enabled)
    p.emulate_media(reduced_motion='reduce')
    p.click('#studioClose')
    p.evaluate("()=>TablayOmni.quick('GitHub')")
    for theme in ['dark', 'light']:
        p.emulate_media(color_scheme=theme, reduced_motion='reduce')
        compare(p, '#quick', '#quick,#queryBox,#quick .choice,#quickFoot')
        themed(p, '#quick .choice.selected', 'color', '--active-ink')
    p.keyboard.press('Escape')


def check(pw, root, lite):
    with isolated(pw, 'extension', root / 'lite' if lite else root) as (ctx, url):
        p, errors = open_page(ctx, url)
        p.evaluate("""async lite=>{
            state.suggestSource='local'
            state.onlineIcons=false
            state.motion=false
            state.uiAccent={mode:'custom',color:'#ffff00'}
            if(!lite)await view(true,'tablet')
            draw()
        }""", lite)
        for width, height in [(1120, 742), (320, 568)]:
            p.set_viewport_size(dict(width=width, height=height))
            # Search placement follows the resize observer in both editions.
            p.evaluate('()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))')
            search(p, lite)
        if not lite:
            directory(p)
            p.set_viewport_size(dict(width=1366, height=768))
            directory(p)
            omni(p)
        p.emulate_media(forced_colors='active', reduced_motion='reduce')
        p.locator('#q').fill('gta6')
        p.locator('#q').press('ArrowDown')
        expect(p.locator('#suggest')).to_have_css('backdrop-filter', 'none')
        expect(p.locator('.wordLine:has(.result:focus-visible)')).to_have_css('outline-style', 'solid')
        assert not errors, errors
        print('Lite' if lite else 'Full', 'search materials passed')


if __name__ == '__main__':
    with sync_playwright() as pw:
        for lite in (True, False):
            check(pw, Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'dist', lite)
