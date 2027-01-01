"""Exercise the UI at intermediate frames in an isolated browser profile."""
import sys
from directory import ROOT, isolated, open_page, sync_playwright
from integration import tile_tool


def full_surfaces(p):
    """Follow a user through outer views, scrollable tabs and both shadow roots."""
    p.evaluate("""async () => {
        await view(true,'tablet')
        await view(true,'directory')
        const list = $('#directory')
        const anim = list.getAnimations().filter(a => !a.transitionProperty)
        if (anim.length !== 1) throw Error('unexpected directory transition')
        await still(list)
        const fold = list.querySelector('.dirFold:enabled')
        if (fold && CSS.supports('interpolate-size:allow-keywords') && CSS.supports('transition-behavior:allow-discrete')) {
            const links = fold.closest('.groupLine').querySelector('.dirLinks')
            fold.focus()
            const height = links.offsetHeight
            fold.click()
            const shrink = links.getAnimations().find(a => a.transitionProperty === 'height')
            if (!shrink || getComputedStyle(links).pointerEvents !== 'none') throw Error('abrupt fold')
            seek(shrink, .3)
            if (links.offsetHeight >= height || !links.offsetHeight) throw Error('no intermediate fold')
            shrink.play()
            await still(links)
            fold.click()
            await still(links)
            if (links.offsetHeight !== height) throw Error('wrong expanded height')
        }
        const other = list.querySelector('.dirBar nav button:not(.active)')
        if (other) {
            other.click()
            const next = $('#directory .selectionGlide')
            if (!next || !$('#directory .dirList').getAnimations().length) throw Error('directory page jump')
            await still(next)
        }
        await view(true,'tablet')
        await still($('#pages'))
        settings('plugins')
        await still(studio)
        const segments = $('#segments')
        segments.querySelector('button:last-child').click()
        const mark = segments.querySelector('.selectionGlide')
        if (!mark || getComputedStyle(mark).boxShadow === 'none') throw Error('plugin filter lost its surface')
        await still(mark)
        if ($('#studioNav [data-section=wallengine]')) {
            settings('wallengine')
            await still(content)
            $('#weTune').click()
            const highlight = $('.wePages .selectionGlide')
            if (!highlight || getComputedStyle(highlight).backgroundColor !== 'rgb(255, 255, 255)')
                throw Error('wallpaper editor missing selection')
            await still(highlight)
        }
    }""")
    if p.locator('#studioNav [data-section=omni]').count():
        p.evaluate("settings('omni')")
        tab = p.locator('#workspace nav .page').nth(2)
        tab.wait_for()
        assert tab.evaluate("""async button => {
            const nav = button.closest('nav')
            button.click()
            const mark = nav.querySelector('.selectionGlide')
            if (!mark || !nav.nextElementSibling.getAnimations().length) return false
            await still(mark)
            return !mark.isConnected && button.getAttribute('aria-pressed') === 'true'
        }""")
    p.evaluate("closeStudio()")
    p.locator('#studio').wait_for(state='hidden')
    p.evaluate("""async () => {
        organize(true)
        WidgetPicker.open()
        await still(dlg)
        $('#widgetAdded').click()
        const highlight = $('.widgetTabs .selectionGlide')
        if (!highlight || getComputedStyle(highlight).boxShadow === 'none') throw Error('widget tab jump')
        await still(highlight)
        dlg.close()
        await still(dlg)
        organize(false)
    }""")
    if not p.evaluate("Core.canView(state,'tiles')"):
        return
    p.evaluate("view(true,'tiles')")
    tile_tool(p, '磁贴工坊').click()
    workshop = p.locator('dialog.tileWorkshop')
    item = workshop.locator('.card button').nth(1)
    item.wait_for()
    assert item.evaluate("""async button => {
        button.click()
        const preview = button.getRootNode().querySelector('#preview')
        const anim = preview.getAnimations()[0]
        if (!anim || anim.effect.getTiming().duration !== UIMotion.time.move) return false
        await still(preview)
        return !preview.getAnimations().length
    }""")
    workshop.evaluate('el=>el.close()')
    workshop.wait_for(state='detached')
    p.evaluate("view(false)")


def check(ctx, url):
    p, errors = open_page(ctx, url)
    p.bring_to_front()
    p.emulate_media(reduced_motion='no-preference')
    p.evaluate("""() => {
        state.motion = true
        draw()
        window.still = el => Promise.allSettled(el.getAnimations().map(a => a.finished))
        window.seek = (a, fraction) => {
            a.pause()
            a.currentTime = a.effect.getTiming().duration * fraction
        }
    }""")
    entry = p.evaluate("""() => {
        settings('home')
        const effects = studio.getAnimations().filter(a => !a.effect.pseudoElement)
        const card = effects.find(a => a.transitionProperty === 'scale' || a.animationName)
        if (!card) return null
        for (const a of effects) seek(a, .32)
        const style = getComputedStyle(studio)
        const frame = [card.effect.getTiming().duration, style.scale, Number(style.opacity)]
        for (const a of effects) a.play()
        return frame
    }""")
    assert entry and entry[0] >= 200 and entry[1] != 'none' and 0 < entry[2] < 1, entry
    p.evaluate("still(studio)")
    p.evaluate("""async () => {
        const nav = $('#studioNav')
        const indicator = () => nav.querySelector('.selectionGlide')
        const mid = el => {const b = el.getBoundingClientRect(); return b.top + b.height / 2}
        const start = mid(nav.querySelector('[aria-current=page]'))
        settings('data')
        settings('home')
        if (indicator() || nav.querySelector('.gliding')) throw Error('round trip left a ghost selection')
        settings('data')
        const flight = indicator()
        if (!flight || Math.abs(mid(flight) - start) > 1) throw Error('selection jumped on first frame')
        if (getComputedStyle(flight).backgroundColor === 'rgba(0, 0, 0, 0)')
            throw Error('captured a transparent hover frame instead of the selection')
        seek(flight.getAnimations()[0], .25)
        const during = mid(flight)
        if (during <= start + 1) throw Error('selection did not travel')
        settings('search')
        if (Math.abs(mid(indicator()) - during) > 1) throw Error('selection snapped on interruption')
        if (content.getAnimations().length !== 1) throw Error('stacking section animations')
        await still(content)
        if (indicator()) await still(indicator())
        if (indicator() || nav.querySelector('[aria-current=page]').dataset.section !== 'search')
            throw Error('stale selection')
    }""")
    p.evaluate("""async () => {
        closeStudio()
        if (studio.open) throw Error('close blocked by animation')
        if (CSS.supports('overlay','auto') && CSS.supports('transition-behavior','allow-discrete')) {
            const exit = studio.getAnimations().find(a => a.transitionProperty === 'opacity')
            if (!exit) throw Error('missing settings exit')
            seek(exit, .35)
            if (!content.childElementCount || getComputedStyle(studio).pointerEvents !== 'none')
                throw Error('empty or interactive exit')
            const from = Number(getComputedStyle(studio).opacity)
            settings('home')
            if (Math.abs(Number(getComputedStyle(studio).opacity)-from) > .05)
                throw Error('jump on reopening')
        } else settings('home')
        await still(studio)
        if (!studio.open || !$('#paperEntrance')) throw Error('stale close')
        closeStudio()
    }""")
    p.locator('#studio').wait_for(state='hidden')
    p.locator('#studioContent:empty').wait_for(state='attached')
    p.evaluate("""async () => {
        state.windowsSettings = true
        settings('home')
        await still(studio)
        const segments = $('#paperEntrance')
        const first = segments.querySelector('[data-entrance=instant]')
        const before = segments.getBoundingClientRect().height
        first.click()
        const mark = segments.querySelector('.selectionGlide')
        if (!mark || getComputedStyle(mark).backgroundColor !== 'rgb(255, 255, 255)')
            throw Error('missing segmented fill')
        if (segments.getBoundingClientRect().height !== before) throw Error('row was displaced')
        await still(mark)
        settings('search')
        const winMark = $('#studioNav .selectionGlide')
        if (!winMark || getComputedStyle(winMark, '::before').width !== '3px')
            throw Error('accent bar did not accompany the fill')
        await still(winMark)
        closeStudio()
    }""")
    p.locator('#studio').wait_for(state='hidden')
    p.mouse.click(p.viewport_size['width']-6, p.viewport_size['height']-6, button='right')
    p.locator('#deskMenu').wait_for(state='visible')
    assert p.evaluate("""() => {
        const el = $('#deskMenu')
        const [x,y] = getComputedStyle(el).transformOrigin.split(' ').map(parseFloat)
        return Math.abs(x-el.offsetWidth)<2 && Math.abs(y-el.offsetHeight)<2
    }""")
    p.keyboard.press('Escape')
    p.locator('#q').fill('Tablay')
    p.locator('#suggest').wait_for(state='visible')
    p.evaluate("""async () => {
        await still(sug)
        q.value += '1'
        q.dispatchEvent(new Event('input',{bubbles:true}))
        if (sug.getAnimations().length) throw Error('panel replayed while typing')
        const tab = sug.querySelector('.tab[aria-pressed=false]')
        if (tab) {
            const start = sug.offsetHeight
            tab.click()
            const mark = sug.querySelector('.selectionGlide')
            if (!mark || getComputedStyle(sug).opacity !== '1') throw Error('tab switch lost continuity')
            if (Math.abs(sug.offsetHeight-start)>1) throw Error('panel edge jumped on tab change')
            const morph = sug.getAnimations().find(a=>!a.transitionProperty && a.effect.getKeyframes()[0]?.height)
            if (morph && CSS.supports('overlay','auto') && CSS.supports('transition-behavior','allow-discrete')) {
                seek(morph,.25)
                const edge = sug.offsetHeight
                hidePanel()
                if (Math.abs(sug.offsetHeight-edge)>1) throw Error('closing snapped to final tab height')
                suggest()
                if (Math.abs(sug.offsetHeight-edge)>1) throw Error('reopening reset tab height')
            }
            await still(mark)
            await still(sug)
        }
        hidePanel()
        if (!sug.hidden || q.getAttribute('aria-expanded') !== 'false') throw Error('delayed dismissal')
        const closing = sug.getAnimations().find(a=>a.transitionProperty==='--panel-crop')
        if (CSS.supports('overlay','auto') && CSS.supports('transition-behavior','allow-discrete')) {
            if (!closing || !sug.inert || !sug.firstChild) throw Error('empty or interactive collapse')
            seek(closing,.45)
            const at = getComputedStyle(sug).clipPath
            suggest()
            if (sug.hidden || sug.inert || getComputedStyle(sug).clipPath !== at) throw Error('reopening snapped')
            await still(sug)
            if (!sug.firstChild) throw Error('late clear after reopening')
            hidePanel()
        }
        await still(sug)
        if (sug.firstChild) throw Error('dismissed suggestions retained')
        picker()
        await still($('#engineBar'))
        closeEngines()
        if (!engineRow.hidden || !$('#engineBar').inert) throw Error('engine picker still active')
        await still($('#engineBar'))
        if (getComputedStyle($('#engineBar')).display !== 'none') throw Error('engine picker still displayed')
        q.form.style.setProperty('top','calc(100dvh - 44px)','important')
        for (const [panel,open,close] of [[sug,suggest,hidePanel],[$('#engineBar'),picker,closeEngines]]) {
            open()
            if (!panel.classList.contains('up')) throw Error('test must open above the input')
            const mask = panel.getAnimations().find(a=>a.transitionProperty==='--panel-crop')
            if (mask) {
                seek(mask,.16)
                const clip = getComputedStyle(panel).clipPath
                if (clip.startsWith('inset(0px') || !clip.includes(' 0px round 22px')) throw Error('wrong edge '+clip)
                mask.play()
            }
            await still(panel)
            close()
            await still(panel)
        }
        q.form.style.removeProperty('top')
        pop('Test', '<div>Test</div>')
        await still(dlg)
        dlg.close()
        if (dlg.open) throw Error('native dialog did not close')
        await still(dlg)
        if (getComputedStyle(dlg).display !== 'none') throw Error('dialog did not leave')
    }""")
    if p.evaluate("typeof view === 'function' && typeof feature === 'function' && feature('full')"):
        full_surfaces(p)
    p.set_viewport_size({'width': 390, 'height': 720})
    p.evaluate("settings('home')")
    p.evaluate('still(studio)')
    p.evaluate("settings('menu')")
    p.emulate_media(reduced_motion='reduce')
    p.locator('.selectionGlide').wait_for(state='detached')
    assert p.evaluate("!content.getAnimations().length")
    assert p.evaluate("""() => {
        settings('search')
        const done = !content.getAnimations().length && !$('.selectionGlide')
        closeStudio()
        return done && !studio.getAnimations().length
    }""")
    p.emulate_media(reduced_motion='no-preference')
    assert p.evaluate("""() => {
        state.motion = false
        draw()
        settings('home')
        settings('search')
        const done = !studio.getAnimations().length && !content.getAnimations().length && !$('.selectionGlide')
        closeStudio()
        return done
    }""")
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'chrome', 'firefox', 'extension']:
            dist = ROOT/'dist'
            if target.startswith('lite-'):
                dist = dist/'lite'
                target = target[5:]
            with isolated(pw, target, dist) as (ctx, url):
                check(ctx, url)
            print(dist.name, target, 'UI motion, interruption and opt out OK')
