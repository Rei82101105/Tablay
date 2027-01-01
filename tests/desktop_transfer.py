"""Cross-desktop moves use visible Windows cells even after a resize."""
import argparse
from pathlib import Path

from desktop_centering import resize, seed
from directory import ROOT, expect, isolated, open_page, sync_playwright


def setup(p,mode=''):
    seed(p,1362,3)
    p.evaluate("""mode=>{
      const m=pages.children[0].firstElementChild.metrics
      if(m.cols!==15)throw Error('unexpected fixture width '+m.cols)
      current().items.forEach((item,i)=>{
        if(mode==='mixed'&&i===1){
          item.slot=6*m.visibleRows+4
          return
        }
        delete item.slot
        setFreePoint(item,freeCoords(m,{x:(9+i)*m.stepX,y:m.top+3*m.pitch}),m)
      })
      Object.assign(current().items[0],{bookmarkId:'63',bookmarkSource:'fixture'})
      const target={uid:'target',items:[]}
      const link=slot=>({slot,uid:'t'+slot,name:'T'+slot,url:'https://example.test/t'+slot})
      if(mode==='occupied')target.items=[link(0),link(6*m.visibleRows+3)]
      if(mode==='projected'){
        const manual=link(1)
        delete manual.slot
        setFreePoint(manual,freeCoords(m,{x:10*m.stepX,y:m.top+3*m.pitch}),m)
        target.items=[link(0),manual,link(2)]
      }
      if(mode==='full')target.items=Array.from({length:10*m.visibleRows},(_,i)=>link(i))
      if(mode==='auto')target.autoArrange=true
      if(mode==='widget')state.placements.push({uid:'bar',page:'target',part:0,type:'search',
        x:50,y:37,searchHeight:46,searchWidth:520})
      state.pages.push(target)
      draw()
    }""",mode)
    resize(p,921)
    for i in range(3):
        p.locator(f'#pages .launch[aria-label="S{i}"]').click(modifiers=['Control'])
    expect(p.locator('#pages .batchSelected')).to_have_count(3)


def cells(p):
    return p.evaluate("""()=>{
      const m=pages.children[sheetIndex].firstElementChild.metrics
      return Object.fromEntries(current().items.map(item=>{
        const a=m.placed.get(item)
        if(!a||a.x<0||a.x+m.w>m.width+.5||a.y<0||a.y+m.h>m.height+.5||
           m.atCell.get(m.key(a))!==item||m.blocked(a))throw Error('invalid position '+item.name)
        return [item.name,[Math.round(a.x/m.stepX),Math.round((a.y-m.top)/m.pitch)]]
      }))
    }""")


def cut(p):
    p.keyboard.press('Control+x')
    expect(p.locator('.desktopCut')).to_have_count(3)
    p.keyboard.press('PageDown')
    assert p.evaluate('state.page===1')


def same_shape(before,after):
    deltas={(after[name][0]-x,after[name][1]-y) for name,(x,y) in before.items()}
    assert len(deltas)==1,(before,after)
    assert len(before)==3


def check(ctx,url,target):
    p,errors=open_page(ctx,url)
    p.set_default_timeout(4500)
    setup(p)
    before=cells(p)
    original=p.evaluate('state.pages')
    assert before=={'S0':[5,3],'S1':[6,3],'S2':[7,3]},before
    cut(p)
    p.keyboard.press('Control+v')
    assert p.evaluate('state.page===1 && !state.pages[0].items.length')
    assert p.evaluate("""()=>current().items.some(x=>x.uid==='s0'&&x.bookmarkId==='63'&&x.bookmarkSource==='fixture')""")
    after=cells(p)
    assert after==before,(before,after)
    p.keyboard.press('Control+z')
    assert p.evaluate('state.pages')==original
    p.keyboard.press('Control+y')
    assert cells(p)==after

    # The context menu supplies the anchor. Preserve an irregular selection
    # including a shortcut whose location comes from an automatic slot.
    setup(p,'mixed')
    before=cells(p)
    cut(p)
    x,y=p.evaluate("""()=>{
      const plane=pages.children[sheetIndex].firstElementChild,m=plane.metrics
      const r=plane.getBoundingClientRect()
      return [r.x+2*m.stepX+m.w/2,r.y+m.top+2*m.pitch+m.h/2]
    }""")
    p.mouse.click(x,y,button='right')
    p.locator('#layoutActions').get_by_role('button',name='粘贴',exact=True).click()
    after=cells(p)
    assert after['S0']==[2,2],after
    same_shape(before,after)

    # The two move commands use the same projected positions as cut/paste.
    for dest in ('1','-1'):
        setup(p)
        before=cells(p)
        p.locator('#pages .launch[aria-label="S1"]').click(button='right')
        p.locator('#freeArrange').get_by_role('menuitem',name='移动到').click()
        p.locator(f'[data-sheet="{dest}"]').click()
        assert p.evaluate('state.page===state.pages.length-1 && !state.pages[0].items.length')
        assert cells(p)==before

    for mode in ('occupied','widget','full','auto','projected'):
        setup(p,mode)
        before=cells(p)
        cut(p)
        neighbours=cells(p)
        originals=p.evaluate('current().items')
        if mode=='widget':
            assert p.evaluate("""()=>{
              const m=pages.children[sheetIndex].firstElementChild.metrics
              return m.widgets.size===1&&m.blocked({x:5*m.stepX,y:m.top+3*m.pitch})
            }""")
        p.keyboard.press('Control+v')
        after=cells(p)
        assert len(after)==len(neighbours)+3
        assert all(after[key]==val for key,val in neighbours.items())
        assert p.evaluate('current().items.filter(x=>x.uid.startsWith("t"))')==originals
        if mode in ('occupied','widget','projected'):
            same_shape(before,after)
        elif mode=='auto':
            assert p.evaluate('current().autoArrange && current().items.every(x=>!x.pos&&!x.desktopCell)')
        else:
            assert after['S0'][1]>max(y for x,y in neighbours.values())
        if mode=='projected':
            # The mixed target and the bookmark links survive a reload.
            p.reload()
            expect(p.locator('body.painted')).to_be_attached()
            p.locator('#pager button').nth(1).click()
            assert cells(p)==after
            assert p.evaluate("""()=>current().items.some(x=>x.uid==='s0'&&x.bookmarkId==='63'&&x.bookmarkSource==='fixture')""")
    assert not errors,errors
    print(target,'Windows desktop cross-page transfer OK')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('targets',nargs='*',default=['edge','extension'])
    args=parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            with isolated(pw,target,args.dist.resolve()) as (ctx,url):
                check(ctx,url,target)
