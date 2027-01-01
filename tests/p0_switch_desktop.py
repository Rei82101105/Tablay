"""Inspect real exit frames while switching from the desktop to minimal mode."""
import argparse
from pathlib import Path

from directory import ROOT, expect, isolated, open_page, sync_playwright


def prepare(p):
    p.emulate_media(reduced_motion='no-preference')
    p.evaluate("""async()=>{
      state.motion=false
      await view(true,'tablet')
      const uid=Core.uid()
      Object.assign(state,{snapGrid:false,page:0,onlineIcons:false,iconStyle:'soft',
        desktopIconSize:'medium',hiddenWidgets:['minimal.clock'],brand:{mode:'google',x:50,y:20,size:72},
        pages:[{uid,items:slots([site('GitHub','github.com'),site('Bilibili','bilibili.com'),site('YouTube','youtube.com')])}],
        placements:[{uid:Core.uid(),type:'clock',x:50,y:16,page:uid,part:0,timeSize:60,dateSize:14},
          {uid:Core.uid(),type:'search',x:50,y:34,page:uid,part:0,searchWidth:540,searchHeight:44}]})
      draw()
      state.motion=true;UIMotion.sync()
      await Promise.all([...document.querySelectorAll('#pages img')].map(i=>i.decode()))
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
    }""")
    expect(p.locator('#brand')).to_be_hidden()
    expect(p.locator('#clock')).to_be_visible()
    # Allow the extension's first-run initialization to finish before
    # measuring real intermediate frames on a loaded test machine.
    p.wait_for_timeout(660)


def run(p):
    prepare(p)
    frames = p.evaluate("""async()=>{
      const board=document.querySelector('#extras'),glyph=document.querySelector('#pages .glyph')
      const logo=document.querySelector('#brand')
      const snapshot=()=>{
        const s=getComputedStyle(glyph),r=glyph.getBoundingClientRect(),b=getComputedStyle(board)
        return [b.display==='none'||b.visibility==='hidden'?0:+b.opacity,
         logo.hidden?0:+getComputedStyle(logo).opacity,
         s.backgroundColor,r.left,r.top,r.width,r.height]
      }
      const frames=[snapshot()]
      await view(false)
      frames.push(snapshot())
      const until=performance.now()+2500
      do{
        await new Promise(requestAnimationFrame)
        const row=snapshot()
        frames.push(row)
        if(!row[0]&&row[1]===1)break
      }while(performance.now()<until)
      return frames
    }""")
    visible=[row for row in frames if row[0]>.001]
    bad=[row for row in visible if row[2:]!=frames[0][2:] or row[1]>.001]
    print('exit frames',len(visible),'start',frames[0],'first change',frames[1],
          'issues',len(bad),bad[:1],flush=True)
    assert frames[-1][:2]==[0,1] and not bad
    if p.evaluate("CSS.supports('transition-behavior:allow-discrete')"):
        assert any(0<row[0]<1 for row in visible)
    expect(p.locator('#brand')).to_be_visible()
    assert p.evaluate("!document.body.classList.contains('windowsDesktop')")
    assert p.evaluate("""async()=>{
      const wait=()=>new Promise(requestAnimationFrame)
      for(let i=0;i<4;i++){await view(true,'tablet');await wait();await view(false);await wait()}
      await view(true,'tablet')
      await new Promise(done=>setTimeout(done,380))
      const b=document.querySelector('#extras')
      return document.body.classList.contains('windowsDesktop')&&getComputedStyle(b).opacity==='1'&&
       !b.inert&&document.querySelector('#brand').hidden&&document.querySelectorAll('#pages .app').length===3&&
       getComputedStyle(document.querySelector('#pages .glyph')).backgroundColor==='rgba(0, 0, 0, 0)'
    }""")
    p.emulate_media(reduced_motion='reduce')
    assert p.evaluate("""async()=>{
      await view(false)
      const b=document.querySelector('#brand'),e=document.querySelector('#extras')
      return !b.hidden&&getComputedStyle(b).opacity==='1'&&getComputedStyle(e).display==='none'&&
        !b.getAnimations().length&&!document.body.classList.contains('windowsDesktop')
    }""")


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('targets',nargs='*',default=['edge'])
    args=parser.parse_args()
    with sync_playwright() as pw:
        for name in args.targets:
            with isolated(pw,name,args.dist.resolve()) as (ctx,url):
                page,errors=open_page(ctx,url)
                run(page)
                assert not errors,errors
                print(name,'desktop exit, reversals and reduced motion OK',flush=True)
