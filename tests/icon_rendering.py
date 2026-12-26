"""Inspect actual browser pixels as well as SVG geometry on scaled displays."""
import base64
import sys

from integration import ROOT, isolated, sync_playwright


def phone_edges(p):
    # Read a thin strip through the phone's two straight sides. Compare to the
    # actual ink and local background, so the test tolerates changes of theme.
    row = p.locator('#studioNav [data-section=full] svg')
    b = row.bounding_box()
    y = int(b['y'] + b['height']/2)
    strip = p.screenshot(scale='device', clip=dict(x=int(b['x'])-1, y=y, width=22, height=2))
    return row.evaluate("""async (el,src)=>{
        const image=new Image()
        image.src='data:image/png;base64,'+src
        await image.decode()
        const canvas=document.createElement('canvas')
        const w=canvas.width=image.naturalWidth
        const ctx=canvas.getContext('2d')
        ctx.drawImage(image,0,0)
        const bytes=ctx.getImageData(0,0,w,1).data
        const line=Array.from({length:w},(_,i)=>bytes[i*4])
        const ink=parseFloat(getComputedStyle(el).color.split('(')[1])
        const paper=Math.max(...line)
        const coverage=xs=>(paper-Math.min(...xs))/(paper-ink)
        return [coverage(line.slice(0,w/2)),coverage(line.slice(w/2))]
    }""",base64.b64encode(strip).decode('ascii'))


def check(p, url, target, ratio):
    errors=[]
    p.on('pageerror',lambda error:errors.append(str(error)))
    p.set_default_timeout(6000)
    p.goto(url)
    p.wait_for_function('ready')
    p.evaluate("""()=>{
        for(const k of ['omni','bookmarks','tiles'])Core.setEnabled(state,k,true)
        draw()
        settings('home')
        document.activeElement.blur()
    }""")
    rail='#studioNav'
    full=p.locator(rail+' [data-section=full]')
    full.hover()
    p.mouse.move(p.locator(rail).bounding_box()['x']+88,
                 p.locator(rail+' [data-section=home]').bounding_box()['y']+15)
    # Search and enhanced search stay distinct. The phone tab uses its rail artwork.
    assert p.evaluate("""()=>{
        const path=id=>document.querySelector('#studioNav [data-section='+id+'] path').getAttribute('d')
        return path('search')!==path('omni') && path('full')!==path('tiles') &&
            path('full')===document.querySelector('#layoutStyles [data-style=tablet] path').getAttribute('d')
    }""")
    for selector in ['#studioNav svg','#layoutStyles svg','#go svg','.settingFilter svg']:
        samples=p.locator(selector).evaluate_all("""els=>els.map(el=>{
            const path=el.querySelector('path')
            const {width,height}=el.getBoundingClientRect()
            const stroke=getComputedStyle(path).strokeWidth
            const units=parseFloat(stroke)*(stroke.endsWith('%')?el.viewBox.baseVal.width/100:1)
            return [width,height,units*path.getScreenCTM().a]
        })""")
        assert samples,(selector,target,ratio)
        for w,h,thickness in samples:
            assert abs(w-h)<.05 and 1.4<=thickness<=1.8,(selector,w,h,thickness,target,ratio)
    left,right=phone_edges(p)
    # A missing dark core gives values around .75 on the former 18px glyph.
    assert min(left,right)>.88,(target,ratio,left,right)
    assert not errors,errors
    print(target,str(round(100*ratio))+'%', 'left/right peak coverage',round(left,2),round(right,2),flush=True)


if __name__=='__main__':
    with sync_playwright() as pw:
        for name in sys.argv[1:] or ['edge','firefox']:
            with isolated(pw,name,ROOT/'dist') as (seed,url):
                for ratio in [1,1.25,1.5,1.75,2]:
                    viewport=dict(width=round(2502/ratio),height=round(1274/ratio))
                    with seed.browser.new_context(viewport=viewport,device_scale_factor=ratio,
                                                  offline=True,reduced_motion='reduce') as ctx:
                        check(ctx.new_page(),url,name,ratio)
