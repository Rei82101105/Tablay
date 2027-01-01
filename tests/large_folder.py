"""Phone large folders in a disposable, offline browser profile."""
import sys
from directory import ROOT, open_page, sync_playwright, expect


def check(pw, target):
    browser = pw.chromium.launch(channel='msedge' if target == 'edge' else target)
    ctx = browser.new_context(viewport=dict(width=390, height=844), has_touch=True,
                              reduced_motion='reduce', offline=True)
    p, errors = open_page(ctx, (ROOT/'dist'/target/'index.html').as_uri())
    p.evaluate("""async()=>{
        await view(true,'tablet')
        const sites=Array.from({length:12},(_,i)=>site('链接'+i,'https://example.test/'+i))
        Core.setTileHidden(sites[2],'tablet',true)
        const group={uid:Core.uid(),name:'资料',items:slots(sites)}
        state.page=0
        state.horizontal=true
        state.snapGrid=true
        state.motion=false
        state.placements=[]
        state.showLabels=true
        state.pages=[{uid:Core.uid(),items:slots([group,site('收藏','https://other.test'),
            site('相册','https://album.test')])}]
        delete state.otherDesktop
        draw()
    }""")
    folder = p.locator('#pages .app').filter(has=p.locator('.launch[aria-label=资料]')).first
    big = p.locator('#pages .largeFolder')
    layer = p.locator('#folderLayer')

    def layout_ok():
        result = p.evaluate("""()=>{
          const bad=[]
          for(const plane of pages.querySelectorAll('.plane')){
            const tiles=[...plane.querySelectorAll('.app')]
            for(const [i,tile] of tiles.entries()){
              const a=tile.getBoundingClientRect()
              const r=plane.getBoundingClientRect()
              if(a.left<r.left-.1||a.right>r.right+.1)bad.push(['outside',tile.item.name])
              for(const peer of tiles.slice(i+1)){
                const b=peer.getBoundingClientRect()
                if(a.left<b.right-.1&&a.right>b.left+.1&&a.top<b.bottom-.1&&a.bottom>b.top+.1)
                  bad.push([tile.item.name,peer.item.name])
              }
            }
          }
          if(!Core.validate(JSON.parse(saved),TARGET_INDEX))bad.push('backup')
          return bad
        }""")
        assert not result, result

    folder.locator('.launch').tap()
    expect(p.locator('#folderSize')).to_have_accessible_name('放大文件夹')
    p.locator('#folderSize').tap()
    expect(layer).to_be_hidden()
    expect(big).to_have_count(1)
    expect(big.locator('.folderQuick a')).to_have_count(8)
    expect(big.locator('.folderMore i')).to_have_count(3)
    assert big.locator('.folderMore i').evaluate_all("els=>els.map(el=>el.previewItem.name)") == ['链接11','链接10','链接9']
    expect(big.locator('.folderQuick a').nth(2)).to_have_accessible_name('链接3')
    assert big.bounding_box()['width'] > 1.9*p.locator('#pages .app:not(.largeFolder)').first.bounding_box()['width']
    layout_ok()
    # Intercept the default action locally. A tap should reach the original URL exactly once.
    p.evaluate("""()=>document.addEventListener('click',e=>{
        const link=e.target.closest('.folderQuick a')
        if(link&&!e.defaultPrevented){window.quickTarget=link.href;e.preventDefault()}
    })""")
    big.locator('.folderQuick a').nth(1).tap()
    assert p.evaluate('window.quickTarget') == 'https://example.test/1'
    expect(layer).to_be_hidden()
    big.locator('.folderMore').tap()
    expect(layer).to_be_visible()
    expect(p.locator('#inside .app')).to_have_count(11)
    p.locator('#folderClose').tap()
    p.reload()
    p.wait_for_function('ready')
    expect(big).to_have_count(1)
    # A normal desktop shortcut can be dropped onto any of the four cells.
    def move(start, end):
        p.mouse.move(*start)
        p.mouse.down()
        p.mouse.move(*end,steps=8)
        p.mouse.up()
        p.wait_for_timeout(70)

    start,end=p.evaluate("""()=>{
        const el=pages.children[sheetIndex].firstElementChild,m=el.metrics
        const a=m.tiles.get(m.cells.get(current().items[1])).querySelector('.glyph').getBoundingClientRect()
        const r=el.getBoundingClientRect(),box=m.large.get(current().items[0])
        const pos=point({slot:box[3]},m)
        return [[a.x+a.width/2,a.y+a.height/2],[r.x+pos.x+m.w/2,r.y+pos.y+m.h/2]]
    }""")
    move(start,end)
    assert p.evaluate("current().items[0].items.at(-1).name")=='收藏'
    expect(big.locator('.folderMore i')).to_have_count(3)
    layout_ok()
    # Drag the folder into an empty block and verify the actual four-cell footprint.
    p.evaluate('()=>organize(true)')
    expect(big.locator('.folderQuick')).to_be_hidden()
    b=big.locator('.launch').bounding_box()
    dx,dy=p.evaluate("""()=>{
       const m=pages.children[sheetIndex].firstElementChild.metrics
       return [2*m.width/m.cols*PhoneEdit.scale(),2*m.pitch*PhoneEdit.scale()]
    }""")
    cx,cy=b['x']+b['width']/2,b['y']+b['height']/2
    move((cx,cy),(cx+dx,cy+dy))
    assert p.evaluate("""()=>{
        const m=pages.children[sheetIndex].firstElementChild.metrics
        const x=current().items.find(t=>t.items)
        return m.large.get(x)[0]===2+2*m.cols
    }""")
    layout_ok()
    big.locator('.launch').tap()
    expect(layer).to_be_visible()
    expect(p.locator('#folderSize')).to_have_accessible_name('缩小文件夹')
    p.locator('#folderSize').tap()
    expect(big).to_have_count(0)
    assert p.evaluate('organizing')
    p.locator('#layoutUndo').click()
    expect(big).to_have_count(1)
    if layer.is_visible():
        p.locator('#folderClose').click()
    big.locator('.launch').click(button='right')
    p.locator('#layoutActions').get_by_role('button',name='复制',exact=True).click()
    p.locator('#phonePaste').tap()
    expect(big).to_have_count(2)
    layout_ok()
    p.evaluate('()=>{organize(false);state.snapGrid=false;draw()}')
    for width,height in [(320,568),(480,800),(1152,680),(390,844)]:
        p.set_viewport_size(dict(width=width,height=height))
        p.wait_for_timeout(170)
        expect(big).to_have_count(0)
        expect(p.locator('#pages .app .stack')).to_have_count(2)
        assert p.evaluate('current().items.filter(t=>t.largeFolder).length')==2
        layout_ok()
    p.evaluate('()=>{state.snapGrid=true;draw()}')
    expect(big).to_have_count(2)
    for style in ['glass','native','soft']:
        p.evaluate('style=>{state.iconStyle=style;draw()}',style)
        layout_ok()
        error = big.first.evaluate("""el=>{
          const rects=selector=>[...el.querySelectorAll(selector)].map(e=>e.getBoundingClientRect())
          const targets=rects('.folderQuick a'),icons=rects('.stack>i')
          return targets.map((a,i)=>[a.left-icons[i].left,a.top-icons[i].top,a.width])
        }""")
        assert error and all(abs(x)<1 and abs(y)<1 and w>20 for x,y,w in error), (style,error)
    big.first.locator('.caption').click(button='right')
    p.locator('#dirMenu').get_by_text('缩小文件夹',exact=True).click()
    expect(big).to_have_count(1)
    layout_ok()
    # Eight or fewer visible sites leave the ninth cell completely blank.
    for count in [8, 1, 0, 9, 8, 10, 12]:
        p.evaluate('''count=>{
          const x=current().items.find(t=>t.largeFolder)
          x.items=slots(Array.from({length:count},(_,i)=>site('链接'+i,'https://example.test/'+i)))
          draw()
        }''',count)
        expect(big.locator('.folderMore')).to_have_count(int(count>8))
        expect(big.locator('.folderMore i')).to_have_count(max(0,min(3,count-8)))
        expect(big.locator('.folderQuick a')).to_have_count(min(8,count))
    assert not errors, errors
    browser.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome']:
            check(pw,target)
            print(target,'large folders OK')
