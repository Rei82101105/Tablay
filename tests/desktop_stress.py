"""Offline stress fixture for large Windows desktops imported from bookmarks.

The draw/arrange timings include a forced layout. Scroll results are real
callback intervals (median, 90th percentile, max), pointer results measure time to
the next frame (down, median move, slowest move, up). Timing is diagnostic
only. Correctness and preserving the mounted shortcuts are test assertions.
"""
import argparse
import json
from pathlib import Path

from directory import ROOT, expect, isolated, open_page, sync_playwright


def measure(p, count):
    p.set_viewport_size(dict(width=1280,height=800))
    stats=p.evaluate("""async count=>{
      await view(true,'tablet')
      Object.assign(state,{snapGrid:false,desktopIconSize:'medium',motion:false,onlineIcons:false,
        bookmarks:false,horizontal:true,iconSpacing:'balanced',showLabels:true,placements:[]})
      const items=Array.from({length:count},(_,i)=>({id:'item'+i,title:'收藏 '+(i+1),url:'https://example.test/'+i}))
      const bar={id:'root',children:[{id:'1',title:'bar',children:items}]}
      const start=performance.now()
      state=Core.syncToolbar(state,bar,TARGET_INDEX,'desktop-test','manual',['tablet']).state
      state.pages.push({uid:'other',items:[]})
      const loaded=performance.now()
      if(!draw())throw Error('Could not save toolbar fixture')
      const sheet=pages.children[0],plane=sheet.firstElementChild
      const paint=plane.offsetHeight
      const mounted=performance.now()
      window.stressNodes=[...plane.children]
      return {count,import_ms:Math.round(loaded-start),draw_ms:Math.round(mounted-loaded),height:paint,
        shortcut_handlers:[plane,...stressNodes.map(el=>el.querySelector('.launch'))]
          .reduce((n,el)=>n+Number(!!el.onclick)+Number(!!el.onpointerdown)+Number(!!el.oncontextmenu),0),
        mounted:stressNodes.length,cols:plane.metrics.cols,config_chars:saved.length}
    }""",count)
    assert stats['mounted']==count and stats['cols']>2,stats

    def inspect():
        result=p.evaluate("""()=>{
          const sheet=pages.children[0],plane=sheet.firstElementChild,m=plane.metrics
          const unique=new Set(),links=new Set()
          let invalid=0
          for(const el of plane.children){
            const pos=m.placed.get(el.item)
            if(!pos||m.atCell.get(m.key(pos))!==el.item||m.tileOf.get(el.item)!==el||
               pos.x<0||pos.y<0||pos.x+m.w>m.width+.01||pos.y+m.h>m.height+.01||
               Math.abs(el.offsetLeft-pos.x)>1||Math.abs(el.offsetTop-pos.y)>1)invalid++
            else unique.add(m.key(pos))
            links.add(el.item.url)
          }
          return [state.page,unique.size,links.size,m.placed.size,invalid,plane.clientWidth===m.width]
        }""")
        assert result==[0,count,count,count,0,True],result

    def action(name,code):
        result=p.evaluate("""()=>{const t=performance.now();"""+code+"""
           void pages.offsetHeight
           const duration=Math.round(performance.now()-t)
           const retained=stressNodes.filter(n=>n.isConnected).length
           window.stressNodes=[...pages.children[0].firstElementChild.children]
           return [duration,retained]}""")
        stats[name+'_ms'],stats[name+'_retained']=result

    inspect()
    # Entering the editor and cancelling a rename must preserve every
    # shortcut and leave both the selection and the stored page untouched.
    before = p.evaluate('saved')
    action('edit', 'organize(true)')
    p.evaluate("stressNodes[0].querySelector('.launch').focus({preventScroll:true})")
    p.keyboard.press('ArrowDown')
    expect(p.locator('#pages .sheet').first.locator('.launch').nth(1)).to_be_focused()
    p.keyboard.press('F2')
    p.locator('.desktopRename').fill('暂存名称')
    p.keyboard.press('Escape')
    p.keyboard.press('Escape')
    assert p.evaluate('!organizing&&!DeskBatch.active()&&!pages.querySelector(".desktopRename")')
    action('finish_edit', 'organize(true);organize(false)')
    assert p.evaluate('saved')==before
    assert stats['shortcut_handlers']==3,stats
    stats['scroll_ms']=p.evaluate("""async()=>{
        // rAF timestamps can predate a long initial layout. Time delivery
        // of these scroll steps, without including the fixture's setup.
        const wait=()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(performance.now())))
        const frames=[]
        const last=pages.scrollHeight-pages.clientHeight
        await wait()
        await wait()
        let start=await wait()
        for(let i=1;i<=30;i++){
           pages.scrollTop=Math.round(i*last/30)
           const tick=await wait()
           frames.push(tick-start)
           start=tick
        }
        const top=$('#pager').getBoundingClientRect().top
        if(!pages.scrollTop||state.page||Math.abs(pages.scrollTop-last)>1)throw Error('workspace changed or scroll stopped early')
        const visible=stressNodes.filter(el=>el.offsetTop+el.offsetHeight>pages.scrollTop)
            .map(el=>el.querySelector('.launch').getBoundingClientRect())
        const rail=$('#pager').getBoundingClientRect()
        if(visible.some(r=>r.bottom>top&&r.left<rail.right&&r.right>rail.left))throw Error('pager overlap')
        pages.scrollTop=0
        await wait()
        frames.sort((a,b)=>a-b)
        return [Math.round(frames[15]),Math.round(frames[27]),Math.round(frames[29])]
    }""")
    # An offscreen shortcut must still bring its editor into view.
    p.evaluate("stressNodes.at(-1).querySelector('.launch').focus({preventScroll:true})")
    p.keyboard.press('F2')
    expect(p.locator('.desktopRename')).to_be_in_viewport(ratio=1)
    p.keyboard.press('Escape')
    p.keyboard.press('Home')
    p.wait_for_timeout(80)
    assert p.evaluate('pages.scrollTop')==0
    p.evaluate("""()=>{
      window.stressEvents=[]
      for(const name of ['pointerdown','pointermove','pointerup'])window.addEventListener(name,event=>{
        const t=performance.now()
        requestAnimationFrame(()=>{
          void pages.offsetHeight
          stressEvents.push([name,performance.now()-t])
        })
      },true)
    }""")

    def timing():
        return p.evaluate("""async()=>{
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
          const times=name=>stressEvents.filter(row=>row[0]===name).map(row=>row[1]).sort((a,b)=>a-b)
          const moves=times('pointermove')
          const result=[times('pointerdown')[0],moves[Math.floor(moves.length/2)],moves.at(-1),times('pointerup')[0]]
          stressEvents.length=0
          return result.map(Math.round)
        }""")

    p.mouse.move(100,5)
    p.mouse.down()
    p.mouse.move(887,463,steps=14)
    p.mouse.up()
    stats['marquee_ms']=timing()
    # Toolbar import restores the search and clock widgets. A mixed
    # selection intentionally cannot be copied or removed as links.
    assert p.evaluate("DeskBatch.active() && DeskBatch.hasWidgets() && pages.querySelectorAll('.batchSelected').length>10")
    p.keyboard.press('Escape')
    a,b=p.evaluate("""()=>[stressNodes[0],stressNodes[4]].map(el=>{
        const r=el.getBoundingClientRect()
        return [r.x+r.width/2,r.y+r.height/2]
    })""")
    p.mouse.move(*a)
    p.mouse.down()
    p.mouse.move(*b,steps=12)
    p.mouse.up()
    stats['swap_ms']=timing()
    assert p.evaluate("""([x,y])=>{
      const r=stressNodes[0].getBoundingClientRect()
      return Math.abs(r.x+r.width/2-x)<1&&Math.abs(r.y+r.height/2-y)<1
    }""",b)
    inspect()
    action('select',"document.body.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyA',key:'a',ctrlKey:true,cancelable:true,bubbles:true}))")
    assert p.evaluate('DeskBatch.selection().length')==count
    action('sync_selection','DeskBatch.sync()')
    assert p.evaluate('DeskBatch.selection().length')==count
    action('cut','DeskClipboard.cutItems(DeskBatch.selection())')
    expect(p.locator('#pages .desktopCut')).to_have_count(count)
    p.keyboard.press('Escape')
    assert p.evaluate('!DeskClipboard.has()&&!DeskBatch.active()')
    expect(p.locator('#pages .desktopCut')).to_have_count(0)
    p.keyboard.press('Control+a')
    assert p.evaluate('DeskBatch.selection().length')==count
    action('clear','DeskBatch.clear()')
    action('tidy','tidyFreeOnce()')
    inspect()
    snapshot=p.evaluate('saved')
    # A resize must not write anything. Real edits, including undo/redo,
    # create new storage revisions even when they restore identical data.
    layout=p.evaluate('configRepository.value(saved)')
    for width,height in [(740,562),(1280,800)]:
        p.set_viewport_size(dict(width=width,height=height))
        p.wait_for_timeout(340)
        inspect()
        assert p.evaluate('saved')==snapshot
    action('auto','setFreeAuto(true)')
    inspect()
    assert p.evaluate('configRepository.value(saved).pages[0].autoArrange')
    action('manual','setFreeAuto(false)')
    inspect()
    assert p.evaluate('configRepository.value(saved)')==layout
    p.keyboard.press('Control+z')
    assert p.evaluate('current().autoArrange')
    p.keyboard.press('Control+y')
    p.evaluate('configRepository.flush()')
    assert p.evaluate('configRepository.value(saved)')==layout
    inspect()
    return stats


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('--counts',nargs='+',type=int,default=[1000])
    parser.add_argument('--target',default='edge')
    args=parser.parse_args()
    with sync_playwright() as pw:
        for count in args.counts:
            with isolated(pw,args.target,args.dist.resolve()) as (ctx,url):
                p,errors=open_page(ctx,url)
                stats=measure(p,count)
                print(json.dumps(stats),flush=True)
                assert not errors,errors
                for key in ['edit','finish_edit','tidy','auto','manual']:
                    assert stats[key+'_retained']==count,key+' remounted shortcuts'
