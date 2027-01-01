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
    p.evaluate("""()=>{
        window.importStats={reads:0, writes:0, decodes:0, bitmaps:0}
        const get=IDBObjectStore.prototype.get,put=IDBObjectStore.prototype.put
        IDBObjectStore.prototype.get=function(...args){
            if(this.name==='media')importStats.reads++
            return get.apply(this,args)
        }
        IDBObjectStore.prototype.put=function(...args){
            if(this.name==='media')importStats.writes++
            return put.apply(this,args)
        }
        const bitmap=window.createImageBitmap,decode=HTMLImageElement.prototype.decode
        window.createImageBitmap=function(...args){importStats.bitmaps++;return bitmap.apply(this,args)}
        HTMLImageElement.prototype.decode=function(){
            if(this.id==='photo')importStats.decodes++
            return decode.call(this)
        }
    }""")
    p.set_input_files('#wallFile',dict(name='original.png', mimeType='image/png', buffer=png))
    p.locator('#photo:not([hidden])').wait_for()
    assert p.evaluate('importStats')==dict(reads=0,writes=1,decodes=1,bitmaps=0),p.evaluate('importStats')
    # Both a decoder failure and a storage failure must leave the previous
    # element, URL, saved configuration and local bytes untouched.
    assert p.evaluate("""async()=>{
        const photo=document.querySelector('#photo'),url=photo.src,id=state.wall
        const valid=()=>photo.isConnected && photo.src===url && !photo.hidden &&
            state.wall===id && JSON.parse(localStorage.getItem('tablay.config.v1')).wall===id
        const old=URL.revokeObjectURL,discarded=[]
        URL.revokeObjectURL=function(src){discarded.push(src);old.call(URL,src)}
        const broken=new File([new Uint8Array([0xff,0xd8,0xff,0x01])],'bad.jpg',{type:'image/jpeg'})
        if(await PaperMedia.local(broken,()=>true)||!valid()||importStats.writes!==1)return false
        const put=IDBObjectStore.prototype.put
        IDBObjectStore.prototype.put=function(){throw new DOMException('full','QuotaExceededError')}
        try{
            const file=new File([PaperMedia.record.blob],'again.png',{type:'image/png'})
            if(await PaperMedia.local(file,()=>true)||!valid())return false
        }finally{IDBObjectStore.prototype.put=put;URL.revokeObjectURL=old}
        return discarded.length===2 && !discarded.includes(url)
    }"""),'failed import changed the wallpaper or leaked an object URL'
    for refresh in [False,True]:
        if refresh:
            p.reload()
            p.wait_for_function('ready')
        p.locator('#photo:not([hidden])').wait_for()
        assert p.evaluate("""()=>{
            const img=document.querySelector('#photo')
            return img.naturalWidth===5120 && img.naturalHeight===640 && !!PaperMedia.record?.blob
        }""")
        stored = p.evaluate("async()=>Array.from(new Uint8Array(await PaperMedia.record.blob.arrayBuffer()))")
        assert bytes(stored)==png,(target,refresh,len(stored),len(png))
    assert not p.locator('#paperIntro').count()
    p.bring_to_front()
    # Freeze the actual startup animation so even a slow test runner sees its first frame.
    p.add_init_script("""(()=>{
        const animate=Element.prototype.animate
        Element.prototype.animate=function(...args){
            const a=animate.apply(this,args)
            if(this.closest('#paperIntro')){
                window.introRuns=(window.introRuns||0)+1
                window.introFade=a
                document.documentElement.dataset.introReady='true'
                a.pause()
                a.currentTime=0
            }
            return a
        }
    })()""")
    # Delay real photo decoding beyond the old 1.2s timeout. Keep the
    # launcher usable and never expose the preset behind the late photo.
    p.add_init_script("""(()=>{
        window.paperReads=[]
        const open=IDBFactory.prototype.open
        IDBFactory.prototype.open=function(...args){
            if(args[0]==='tablay.wallpapers.v1')paperReads.push(!!document.body)
            return open.apply(this,args)
        }
        window.paperSamples=0
        window.cropReads=[]
        const bitmap=window.createImageBitmap
        window.createImageBitmap=function(...args){
            const size=args.at(-1)
            if(size?.resizeWidth===10&&size?.resizeHeight===6){
                cropReads.push(args.slice(1,5))
                if(sessionStorage.rejectCrop)return Promise.reject(Error('Resize unavailable'))
            }
            return bitmap.apply(this,args)
        }
        const pixels=CanvasRenderingContext2D.prototype.getImageData
        CanvasRenderingContext2D.prototype.getImageData=function(...args){
            if(this.canvas.width===10&&this.canvas.height===6)paperSamples++
            return pixels.apply(this,args)
        }
        const decode=HTMLImageElement.prototype.decode
        HTMLImageElement.prototype.decode=function(){
            const decoded=decode.call(this)
            if(this.id!=='photo'||sessionStorage.slowTest)return decoded
            sessionStorage.slowTest='done'
            document.documentElement.dataset.testLoading='true'
            return new Promise(resolve=>{window.releaseImage=()=>resolve(decoded)})
        }
    })()""")
    p.emulate_media(reduced_motion='no-preference',color_scheme='dark')
    p.reload()
    p.locator('html[data-test-loading]').wait_for(state='attached')
    p.locator('#paperIntro.waitForMedia').wait_for(state='attached')
    if target!='via':
        assert p.evaluate('paperReads')==[False], 'expected one read from the document head'
    p.locator('.paperControlsIntro').wait_for(state='detached')
    p.evaluate("()=>new Promise(done=>setTimeout(done,1250))")
    assert p.evaluate("!window.introFade && getComputedStyle(document.querySelector('#paperIntro')).zIndex==='-1'")
    assert p.evaluate("cropReads.length===1 && cropReads[0][0]>0 && cropReads[0][3]===640"),'missing cover crop'
    # Opening another tab during I/O must not dismiss the only opaque backing.
    p.evaluate("""()=>{
        Object.defineProperty(document,'hidden',{value:true,configurable:true})
        document.dispatchEvent(new Event('visibilitychange'))
        delete document.hidden
        document.dispatchEvent(new Event('visibilitychange'))
    }""")
    assert p.locator('#paperIntro.waitForMedia').is_visible(), 'lost pending media cover'
    p.evaluate("window.releaseImage()")
    p.locator('html[data-intro-ready]').wait_for(state='attached')
    assert p.evaluate('paperSamples')==1
    first=p.evaluate('introFade.effect.getKeyframes().map(f=>f.opacity)')
    p.evaluate("window.introFade.finish()")
    p.reload()
    p.locator('html[data-intro-ready]').wait_for(state='attached')
    assert p.evaluate('paperSamples===0 && !cropReads.length'), 'same wallpaper should reuse its transition'
    assert p.evaluate('introFade.effect.getKeyframes().map(f=>f.opacity)')==first
    # Recompute on a crop change and tolerate an invalid local cache.
    p.set_viewport_size(dict(width=780,height=503))
    p.reload()
    p.locator('html[data-intro-ready]').wait_for(state='attached')
    assert p.evaluate('paperSamples')==1
    p.evaluate("localStorage.setItem('tablay.paper.curve.v1','{');sessionStorage.rejectCrop='yes'")
    p.reload()
    p.locator('html[data-intro-ready]').wait_for(state='attached')
    assert p.evaluate('cropReads.length===1 && paperSamples===1'), 'failed crop should use the display image'
    p.evaluate('sessionStorage.removeItem("rejectCrop")')
    p.evaluate("window.introFade.finish()")
    p.locator('#paperIntro').wait_for(state='detached')
    # Hold the next image before it can produce any pixels. Supersede it
    # twice and ensure its late success cannot replace the last selection.
    p.evaluate("""()=>{
        window.previousPhoto=document.querySelector('#photo')
        sessionStorage.removeItem('slowTest')
        delete document.documentElement.dataset.testLoading
        delete window.releaseImage
        const canvas=document.createElement('canvas')
        window.nextPhoto=canvas.toDataURL()
        PaperMedia.choose('',state.mode,nextPhoto)
    }""")
    p.locator('html[data-test-loading]').wait_for(state='attached')
    assert p.evaluate("previousPhoto.isConnected && !previousPhoto.hidden && previousPhoto.naturalWidth===5120")
    p.evaluate("""()=>{
        PaperMedia.choose('','black')
        PaperMedia.choose('',state.mode,nextPhoto)
    }""")
    p.locator('#photo:not([hidden])').wait_for()
    p.evaluate("""async()=>{
        window.winner=document.querySelector('#photo')
        window.releaseImage()
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
    }""")
    assert p.evaluate("winner.isConnected && !winner.hidden && winner.src===nextPhoto")
    p.evaluate("PaperMedia.choose('','silver')")
    p.evaluate("settings('home')")
    p.set_input_files('#wallFile',dict(name='original.png', mimeType='image/png', buffer=png))
    p.locator('#photo:not([hidden])').wait_for()
    assert p.evaluate("document.querySelector('#photo').naturalWidth===5120 && !!PaperMedia.record")
    for scheme in ['dark','light']:
        p.emulate_media(reduced_motion='no-preference',color_scheme=scheme)
        p.reload()
        p.locator('html[data-intro-ready]').wait_for(state='attached')
        if scheme=='dark':
            assert p.evaluate("document.querySelector('#photo').naturalWidth")==5120
        color,start,middle,events=p.evaluate("""()=>{
            const a=window.introFade, style=getComputedStyle(a.effect.target)
            const start=Number(style.opacity)
            a.currentTime=a.effect.getTiming().duration/2
            return [style.backgroundColor,start,Number(style.opacity),style.pointerEvents]
        }""")
        assert color==('rgb(220, 221, 219)' if scheme=='light' else 'rgb(21, 22, 23)'),(target,scheme,color)
        assert start==1 and 0<middle<1 and events=='none',(start,middle,events)
        p.evaluate("window.introFade.play()")
        p.locator('#paperIntro').wait_for(state='detached')
        p.evaluate("()=>{draw();PaperMedia.choose('', 'silver')}")
        assert p.evaluate('window.introRuns')==1
    # Opposite colours should not cancel to a falsely low contrast. Colour
    # pairs with similar luminance still need a gradual transition.
    assert p.evaluate("""()=>{
        const base=[128,128,128],black=[0,0,0],white=[255,255,255]
        const flat=paperTransition(base,[base])
        const split=paperTransition(base,[black,white])
        const hue=paperTransition([255,0,0],[0,148,0])
        const forward=paperTransition([black,base],[white,black])
        const reverse=paperTransition([white,black],[black,base])
        return split.duration>flat.duration+100 && hue.duration>flat.duration+100 &&
            forward.duration===reverse.duration&&forward.frames.every((f,i)=>
                Math.abs(f.opacity+reverse.frames.at(-1-i).opacity-1)<.0001) &&
            [flat,split,hue].every(({frames})=>frames.every((f,i)=>f.opacity>=0&&f.opacity<=1&&
                (!i||frames[i-1].opacity>=f.opacity)))
    }""")
    for scheme,mode in [('dark','white'),('light','black')]:
        p.evaluate("mode=>PaperMedia.choose('',mode)",mode)
        p.emulate_media(color_scheme=scheme)
        p.reload()
        p.locator('html[data-intro-ready]').wait_for(state='attached')
        assert p.evaluate("Number(getComputedStyle(window.introFade.effect.target).zIndex)>7")
        steps=p.evaluate("""()=>{
            const a=window.introFade,style=getComputedStyle(a.effect.target)
            const frames=Math.ceil(a.effect.getTiming().duration*30/1000)
            return Array.from({length:frames+1},(_,i)=>{
                a.currentTime=a.effect.getTiming().duration*i/frames
                return Number(style.opacity)
            })
        }""")
        assert steps[0]==1 and steps[-1]==0 and all(0<=a-b<.10 for a,b in zip(steps,steps[1:])),steps
        p.evaluate("window.introFade.finish()")
        p.locator('#paperIntro').wait_for(state='detached')
    p.evaluate("settings('home')")
    choices=p.locator('#paperEntrance button')
    assert choices.all_text_contents()==['瞬间切换','柔和','流光']
    assert choices.nth(1).get_attribute('aria-pressed')=='true'
    choices.nth(2).click()
    assert p.evaluate("state.paperEntrance==='flow' && state.motion")
    p.reload()
    p.locator('html[data-intro-ready]').wait_for(state='attached')
    assert p.evaluate("""()=>{
        const a=window.introFade,c=a.effect.target
        if(!c.classList.contains('paperRibbon'))return false
        const strip=c.getContext('2d')
        const alpha=x=>strip.getImageData(x,20,1,1).data[3]
        if(alpha(1)!==0||alpha(c.width-1)!==255)return false
        a.currentTime=a.effect.getTiming().duration/2
        const rect=c.getBoundingClientRect()
        return rect.left<0 && rect.right>innerWidth && state.paperEntrance==='flow'
    }""")
    p.evaluate('window.introFade.finish()')
    p.locator('#paperIntro').wait_for(state='detached')
    p.evaluate("settings('home')")
    choices.first.click()
    p.reload()
    p.wait_for_function('ready')
    assert p.evaluate("state.paperEntrance==='instant' && state.motion && !window.introRuns")
    assert not p.locator('#paperIntro').count()
    p.evaluate("()=>{state.motion=false;state.paperEntrance='flow';draw()}")
    p.reload()
    p.wait_for_function('ready')
    assert not p.locator('#paperIntro').count() and not p.evaluate('window.introRuns')
    assert not errors,errors
    print(target,'wallpaper resolution, startup fade and motion preferences OK',flush=True)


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
