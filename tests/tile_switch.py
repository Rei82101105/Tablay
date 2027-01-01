"""Check Win10 pinned ↔ all-sites transitions without relying on wall-clock sleeps."""
import sys

from playwright.sync_api import sync_playwright
from directory import open_page
from integration import ROOT, isolated


def check(ctx, url):
    p, errors = open_page(ctx, url)
    p.emulate_media(reduced_motion='no-preference')
    p.evaluate("""async()=>{
      await view(true,'tablet')
      state.motion=true
      Core.setEnabled(state,'tiles',true)
      const items=Array.from({length:240},(_,i)=>({uid:Core.uid(),name:'Alpha '+i,url:'https://test.example/'+i}))
      state.pages=[{uid:Core.uid(),items}]
      const pins=items.map(x=>({uid:x.uid,size:'m'}))
      state.desktopData={tiles:JSON.stringify({columns:4,size:100,auto:false,timeCard:'off',searchCard:'off',
          groups:[{name:'测试',pins:pins.slice(0,120)},{name:'其它',pins:pins.slice(120)}]})}
      await view(true,'tiles')
      const el=s=>document.querySelector('.tileHome '+s)
      const board=el('.t-board'),library=el('.t-catalog'),rail=el('.t-rail'),search=el('.t-catalog input')
      const all=()=>el('[aria-label=全部网站]').click(),pinned=()=>el('[aria-label=已固定]').click()
      const anim=node=>node.getAnimations({subtree:true})
      function check(ok,reason){if(!ok)throw Error(reason)}
      // Seek the real effects mid-flight, including their stagger, on a long list.
      function probe(view,selector){
        const nodes=[...view.querySelectorAll(selector)]
        const shown=nodes.filter(node=>node.getAnimations().length)
        check(shown.length>2&&shown.length<nodes.length,'visible count '+[selector,shown.length,nodes.length])
        const first=shown[0],last=shown.at(-1)
        const delay=node=>node.getAnimations()[0].effect.getTiming().delay
        check(delay(last)>delay(first),'upper rows must lead')
        const active=anim(view)
        function sample(t){
          for(const a of active){a.pause();a.currentTime=t}
          return [first.getBoundingClientRect().top,Number(getComputedStyle(first).opacity)]
        }
        const [y0,o0]=sample(0),[y1,o1]=sample(55),[y2,o2]=sample(180),[end]=sample(450)
        check(o0===0&&o1>0&&o1<1&&o2===1,'fade must finish before translation')
        check(y0>y1&&y1>y2&&y2>end&&Math.abs(y0-end-40)<1,'rise and settle')
        // Changing the selected button tints its background without moving the rail.
        check(anim(rail).every(a=>a.transitionProperty==='background-color' &&
            a.effect.target.matches('button')),'rail must remain stationary')
      }
      // All visible tiles expand from one screen-space pivot, lower rows
      // getting a head start. The backdrop and Start rail never zoom.
      const visible=[...board.querySelectorAll('.t-pin')].filter(n=>n.getAnimations().length)
      const opening=anim(board)
      check(visible.length>4&&visible.length<240,'animate only the visible tiles '+visible.length)
      check(!anim(rail).length&&!document.querySelector('#extras').getAnimations().length,'stationary rail and wash')
      const first=visible[0],last=visible.at(-1)
      const sample=t=>{
        for(const a of opening){a.pause();a.currentTime=t}
        return [first.getBoundingClientRect(),last.getBoundingClientRect(),Number(getComputedStyle(first).opacity)]
      }
      const [start,bottom,alpha]=sample(0),[early,,opaque]=sample(42),[late]=sample(165),[end,base]=sample(340)
      const ratio=start.width/end.width
      check(ratio>.937&&ratio<.966&&bottom.width/base.width>ratio,'lower row must be further along')
      check(alpha>.45&&alpha<1&&opaque===1,'quick leading fade '+[alpha,opaque])
      check(start.left>early.left&&early.left>late.left&&late.left>end.left,'opening direction and deceleration')
      check(Math.abs(start.left-(innerWidth/2+(end.left-innerWidth/2)*ratio))<1,'horizontal origin')
      check(Math.abs(start.top-(innerHeight/2+(end.top-innerHeight/2)*ratio))<1,'vertical origin')
      check(Math.abs(early.width/end.width-.969)<.009&&Math.abs(late.width/end.width-.994)<.004,'opening trajectory')
      all()
      probe(library,'.t-row')
      pinned()
      check(!anim(library).length,'stale list animation')
      probe(board,'.t-pin')
      all();pinned();all()
      check(board.hidden&&!library.hidden&&!anim(board).length,'rapid switch')
      if(matchMedia('(pointer:fine)').matches)check(document.activeElement===search,'search focus')
      search.value='Alpha 22'
      search.dispatchEvent(new Event('input'))
      check(!anim(library).length&&library.querySelectorAll('.t-row').length===11,'input interrupts motion')
      pinned();all()
      el('.t-initial').click()
      check(!anim(library).length&&!el('.t-alphabet').hidden,'alphabet interrupts motion')
      pinned();all()
      search.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))
      check(!anim(library).length,'pointer interrupts motion')
      pinned();pinned()
      check(!anim(board).length,'same view')
      state.motion=false
      all()
      check(!anim(library).length,'disabled in settings')
    }""")
    p.emulate_media(reduced_motion='reduce')
    assert p.evaluate("""()=>{
      state.motion=true
      document.querySelector('.t-rail [aria-label=已固定]').click()
      return !document.querySelector('.t-scroll').getAnimations({subtree:true}).length
    }"""), 'reduced motion'
    for reduced in (True,False):
        p.emulate_media(reduced_motion='reduce' if reduced else 'no-preference')
        assert p.evaluate("""async reduced=>{
          await view(false)
          state.motion=reduced
          await view(true,'tiles')
          return !document.querySelector('.t-board').getAnimations({subtree:true}).length
        }""", reduced), 'opening honors reduced motion and settings'
    # Seek the actual exit in the middle of its animation, then reverse it.
    # Keep the ScrollView and the button alive, including on a touch viewport.
    p.emulate_media(reduced_motion='no-preference')
    p.evaluate("""async()=>{
      state.motion=true
      const button=document.querySelector('#tileStart')
      const panes=button.querySelector('.startPanes')
      const root=document.querySelector('.tileHome')
      const scroller=root.querySelector('.t-scroll')
      function check(ok,label){if(!ok)throw Error(label)}
      const width=panes.getBoundingClientRect().width
      const left=button.getBoundingClientRect().left
      pulseTileStart()
      const press=panes.getAnimations()[0]
      function seek(a,t){a.pause();a.currentTime=t}
      seek(press,90)
      check(Math.abs(panes.getBoundingClientRect().width/width-.82)<.01,'start press')
      seek(press,320)
      check(panes.getBoundingClientRect().width>width,'start rebound')
      pulseTileStart()
      check(press.playState==='idle','previous feedback must stop on repeated input')
      await Promise.all(panes.getAnimations().map(a=>a.finished))
      check(Math.abs(panes.getBoundingClientRect().width-width)<.1,'settled icon')
      // The last pin starts far outside the viewport. Its deferred caption
      // and icon must appear without changing the scroll range or hit area.
      const last=root.querySelector('.t-pin[aria-label="Alpha 239"]')
      const height=scroller.scrollHeight
      last.scrollIntoView({block:'center',behavior:'instant'})
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
      const y=scroller.scrollTop,r=last.getBoundingClientRect()
      check(y>0&&scroller.scrollHeight===height,'stable long layout')
      check(last.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)),'last hit area')
      check(last.querySelector('.t-label').offsetHeight&&last.querySelector('.t-mark').offsetWidth,'last caption and icon')
      const closing=view(false)
      const fade=root.getAnimations()[0],zoom=scroller.getAnimations()[0]
      check(root.inert&&fade&&zoom&&requestedStyleId()==='minimal','exit starts')
      seek(fade,60)
      seek(zoom,60)
      const alpha=Number(getComputedStyle(root).opacity)
      const scale=new DOMMatrix(getComputedStyle(scroller).transform).a
      check(alpha>0&&alpha<1&&scale>.96&&scale<1,'fade and contract')
      check(button.getBoundingClientRect().left===left&&!button.inert,'stationary switch')
      await view(true,'tiles')
      await closing
      check(root.isConnected&&!root.inert&&currentStyleId()==='tiles','reverse exit')
      check(scroller.scrollTop===y&&document.querySelector('#tileStart')===button,'preserve scroll and button')
      check(!root.getAnimations().length&&!scroller.getAnimations().length,'clear reversed animations')
      const all=root.querySelector('[aria-label=全部网站]')
      all.click()
      root.querySelector('.t-initial').click()
      const alphabet=root.querySelector('.t-alphabet')
      const exit=view(false)
      check(!alphabet.hidden&&alphabet.getAnimations().length,'alphabet exit')
      await exit
      check(!root.isConnected&&currentStyleId()==='minimal'&&button.isConnected,'finish exit')
    }""")
    for reduced in (True, False):
        p.emulate_media(reduced_motion='reduce' if reduced else 'no-preference')
        assert p.evaluate("""async reduced=>{
          state.motion=reduced
          await view(true,'tiles')
          const root=document.querySelector('.tileHome')
          pulseTileStart()
          const pending=view(false)
          const instant=!root.inert&&!root.getAnimations().length&&
            !document.querySelector('#tileStart .startPanes').getAnimations().length
          await pending
          return instant&&currentStyleId()==='minimal'
        }""", reduced), 'exit and icon respect both motion preferences'
    assert not errors, errors
    p.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'via']:
            with isolated(pw, 'edge' if target == 'via' else target, ROOT / 'dist') as (context, url):
                if target == 'via':
                    touch = context.browser.new_context(viewport=dict(width=390, height=844), has_touch=True, offline=True)
                    check(touch, (ROOT / 'dist/via/Tablay.html').as_uri())
                    touch.close()
                else:
                    check(context, url)
            print(target, 'tile switch OK')
