"""Check the two materials in the same offline, disposable Chromium fixture."""
from pathlib import Path
import sys

from bookmarks import ROOT, expect, seed, sync_playwright, test_extension
from directory import open_page
from theme_surfaces import themed


def check_sheet(dialog, material):
    effect, scrim, supported = dialog.evaluate("""el=>[
        getComputedStyle(el).backdropFilter,
        getComputedStyle(el,'::backdrop').backdropFilter,
        CSS.supports('backdrop-filter','blur(1px)') &&
            !matchMedia('(prefers-reduced-transparency:reduce),(forced-colors:active)').matches
    ]""")
    assert scrim == 'none', (material, scrim)
    if material == 'windows' and supported:
        assert 'blur(' in effect, (material, effect)
    else:
        assert effect == 'none', (material, effect)


def measure(p, frames, name, targets):
    for width, height in [(320, 488), (780, 625), (1366, 768)]:
        p.set_viewport_size(dict(width=width, height=height))
        # The editor's grid observes its container before recalculating columns.
        p.evaluate('()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))')
        boxes = targets.evaluate_all("""els=>els.filter(e=>e.offsetWidth).map(el=>{
            const r=el.getBoundingClientRect(), s=getComputedStyle(el)
            return [el.id || el.className || el.tagName, r.x, r.y, r.width, r.height,
                    s.fontSize, s.fontWeight, el.scrollWidth-el.clientWidth]
        })""")
        assert boxes, (name, width)
        for box in boxes:
            left, w, overflow = box[1], box[3], box[-1]
            assert left >= -1 and left + w <= width + 1 and overflow <= 1, (name, width, box)
        frames[name, width] = boxes


def mode_motion(p):
    for preference, enabled in [('reduce', True), ('no-preference', False), ('no-preference', True)]:
        p.emulate_media(reduced_motion=preference)
        p.evaluate('v=>{state.motion=v;UIMotion.sync()}', enabled)
        moved = p.locator('.sourceModes').evaluate("""async el=>{
            const radio=el.querySelector('input:not(:checked)')
            getComputedStyle(el,'::before').translate
            radio.click()
            const animations=el.getAnimations({subtree:true})
            const moved=animations.some(a=>a.transitionProperty==='translate' &&
                a.effect.getTiming().duration===UIMotion.time.move)
            await Promise.allSettled(animations.map(a=>a.finished))
            if(!radio.checked)throw Error('Mode did not switch')
            return moved
        }""")
        assert moved == (enabled and preference == 'no-preference'), (enabled, preference)
    p.emulate_media(reduced_motion='reduce')


def snapshot(ctx, material):
    p, errors = open_page(ctx, 'chrome://newtab/')
    p.emulate_media(color_scheme='dark' if material == 'windows' else 'light')
    seed(p)
    frames = {}
    p.evaluate("""async win=>{
        state.windowsSettings=win
        state.onlineIcons=false
        state.uiAccent={mode:'custom',color:'#FFFF00'}
        state.motion=true
        await view(true,'tablet')
        settings('bookmarks')
    }""", material == 'windows')
    p.click('#bookFiles')
    expect(p.locator('#bookPick')).to_be_visible()
    expect(p.locator('html')).to_have_attribute('data-ui', material)
    check_sheet(p.locator('#studio'), material)
    themed(p, '#bookPick', 'background-color', '--primary-fill')
    assert p.locator('.bookEmpty').evaluate("""el=>{
        const bottom=el.querySelector('span').getBoundingClientRect().bottom
        return el.querySelector('small').getBoundingClientRect().top-bottom < 20
    }""")
    measure(p, frames, 'library', p.locator('.bookSections,.bookSections button,#bookmarkPanel,#bookPick'))
    with p.expect_file_chooser() as picker:
        p.click('#bookPick')
    picker.value.set_files(dict(name='研究资料合订本' * 8 + '.csv', mimeType='text/csv',
                                buffer=b'title,url\nExample,https://reading.invalid/\n'))
    p.locator('#bookmarkPanel .bookmark input').check()
    themed(p, '#bookmarkPanel .bookmark', 'background-color', '--select-bg')
    p.click('#bookSend')
    themed(p, '#bookApply', 'background-color', '--primary-fill')
    measure(p, frames, 'copy', p.locator('.bookTitle,.bookOptions,.bookOptions fieldset,.bookFooter,#bookApply'))
    p.locator('[data-book-layout=directory]').check()
    p.set_viewport_size(dict(width=320, height=650))
    p.click('#bookApply')
    undo = p.locator('.bookNote button')
    expect(undo).to_be_visible()
    assert undo.evaluate("""el=>{
        const r=el.getBoundingClientRect(), note=el.parentElement.getBoundingClientRect()
        return r.top>=note.top && r.bottom<=note.bottom
    }""")
    p.click('#bookBack')
    p.click('#bookCopies')
    expect(p.locator('.bookCopyRow')).to_have_count(2)
    assert p.locator('.bookCopyRow small').evaluate_all("rows=>rows.every(r=>r.scrollWidth<=r.clientWidth+1)")
    measure(p, frames, 'copies', p.locator('.bookCopyRow,[data-use-copy],[data-remove-copy],.sourcePanel'))
    p.click('#bookBack')
    p.click('.copyOnly')
    check_sheet(p.locator('dialog:has(.sourcePicker)'), material)
    measure(p, frames, 'source', p.locator('.sourceModes,.sourcePicker fieldset,#sourceScope,#previewSource'))
    mode_motion(p)
    p.keyboard.press('Escape')
    p.click('#siteArt')
    p.locator('#artDeep').uncheck()
    expect(p.locator('#artServices')).to_be_disabled()
    check_sheet(p.locator('dialog:has(.artPicker)'), material)
    measure(p, frames, 'art', p.locator('.artPicker,#artSource,#artCount,.artPicker fieldset,#artStatus,#artRun'))
    p.click('#artClose')
    p.evaluate("settings('tiles')")
    p.locator('#studioContent [aria-label="补全书签简介"]').click()
    notes = p.locator('dialog.tileDescriptions')
    expect(notes.locator('.td-row').first).to_be_visible()
    check_sheet(notes, material)
    measure(p, frames, 'description', notes.locator('.td-top,h2,.td-find,.td-tally,.td-list,.td-row:first-child,.td-footer'))
    notes.locator('.td-close').click()
    p.locator('#studioContent [aria-label="磁贴工坊"]').click()
    editor = p.locator('dialog.tileWorkshop')
    editor.locator('.card label').first.click()
    check_sheet(editor, material)
    themed(p, 'dialog.tileWorkshop #apply', 'background-color', '--primary-fill')
    editor.locator('#import').click()
    expect(editor.locator('#imports')).to_be_visible()
    assert editor.locator('.workbench').evaluate('el=>!el.getAnimations({subtree:true}).length')
    measure(p, frames, 'workshop', editor.locator('header,h2,.find,#import,#close,main,.selection,aside,#preview,footer,#apply'))
    editor.locator('#hideImport').click()
    p.emulate_media(reduced_motion='no-preference')
    assert editor.locator('#import').evaluate("""button=>{
        button.click()
        const pane=button.getRootNode().querySelector('#imports')
        return pane.getAnimations().some(a=>a.effect.getTiming().duration===UIMotion.time.move)
    }""")
    p.emulate_media(reduced_motion='reduce')
    assert editor.locator('#imports').evaluate('el=>!el.getAnimations().length')
    assert not errors, errors
    return frames


def check(pw, package):
    with test_extension(pw, package) as ctx:
        modern = snapshot(ctx, 'modern')
    with test_extension(pw, package) as ctx:
        windows = snapshot(ctx, 'windows')
    for key, boxes in modern.items():
        assert boxes == windows[key], (key, boxes, windows[key])
    print('Consistent geometry, accent and motion in both materials')


if __name__ == '__main__':
    with sync_playwright() as pw:
        check(pw, Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'dist' / 'chrome')
