"""Inspect actual painted geometry, including interrupted desktop transitions."""
import sys
from directory import ROOT, isolated, open_page, sync_playwright


def check(ctx,url):
    p,errors=open_page(ctx,url)
    p.bring_to_front()
    p.emulate_media(reduced_motion='no-preference')
    p.evaluate("""async()=>{
        state.mode='breeze'
        state.motion=true
        Object.assign(state.minimal,{timeSize:126,clockX:24,clockY:57,
            searchWidth:410,searchHeight:65,searchX:72,searchY:72})
        await view(true,'tablet')
    }""")
    if url.startswith('file:'):
        # Hold back the catalog and inspect the frame which previously flashed blue.
        p.add_init_script("""(()=>{
            const append=Element.prototype.append
            Element.prototype.append=function(...nodes){
                if(nodes[0]?.getAttribute?.('src')==='catalog.js'){
                    window.resumeCatalog=()=>append.apply(this,nodes)
                }else append.apply(this,nodes)
            }
        })()""")
        p.reload()
        p.wait_for_function('!!window.resumeCatalog')
        sample=p.evaluate("""()=>[getComputedStyle(document.body).backgroundColor,
            getComputedStyle(document.querySelector('#shade')).visibility,
            getComputedStyle(document.querySelector('main')).visibility]""")
        assert sample==['rgb(245, 250, 252)','hidden','hidden'],sample
        p.evaluate('resumeCatalog()')
    else:
        p.reload()
    p.wait_for_function('ready')
    p.evaluate("""async()=>{
        const assert=(v,m)=>{if(!v)throw Error(m)}
        const rect=el=>el.getBoundingClientRect()
        const near=(a,b)=>['x','y','width','height'].every(k=>Math.abs(a[k]-b[k])<1)
        const finish=()=>Promise.allSettled(document.getAnimations().map(a=>a.finished))
        const halfway=el=>{
            const a=el.getAnimations().find(a=>!a.transitionProperty)
            assert(a,'missing animation on '+el.className)
            a.pause()
            a.currentTime=a.effect.getTiming().duration*.35
        }
        const widgets=[$('#clock'),$('main form')]
        assert(getComputedStyle($('#extras')).opacity==='1','desktop faded during startup')
        const original=widgets.map(rect)
        await view(false)
        widgets.forEach((el,i)=>{
            assert(near(original[i],rect(el)),'jump on first frame '+i)
            halfway(el)
            assert(getComputedStyle(el).opacity==='1'&&!near(original[i],rect(el)),'faded or unmoved')
        })
        const mid=widgets.map(rect)
        await view(true)
        widgets.forEach((el,i)=>assert(near(mid[i],rect(el)),'jump on reverse '+i))
        await finish()
        widgets.forEach((el,i)=>assert(near(original[i],rect(el)),'wrong destination'))
        const source=[...pages.querySelectorAll('.launch')].find(b=>b.member.items)
        const start=rect(source.querySelector('.glyph'))
        source.click()
        assert(near(start,rect(tray)),'wrong folder origin')
        const dimmer=layer.querySelector('.folderShade')
        assert(dimmer&&dimmer.getAnimations().length&&getComputedStyle(layer).opacity==='1','folder contents inherit dimming')
        halfway(tray)
        const frame=rect(tray)
        $('#folderClose').click()
        assert(near(frame,rect(tray)),'jump on dismiss')
        halfway(tray)
        const closing=rect(tray)
        source.click()
        assert(near(closing,rect(tray)),'jump on reopen')
        await finish()
        assert(opened===source.member&&!layer.inert&&!layer.hidden,'stale close')
        layer.click()
        const exit=tray.getAnimations()[0]
        exit.pause()
        exit.currentTime=exit.effect.getTiming().duration-.01
        assert(near(start,rect(tray)),'wrong close destination')
        exit.play()
        await finish()
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
        assert(!opened&&layer.hidden&&!pages.inert,'overlay not released')
        state.motion=false
        draw()
        await view(false)
        assert(!widgets.some(el=>el.getAnimations().length),'manual opt out')
    }""")
    p.emulate_media(reduced_motion='reduce')
    assert p.evaluate("""async()=>{
        state.motion=true
        await view(true)
        const button=[...pages.querySelectorAll('.launch')].find(b=>b.member.items)
        button.click()
        const instant=!tray.getAnimations().length&&!$('#clock').getAnimations().length
        folderBack()
        return instant&&layer.hidden
    }""")
    assert not errors,errors


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome','firefox','extension']:
            with isolated(pw,target,ROOT/'dist') as (ctx,url):
                check(ctx,url)
            print(target,'startup, motion and reversal OK')
