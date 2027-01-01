"""Offline GIF, video, slides and WebDAV handoff in an isolated Full profile.

The small synthetic movie is silent. Uses ffmpeg just like tab_memory.py.
"""
import argparse
import json
from base64 import b64decode
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

from backup_safety import choose, export
from directory import open_page
from integration import ROOT, isolated, tile_tool
from tile_drag_workflow import seed


def fixtures(folder):
    clips = []
    for ext, params in [('webm', ['-c:v', 'libvpx', '-g', '12']), ('gif', [])]:
        output = folder / ('moving.' + ext)
        subprocess.run(['ffmpeg', '-nostdin', '-loglevel', 'error', '-f', 'lavfi',
                        '-i', 'testsrc2=size=160x96:rate=12:duration=1.5', '-an', '-threads', '1',
                        *params, str(output)], check=True)
        clips.append(output)
    return clips


def stills(page):
    raw = page.evaluate("""()=>['#006f99','#ff3a22','#cc8833'].map(color=>{
        const c=document.createElement('canvas')
        c.width=240;c.height=160
        const g=c.getContext('2d')
        g.fillStyle=color;g.fillRect(0,0,c.width,c.height)
        return c.toDataURL().split(',')[1]
    })""")
    return [dict(name=str(i)+'.png', mimeType='image/png', buffer=b64decode(value))
            for i, value in enumerate(raw)]


def editor(page, files, ready=True):
    tile_tool(page, '添加图片磁贴').click()
    dlg = page.locator('dialog.t-picture-editor[open]')
    dlg.locator('input[type=file]').set_input_files(files)
    if ready:
        expect(dlg.locator('.t-photo-save')).to_be_enabled()
        assert dlg.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    return dlg


def finish(dlg):
    dlg.locator('.t-photo-save').click()
    expect(dlg).to_have_count(0)


def monitor(page):
    page.evaluate("""()=>{
        const create=document.createElement.bind(document),videos=new Set()
        document.createElement=(tag,...args)=>{
          const el=create(tag,...args)
          if(tag==='video')videos.add(el)
          return el
        }
        window.visibleMovies=()=>[...videos].filter(v=>!!v.getAttribute('src')&&!v.paused)
        window.pixel=canvas=>{
          const ctx=canvas.getContext('2d')
          return ctx.getImageData(0,0,canvas.width,canvas.height).data.reduce((s,x)=>s+x,0)
        }
    }""")


def video_check(page, clip):
    dlg = editor(page, clip)
    first = page.locator('.t-photo[data-media=video]').nth(0)
    dlg.locator('input[type=url]').fill('example.org/demo')
    dlg.locator('[aria-label=镜像]').click()
    dlg.locator('[aria-label=缩放]').press('ArrowRight')
    dlg.locator('[aria-label=视频进度]').press('ArrowRight')
    dlg.locator('[aria-label=设为封面]').click()
    expect(dlg.locator('.t-video-line>span')).to_contain_text('封面')
    finish(dlg)
    pin = first.evaluate("el=>el.entry")
    assert pin['kind'] == 'video' and pin['mirror'] and pin['zoom'] == 105, pin
    assert pin['href'] == 'https://example.org/demo' and len(pin['poster']) == 32
    canvas = first.locator('.t-media-frame canvas')
    expect(canvas).to_be_visible()
    before = canvas.evaluate('c=>pixel(c)')
    page.wait_for_function('i=>pixel(document.querySelector(".t-photo canvas"))!==i', arg=before)
    assert page.evaluate("""()=>visibleMovies().length===1&&visibleMovies().every(v=>
                           v.muted&&v.volume===0&&v.loop&&v.playsInline)""")
    dlg = editor(page, clip)
    dlg.locator('[aria-label=悬停播放]').click()
    finish(dlg)
    page.mouse.move(2, 2)
    second = page.locator('.t-photo[data-media=video]').nth(1)
    assert second.evaluate('el=>el.entry.media') == pin['media'], 'duplicate imported video'
    expect(second.locator('img')).to_be_visible()
    second.hover()
    expect(second.locator('canvas')).to_be_visible()
    assert page.evaluate('()=>visibleMovies().length') == 1, 'same clip decoded twice'
    page.wait_for_function("""()=>{
        const c=document.querySelectorAll('.t-photo canvas')
        return c.length===2&&pixel(c[0])===pixel(c[1])
    }""")
    page.mouse.move(2, 2)
    expect(second.locator('img')).to_be_visible()
    # Removing one of the targets must leave the remaining timeline alive.
    second.click(button='right')
    page.locator('.t-menu [aria-label^=移除]').first.click()
    expect(second).to_have_count(0)
    expect(canvas).to_be_visible()
    page.keyboard.press('Control+z')
    expect(second).to_have_count(1)
    expect(canvas).to_be_visible()
    page.wait_for_function('()=>visibleMovies().length===1')
    board = page.locator('.t-board')
    board.evaluate("el=>el.hidden=true")
    page.wait_for_function('()=>visibleMovies().length===0')
    board.evaluate("el=>el.hidden=false")
    page.wait_for_function('()=>visibleMovies().length===1')
    page.evaluate("""()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true})
                         document.dispatchEvent(new Event('visibilitychange'))}""")
    page.wait_for_function('()=>visibleMovies().length===0')
    page.evaluate("""()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))}""")
    page.wait_for_function('()=>visibleMovies().length===1')
    return pin


def covered_check(page, poster):
    page.mouse.move(3, 3)
    page.evaluate("""async poster=>{
        await view(true,'tablet')
        const model=JSON.parse(state.desktopData.tiles)
        const group=model.groups.find(g=>g.pins.some(p=>p.kind==='video'))
        group.live={source:'media',effect:'fade',order:'together',idle:3,
                    media:{card:'imageCard',media:poster}}
        state.desktopData.tiles=JSON.stringify(model)
        await view(true,'tiles')
    }""", poster)
    first = page.locator('.t-photo[data-media=video]').first
    page.wait_for_function('()=>visibleMovies().length===1')
    expect(page.locator('.t-live-hidden[data-media=video]')).to_have_count(2, timeout=6500)
    # Both the playing video and hover poster stay painted behind the group.
    # Losing the frame here would flash when the pointer cancels the back.
    expect(first.locator('canvas')).to_have_count(1)
    page.wait_for_function('()=>visibleMovies().length===0')
    first.hover()
    expect(page.locator('.t-live-hidden[data-media=video]')).to_have_count(0)
    page.wait_for_function('()=>visibleMovies().length===1')
    page.evaluate("""async ()=>{
        await view(true,'tablet')
        const model=JSON.parse(state.desktopData.tiles)
        for(const group of model.groups)delete group.live
        state.desktopData.tiles=JSON.stringify(model)
        await view(true,'tiles')
    }""")
    page.wait_for_function('()=>visibleMovies().length===1')


def artwork(page, clip, gif):
    colors = stills(page)
    dlg = editor(page, [clip, gif], ready=False)
    expect(dlg.locator('[role=status]')).to_contain_text('视频请单独选择')
    expect(dlg.locator('.t-photo-save')).to_be_disabled()
    dlg.locator('input[type=file]').set_input_files(colors)
    expect(dlg.locator('[aria-label=下一张]')).to_be_visible()
    dlg.locator('[aria-label=下一张]').click()
    expect(dlg.locator('.t-slides-line>span')).to_have_text('2 / 3')
    dlg.locator('[aria-label=设为首张]').click()
    delay = dlg.locator('input[type=number]')
    delay.fill('1')
    dlg.locator('.t-photo-save').click()
    expect(dlg.locator('[role=status]')).to_contain_text('间隔')
    delay.fill('2')
    finish(dlg)
    flow = page.locator('.t-photo[data-media=slides]')
    img = flow.locator('img')
    expect(img).to_be_visible()
    pin = flow.evaluate('el=>el.entry')
    assert pin['interval'] == 2 and len(pin['slides']) == 2
    first = img.get_attribute('src')
    expect(img).not_to_have_attribute('src', first, timeout=5000)
    dlg = editor(page, gif)
    dlg.locator('[aria-label=悬停播放]').click()
    finish(dlg)
    page.mouse.move(3, 3)
    animated = page.locator('.t-photo[data-media=animated]')
    expect(animated.locator('canvas')).to_be_visible()
    animated.hover()
    expect(animated.locator('img')).to_be_visible()
    image = animated.locator('img')
    initial = image.screenshot()
    assert any(image.screenshot() != initial for _ in range(8)), 'GIF did not animate'
    page.mouse.move(3, 3)
    expect(animated.locator('canvas')).to_be_visible()


def sync_check(page, pin):
    assert page.evaluate("""async pin=>{
      const sync=Core.adapters.find(a=>a.id==='tiles').tileMediaSync()
      const old=await sync.read(pin.media),cover=await sync.read(pin.poster)
      const files=new Map()
      for(const id of sync.records(state.desktopData))files.set('tile:'+id,await sync.read(id))
      const valid=await sync.validateTypes(state.desktopData,files)
      if(valid.size!==files.size)return false
      files.set('tile:'+pin.poster,old)
      try{await sync.validateTypes(state.desktopData,files);return false}catch{}
      const repeat=await sync.stage(pin.media,old)
      if(repeat.id!==pin.media)return false
      await repeat.cancel()
      const collision=await sync.stage(pin.media,cover)
      if(collision.id===pin.media||!(await sync.read(collision.id)).type.startsWith('image/'))return false
      await collision.cancel()
      try{await sync.read(collision.id);return false}catch{}
      const fake=new Blob(['<script>1</script>'],{type:'video/webm'})
      try{await sync.stage('c'.repeat(32),fake);return false}catch{}
      return (await sync.read(pin.media)).size===old.size
    }""", pin)


def round_trip(page):
    data = export(page)
    values = data['tilePictures']
    assert len(values) == 7, len(values)  # clip, two posters, GIF, three slides
    assert any(v.startswith('data:video/webm;') for v in values.values())
    assert any(v.startswith('data:image/gif;') for v in values.values())
    assert 'base64,' not in data['desktopData']['tiles']
    choose(page, data)
    page.click('#apply')
    expect(page.locator('#modal')).to_be_hidden()
    page.evaluate('closeStudio()')
    pins = [p for group in json.loads(page.evaluate('state.desktopData.tiles'))['groups']
            for p in group['pins'] if p.get('card') == 'imageCard']
    refs = {p['media'] for p in pins}
    refs.update(p['poster'] for p in pins if 'poster' in p)
    for p in pins:
        refs.update(p.get('slides', []))
    assert len(refs) == len(values) and not refs.intersection(values)
    page.reload()
    expect(page.locator('.t-photo[data-media=video]')).to_have_count(2)
    expect(page.locator('.t-photo[data-media=video] canvas').first).to_be_visible()
    expect(page.locator('.t-photo[data-media=animated] canvas')).to_be_visible()
    expect(page.locator('.t-photo[data-media=slides] img')).to_be_visible()
    expect(page.locator('style.t-editor-sheet')).to_have_count(0)
    assert not page.evaluate("""performance.getEntriesByType('resource').some(
        e=>e.name.endsWith('/plugins/tiles/editors.js'))""")


def run(pw, target, dist, clip, gif):
    with isolated(pw, target, dist) as (ctx, url):
        page, errors = open_page(ctx, url)
        page.set_default_timeout(6000)
        page.set_viewport_size({'width': 1440, 'height': 1150})
        seed(page, True)
        monitor(page)
        video = video_check(page, clip)
        print(target, 'video, cover, hover, shared timeline and visibility OK', flush=True)
        covered_check(page, video['poster'])
        print(target, 'group cover suspends and restores individual movies OK', flush=True)
        artwork(page, clip, gif)
        print(target, 'animated GIF, slideshow and crop OK', flush=True)
        sync_check(page, video)
        round_trip(page)
        assert not errors, errors
        print(target, 'collision, rollback, export, remap, restored playback OK', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('targets', nargs='*', default=['edge', 'extension'])
    args = parser.parse_args()
    with TemporaryDirectory() as folder, sync_playwright() as pw:
        files = fixtures(Path(folder))
        for target in args.targets:
            run(pw, target, args.dist.resolve(), *files)
