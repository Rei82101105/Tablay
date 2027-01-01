"""Compare windowed tile geometry with the original grid layout, offline."""
import argparse
from pathlib import Path

from directory import open_page, sync_playwright
from integration import ROOT, isolated
from tile_standby import geometry, visibility
from tile_virtual_cards import frames, populate


def exercise(page):
    populate(page)
    page.evaluate("""()=>{
      const key='tiles-'+Core.siteSource(state,'tiles')
      const model=JSON.parse(state.desktopData[key])
      // In each lane two tall grids use compact tracks. The middle one
      // retains mixed sizes, so a shift above it also moves its next header.
      model.groups=model.groups.flatMap(({lane,pins})=>
        [pins.slice(0,145),pins.slice(145,185),pins.slice(185)].map((rows,i)=>({
          lane,name:'Group '+lane+'-'+i,pins:i===1?rows:
            rows.map(({uid},j)=>({uid,size:j===1?'m':j%10?'full':'strip'}))
        })))
      state.desktopData[key]=JSON.stringify(model)
      if(!draw())throw Error('Grid fixture not saved')
    }""")
    for width, columns in ((911,2),(397,1)):
        page.set_viewport_size(dict(width=width,height=631))
        frames(page)
        result=page.evaluate("""async()=>{
          const board=document.querySelector('.t-board'),s=board.parentElement
          const first=board.querySelector('.t-grid')
          const last=board.lastElementChild.lastElementChild.group.pins.at(-1).uid
          const pitch=parseFloat(board.closest('.tileHome').style.getPropertyValue('--step'))+4
          // Apply the reference in the same frame and to the same DOM.
          // Never compare against another run's icon load or scroll timing.
          const reference=document.createElement('style')
          reference.textContent=`
            .tileHome.t-dense .t-book-group>.t-head{content-visibility:visible;overflow-clip-margin:0}
            .tileHome.t-dense .t-grid:empty:not([hidden]){display:grid}
            .tileHome .t-head .t-grip{display:grid;place-items:center}
            .tileHome .t-mark:not(.is-folder),.tileHome .t-mark i,
            .tileHome .t-mark :is(.siteLetter,.pendingIcon){
              display:grid;place-items:center;justify-content:normal
            }`
          const measure=()=>{
            const visible=[],boxes=[s.scrollHeight,s.scrollTop]
            for(const el of board.querySelectorAll(
              '.t-head,.t-grip,.t-grid,.t-pin,.t-mark,.t-mark i,.t-mark :is(img,canvas,.siteLetter,.pendingIcon)')){
              const r=el.getBoundingClientRect()
              boxes.push(r.x,r.y,r.width,r.height)
              if(el.entry&&r.bottom>0&&r.top<innerHeight)visible.push(el.entry.uid)
            }
            return {boxes,visible}
          }
          const height=s.scrollHeight
          for(const fraction of [0,.5,.96,.25,.78,1,.04,.75,.45,.51,.48,1,0]){
            s.scrollTop=fraction*(height-s.clientHeight)
            await new Promise(requestAnimationFrame)
            const live=measure()
            board.closest('.tileHome').append(reference)
            const old=measure()
            reference.remove()
            const delta=Math.max(...live.boxes.map((n,i)=>Math.abs(n-old.boxes[i])))
            if(!live.visible.length||live.visible.join()!==old.visible.join()||
               delta>1||Math.abs(s.scrollHeight-height)>1)
              throw Error('Grid changed at '+innerWidth+'px, scroll '+fraction+
                ', max delta '+delta+', height '+height+' -> '+s.scrollHeight)
            if(fraction===1){
              if(!live.visible.includes(last))throw Error('Last pin missing after jump')
              if(!first.matches(':empty')||!first.style.gridTemplateRows)
                throw Error('Expected a previously mounted, now empty compact grid')
            }
          }
          const folder=first.querySelector('.t-mark.is-folder')
          if(!folder||getComputedStyle(folder).display!=='grid')throw Error('Missing folder mosaic')
          return [board.childElementCount,pitch]
        }""")
        assert result[0]==columns, (width,result)
        if columns==2:
            assert not float(result[1]).is_integer(), result
        before=geometry(page)
        visibility(page,'sleep')
        assert geometry(page)==before
        visibility(page,'wake')
        assert geometry(page)==before


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('targets',nargs='*')
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    args=parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets or ['edge']:
            with isolated(pw,target,args.dist.resolve()) as (context,url):
                page,errors=open_page(context,url)
                exercise(page)
                assert not errors, errors
                print(target,'tile grid and rapid jump geometry OK')
