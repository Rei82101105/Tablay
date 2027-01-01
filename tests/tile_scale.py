"""Exercise thousands of imported pins without using the user's profile or network."""
import json
import sys
from directory import open_page
from integration import ROOT, isolated, tile_tool
from tile_drag_workflow import center, pin
from playwright.sync_api import expect, sync_playwright


def populate(page, count, group_size, folder=False):
    return page.evaluate("""async([n,k,folder])=>{
      await view(false)
      state.tileDesktopPinned=true;state.motion=false;state.onlineIcons=false
      Core.setEnabled(state,'tiles',true)
      const nodes=Array.from({length:n},(_,i)=>({title:'Site '+i,url:'https://site'+(i%512)+'.invalid/'+i}))
      let raster=false
      if(n>k&&!folder){
        const icon=document.createElement('canvas')
        icon.width=96;icon.height=72
        const g=icon.getContext('2d')
        g.fillStyle='#2866d2';g.fillRect(0,0,96,72)
        // .invalid deliberately bypasses the website cache. Use a reserved
        // example hostname for this one offline cache hit.
        nodes[0].url='https://site0.example/0'
        const {key}=await iconStore.lookup('book-icon/2/host/https://site0.example')
        raster=await iconStore.put(key,icon.toDataURL(),72,86400000,true)
      }
      const book={name:'大批量导入',id:'manybooks'}
      const data=Core.copyBook(state,book,folder?[{title:'合集',children:nodes}]:nodes,['tiles'],TARGET_INDEX)
      state=data.state
      const key=data.results[0].key,items=state.siteLibraries[key].pages[0].items,groups=[]
      for(let i=0;i<items.length;i+=k)groups.push({lane:(i/k)%4,name:'分组 '+i,
        pins:items.slice(i,i+k).map(it=>({uid:it.uid,size:'m'}))})
      state.desktopData={['tiles-'+key]:JSON.stringify({auto:true,columns:4,timeCard:'off',searchCard:'off',lanes:4,groups})}
      const t=performance.now()
      await view(true,'tiles')
      return {key:'tiles-'+key,ms:Math.round(performance.now()-t),raster}
    }""",[count,group_size,folder])


def scroll(p,ratio):
    return p.locator('.t-scroll').evaluate("""async(s,ratio)=>{
      s.scrollTop=ratio*s.scrollHeight
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
      return s.scrollHeight
    }""",ratio)


def check(p,selector='.t-pin'):
    rows=p.locator('.tileHome '+selector)
    assert 0 < rows.count() < 650, (selector,rows.count())
    cells=rows.evaluate_all("""rows=>rows.filter(row=>{
        const r=row.getBoundingClientRect()
        return r.bottom>0&&r.top<innerHeight&&r.width>0
    }).map(row=>{
        const r=row.getBoundingClientRect()
        return [row.getAttribute('aria-label'),Math.round(r.left),Math.round(r.top)]
    })""")
    visible=[name for name,x,y in cells]
    assert visible and len(set(visible))==len(visible),visible
    assert len({(x,y) for name,x,y in cells})==len(cells),cells[-5:]
    return visible


def exercise(p,n,k,folder):
    stats=populate(p,n,k,folder)
    if folder:
        p.locator('[aria-label="合集"].t-pin').click()
    assert 'Site 0' in check(p)
    height=scroll(p,0)
    for ratio in (.5, .8, .1, .75, 1):
        measured=scroll(p,ratio)
        assert abs(measured-height)<2,(ratio,height,measured)
        visible=check(p)
    last='Site '+str(n-1)
    assert last in visible,(last,visible[-8:])
    p.locator('.t-pin[aria-label="'+last+'"]').click(button='right')
    expect(p.locator('.t-menu:visible').first).to_be_visible()
    p.keyboard.press('Escape')
    p.set_viewport_size({'width':890,'height':610})
    # The scrollbar was at the end. Changing from four lanes to two can
    # double the scroll range, but should not require another trip down.
    expect(p.locator('.t-board > .t-column')).to_have_count(2)
    expect(p.locator('.t-pin[aria-label="'+last+'"]')).to_be_in_viewport()
    assert last in check(p)
    if folder:
        p.keyboard.press('Escape')
        expect(p.locator('.t-content')).to_have_count(0)
        return
    p.locator('.t-rail [aria-label="全部网站"]').click()
    check(p,'.t-row')
    scroll(p,1)
    assert last in check(p,'.t-row')
    field=p.locator('.t-catalog input')
    field.fill(last)
    expect(p.locator('.t-row')).to_have_count(1)
    field.fill('')
    p.keyboard.press('Escape')
    assert last in check(p)
    tile_tool(p, '批量调整磁贴').click()
    p.locator('.t-batch-menu [data-size=strip]').click()
    def pins():
        raw=p.evaluate('key=>state.desktopData[key]',stats['key'])
        return [pin for group in json.loads(raw)['groups'] for pin in group['pins']]
    changed=pins()
    assert len(changed)==n and all(x['size']=='strip' for x in changed)
    scroll(p,1)
    assert last in check(p)
    p.keyboard.press('Control+z')
    assert all(x['size']=='m' for x in pins())
    scroll(p,1)
    assert last in check(p)
    scroll(p,0)
    assert 'Site 0' in check(p)
    if n>k:
        # The destination did not exist in the DOM when dragging started.
        # Keep the source alive, hit-test the newly mounted target, then undo.
        assert stats['raster']
        art=pin(p,'Site 0').locator('.t-mark > canvas.mini')
        expect(art).to_have_js_property('width',96)
        expect(art).to_have_js_property('height',72)
        art.evaluate('el=>window.savedArt=el')
        x,y=center(pin(p,'Site 0'))
        p.mouse.move(x,y)
        p.mouse.down()
        p.mouse.move(x+12,y+10)
        expect(p.locator('.t-ghost .t-mark > canvas.mini')).to_have_count(1)
        assert p.evaluate("document.querySelector('.t-ghost .t-mark > canvas')===window.savedArt")
        scroll(p,1)
        p.mouse.move(*center(pin(p,last)))
        expect(p.locator('.t-join')).to_have_attribute('aria-label',last)
        p.mouse.up()
        expect(p.locator('.t-content .t-label')).to_have_text([last,'Site 0'])
        p.keyboard.press('Control+z')
        assert len(pins())==n
        scroll(p,1)
        assert last in check(p)
        scroll(p,0)
        assert 'Site 0' in check(p)
        expect(art).to_have_js_property('width',96)
    print(n,k,stats['ms'],'ms to mount,',p.locator('.t-pin').count(),'mounted at top')


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge']:
            for n,k,folder in [(4000,20,False),(5000,5000,False),(4000,4000,True)]:
                with isolated(pw,target,ROOT/'dist') as (ctx,url):
                    page,errors=open_page(ctx,url)
                    page.set_viewport_size({'width':1920,'height':1040})
                    exercise(page,n,k,folder)
                    assert not errors,errors
            print(target,'large tile and folder windows OK')
