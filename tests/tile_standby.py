"""Exercise the actual standby lifecycle with a temporary offline tile library."""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from directory import open_page
from integration import ROOT, isolated
from tile_drag_workflow import pin
from tile_virtual_cards import frames, populate, scroll_folder


def seed_media(page):
    page.evaluate("""async()=>{
      const canvas=document.createElement('canvas')
      canvas.width=960
      canvas.height=540
      const ctx=canvas.getContext('2d')
      ctx.fillStyle='#369'
      ctx.fillRect(0,0,960,540)
      const blob=await new Promise(resolve=>canvas.toBlob(resolve))
      const key='tiles-'+Core.siteSource(state,'tiles')
      const model=JSON.parse(state.desktopData[key])
      const photos=Array.from({length:4},(_,i)=>({card:'imageCard',media:String(i+1).repeat(32),
        fit:'cover',size:'m',fx:30,fy:40}))
      await new Promise((resolve,reject)=>{
        const req=indexedDB.open('tablay.tile-pictures.v1',1)
        req.onupgradeneeded=()=>req.result.createObjectStore('images')
        req.onerror=()=>reject(req.error)
        req.onsuccess=()=>{
          const db=req.result,tx=db.transaction('images','readwrite')
          for(const photo of photos)tx.objectStore('images').put(blob,photo.media)
          tx.oncomplete=()=>resolve()
          tx.onabort=()=>reject(tx.error)
          db.close()
        }
      })
      model.groups[1].pins.push(...photos)
      model.searchCard='classic'
      model.groups[1].pins.unshift({card:'searchCard',size:'w',style:'classic'})
      state.desktopData={...state.desktopData,[key]:JSON.stringify(model)}
      if(!draw())throw Error('fixture not saved')
    }""")
    decoded(page)


def decoded(page):
    photos=page.locator('.t-photo img')
    expect(photos).to_have_count(4)
    for index in range(4):
        expect(photos.nth(index)).to_have_js_property('naturalWidth',960)


def visibility(page,mode):
    # Freeze uses the same sleep hook as the idle timeout. The clock and
    # short-switch deadline are tested separately in page_standby.test.cjs.
    asleep=page.evaluate("""mode=>{
      if(mode==='wake')delete document.hidden
      else Object.defineProperty(document,'hidden',{configurable:true,value:true})
      document.dispatchEvent(new Event('visibilitychange'))
      if(mode==='sleep')document.dispatchEvent(new Event('freeze'))
      return PageStandby.asleep
    }""",mode)
    assert asleep==(mode=='sleep')
    frames(page)


def geometry(page):
    return page.evaluate("""()=>{
      const s=document.querySelector('.t-scroll')
      const rows=[...s.querySelectorAll('.t-pin,.t-row')].flatMap(b=>{
        const {top,bottom,left}=b.getBoundingClientRect()
        return bottom>0&&top<innerHeight?[[b.site?.uid||b.dataset.card,top,left]]:[]
      })
      return [s.scrollTop,s.scrollHeight,rows]
    }""")


def roundtrip(page,selector,anchors=0):
    before=geometry(page)
    rows=page.locator(selector)
    mounted=rows.count()
    assert mounted>10
    # Compare the actual controls and decoded artwork. Rebuilding identical
    # markup would look the same but cost every activation another decode.
    visible=page.evaluate("""selector=>{
      const s=document.querySelector('.t-scroll'),clip=s.getBoundingClientRect()
      const nodes=[...s.querySelectorAll(selector)].filter(el=>{
        const r=el.getBoundingClientRect()
        return r.bottom>clip.top&&r.top<clip.bottom
      })
      const keep=nodes.flatMap(el=>[el,...el.querySelectorAll('.t-mark,canvas.mini')])
      const surface=s.querySelector('.t-board:not([hidden]),.t-catalog:not([hidden])')
      const width=Object.getOwnPropertyDescriptor(Element.prototype,'clientWidth').get
      let measured=0
      Object.defineProperty(surface,'clientWidth',{configurable:true,get(){measured++;return width.call(this)}})
      window.checkStandby=finish=>{
        if(finish){delete surface.clientWidth;delete window.checkStandby}
        return [keep.every(el=>s.contains(el)),measured]
      }
      return nodes.length
    }""",selector)
    config=page.evaluate('readDesktop()')
    visibility(page,'sleep')
    parked=rows.count()
    assert 0<visible<=parked<=visible+anchors and parked<mounted,(selector,mounted,parked,visible)
    assert page.evaluate('checkStandby(false)')==[True,0]
    expect(page.locator('.t-photo img[src],.t-missing')).to_have_count(0)
    assert page.locator('.t-photo img').evaluate_all('imgs=>imgs.every(img=>!img.naturalWidth)')
    assert geometry(page)[:2]==before[:2]
    visibility(page,'wake')
    assert page.evaluate('checkStandby(true)')==[True,0]
    if page.locator('.t-board').is_visible():
        decoded(page)
    else:
        # The catalog is still in front. Do not decode the background board.
        expect(page.locator('.t-photo img[src]')).to_have_count(0)
    assert geometry(page)==before
    # A first scroll must also restore overscan on browsers without idle time.
    page.locator('.t-scroll').dispatch_event('scroll')
    assert rows.count()==mounted
    assert page.evaluate('readDesktop()')==config
    return mounted,parked,rows.count()


def changed_window(page):
    scroller=page.locator('.t-scroll')
    def scroll(ratio):
        scroller.evaluate('(s,r)=>s.scrollTop=s.scrollHeight*r',ratio)
        frames(page)

    # A late scroll from the browser must mount its destination on wake.
    scroll(.4)
    expected=geometry(page)
    scroll(0)
    visibility(page,'sleep')
    scroll(.4)
    visibility(page,'wake')
    assert geometry(page)==expected and expected[2]

    # A new column count needs fresh measurements and the end anchor.
    scroll(1)
    original=page.viewport_size
    columns=page.locator('.t-board > .t-column')
    assert columns.count()==2
    visibility(page,'sleep')
    page.set_viewport_size(dict(original,width=680))
    frames(page)
    visibility(page,'wake')
    expect(columns).to_have_count(1)
    assert scroller.evaluate('s=>s.scrollTop+s.clientHeight>=s.scrollHeight-1')
    assert geometry(page)[2]
    page.set_viewport_size(original)
    expect(columns).to_have_count(2)
    scroll(0)

    toggle=page.locator('.t-group-toggle').first
    toggle.click()
    expect(toggle).to_have_attribute('aria-expanded','false')
    before=geometry(page)
    visibility(page,'sleep')
    visibility(page,'wake')
    assert geometry(page)==before
    expect(toggle).to_have_attribute('aria-expanded','false')
    toggle.click()
    expect(toggle).to_have_attribute('aria-expanded','true')
    frames(page)


def remount_search(page,field):
    # A same-source refresh may be followed by another one before wake.
    # Restoring a search field must neither publish nor submit its text.
    config=page.evaluate('readDesktop()')
    field.evaluate("el=>el.setSelectionRange(2,6,'backward')")
    visibility(page,'sleep')
    page.evaluate('()=>{renderDesktopHistory();renderDesktopHistory()}')
    expect(page.locator('.t-scroll')).to_have_count(0)
    visibility(page,'wake')
    expect(field).to_be_focused()
    assert field.evaluate('el=>[el.value,el.selectionStart,el.selectionEnd,el.selectionDirection]')==[
        'search draft',2,6,'backward']
    assert page.evaluate('readDesktop()')==config
    decoded(page)


def search_boundaries(page,field):
    # Two layouts with an otherwise identical widget. Neither the other
    # group nor the same group on another source owns the typed query.
    def change(group,local=False,copies=1):
        visibility(page,'sleep')
        page.evaluate("""([name,local,copies])=>{
          if(local)Core.setSiteSource(state,'tiles','local')
          const key=local?'tiles':'tiles-'+Core.siteSource(state,'tiles')
          const model=JSON.parse(state.desktopData[key]||'{}')
          const pin={card:'searchCard',size:'w',style:'classic',engine:''}
          model.groups=[{name,pins:Array(copies).fill(pin)}]
          model.timeCard='off'
          model.searchCard='classic'
          state.desktopData={...state.desktopData,[key]:JSON.stringify(model)}
          if(local){if(!draw())throw Error('fixture not saved')}
          else renderDesktopHistory()
        }""",[group,local,copies])
        visibility(page,'wake')
        expect(field).to_have_count(copies)
        assert field.evaluate_all("fields=>fields.every(f=>f!==document.activeElement&&!f.value)")

    # Identical cards lack IDs. Neither one may inherit the other's text.
    change('A',copies=2)
    field.first.fill('not the second card')
    change('A',copies=2)
    field.first.fill('removed card')
    change('A')
    field.fill('only in A')
    change('B')
    field.fill('only in the imported library')
    change('B',True)


def local_search_edits(page):
    # A site and the search card share one manual group. Removing a site
    # changes the list of pinned IDs, even though the card did not move.
    page.evaluate("""async()=>{
      await view(true,'tablet')
      state.motion=false
      state.onlineIcons=false
      state.tileDesktopPinned=true
      Core.setEnabled(state,'tiles',true)
      const sites=['First','Second'].map(name=>({uid:Core.uid(),name,url:'https://example.invalid/'+name}))
      const folder={uid:Core.uid(),name:'Destination',items:[]}
      state.pages=[{uid:Core.uid(),items:[...sites,folder]}]
      state.page=0
      delete state.home
      const pins=[{card:'searchCard',size:'w',style:'classic'},...sites.map(({uid})=>({uid,size:'m'}))]
      state.desktopData={tiles:JSON.stringify({auto:false,columns:4,timeCard:'off',searchCard:'classic',
        groups:[{name:'Shared',pins}]})}
      await view(true,'tiles')
    }""")
    field=page.locator('.t-board .t-query input')
    draft='local search draft'
    field.fill(draft)

    def check(name,visible=True):
        expect(pin(page,name)).to_have_count(int(visible))
        expect(field).to_have_value(draft)
        assert not page.evaluate('s=>readDesktop().includes(s)||JSON.stringify(state.desktopData).includes(s)',draft)

    def edit(name):
        pin(page,name).click(button='right')
        page.locator('.t-menu [aria-label="编辑网站"]').click()

    # A local title change keeps the same search card. Undo from the
    # heading must keep its draft without stealing focus from the user.
    heading=page.locator('.t-board .t-head .t-header')
    heading.click()
    title=page.get_by_role('textbox',name='分组名称')
    title.fill('Updated')
    title.press('Enter')
    expect(heading).to_have_attribute('aria-label','Updated')
    check('First')
    for shortcut,name in [('Control+z','Shared'),('Control+y','Updated')]:
        page.keyboard.press(shortcut)
        expect(heading).to_have_attribute('aria-label',name)
        check('First')
        expect(field).not_to_be_focused()

    # Ctrl+Z in an input belongs to the text editor. Invoke layout history
    # directly to check a focused draft and its backwards selection.
    field.focus()
    field.evaluate("el=>el.setSelectionRange(2,6,'backward')")
    for redo,name in [(False,'Shared'),(True,'Updated')]:
        assert page.evaluate('redo=>LayoutHistory.step(redo)',redo)
        expect(heading).to_have_attribute('aria-label',name)
        check('First')
        expect(field).to_be_focused()
        assert field.evaluate('el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]')==[2,6,'backward']

    edit('First')
    page.locator('#title').fill('Renamed')
    page.locator('#ok').click()
    check('Renamed')
    page.locator('#msg button').click()
    check('First')
    page.keyboard.press('Control+y')
    check('Renamed')

    edit('Second')
    page.locator('#dest').select_option('1')
    page.locator('#ok').click()
    assert page.evaluate("current().items.some(f=>f.items?.some(i=>i.name==='Second'))")
    check('Second')
    edit('Renamed')
    page.locator('#delete').click()
    page.locator('#delete + .localAction').click()
    check('Renamed',False)
    page.locator('#msg button').click()
    check('Renamed')
    page.keyboard.press('Control+y')
    check('Renamed',False)
    # A different layout with the same group name and search card is not
    # a site edit. It must still match the entire original group.
    page.evaluate("""()=>{
      const model=JSON.parse(state.desktopData.tiles)
      model.groups[0].pins=model.groups[0].pins.filter(p=>p.card)
      state.desktopData.tiles=JSON.stringify(model)
      renderDesktopHistory()
    }""")
    expect(field).to_have_value('')
    expect(pin(page,'Second')).to_have_count(0)


def exercise(page):
    populate(page)
    seed_media(page)
    sites='.t-board .t-pin:not(.t-widget)'
    original=page.locator('.t-photo img').first.get_attribute('src')
    visibility(page,'hide')
    visibility(page,'wake')
    assert page.locator('.t-photo img').first.get_attribute('src')==original
    changed_window(page)
    field=page.locator('.t-board .t-query input')
    field.fill('search draft')
    field.evaluate('el=>el.setSelectionRange(2,6)')
    board=roundtrip(page,sites)
    expect(field).to_be_focused()
    assert field.evaluate('el=>[el.value,el.selectionStart,el.selectionEnd]')==['search draft',2,6]
    assert page.locator('.t-photo img').first.get_attribute('src')!=original
    remount_search(page,field)

    # Returning from a catalog opened by keyboard must still focus the
    # invoking pin, even when the hidden board also surrendered its rows.
    owner=pin(page,'S0-2')
    owner.press('/')
    query=page.locator('.t-tools input')
    query.focus()
    visibility(page,'sleep')
    expect(page.locator(sites)).to_have_count(0)
    visibility(page,'wake')
    page.keyboard.press('Escape')
    expect(owner).to_be_focused()
    decoded(page)

    pin(page,'Folder').click()
    scroll_folder(page,.5)
    child=pin(page,'C-173')
    child.focus()
    folder=roundtrip(page,sites,2)
    expect(child).to_be_focused()
    expect(child).to_be_in_viewport()
    expect(page.locator('.t-content')).to_have_count(1)
    child.click(button='right')
    page.locator('.t-menu [aria-label="重命名"]').click()
    rename=page.locator('.t-pin-name')
    rename.fill('still editing')
    visibility(page,'sleep')
    visibility(page,'wake')
    expect(rename).to_be_focused()
    expect(rename).to_have_value('still editing')
    rename.press('Enter')
    expect(pin(page,'still editing')).to_be_visible()
    visibility(page,'sleep')
    visibility(page,'wake')
    page.keyboard.press('Control+z')
    expect(child).to_be_in_viewport()
    # A same-source synchronization transfers the view but defers mounting
    # the replacement desktop until wake.
    child.focus()
    before=geometry(page)
    visibility(page,'sleep')
    page.evaluate('renderDesktopHistory()')
    frames(page)
    expect(page.locator('.t-scroll')).to_have_count(0)
    visibility(page,'wake')
    assert geometry(page)==before
    expect(child).to_be_focused()

    child.press('/')
    query.fill('cards.example')
    page.locator('.t-scroll').evaluate('s=>s.scrollTop=s.scrollHeight*.6')
    frames(page)
    catalog=roundtrip(page,'.t-row')
    expect(query).to_be_focused()
    expect(query).to_have_value('cards.example')
    # A sync while searching must retain both scroll positions and the
    # original nested board entry without keeping either old DOM tree.
    query.evaluate("el=>el.setSelectionRange(1,5,'backward')")
    catalog_position=geometry(page)[:2]
    visibility(page,'sleep')
    page.evaluate('renderDesktopHistory()')
    expect(page.locator('.t-scroll')).to_have_count(0)
    visibility(page,'wake')
    expect(query).to_be_focused()
    assert query.evaluate('el=>[el.value,el.selectionStart,el.selectionEnd,el.selectionDirection]')==[
        'cards.example',1,5,'backward']
    assert geometry(page)[:2]==catalog_position
    page.locator('.t-initial').first.press('Enter')
    expect(page.locator('.t-alphabet')).to_be_visible()
    visibility(page,'sleep')
    visibility(page,'wake')
    expect(page.locator('.t-alphabet')).to_be_visible()
    expect(page.locator('.t-row')).to_have_count(0)
    expect(page.locator('.t-photo img[src]')).to_have_count(0)
    page.keyboard.press('Escape')
    expect(page.locator('.t-row').first).to_be_visible()
    page.keyboard.press('Escape')
    frames(page)
    expect(child).to_be_in_viewport()
    expect(child).to_be_focused()
    assert geometry(page)[:2]==before[:2]
    decoded(page)
    search_boundaries(page,field)
    visibility(page,'sleep')
    page.evaluate("()=>view(false)")
    visibility(page,'wake')
    expect(page.locator('.tileHome')).to_have_count(0)
    local_search_edits(page)
    return dict(board=board,folder=folder,catalog=catalog)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('targets',nargs='*')
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    args=parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets or ['edge']:
            with isolated(pw,target,args.dist.resolve()) as (context,url):
                page,errors=open_page(context,url)
                result=exercise(page)
                assert not errors,errors
                print(target,'mounted / parked / restored',result)
