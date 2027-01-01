"""Offline migration, transfer and public-record cleanup in disposable profiles.

python -B -X utf8 tests/privacy_partition.py [dist] [--targets edge extension]
"""
import argparse
import json
import re
from pathlib import Path

from backup_safety import export
from directory import ROOT, expect, isolated, open_page, sync_playwright


FOLDER = 'Partitioned hidden folder'
PRIVATE = 'private-fixture.invalid'
PASSWORD = 'disposable test profile'


def fixture(page):
    # A real v1 desktop with a second layout. Keep ordinary links in a
    # different folder so the public store stays partitioned after the move.
    assert page.evaluate("""async name=>{
        await view(true,'tablet')
        state.onlineIcons=false
        state.suggestSource='local'
        state.motion=false
        const page=current()
        page.items=[]
        function folder(name,host){
            return {uid:Core.uid(),name,items:Array.from({length:180},(_,i)=>
                ({...site('Local '+i,'https://'+host+'/site/'+i),slot:i}))}
        }
        const moving=folder(name,'private-fixture.invalid')
        moving.items[0].bookmarkId='local-id'
        insert(page,moving)
        insert(page,folder('Unrelated','public-fixture.invalid'))
        insert(page,site('Keep public','https://stay.invalid/'))
        delete state.otherDesktop
        Core.rememberLayout(state)
        // A shortcut arranged differently in the other layout must stay
        // public even when the folder around its alternate position moves.
        const refs=state.otherDesktop.pages[0].items
        const keep=refs.pop()
        refs[0].items.push({...keep,slot:180})
        const raw=JSON.stringify(state)
        Core.validate(JSON.parse(raw),TARGET_INDEX)
        localStorage.setItem(storeKey,raw)
        return raw.length>16*1024&&state.schemaVersion===1&&JSON.stringify(state.otherDesktop).includes(name)
    }""", FOLDER)
    page.reload()
    expect(page.locator('body.painted')).to_be_attached()
    # The initial paint may already have normalized and republished the v2 record.
    assert page.evaluate('ready&&JSON.parse(saved).schemaVersion===2&&configStore.previous()!==null')
    # Publish a second revision whose old and new page blocks both contain
    # the private fixture. Neither may survive a successful move.
    assert page.evaluate("""async()=>{
        insert(current(),site('Extra','https://extra.invalid/'))
        if(!draw())return false
        await configRepository.flush()
        return JSON.parse(configStore.previous()).schemaVersion===2
    }""")


def records(page):
    return page.evaluate("""async()=>{
        await configRepository.flush()
        const request=indexedDB.open('tablay.config.parts')
        return new Promise((resolve,reject)=>{
            request.onerror=()=>reject(request.error)
            request.onsuccess=()=>{
                const db=request.result,tx=db.transaction('blocks','readonly'),store=tx.objectStore('blocks')
                const keys=store.getAllKeys(),values=store.getAll()
                tx.onabort=()=>reject(tx.error)
                tx.oncomplete=()=>{
                    db.close()
                    resolve(Object.fromEntries(keys.result.map((key,i)=>[key,values.result[i]])))
                }
            }
        })
    }""")


def prompt(page):
    search=page.locator('#q')
    search.fill('::private')
    search.press('Enter')
    panel=page.locator('#privatePrompt')
    expect(panel).to_be_visible()
    return panel


def unlock(page, create=False):
    panel=prompt(page)
    if create:
        panel.locator('[name=confirm]').fill(PASSWORD)
    panel.locator('[name=password]').fill(PASSWORD)
    panel.locator('[type=submit]').click()
    child=page.locator('#privateView iframe')
    expect(child).to_be_visible()
    frame=child.element_handle().content_frame()
    expect(frame.locator('#privateExit')).to_be_visible()
    assert frame.evaluate("""()=>ready&&!!privateHost&&!state.bookmarks&&!state.onlineIcons&&
        Object.keys(moduleHandlers).sort().join(',')==='clock,full'&&
        !Core.adapters.some(adapter=>adapter.id)&&!siteIcon.decorate""")
    return frame


def open_transfer(frame, name):
    frame.locator('body').click(position={'x':6,'y':90},button='right')
    frame.locator('#privateTransfer').click()
    row=frame.locator('#transferList .line').filter(has_text=re.compile('^'+re.escape(name)))
    expect(row).to_have_count(1)
    return row.get_by_text('移动',exact=True)


def verify_public(page, old_blocks, image):
    disk=records(page)
    assert not old_blocks.intersection(disk), 'retired page blocks survived'
    public=page.evaluate("""()=>({
        storage:JSON.stringify({...localStorage}),state:JSON.stringify(state),
        persisted:JSON.stringify(configRepository.value(readDesktop()))
    })""")
    for key,text in [*public.items(),*disk.items()]:
        for marker in (FOLDER, PRIVATE, 'only-inside.invalid', image):
            assert marker not in text, ('private content in public record',key,marker[:40])
    assert 'public-fixture.invalid/site/179' in public['persisted']
    assert 'stay.invalid' in public['persisted']
    assert page.evaluate("""()=>{
        const refs=state.otherDesktop.pages[0].items
        const stay=current().items.find(item=>item.url==='https://stay.invalid/')
        return refs.some(ref=>ref.name==='Unrelated'&&ref.items.length===180)&&
            refs.some(ref=>ref.items?.length===1&&ref.items[0].uid===stay.uid)
    }""")


def private_image(frame):
    frame.evaluate("settings('home')")
    expect(frame.locator('#studioNav [data-section=data],#studioNav [data-section=plugins]')).to_have_count(0)
    frame.set_input_files('#wallFile', ROOT/'assets/48.png')
    expect(frame.locator('#photo')).to_be_visible()
    frame.locator('#studioClose').click()
    data=frame.evaluate("""async()=>{
        await privateHost.flush()
        return JSON.parse(readDesktop())
    }""")
    assert data['schemaVersion']==1 and 'tablayStorage' not in data
    assert data['bg'].startswith('data:image/') and 'wall' not in data
    return data['bg']


def check(ctx,url):
    page,errors=open_page(ctx,url)
    page.set_default_timeout(8000)
    fixture(page)
    before=page.evaluate('saved')
    old_blocks={key for key,value in records(page).items() if PRIVATE in value}
    assert len(old_blocks)==2
    # Cancelling creation and dismissing a transfer leave both desktops alone.
    prompt(page).get_by_role('button',name='取消').click()
    assert page.evaluate('!PrivateStore.exists()')
    frame=unlock(page,create=True)
    open_transfer(frame,FOLDER)
    frame.locator('#transferList').press('Escape')
    expect(frame.locator('#transferList')).to_be_hidden()
    assert page.evaluate('saved')==before
    assert frame.evaluate('current().items.length')==0

    open_transfer(frame,FOLDER).click()
    expect(frame.locator('#transferList')).to_be_hidden()
    assert page.evaluate('configStore.previous()===null')
    assert frame.evaluate("""async name=>{
        await privateHost.flush()
        const data=JSON.parse(readDesktop())
        const folder=current().items.find(item=>item.name===name)
        return saved.length>16*1024&&data.schemaVersion===1&&!data.tablayStorage&&
            folder.items.length===180&&!folder.items[0].bookmarkId&&
            folder.items[179].url==='https://private-fixture.invalid/site/179'
    }""",FOLDER)
    assert frame.evaluate("""async()=>{
        const item=site('Private only','https://only-inside.invalid/')
        insert(current(),item)
        siteIcon.cachedBitmap=()=>{throw Error('private icon read from public cache')}
        return draw()&&!await siteIcon.local(item)
    }""")
    image=private_image(frame)
    verify_public(page,old_blocks,image)

    # A stale public revision may still be copied, but can never be deleted.
    move=open_transfer(frame,'Keep public')
    assert page.evaluate("()=>{state.seconds=!state.seconds;return draw()}")
    move.click()
    expect(frame.locator('#modal [role=alert]')).to_contain_text('未删除')
    assert page.evaluate("JSON.stringify(state.pages).includes('stay.invalid')")
    frame.locator('#transferList').press('Escape')
    page.evaluate("window.closedSpace=document.querySelector('#privateView iframe').tablaySession;void 0")
    frame.locator('#privateExit').click()
    expect(page.locator('#privateView')).to_have_count(0)
    assert page.evaluate('closedSpace.read()===null&&!closedSpace.write("stale")')
    public=json.dumps(export(page),ensure_ascii=False)
    assert not any(marker in public for marker in (FOLDER,PRIVATE,'only-inside.invalid',image))
    page.reload()
    expect(page.locator('body.painted')).to_be_attached()
    verify_public(page,old_blocks,image)
    frame=unlock(page)
    assert frame.evaluate("""([name,image])=>state.bg===image&&
        current().items.some(item=>item.name===name&&item.items.length===180)&&
        current().items.some(item=>item.url==='https://only-inside.invalid/')""",[FOLDER,image])
    frame.locator('#privateExit').click()
    assert not errors,errors


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dist',nargs='?',type=Path,default=ROOT/'dist')
    parser.add_argument('--targets',nargs='+',default=['edge','extension'])
    args=parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            with isolated(pw,target,args.dist.resolve()) as (ctx,url):
                check(ctx,url)
                print(target,'private migration, transfer, cancellation, icons and local images OK',flush=True)
