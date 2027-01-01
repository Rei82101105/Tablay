"""Real desktop idle, cancellation and preview checks on offline synthetic sites."""
import argparse
import subprocess
from base64 import b64decode, b64encode
from tempfile import TemporaryDirectory
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from directory import open_page
from integration import ROOT, arrange_tiles, isolated

SEED = """async () => {
 await view(true,'tablet')
 Core.setEnabled(state,'tiles',true)
 Object.assign(state,{engine:'bing',onlineIcons:false,suggestSource:'local',motion:true,
  seconds:false,tileDesktopPinned:true,page:0})
 delete state.home
 const sites=Array.from({length:16},(_,i)=>({name:'Test '+i,url:'https://example.org/'+i,uid:Core.uid()}))
 state.pages=[{name:'Demo',uid:Core.uid(),items:sites}]
 state.desktopData={tiles:JSON.stringify({auto:false,size:96,columns:4,lanes:2,searchCard:'off',timeCard:'off',
  groups:['Atlas','Boreal'].map((name,i)=>({name,lane:i,pins:sites.slice(i*8,i*8+8).map(({uid},j)=>
    ({uid,size:j<4?'m':j===4?'w':j===7?'full':'m'}))}))})}
 draw()
 await view(true,'tiles')
}"""


def panel(p):
    section = p.locator('.t-section').first
    section.locator('.t-header').first.click(button='right')
    p.locator('.t-menu [aria-label=动态磁贴]').first.click()
    return p.locator('dialog.t-live-editor[open]')


def pixels(p, cells):
    # Read the actual composite. A style assertion alone will miss a mask
    # that clips all tiles, changes the wallpaper coordinates or covers gaps.
    boxes=[cell.bounding_box() for cell in cells]
    points=[[round(box['x']+box['width']/2),round(box['y']+box['height']/2)] for box in boxes]
    data=b64encode(p.screenshot()).decode()
    return p.evaluate("""async ([png,points])=>{
      const image=new Image()
      image.src='data:image/png;base64,'+png
      await image.decode()
      const c=document.createElement('canvas')
      c.width=image.naturalWidth;c.height=image.naturalHeight
      const ctx=c.getContext('2d')
      ctx.drawImage(image,0,0)
      return points.map(([x,y])=>[...ctx.getImageData(x,y,1,1).data].slice(0,3))
    }""",[data,points])


def select(dlg, file):
    dlg.locator('[aria-label=媒体拼图]').click()
    dlg.locator('.t-live-info button').click()
    editor=dlg.page.locator('.t-picture-editor[open]')
    editor.locator('input[type=file]').set_input_files(file)
    editor.locator('.t-photo-save').click()
    expect(dlg.page.locator('.t-picture-editor')).to_have_count(0)
    expect(dlg.locator('.t-live-demo')).to_be_enabled()


def preview(dlg, section):
    dlg.locator('.t-live-demo').click()
    expect(section.locator('.t-live-layer.is-ready')).to_have_count(1)


def finish_preview(dlg):
    dlg.page.keyboard.press('Escape')
    expect(dlg).to_be_visible()
    expect(dlg.page.locator('.t-live-layer')).to_have_count(0)


def check_media(p,a):
    dlg=panel(p)
    image=p.evaluate("""()=>{
      const c=document.createElement('canvas')
      c.width=400;c.height=300
      const g=c.getContext('2d')
      g.fillStyle='#00a622';g.fillRect(0,0,200,300)
      g.fillStyle='#3333ff';g.fillRect(200,0,200,300)
      return c.toDataURL().split(',')[1]
    }""")
    select(dlg,dict(name='halves.png',mimeType='image/png',buffer=b64decode(image)))
    preview(dlg,a)
    expect(a.locator('.t-live-layer .t-media-frame')).to_have_count(1)
    first,last=pixels(p,[a.locator('.t-pin').nth(i) for i in [0,3]])
    assert first[1]>150 and last[2]>235, (first,last)
    finish_preview(dlg)
    dlg.locator('.t-live-save').click()
    expect(dlg).to_have_count(0)
    assert a.evaluate("s=>s.group.live.source==='media'")
    p.reload()
    expect(a).to_be_visible()
    assert a.evaluate("s=>s.group.live.source==='media'")
    p.mouse.move(2,2)
    expect(a.locator('.t-live-layer.is-ready')).to_have_count(1,timeout=6200)
    a.locator('.t-pin').first.hover()
    expect(a.locator('.t-live-layer')).to_have_count(0)
    # A draft must never enter the shared layout or retain an active movie
    # when the user exits the parent without saving.
    with TemporaryDirectory() as folder:
        video=Path(folder)/'group.webm'
        subprocess.run(['ffmpeg','-nostdin','-loglevel','error','-f','lavfi','-i',
                        'testsrc2=size=192x144:rate=12:duration=1.5','-an','-threads','1',
                        '-c:v','libvpx',str(video)],check=True)
        p.evaluate("""()=>{
          const create=document.createElement.bind(document),movies=[]
          document.createElement=(name,...args)=>{
            const el=create(name,...args)
            if(name==='video')movies.push(el)
            return el
          }
          window.playing=()=>movies.filter(v=>!!v.getAttribute('src')&&!v.paused)
        }""")
        dlg=panel(p)
        select(dlg,video)
        preview(dlg,a)
        expect(a.locator('.t-live-layer canvas')).to_have_count(1)
        assert p.evaluate("playing().length===1&&playing()[0].muted&&playing()[0].loop")
        finish_preview(dlg)
        p.wait_for_function('!playing().length')
        dlg.locator('[aria-label=取消]').click()
        expect(dlg).to_have_count(0)
        assert a.evaluate('s=>!s.group.live.media.kind')
        p.wait_for_function("""()=>new Promise(resolve=>{
          const req=indexedDB.open('tablay.tile-pictures.v1')
          req.onsuccess=()=>{
            const db=req.result,c=db.transaction('images').objectStore('images').count()
            c.onsuccess=()=>resolve(c.result===1)
            db.close()
          }
        })""")


def large_idle_page(p):
    p.mouse.move(2,2)
    p.evaluate("""async()=>{
      await view(true,'tablet')
      state.windowsSettings=true
      syncMaterial()
      const items=Array.from({length:5000},(_,i)=>({name:'Test '+i,url:'https://example.org/'+i,uid:Core.uid()}))
      state.pages=[{name:'Demo',uid:Core.uid(),items}]
      state.desktopData={tiles:JSON.stringify({auto:false,size:96,columns:4,lanes:2,glass:'clear',
        searchCard:'off',timeCard:'off',groups:['Atlas','Boreal'].map((name,i)=>({
          name,lane:i,pins:items.slice(i*2500,i*2500+2500).map(({uid})=>({uid,size:'m'})),
          live:{source:'wallpaper',effect:'cube',order:'together',idle:3,hold:3,loop:!i}
        }))})}
      draw()
      await view(true,'tiles')
    }""")
    expect(p.locator('html')).to_have_attribute('data-ui','windows')
    expect(p.locator('.t-live-layer.is-ready')).to_have_count(2,timeout=7500)
    expect(p.locator('.t-live-wash')).to_have_count(1)
    assert 0<p.locator('.t-live-hidden').count()<120
    assert p.locator('.t-pin').count()<500
    assert p.locator('.t-live-wash').evaluate('el=>getComputedStyle(el).backdropFilter!=="none"')
    a,b=p.locator('.t-section').all()
    expect(a.locator('.t-live-layer')).to_have_count(0,timeout=4200)
    expect(b.locator('.t-live-layer.is-ready')).to_have_count(1)
    p.evaluate("""()=>{
      Object.defineProperty(document,'hidden',{configurable:true,value:true})
      document.dispatchEvent(new Event('visibilitychange'))
      document.dispatchEvent(new Event('freeze'))
    }""")
    expect(p.locator('.t-live-layer,.t-live-wash,.t-live-hidden')).to_have_count(0)
    p.emulate_media(reduced_motion='reduce')
    p.evaluate("""()=>{
      delete document.hidden
      document.dispatchEvent(new Event('visibilitychange'))
    }""")
    p.wait_for_timeout(3550)
    expect(p.locator('.t-live-layer')).to_have_count(0)
    p.emulate_media(reduced_motion='no-preference')
    expect(p.locator('.t-live-layer.is-ready')).to_have_count(2,timeout=6200)
    p.locator('.t-scroll').evaluate('e=>e.scrollTop=e.scrollHeight/2')
    expect(p.locator('.t-live-layer,.t-live-wash,.t-live-hidden')).to_have_count(0)
    expect(p.locator('.t-live-layer.is-ready')).to_have_count(2,timeout=6200)
    scroll=p.locator('.t-scroll')
    top=scroll.evaluate('s=>s.scrollTop')
    # The first visible tile may be clipped. Firefox scrolls it into view
    # before locator.hover(), which intentionally cancels both animations.
    # Exercise a pointer move on a visible tile without generating a scroll.
    cells=a.locator('.t-live-hidden')
    tile=cells.nth(cells.count()//2).bounding_box()
    p.mouse.move(tile['x']+tile['width']/2,tile['y']+tile['height']/2)
    expect(a.locator('.t-live-layer')).to_have_count(0)
    expect(b.locator('.t-live-layer.is-ready')).to_have_count(1)
    assert scroll.evaluate('s=>s.scrollTop')==top
    p.locator('.t-rail [aria-label=全部网站]').click()
    expect(p.locator('.t-live-layer,.t-live-hidden,.t-live-wash')).to_have_count(0)
    p.keyboard.press('Escape')
    expect(a).to_be_visible()
    assert abs(scroll.evaluate('s=>s.scrollTop')-top)<=1
    expect(p.locator('.t-live-layer')).to_have_count(0)
    assert p.evaluate('!desktopSession.busy()')
    arrange_tiles(p)
    assert p.evaluate('desktopSession.busy()')
    p.wait_for_timeout(3250)
    expect(p.locator('.t-live-layer')).to_have_count(0)
    p.keyboard.press('Escape')
    assert p.evaluate('!desktopSession.busy()')


def touch(browser,url):
    ctx=browser.new_context(viewport={'width':390,'height':760},has_touch=True,offline=True)
    p,errors=open_page(ctx,url)
    p.evaluate(SEED)
    dlg=panel(p)
    dlg.locator('[aria-label=闲置]').fill('3')
    dlg.locator('[role=switch]').check()
    dlg.locator('[aria-label=停留]').fill('30')
    assert dlg.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
    dlg.locator('.t-live-save').tap()
    a=p.locator('.t-section').first
    expect(a.locator('.t-live-layer.is-ready')).to_have_count(1,timeout=6400)
    pin=a.locator('.t-pin').first
    pin.evaluate("""e=>{
      window.taps=0
      e.addEventListener('click',event=>{
         event.stopImmediatePropagation();event.preventDefault();window.taps++
      },true)
    }""")
    pin.tap()
    expect(a.locator('.t-live-layer')).to_have_count(0)
    assert p.evaluate('taps')==0
    pin.tap()
    assert p.evaluate('taps')==1
    assert not errors,errors
    ctx.close()


def run(ctx, url):
    p,errors=open_page(ctx,url)
    p.emulate_media(reduced_motion='no-preference')
    p.evaluate(SEED)
    expect(p.locator('.t-section')).to_have_count(2)
    p.evaluate("""()=>{
      const board=document.querySelector('.tileHome'),red=document.createElement('div')
      red.style.cssText='position:absolute;inset:0;background:#ff0000'
      board.before(red)
    }""")
    a,b=p.locator('.t-section').all()
    cell=a.locator('.t-pin').first
    assert a.evaluate('s=>!s.group.live')
    dlg=panel(p)
    preview(dlg,a)
    color=pixels(p,[cell])[0]
    assert color[0]>=245 and max(color[1:])<=5,color
    finish_preview(dlg)
    for effect in ['left','right','up','down','flip','blinds','fade']:
        dlg.locator('[value='+effect+']').click()
        preview(dlg,a)
        finish_preview(dlg)
    dlg.locator('[value=cube]').click()
    dlg.locator('[value=sequence]').click()
    dlg.locator('[aria-label=闲置]').fill('2')
    dlg.locator('.t-live-save').click()
    expect(dlg.locator('[role=status]')).to_contain_text('1800')
    dlg.locator('[aria-label=闲置]').fill('3')
    dlg.locator('.t-live-save').click()
    p.mouse.move(2,2)
    expect(dlg).to_have_count(0)
    assert a.evaluate("s=>s.group.live.idle===3&&s.group.live.order==='sequence'")
    expect(a.locator('.t-live-layer.is-ready')).to_have_count(1,timeout=6200)
    expect(b.locator('.t-live-hidden')).to_have_count(0)
    cell.hover()
    expect(p.locator('.t-live-layer,.t-live-hidden,.t-live-open')).to_have_count(0)
    assert cell.evaluate("e=>getComputedStyle(e).opacity")=='1'
    p.mouse.move(2,2)
    expect(a.locator('.t-live-front').first).to_be_attached(timeout=5000)
    p.keyboard.press('ArrowRight')
    expect(p.locator('.t-live-layer,.t-live-front,.t-live-hidden')).to_have_count(0)
    p.wait_for_timeout(1300)
    expect(p.locator('.t-live-layer')).to_have_count(0)
    check_media(p,a)
    a.locator('.t-live-action').click()
    assert p.evaluate('desktopSession.busy()')
    dlg=p.locator('dialog.t-live-editor[open]')
    dlg.locator('.t-live-off').click()
    expect(dlg).to_have_count(0)
    assert a.evaluate('s=>!s.group.live')
    large_idle_page(p)
    assert not errors,errors


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('targets',nargs='*')
    args=parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets or ['edge','extension']:
            with isolated(pw,target,args.dist.resolve()) as (ctx,url):
                run(ctx,url)
                if target=='edge':
                    touch(ctx.browser,url)
            print(target, 'idle wallpaper, eight effects, media, preview and loop, standby, recovery and 5k virtualization passed')
