"""Saving a site after another tab writes must preserve drafts and dialog ownership."""
import argparse
from pathlib import Path

from config_database import flush, second
from directory import ROOT, command, expect, open_page, sync_playwright
from tile_drag_workflow import pin, seed


def edit(page, name, title):
    pin(page, name).click(button='right')
    page.locator('.t-menu [aria-label="编辑网站"]').click()
    expect(page.locator('#title')).to_have_value(name)
    page.locator('#title').fill(title)


def wait_for_update(page):
    page.wait_for_function("()=>dlg.open&&readDesktop()!==saved&&typeof deferredSync==='function'")


def change_shade(page, other):
    other.wait_for_function('()=>saved===readDesktop()')
    shade = other.evaluate("""()=>{
      state.shade=state.shade===52?56:52
      if(!save())throw Error('Foreign edit failed')
      return state.shade
    }""")
    wait_for_update(page)
    return shade


def switch_to_minimal(page, other, first_url):
    for layout, links in [('tablet', '#pages .launch'), ('directory', '#directory .dirLinks .siteLink')]:
        assert page.evaluate('layout=>view(true, layout)', layout)
        other.wait_for_function('layout=>currentStyleId()===layout&&saved===readDesktop()', arg=layout)
        site = page.locator(f'{links}[href="{first_url}"]')
        command(page, '编辑网址', site)
        expect(page.locator('#title')).to_have_value('First')
        page.locator('#title').fill('Stale edit')
        assert other.evaluate('view(false)')
        revision = other.evaluate('saved')
        wait_for_update(page)
        page.locator('#ok').click()
        expect(page.locator('#error')).not_to_be_empty()
        expect(page.locator('#title')).to_have_value('Stale edit')
        page.locator('#close').click()
        expect(page.locator('#modal')).to_be_hidden()
        assert page.evaluate('readDesktop()') == revision, 'Old editor overwrote the other tab'
        # Web navigation may prepend its own folders ahead of the saved site.
        assert page.evaluate("""url=>saved===readDesktop()&&!state.full&&
          current().items.find(item=>item.url===url)?.name==='First'""", first_url)
        expect(site).to_be_hidden()
        expect(page.locator('#extras')).to_have_js_property('inert', True)
        expect(page.locator('body.full')).to_have_count(0)


def directory_filter(page, other):
    assert page.evaluate("view(true,'directory')")
    index = page.evaluate("""()=>{
      const items=['Keep','Peer'].map(name=>site(name,'https://example.invalid/'+name))
      const index=state.pages.push({uid:Core.uid(),name:'Projects',items})-1
      if(!draw()||index===homeIndex())throw Error('Expected a second navigation page')
      return index
    }""")
    tab = page.locator(f'.dirBar [data-page="{index}"]')
    tab.click()
    field = page.locator('.dirControls input')
    field.fill('Keep')
    link = page.locator('.dirLinks .siteLink[href="https://example.invalid/Keep"]')

    def check_location():
        expect(tab).to_have_attribute('aria-current', 'page')
        expect(field).to_have_value('Keep')
        assert page.evaluate('state.page') == index

    command(page, '编辑网址', link)
    page.locator('#title').fill('Keep updated')
    shade = change_shade(page, other)
    page.locator('#ok').click()
    expect(link).to_contain_text('Keep updated')
    assert page.evaluate('state.shade') == shade
    check_location()

    command(page, '编辑网址', link)
    shade = change_shade(page, other)
    page.locator('#delete').click()
    page.locator('#delete + .localAction').click()
    expect(page.locator('#modal')).to_be_hidden()
    check_location()
    expect(link).to_have_count(0)
    expect(page.locator('.dirEmpty')).to_be_visible()
    page.locator('#msg button').click()
    expect(link).to_contain_text('Keep updated')
    assert page.evaluate('state.shade') == shade
    check_location()


def block_read(page):
    # Hold a real competing transaction until the second editor is open.
    # It writes nothing. The deadline also frees it if an assertion fails.
    page.evaluate("""()=>new Promise((ready,reject)=>{
      const request=indexedDB.open('tablay.config.parts')
      request.onerror=()=>reject(request.error)
      request.onsuccess=()=>{
        const db=request.result,tx=db.transaction('blocks','readwrite')
        const store=tx.objectStore('blocks'),deadline=performance.now()+10000
        const before=readDesktop(),button=document.querySelector('#ok'),save=button.onclick
        let pending,hold=true
        button.onclick=e=>{pending=save.call(button,e)}
        window.resumeSiteEdit=async()=>{
          if(!hold||!pending)throw Error('Expected an outstanding save')
          hold=false
          await pending
          return before===readDesktop()
        }
        tx.oncomplete=tx.onabort=()=>{hold=false;db.close()}
        function next(){
          if(!hold||performance.now()>deadline)return
          store.get('unused-test-key').onsuccess=next
          ready()
        }
        next()
      }
    })""")


def check(ctx, url):
    page, errors = open_page(ctx, url)
    seed(page)
    page.evaluate("""()=>{
      const model=JSON.parse(state.desktopData.tiles)
      model.searchCard='classic'
      model.groups[2].pins.unshift({card:'searchCard',size:'w',style:'classic'})
      state.desktopData.tiles=JSON.stringify(model)
      if(!draw())throw Error('Fixture not saved')
    }""")
    other = second(ctx, url, errors)
    page.bring_to_front()
    field = page.locator('.t-board .t-query input')
    draft = 'local search text'
    field.fill(draft)
    edit(page, 'A', 'First')
    shade = change_shade(page, other)
    page.locator('#ok').click()
    expect(pin(page, 'First')).to_be_visible()
    first_url = page.evaluate("current().items[0].url")
    expect(field).to_have_value(draft)
    assert page.evaluate('state.shade') == shade
    expect(pin(other, 'First')).to_be_visible()

    # Make the next unrelated edit require reading a new, durable page block.
    edit(page, 'First', 'Abandoned')
    assert other.evaluate("""()=>{
      for(let i=0;i<300;i++)current().items.push({
        uid:Core.uid(),name:'Extra '+i,url:'https://example.invalid/extra/'+i})
      return save()
    }""")
    flush(other)
    wait_for_update(page)
    block_read(page)
    page.locator('#ok').click()
    assert page.evaluate('dlg.open&&saved!==readDesktop()')
    page.locator('#close').click()
    edit(page, 'B', 'Second')
    page.locator('#url').fill('https://example.invalid/new')
    assert page.evaluate("resumeSiteEdit()"), 'Stale callback wrote while the new editor was open'
    expect(page.locator('#title')).to_have_value('Second')
    expect(page.locator('#url')).to_have_value('https://example.invalid/new')
    page.locator('#ok').click()
    expect(page.locator('#modal')).to_be_hidden()
    expect(field).to_have_value(draft)
    expect(pin(other, 'Second')).to_be_visible()
    for tab in (page, other):
        expect(pin(tab, 'First')).to_be_visible()
        assert tab.evaluate("current().items[0].url") == first_url
        assert tab.evaluate("""text=>current().items[1].url==='https://example.invalid/new'&&
          current().items.at(-1).name==='Extra 299'&&!JSON.stringify(state.desktopData).includes(text)""", draft)
    switch_to_minimal(page, other, first_url)
    directory_filter(page, other)
    assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('targets', nargs='*', default=['edge', 'extension'])
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            edge = target == 'edge'
            ext = args.dist.resolve() / ('edge' if edge else 'chrome')
            if target not in ('edge', 'extension') or not (ext / 'manifest.json').is_file():
                raise ValueError('Expected a Full edge or extension build')
            with pw.chromium.launch_persistent_context(
                '', channel='msedge' if edge else 'chromium', headless=True, offline=True, reduced_motion='reduce',
                args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}']
            ) as context:
                check(context, 'edge://newtab/' if edge else 'chrome://newtab/')
                print(target, 'cross-tab site save, drafts, editor ownership, Minimal switch and directory filter OK',
                      flush=True)
