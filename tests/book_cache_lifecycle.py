"""Exercise release of inactive library views in a disposable offline Chromium tab."""
import argparse
from pathlib import Path

from bookmarks import test_extension
from directory import ROOT, expect, isolated, open_page, sync_playwright


SETUP = """async () => {
    window.visibility = hidden => {
        Object.defineProperty(document, 'hidden', {configurable:true, value:hidden})
        document.dispatchEvent(new Event('visibilitychange'))
    }
    const children=Array.from({length:1024},(_,i)=>({
        title:'Link '+i,url:'https://book.invalid/'+i
    }))
    const nodes=[{title:'Folder',children:[{title:'Nested',children}]}]
    window.bookId=(await BookStore.ingest(new File([JSON.stringify(nodes)],'sample.json'))).id
    window.openSample=async()=>{
        const {index}=await BookStore.open(bookId)
        window.row=new WeakRef(index.rows[0])
        BookmarkFiles.show(null,{id:bookId})
    }
    // No network or permission requests. Keep only a weak reference to each
    // generated plan, so a stale button or display callback cannot go unnoticed.
    siteIcon.canFetch=()=>true
    siteIcon.artPlan=async()=>{
        const hosts=new Map(children.map((item,i)=>['https://'+i+'.invalid',item.url]))
        window.plan=new WeakRef(hosts)
        return {hosts,total:hosts.size}
    }
    siteIcon.complete=async(_,options)=>{
        window.job=options.signal
        window.runningPlan=new WeakRef(options.hosts)
        options.progress({done:1,saved:1,found:1,total:options.total})
        await new Promise(done=>{window.finish=done})
        window.completed=options.hosts.size
        return {done:1,saved:1,found:1,total:1}
    }
}"""


def released(page, cdp, ref):
    for _ in range(3):
        page.evaluate('()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))')
        cdp.send('HeapProfiler.collectGarbage')
        if page.evaluate('key=>window[key].deref()===undefined', ref):
            return True
    return False


def settle(page):
    page.evaluate("""async()=>{
        await new Promise(done=>requestAnimationFrame(done))
        await Promise.allSettled(dlg.getAnimations().map(a=>a.finished))
        await new Promise(done=>requestAnimationFrame(done))
    }""")


def library(page, cdp, failures):
    def check(condition, label):
        if not condition:
            failures.append(label)

    # Let the catalog await straddle visibilitychange, before indexFor runs.
    check(page.evaluate("""async()=>{
        const opening=BookStore.open(bookId)
        visibility(true)
        const background=await opening
        visibility(false)
        const front=await BookStore.open(bookId)
        return background.index!==front.index && front.index===(await BookStore.open(bookId)).index
    }"""), 'late index read refilled the cache')
    panel = page.locator('#modal .bookScreen')
    for action in ('shelf', 'close', 'replace', 'target', 'manage'):
        if action == 'close':
            page.emulate_media(reduced_motion='no-preference')
            page.evaluate('()=>{state.motion=true;UIMotion.sync()}')
        page.evaluate('()=>openSample()')
        panel.locator('button.name').first.click()
        panel.locator('button.name').first.click()
        selected = panel.locator('.bookmark input').first
        selected.check()
        page.evaluate('()=>{visibility(true);visibility(false)}')
        expect(selected).to_be_checked()
        assert page.evaluate('()=>!!row.deref()')
        # Simulate a native form tracker retaining controls even on browsers
        # that normally let go as soon as a dialog is dismissed.
        page.evaluate("""()=>{
            window.retiredFields=[$('#bookQuick'),$('#lookup'),$('.bookScreen .bookmark input')]
            if(!retiredFields.every(Boolean))throw Error('Missing controls')
        }""")
        if action == 'shelf':
            panel.locator('#bookBack').click()
            expect(panel.locator('[data-open-book]')).to_have_count(1)
        elif action == 'replace':
            panel.locator('#lookup').fill('Link')
            page.evaluate("""()=>pop('Replacement','<button id="other">OK</button>')""")
            expect(page.locator('#other')).to_be_visible()
        else:
            if action == 'manage':
                panel.locator('#bookManage').click()
                panel.locator('#bookTitle').fill('Draft')
            else:
                panel.locator('#bookQuick' if action == 'target' else '#lookup').focus()
            page.keyboard.press('Escape')
            expect(page.locator('dialog').first).to_be_hidden()
            settle(page)
            check(panel.count() == 0, 'closed library still has DOM')
        check(released(page, cdp, 'row'), 'library tree retained on '+action)
        check(page.evaluate("""()=>{
            const detached=retiredFields.every(el=>!el.parentNode&&!el.onchange&&!el.oninput)
            window.retiredFields=null
            return detached
        }"""), 'retired fields retained callbacks on '+action)
        page.evaluate('()=>dlg.close()')
    # A delayed close event must not clear a newly opened library.
    page.evaluate('()=>{BookmarkFiles.show();dlg.close();BookmarkFiles.show(null,{id:bookId})}')
    settle(page)
    expect(panel.locator('.bookmark')).to_have_count(1)
    page.keyboard.press('Escape')
    settle(page)


def late_edits(page, failures):
    page.evaluate("""async()=>{
        const file=new File([JSON.stringify([{title:'Other',url:'https://other.invalid/'}])],'other.json')
        window.otherBook=await BookStore.ingest(file)
    }""")
    panel = page.locator('#modal .bookScreen')
    for method, action in [('update', 'typing'), ('update', 'reopen'), ('update', 'resave'),
                           ('update', 'other'), ('remove', 'other'), ('remove', 'shelf')]:
        # Persist the change, then let the user keep typing or switch views
        # before the original button hears about it. Later calls run normally.
        page.evaluate("""([method,action])=>{
            const original=BookStore[method]
            BookStore[method]=async(...args)=>{
                BookStore[method]=original
                const result=await original(...args)
                await new Promise(done=>{window.finishEdit=done})
                return result
            }
            BookmarkFiles.show(null,{id:action==='shelf'?otherBook.id:bookId})
        }""", [method, action])
        panel.locator('#bookManage').click()
        title = panel.locator('#bookTitle')
        if method == 'update':
            title.fill('Renamed '+action)
            panel.locator('#bookRename').click()
        else:
            page.once('dialog', lambda dialog: dialog.accept())
            panel.locator('#bookRemove').click()
        page.wait_for_function('()=>typeof finishEdit==="function"')
        if action != 'typing':
            panel.locator('#bookBack').click()
        if action == 'other':
            panel.locator('#bookBack').click()
            other_id = page.evaluate('otherBook.id')
            panel.locator(f'[data-open-book="{other_id}"]').click()
            expect(panel.locator('.bookmark')).to_have_count(1)
        elif method == 'update':
            if action != 'typing':
                panel.locator('#bookManage').click()
            title.fill('New draft')
            title.evaluate("el=>el.setSelectionRange(1,4,'backward')")
            if action == 'resave':
                panel.locator('#bookRename').click()
                expect(panel.locator('.bookHeading strong')).to_have_text('New draft')
        page.evaluate('()=>{finishEdit();window.finishEdit=null}')
        settle(page)
        if action == 'other':
            if not page.evaluate("()=>$('#lookup') && $('.bookHeading strong').textContent===otherBook.name"):
                failures.append('late '+method+' changed the new library')
        elif action == 'shelf':
            expect(panel.locator('.bookList')).to_be_visible()
            expect(panel.locator('[data-open-book]')).to_have_count(0)
        elif action == 'resave':
            panel.locator('#bookManage').click()
            if title.input_value() != 'New draft':
                failures.append('older rename replaced the latest saved name')
        elif not page.evaluate("""()=>{
            const field=$('#bookTitle')
            return field && field===document.activeElement && field.value==='New draft' &&
                field.selectionStart===1 && field.selectionEnd===4 && field.selectionDirection==='backward'
        }"""):
            failures.append('late rename discarded the draft after '+action)
        else:
            # Back discards the draft, revealing the last persisted name.
            panel.locator('#bookBack').click()
            expect(panel.locator('.bookHeading strong')).to_have_text('Renamed '+action)
        page.keyboard.press('Escape')
        settle(page)


def cached_artwork(page):
    # Freeze enters the same standby state as a longer absence without
    # depending on throttled background timers in a headless browser.
    counts = page.evaluate("""async()=>{
        if(!Platform.extension)return null
        const url='https://sample.example/story', key='book-icon/2/host/https://sample.example'
        const canvas=document.createElement('canvas')
        canvas.width=canvas.height=32
        const src=canvas.toDataURL(),record=await iconStore.lookup(key)
        if(!await iconStore.put(record.key,src,32,60000,false))throw Error('fixture storage failed')
        const lookup=iconStore.lookup, enabled=state.bookmarks
        let reads=0
        iconStore.lookup=id=>{if(id===key)reads++;return lookup(id)}
        const sample=async()=>{
            if(await siteIcon.cachedBitmap(url,null)!==src)throw Error('local preview changed')
            return reads
        }
        try{
            state.bookmarks=true
            const front=[await sample(),await sample()]
            visibility(true)
            document.dispatchEvent(new Event('freeze'))
            if(!PageStandby.asleep)throw Error('standby did not start')
            const background=await sample()
            visibility(false)
            return [...front,background,await sample(),await sample()]
        }finally{
            visibility(false)
            state.bookmarks=enabled
            iconStore.lookup=lookup
        }
    }""")
    if counts is not None:
        assert counts == [1, 1, 2, 3, 3], counts


def artwork(page, cdp, failures):
    for action in ('close', 'replace'):
        page.evaluate('()=>BookmarkArtwork.open()')
        expect(page.locator('#artRun')).to_be_enabled()
        assert page.evaluate('()=>plan.deref().size') == 1024
        if action == 'close':
            page.click('#artClose')
            settle(page)
            if page.locator('#artRun').count():
                failures.append('closed artwork panel still has DOM')
        else:
            page.evaluate("""()=>pop('Replacement','<button id="other">OK</button>')""")
        if not released(page, cdp, 'plan'):
            failures.append('artwork plan retained on '+action)
        page.evaluate('()=>dlg.close()')
    page.emulate_media(reduced_motion='reduce')
    page.evaluate('()=>BookmarkArtwork.open()')
    deep = page.locator('#artDeep')
    if deep.count():
        deep.uncheck()
    page.click('#artRun')
    expect(page.locator('#artClose')).to_have_text('后台继续')
    page.click('#artClose')
    page.evaluate('()=>{visibility(true);visibility(false);BookmarkArtwork.open()}')
    expect(page.locator('#artRun')).to_have_text('停止')
    assert page.evaluate('()=>!job.aborted')
    page.evaluate('()=>{finish();window.finish=null}')
    expect(page.locator('#artStatus')).to_contain_text('已缓存 1 个')
    expect(page.locator('#artRun')).to_be_enabled()
    assert page.evaluate('completed') == 1024
    if not released(page, cdp, 'runningPlan'):
        failures.append('finished job retained a host map')


def run(pw, target, root):
    if target == 'edge-extension':
        with test_extension(pw, root/'edge', channel='msedge') as ctx:
            check(ctx, 'chrome://newtab/')
    else:
        with isolated(pw, target, root) as pair:
            check(*pair)


def check(ctx, url):
    page, errors = open_page(ctx, url)
    cdp = ctx.new_cdp_session(page)
    page.evaluate(SETUP)
    failures = []
    library(page, cdp, failures)
    page.emulate_media(reduced_motion='reduce')
    late_edits(page, failures)
    cached_artwork(page)
    page.emulate_media(reduced_motion='no-preference')
    artwork(page, cdp, failures)
    assert not errors, errors
    assert not failures, failures


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('targets', nargs='*', default=['edge'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            run(pw, target, args.dist.resolve())
            print(target, 'inactive book trees, artwork plans and background tasks OK')
