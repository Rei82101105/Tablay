"""Keep imported bytes and render the background at native device resolution."""
import base64
import sys

from integration import ROOT, isolated, sync_playwright


def check(ctx, url, target):
    p = ctx.new_page()
    p.set_default_timeout(7000)
    errors = []
    p.on('pageerror', lambda exc: errors.append(str(exc)))
    p.goto(url)
    p.wait_for_function('ready')
    p.evaluate("""()=>{
        const [mode]=[...Core.palettes].find(([key,p])=>key!=='silver'&&p.colors.length>1)
        PaperMedia.choose('',mode)
    }""")
    for width,height in [(1057,781),(683,503)]:
        p.set_viewport_size(dict(width=width,height=height))
        p.wait_for_function("""()=>{
            const canvas=document.getElementById('land')
            return canvas.width===Math.ceil(innerWidth*devicePixelRatio) &&
                   canvas.height===Math.ceil(innerHeight*devicePixelRatio)
        }""")
    # The fine stripes make a downsample/re-encode easy to detect.
    png = base64.b64decode(p.evaluate("""()=>{
        const c=document.createElement('canvas')
        c.width=5120
        c.height=640
        const ctx=c.getContext('2d')
        ctx.fillStyle='#124a64'
        for(let x=0;x<c.width;x+=2)ctx.fillRect(x,0,1,c.height)
        return c.toDataURL().split(',')[1]
    }"""))
    p.evaluate("settings('home')")
    p.set_input_files('#wallFile',dict(name='original.png', mimeType='image/png', buffer=png))
    for refresh in [False,True]:
        if refresh:
            p.reload()
            p.wait_for_function('ready')
        p.wait_for_function("""()=>{
            const img=document.querySelector('#photo')
            return img.naturalWidth===5120 && img.naturalHeight===640 && PaperMedia.record?.blob
        }""")
        stored = p.evaluate("async()=>Array.from(new Uint8Array(await PaperMedia.record.blob.arrayBuffer()))")
        assert bytes(stored)==png,(target,refresh,len(stored),len(png))
    assert not errors,errors
    print(target,'wallpaper pixels and original PNG OK',flush=True)


if __name__=='__main__':
    with sync_playwright() as pw:
        for name in sys.argv[1:] or ['edge','firefox','extension','via']:
            with isolated(pw,'edge' if name=='via' else name,ROOT/'dist') as (seed, url):
                if name=='via':
                    url=(ROOT/'dist/via/Tablay.html').as_uri()
                if name=='extension':
                    check(seed,url,name)
                else:
                    with seed.browser.new_context(device_scale_factor=1.5 if name=='firefox' else 1.25,
                                                  offline=True,reduced_motion='reduce') as ctx:
                        check(ctx,url,name)
