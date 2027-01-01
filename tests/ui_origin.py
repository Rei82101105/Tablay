"""Verify where a surface starts, where it goes back and what can be clicked in flight."""
from argparse import ArgumentParser
from pathlib import Path
from directory import ROOT, isolated, open_page, sync_playwright


def check(ctx, url):
    page, errors = open_page(ctx, url)
    page.bring_to_front()
    page.emulate_media(reduced_motion='no-preference')
    page.evaluate("""async () => {
        state.motion=true
        state.pinSettings=true
        draw()
        window.discrete = CSS.supports('transition-behavior:allow-discrete')
        window.overlayMotion = discrete && CSS.supports('overlay:auto')
        window.endMotion = el => Promise.allSettled(el.getAnimations().map(a => a.finished))
        window.sampleAt = (el,t) => {
            const list = el.getAnimations().filter(a => !a.effect.pseudoElement)
            for(const a of list){
                a.pause()
                a.currentTime=t*a.effect.getTiming().duration
            }
            const r=el.getBoundingClientRect(), cs=getComputedStyle(el)
            const [x,y]=cs.transformOrigin.split(' ').map(parseFloat)
            const screenX=r.x+r.width/2-innerWidth/2
            const screenY=r.y+r.height/2-innerHeight/2
            const result={x,y,w:el.offsetWidth,h:el.offsetHeight,screenX,screenY,
                count:list.length,opacity:+cs.opacity,scale:cs.scale}
            for(const a of list)a.play()
            return result
        }
        await endMotion($('#cornerSettings'))
    }""")
    # Click synchronously so even a slow CI machine measures the first painted frame.
    first = page.evaluate("""() => {
        const b=$('#cornerSettings')
        b.focus()
        const r=b.getBoundingClientRect()
        b.click()
        const frame=sampleAt(studio,.18)
        window.controlY=Math.min(frame.h,r.y+r.height/2-(innerHeight-frame.h)/2)
        return {...frame,controlY}
    }""")
    assert first['x'] < 2 and abs(first['controlY']-first['y']) < 2, first
    assert first['screenX'] < -2 and first['screenY'] > 2, first
    page.evaluate("endMotion(studio)")
    page.evaluate("""async () => {
        closeStudio()
        if(studio.open)throw Error('animation delayed native close')
        if(overlayMotion){
            const exit=sampleAt(studio,.63)
            if(exit.screenX>=-1||exit.screenY<=1||exit.x>=2||Math.abs(controlY-exit.y)>=2)
                throw Error('dialog exited at the wrong edge '+JSON.stringify(exit))
            if(document.elementFromPoint(innerWidth/2,innerHeight/2)?.closest('#studio'))
                throw Error('outgoing dialog intercepted click')
            $('#cornerSettings').click()
            const r=studio.getBoundingClientRect()
            if(Math.abs(r.x+r.width/2-innerWidth/2-exit.screenX)>2)
                throw Error('rapid reversal jumped')
            await endMotion(studio)
            if(!studio.open||!$('#studioContent').firstChild)throw Error('late cleanup')
            closeStudio()
        }
        await endMotion(studio)
    }""")

    # A menu action returns focus before its click handler runs. The next sheet
    # must still open from the right-click action rather than the old focus.
    page.mouse.click(1428, 13, button='right')
    page.locator('#deskMenu').wait_for()
    page.evaluate("endMotion($('#deskMenu'))")
    result = page.evaluate("""() => {
        const b=$('#settings'), r=b.getBoundingClientRect()
        b.focus()
        b.click()
        return [r.x+r.width/2,r.y+r.height/2,sampleAt(studio,.16)]
    }""")
    cx, cy, frame = result
    assert frame['screenX'] > 0 and frame['screenY'] < 0, result
    assert abs(frame['x'] - max(0, min(frame['w'], cx-(1440-frame['w'])/2))) < 3, result
    assert abs(frame['y'] - max(0, min(frame['h'], cy-(900-frame['h'])/2))) < 3, result
    page.evaluate("async()=>{await endMotion(studio);closeStudio();await endMotion(studio)}")

    page.mouse.click(14, 16, button='right')
    page.evaluate("""async () => {
        const menu=$('#deskMenu')
        await endMotion(menu)
        menu.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))
        if(!menu.hidden)throw Error('menu did not close')
        if(discrete){
            // A synthetic keyframe seek and compositor playback can differ.
            // Reverse the real transition on the first visible intermediate frame.
            const motion=menu.getAnimations().find(a=>a.transitionProperty==='opacity')
            if(!motion)throw Error('no exit transition')
            await motion.ready
            while(motion.playState==='running'&&motion.currentTime<16)
                await new Promise(requestAnimationFrame)
            const style=getComputedStyle(menu)
            const [x,y]=style.transformOrigin.split(' ').map(parseFloat)
            const out={x,y,opacity:+style.opacity}
            if(!menu.inert||getComputedStyle(menu).pointerEvents!=='none'||out.x>2||out.y>2||
               out.opacity<=0||out.opacity>=1)throw Error('menu exit '+JSON.stringify(out))
            document.body.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:14,clientY:16}))
            if(menu.hidden||menu.inert)throw Error('rapid reopen not immediately usable')
            if(Math.abs(out.opacity-getComputedStyle(menu).opacity)>.08)throw Error('menu flashed')
        }
    }""")
    page.keyboard.press('Escape')
    page.emulate_media(reduced_motion='reduce')
    page.evaluate("""async () => {
        const menu=$('#deskMenu')
        if(menu.getAnimations().length||menu.offsetWidth)throw Error('menu still painted')
        $('#cornerSettings').click()
        if(studio.getAnimations().length||!studio.open)throw Error('opt-out ignored')
        closeStudio()
        if(studio.offsetWidth)throw Error('opt-out did not release dialog')
    }""")
    assert not errors, errors


if __name__ == '__main__':
    parser=ArgumentParser()
    parser.add_argument('targets', nargs='*', default=['edge', 'extension', 'lite-edge'])
    parser.add_argument('--dist', default=ROOT/'dist', type=Path)
    args=parser.parse_args()
    with sync_playwright() as pw:
        for name in args.targets:
            dist=args.dist.resolve()
            if name.startswith('lite-'):
                dist/='lite'
            with isolated(pw,name.removeprefix('lite-'),dist) as (ctx,url):
                check(ctx,url)
            print(name,'triggered surfaces, fast reversal and reduced motion OK')
