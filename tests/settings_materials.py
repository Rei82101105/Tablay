"""The two settings materials share the same geometry at every breakpoint."""
import argparse
from pathlib import Path

from directory import ROOT, expect, isolated, open_page, sync_playwright


# Text ranges expose wrapping even when controls have a fixed height. The
# material picker itself necessarily displays a different selected string.
MEASURE = """async () => {
    await document.fonts.ready
    await new Promise(requestAnimationFrame)
    const studio = document.querySelector('#studio')
    const nav = studio.querySelector('#studioNav')
    const pane = studio.querySelector('#studioContent')
    nav.scrollTop = pane.scrollTop = 0
    const box = ({x,y,width,height}) => [x,y,width,height].map(n=>+n.toFixed(2))
    const rows = []
    const range = document.createRange()
    const controls = studio.querySelectorAll(
        '.studioSide,.studioBody,.studioBar,#studioTitle,#studioNav svg,#studioContent,'+
        '.sectionTitle,.surface,.prefRow,article,label,button,input,select,b,p,small,span'
    )
    for (const el of [studio, ...controls]) {
        if (!el.getClientRects().length || el.closest('option')) continue
        const name = el.dataset.section || el.name || el.localName
        const lines = []
        for (const text of el.childNodes) {
            if (text.nodeType !== Node.TEXT_NODE || !text.textContent.trim()) continue
            range.selectNodeContents(text)
            lines.push(...Array.from(range.getClientRects(),box))
        }
        const style = getComputedStyle(el)
        rows.push([name, box(el.getBoundingClientRect()), style.borderRadius, style.fontSize,
                   style.fontWeight, style.lineHeight, lines])
    }
    const labels = Array.from(nav.querySelectorAll('button[data-section]')).filter(b=>b.getClientRects().length)
    const unreadable = labels.filter(b=>{
        const text = b.querySelector('span')
        const style = getComputedStyle(text)
        const icon = b.querySelector('svg').getBoundingClientRect()
        return icon.width !== 20 || icon.height !== 20 || !text.offsetWidth ||
            parseFloat(style.fontSize)<11 || style.opacity==='0' || style.visibility==='hidden' ||
            text.offsetHeight>parseFloat(style.lineHeight)+1 ||
            b.scrollWidth>b.clientWidth+1 || b.scrollHeight>b.clientHeight+1
    }).map(b=>b.dataset.section)
    return {rows,unreadable,overflow:pane.scrollWidth-pane.clientWidth}
}"""


def check(ctx, url, shots=None):
    p, errors = open_page(ctx, url)
    p.evaluate("settings('home')")
    theme = p.locator('select[name=windowsSettings]')
    sections = p.locator('#studioNav [data-section]:visible').evaluate_all(
        'buttons=>buttons.map(b=>b.dataset.section)')
    assert {'home', 'search', 'menu'}.issubset(sections)
    firefox = ctx.browser and ctx.browser.browser_type.name == 'firefox'

    def select(value, material):
        p.evaluate("settings('home')")
        theme.select_option(value)
        expect(theme).to_have_value(value)
        p.evaluate("statusText('')")  # Omit the transient autosave message on every pass.
        expect(p.locator('html')).to_have_attribute('data-ui', material)

    def measure(key, material):
        _, section = key
        p.evaluate('section=>settings(section)', section)
        if section == 'bookmarks' and p.locator('#bookmarkPanel .bookScreen').count():
            # The local library resolves asynchronously from IndexedDB.
            expect(p.locator('#bookmarkPanel .bookHeading')).to_be_attached()
        if section == 'wallengine':
            expect(p.locator('#weEmpty')).to_be_visible()
        result = p.evaluate(MEASURE)
        assert result['overflow'] <= 1, (key, material, result['overflow'])
        assert not result['unreadable'], (key, material, result['unreadable'])
        return result['rows']

    for width, height in [(1440, 900), (741, 650), (740, 650), (390, 844), (320, 568)]:
        p.set_viewport_size(dict(width=width, height=height))
        p.mouse.move(0, 0)
        captures = {}
        materials = {}
        for value, material in [('0', 'modern'), ('1', 'windows')]:
            select(value, material)
            paints = p.evaluate("""() => {
                const studio = document.querySelector('#studio')
                const dialog = document.querySelector('dialog:has(#modal)')
                const message = document.querySelector('#msg')
                const sheet = getComputedStyle(studio)
                return {
                    fill: [sheet.backgroundColor, sheet.backgroundImage],
                    blur: [studio,dialog,message].map(el=>getComputedStyle(el).backdropFilter || 'none'),
                    scrim: [studio,dialog].map(el=>getComputedStyle(el,'::backdrop').backdropFilter || 'none'),
                    supported: CSS.supports('backdrop-filter:blur(1px)') &&
                        !matchMedia('(prefers-reduced-transparency:reduce),(forced-colors:active)').matches
                }
            }""")
            materials[material] = paints['fill']
            blur = material == 'windows' and paints['supported']
            assert all(('blur(' in value) == blur for value in paints['blur']), (material, paints)
            assert paints['scrim'] == ['none', 'none'], (material, paints)
            for section in sections:
                key = (width, section)
                rows = measure(key, material)
                if key in captures:
                    previous = captures[key]
                    assert len(previous) == len(rows), (key, 'visible controls changed')
                    if firefox and previous != rows:
                        # A cold Firefox profile may finish resolving system fonts
                        # after document.fonts.ready. Reverse the switch to prove
                        # the initial material itself changed, then require three
                        # consecutive exact readings (Windows, Modern, Windows).
                        select('0', 'modern')
                        previous = measure(key, 'modern')
                        select('1', 'windows')
                        assert len(previous) == len(rows) and rows == measure(key, 'windows'), key
                    for a, b in zip(previous, rows):
                        assert a == b, (key, a, b)
                else:
                    captures[key] = rows
                if shots and section in ('home', 'search', 'plugins'):
                    p.screenshot(path=shots / f'{section}-{width}-{material}.png')
        assert materials['modern'] != materials['windows'], materials
    assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('--shots', type=Path)
    parser.add_argument('targets', nargs='*', default=['edge', 'lite-edge', 'via'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            root = args.dist / 'lite' if target.startswith('lite-') else args.dist
            with isolated(pw, target.removeprefix('lite-'), root.resolve()) as (ctx, url):
                check(ctx, url, args.shots / target if args.shots else None)
                print(target, 'settings materials OK')
