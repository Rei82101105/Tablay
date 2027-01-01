"""Folder covers, opened icons and their desktop originals share one style."""
import sys
from directory import ROOT, expect, open_page, sync_playwright


def check(pw, target):
    browser = pw.chromium.launch(channel='msedge' if target == 'edge' else target)
    for width, height in [(390,844),(1440,900)]:
        ctx = browser.new_context(viewport=dict(width=width,height=height),
                                  has_touch=width<500,offline=True,reduced_motion='reduce')
        p, errors = open_page(ctx,(ROOT/'dist'/target/'index.html').as_uri())
        p.evaluate("""async()=>{
            await view(true,'tablet')
            state.snapGrid=true
            const sites=()=>slots([site('GitHub','github.com'),site('豆瓣','douban.com'),site('YouTube','youtube.com'),site('文档','docs.invalid')])
            const folder={uid:Core.uid(),name:'收藏',items:sites()}
            current().items=slots([folder,...sites()])
            state.motion=false
            draw()
            openFolder(current().items[0])
        }""")
        expect(p.locator('#inside .app')).to_have_count(4)
        panel = p.locator('#tray')
        for mode in ('white','black'):
            surfaces=set()
            for style in ('soft','glass','native'):
                p.evaluate("""([mode,style])=>{
                    state.mode=mode
                    applyWallpaperTone()
                    landscape(mode)
                    state.iconStyle=style
                    applyIconStyle()
                }""",[mode,style])
                result=p.evaluate("""()=>{
                    const css=getComputedStyle
                    const read=el=>{
                        const child=el.firstElementChild,s=css(el)
                        const ratio=child.getBoundingClientRect().width/el.getBoundingClientRect().width
                        return [s.backgroundColor,s.backgroundImage,css(child).filter,Math.round(ratio*100)]
                    }
                    const icons=sel=>[...document.querySelectorAll(sel)].slice(0,4).map(read)
                    return {cover:icons('.plane .stack i'),inner:icons('#inside .glyph'),
                            outer:icons('.plane .glyph:not(.stack)'),surface:css(tray).background,
                            noTileBlur:[...document.querySelectorAll('.glyph,.stack i')].every(e=>css(e).backdropFilter==='none')}
                }""")
                assert result['noTileBlur']
                assert result['inner']==result['cover'],(width,mode,style,result)
                if style!='native' or mode=='white':
                    assert result['inner']==result['outer'],(width,mode,style,result)
                if style!='glass':
                    expect(panel).to_have_css('background-color','rgb(255, 255, 255)')
                    expect(p.locator('.plane .stack').first).to_have_css('background-color','rgb(255, 255, 255)')
                else:
                    expect(panel.locator('.caption').first).to_be_hidden()
                    expect(p.locator('.plane .caption').first).to_be_hidden()
                    assert p.evaluate("""()=>[...document.querySelectorAll('.app .launch')].every(el=>{
                        const a=el.getBoundingClientRect(),b=el.firstChild.getBoundingClientRect()
                        return el.title&&el.ariaLabel&&Math.abs(a.left+a.right-b.left-b.right)<2&&Math.abs(a.top+a.bottom-b.top-b.bottom)<2
                    })""")
                assert result['cover'][1][3]=={'soft':100,'glass':80,'native':90}[style]
                surfaces.add(result['surface'])
                if style=='native':
                    assert result['cover'][0][0]=='rgba(0, 0, 0, 0)'
                    assert result['cover'][0][3]==90
                    assert result['cover'][0][2]=='none'
                    assert (result['outer'][0][2]!='none')==(mode=='black')
            assert len(surfaces)==2
        p.evaluate("()=>{state.showLabels=false;applyIconStyle()}")
        expect(panel.locator('.caption').first).to_have_css('opacity','0')
        assert not errors,errors
        ctx.close()
    browser.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome']:
            check(pw,target)
            print(target,'folder themes OK')

