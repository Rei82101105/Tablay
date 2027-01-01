"""Exercise plugin sessions without browser permissions, real trees or external requests."""
from pathlib import Path
import sys

from directory import ROOT, expect, sync_playwright
from portable_compat import profile


def queued_scroll(p):
    # A scroll queued by bringing the trigger into view can be dispatched
    # after opening but before the popover's first positioning frame.
    p.click('#engine', button='right')
    trigger = p.locator('#quickEngines [aria-label^=移除]').first
    expect(trigger).to_be_visible()
    trigger.evaluate("""button=>{
        button.click()
        button.closest('#quickEngines').dispatchEvent(new Event('scroll'))
    }""")
    action = p.locator('.localAction:popover-open')
    expect(action).to_be_focused()
    expect(action).to_be_in_viewport(ratio=.99)
    # A subsequent scroll must still dismiss a placed popover.
    p.locator('#quickEngines').dispatch_event('scroll')
    expect(action).to_have_count(0)
    trigger.press('Enter')
    expect(action).to_be_focused()
    p.keyboard.press('Escape')
    expect(trigger).to_be_focused()
    p.keyboard.press('Escape')
    expect(p.locator('dialog[open]')).to_have_count(0)


def roots(p):
    p.evaluate("""()=>{
        const api=Platform.api
        const test=window.sessionTest={listeners:new Set(),requests:[],reads:0}
        api.bookmarks.onCreated={
          addListener(fn){test.listeners.add(fn)},
          removeListener(fn){test.listeners.delete(fn)}
        }
        test.bar={id:'11',title:'Current',children:[
          {id:'12',title:'Local',url:'https://example.invalid/new'}
        ]}
        state.motion=false
        state.onlineIcons=false
    }""")


def live_toolbar(p):
    roots(p)
    p.evaluate("""async()=>{
        await view(true,'directory')
        state.bookmarks=state.linkedBar=true
        draw()
        const api=Platform.api,test=sessionTest
        api.permissions.request=api.permissions.contains=async()=>true
        api.bookmarks.getTree=()=>new Promise((resolve,reject)=>{
            test.reject=reject
            document.body.dataset.waiting='yes'
        })
        test.first=LiveBar.enter()
    }""")
    expect(p.locator('body')).to_have_attribute('data-waiting','yes')
    # An old read failure must never invalidate the newly restored toolbar.
    assert p.evaluate("""async()=>{
        const test=sessionTest
        for(let n=0;n<20;n++)LiveBar.showRestored(test.bar)
        test.reject(Error('stale read'))
        await test.first
        return [LiveBar.rootFolder()?.name,test.listeners.size]
    }""") == ['Current', 1]
    assert p.evaluate("""()=>{
        LiveBar.leave()
        LiveBar.leave()
        return [LiveBar.active(),sessionTest.listeners.size]
    }""") == [False, 0]


def automatic_copy(p):
    roots(p)
    p.evaluate("""async()=>{
        await view(true,'tablet')
        const api=Platform.api,test=sessionTest
        const tree={id:'0',title:'',children:[{...test.bar,id:'1'}]}
        api.permissions.contains=scope=>scope.permissions?.includes('bookmarks')?
          new Promise(resolve=>document.body.dataset.checks=test.requests.push(resolve)):false
        api.bookmarks.getTree=async()=>{test.reads++;return [structuredClone(tree)]}
        state.bookmarks=true
        state=Core.syncToolbar(state,tree,TARGET_INDEX,'fixture','auto',['tablet']).state
        draw()
        for(let n=0;n<20;n++)BookmarkSources.observe()
    }""")
    body=p.locator('body')
    expect(body).to_have_attribute('data-checks','1')
    assert p.evaluate('sessionTest.listeners.size') == 1
    # The permission check must not lead to any tree read after disabling.
    assert p.evaluate("""async()=>{
        state.bookmarks=false
        BookmarkSources.observe()
        sessionTest.requests[0](true)
        await new Promise(requestAnimationFrame)
        return [sessionTest.listeners.size,sessionTest.reads]
    }""") == [0, 0]
    p.evaluate("()=>{state.bookmarks=true;BookmarkSources.observe()}")
    expect(body).to_have_attribute('data-checks','2')
    # A replacement session is free to start before its predecessor finishes.
    p.evaluate("""()=>{
        state.bookmarks=false;BookmarkSources.observe()
        state.bookmarks=true;BookmarkSources.observe()
    }""")
    expect(body).to_have_attribute('data-checks','3')
    assert p.evaluate("""async()=>{
        const test=sessionTest
        test.requests[1](true)
        await new Promise(requestAnimationFrame)
        const stale=test.reads
        test.requests[2](true)
        await new Promise(requestAnimationFrame)
        return [stale,test.reads,test.listeners.size]
    }""") == [0, 1, 1]


if __name__ == '__main__':
    dist = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / 'dist'
    with sync_playwright() as pw:
        with profile(pw, dist) as page:
            providers=page.evaluate('Core.adapters.map(a=>a.id).filter(Boolean)')
            assert {'bookmarks','omni','tiles','wallengine','wallpaper'} <= set(providers), providers
            assert len(providers) == len(set(providers)), providers
            assert page.evaluate('ids=>ids.every(id=>feature(id)&&Object.hasOwn(moduleHandlers,id))',providers)
            assert page.evaluate('Object.values(moduleHandlers).every(Object.isFrozen)')
            queued_scroll(page)
            live_toolbar(page)
        with profile(pw, dist) as page:
            automatic_copy(page)
        with profile(pw, dist / 'lite') as page:
            queued_scroll(page)
        print('Plugin registration, shared actions, bookmark subscriptions and stale reads OK')
