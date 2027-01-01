"""Check that leaving the directory releases links in a disposable offline Chromium tab."""
import argparse
from pathlib import Path

from directory import ROOT, expect, isolated, open_page, sync_playwright


def setup(page):
    page.evaluate("""async()=>{
        state.tileDesktopPinned=true
        await view(true,'directory')
        current().items=Array.from({length:768},(_,i)=>({
            uid:Core.uid(),name:'Reference '+i,url:'https://directory.invalid/'+i
        }))
        if(state.pages.length<2)state.pages.push({uid:Core.uid(),items:[]})
        if(!draw())throw Error('Could not save test links')
        const body=$('.dirList')
        body.scrollTop=340
        const y=body.scrollTop
        goPage(1)
        goPage(0)
        if(!y||$('.dirList').scrollTop!==y)throw Error('Lost the original page offset')
    }""")


def exercise(page, cdp, destination, dragging):
    links = page.locator('#directory .siteLink')
    expect(links).to_have_count(768)
    field = page.locator('.dirControls input')
    expect(field).to_have_value('')
    field.fill('Reference 765')
    expect(page.locator('#directory .siteLink:not([hidden])')).to_have_count(1)
    field.press('Escape')
    expect(page.locator('#directory .siteLink:not([hidden])')).to_have_count(768)
    page.evaluate("""dragging=>{
        const list=$('.dirList'),header=$('.dirBar'),link=$('.siteLink')
        if(dragging){
            const dataTransfer=new DataTransfer()
            const send=(el,type)=>el.dispatchEvent(new DragEvent(type,{dataTransfer,bubbles:true,cancelable:true}))
            send(link,'dragstart')
            send(link.nextElementSibling,'dragover')
            if(!link.classList.contains('moving')||!list.querySelector('[data-drop]'))
                throw Error('Drag fixture did not acquire a target')
        }
        // Chromium autofill can hold the last field independently of the page.
        // Make that deterministic and assert that it cannot pin its old list.
        window.lastFilter=header.querySelector('input')
        window.outgoing=[header,list,link].map(node=>new WeakRef(node))
    }""", dragging)
    assert page.evaluate("target=>view(target!=='minimal',target==='minimal'?undefined:target)", destination)
    expect(page.locator('#directory > *')).to_have_count(0)
    for _ in range(4):
        page.evaluate("""async()=>{
            await Promise.allSettled(outgoing.flatMap(ref=>ref.deref()?.getAnimations()||[]).map(a=>a.finished))
            await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
        }""")
        cdp.send('HeapProfiler.collectGarbage')
        retained = page.evaluate('()=>outgoing.map(ref=>!!ref.deref())')
        if not any(retained):
            break
    assert not any(retained), (destination, 'header, list, link', retained)
    assert page.evaluate("""()=>{
        const field=lastFilter
        window.lastFilter=null
        return !field.parentNode&&!field.oninput&&!field.onkeydown&&!field.oncontextmenu&&!field.value
    }"""), 'retired filter was not isolated'
    assert page.evaluate("""()=>{
        const directory=$('#directory')
        return !directory.oncontextmenu&&!directory.onkeydown&&!directory.classList.contains('resizing')
    }"""), 'inactive directory retained render callbacks'
    assert page.evaluate("()=>view(true,'directory')")
    expect(links).to_have_count(768)
    expect(field).to_have_value('')
    assert page.evaluate("()=>!!$('#directory').oncontextmenu&&!!$('#directory').onkeydown")


def run(pw, root, target):
    with isolated(pw, target, root) as (ctx, url):
        page, errors = open_page(ctx, url)
        cdp = ctx.new_cdp_session(page)
        setup(page)
        exercise(page, cdp, 'minimal', False)
        page.emulate_media(reduced_motion='no-preference')
        page.evaluate('()=>{state.motion=true;UIMotion.sync()}')
        exercise(page, cdp, 'tiles', True)
        assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('targets', nargs='*', default=['edge'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            run(pw, args.dist.resolve(), target)
            print(target, 'directory links, filters and interrupted drag released on exit')
