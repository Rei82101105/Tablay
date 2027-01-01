"""Read real composited colours on opaque and glass settings panels, offline."""
import argparse
import base64
from pathlib import Path

from accent_wallpaper import image, probe, wait
from directory import ROOT, expect, isolated, open_page, sync_playwright


def readable(page, *targets):
    # Hide glyphs without changing the box, opacity, background or currentColor.
    # A screenshot accounts for both the sheet gradient and backdrop blending.
    style=page.add_style_tag(content="""
        [data-contrast-probe], [data-contrast-probe]::placeholder {
            -webkit-text-fill-color:transparent!important;
            text-shadow:none!important
        }
    """)
    try:
        rows=page.evaluate("""async selectors=>{
            await document.fonts.ready
            const rows=selectors.map(selector=>{
                const el=document.querySelector(selector)
                const style=getComputedStyle(el,el.matches('input')?'::placeholder':null)
                const rect=el.getBoundingClientRect()
                const x=Math.floor(rect.x+rect.width/2),y=Math.floor(rect.y+rect.height/2)
                const hit=document.elementFromPoint(x,y)
                if(!rect.width||!hit||!el.contains(hit)&&!hit.contains(el))throw Error('Not visible: '+selector)
                el.dataset.contrastProbe=''
                return [selector,x,y,style.color,+style.opacity]
            })
            await new Promise(requestAnimationFrame)
            return rows
        }""",list(targets))
        png=base64.b64encode(page.screenshot()).decode('ascii')
    finally:
        style.evaluate("""style=>{
            style.remove()
            for(const el of document.querySelectorAll('[data-contrast-probe]'))delete el.dataset.contrastProbe
        }""")
    scores=page.evaluate("""async ([rows,png])=>{
        const image=new Image()
        image.src='data:image/png;base64,'+png
        await image.decode()
        const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
        function luminance(){
            const [r,g,b]=Array.from(ctx.getImageData(0,0,1,1).data,
                v=>v<=10?v/3294.6:((v/255+.055)/1.055)**2.4)
            return .2126*r+.7152*g+.0722*b
        }
        return rows.map(([selector,x,y,color,opacity])=>{
            ctx.globalAlpha=1
            ctx.drawImage(image,x,y,1,1,0,0,1,1)
            const paper=luminance()
            ctx.globalAlpha=opacity
            ctx.fillStyle=color
            ctx.fillRect(0,0,1,1)
            const text=luminance()
            return [selector,color,(Math.max(text,paper)+.05)/(Math.min(text,paper)+.05)]
        })
    }""",[rows,png])
    assert all(ratio>=4.5 for _,_,ratio in scores),scores


def settings(page, full):
    page.evaluate("settings('home')")
    page.select_option('#accentMode','wallpaper')
    probe(page)
    image(page,'#030303')
    wait(page,"state.wall&&accentSeed()===WallpaperPalette.seed(['#030303'])")
    for mode in ('1','0'):
        page.evaluate("settings('home')")
        page.select_option('[name=windowsSettings]',mode)
        page.mouse.move(0,0)
        page.evaluate("statusText('已保存')")
        readable(page,'#savedHint','#findSetting','#studioNav button[aria-current=page] span')
        page.evaluate("settings('data')")
        readable(page,'.backupWarning','#export')
        if full:
            page.evaluate("settings('bookmarks')")
            readable(page,'#studioPower span')
            page.evaluate("settings('plugins')")
            readable(page,'#findPlugin','#segments button[aria-pressed=true]')
        # User-picked bright colours must stay legible on an active tab.
        page.evaluate("settings('home')")
        page.select_option('#accentMode','custom')
        for color in ('#FFFF00','#00FF00','#FFFFFF','#FF00FF'):
            field=page.locator('#accentHex')
            field.fill(color)
            field.press('Enter')
            expect(field).to_have_value(color)
            readable(page,'#studioNav button[aria-current=page] span')
        page.select_option('#accentMode','wallpaper')
        wait(page,"accentSeed()===WallpaperPalette.seed(['#030303'])")
    page.click('#studioClose')


def search(page,full):
    page.evaluate("""async full=>{
        state.suggestSource='local'
        state.onlineIcons=false
        if(full)await view(true,'tablet')
        draw()
    }""",full)
    query=page.locator('#q')
    for windows in (False,True):
        for color in ('#ffff00','#00ff00','#ffffff','#ff00ff'):
            page.evaluate("""([windows,color])=>{
                state.windowsSettings=windows
                state.uiAccent={mode:'custom',color}
                draw()
            }""",[windows,color])
            page.click('#engine')
            readable(page,'#manageEngines')
            page.keyboard.press('Escape')
            query.fill('gta6')
            query.press('ArrowDown')
            selected='#suggest .wordLine:has(.result:focus-visible) b'
            expect(page.locator(selected).first).to_be_visible()
            readable(page,selected)
            page.keyboard.press('Escape')
            query.fill('')


def captions(page):
    geometry=None
    for color,dark in [('#ffffff',True),('#ffff00',True),('#00ffff',True),('#ff00ff',False),
                       ('#888888',False),('#919191',True),('#030303',False),('#ffffff',True)]:
        page.evaluate("settings('home')")
        page.select_option('#accentMode','wallpaper')
        image(page,color)
        wait(page,"accentSeed()===WallpaperPalette.seed(['"+color+"'])")
        page.click('#studioClose')
        assert page.evaluate("document.body.classList.contains('paperDarkInk')")==dark,color
        assert page.evaluate("state.uiAccent.color.toLowerCase()==='#ff00ff'")
        label='#pages .app .caption'
        if geometry is None:
            geometry=page.locator(label).first.bounding_box()
        assert page.locator(label).first.bounding_box()==geometry
        if dark:
            expect(page.locator('#pages img.darkMark').first).to_have_css('filter','none')
        readable(page,label)
        page.locator('#pages .app .launch').first.click(modifiers=['Control'])
        readable(page,'#pages .batchSelected .caption')
        page.mouse.click(20,240)
    page.evaluate("settings('home')")
    assert page.evaluate("document.body.classList.contains('paperDarkInk')")
    page.select_option('#accentMode','custom')
    expect(page.locator('#accentHex')).to_have_value('#FF00FF')
    assert page.evaluate("!document.body.classList.contains('paperDarkInk')")


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dist',nargs='?',type=Path,default=ROOT/'dist')
    args=parser.parse_args()
    with sync_playwright() as pw:
        for full in (True,False):
            dist=args.dist.resolve()
            with isolated(pw,'extension',dist if full else dist/'lite') as (ctx,url):
                page,errors=open_page(ctx,url)
                settings(page,full)
                search(page,full)
                if full:
                    captions(page)
                assert not errors,errors
                print('Full' if full else 'Lite','settings and search contrast OK',flush=True)
