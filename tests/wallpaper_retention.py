"""Offline extension checks for media ownership during recovery, preview and switching."""
import argparse
import base64
from pathlib import Path

from accent_wallpaper import image, movie
from directory import ROOT, expect, open_page, sync_playwright
from wallpaper_local import wait


def choose(page, color):
    old = page.evaluate('state.wall || null')
    page.evaluate("settings('home')")
    image(page, color)
    wait(page, 's=>state.wall && state.wall!==s && PaperMedia.record && PaperMedia.current===state.wall', old)
    page.click('#studioClose')
    return page.evaluate('state.wall')


def retained(page, key):
    return page.evaluate("async id=>!!(await paperStorage('get',id))", key)


def retired(page, key):
    assert page.evaluate("""async id=>{
      const deadline=performance.now()+4000
      while(await paperStorage('get',id)){
        if(performance.now()>deadline)return false
        await new Promise(r=>setTimeout(r,30))
      }
      return true
    }""", key), 'retired wallpaper still stored'


def recovery(page):
    first = choose(page, '#456789')
    second = choose(page, '#993377')
    assert page.evaluate("id=>JSON.parse(configStore.previous()).wall===id", first)
    assert retained(page, first) and retained(page, second)
    page.evaluate("localStorage.setItem(configStore.key,'{')")
    page.reload()
    wait(page, "ready&&(!state.wall||PaperMedia.record?.blob)")
    assert page.evaluate("state.wall") == first
    expect(page.locator('#photo')).to_be_visible()
    return first


def across_tabs(page, ctx, url, first):
    other, errors = ctx.new_page(), []
    other.on('pageerror', lambda error: errors.append(str(error)))
    try:
        other.goto(url)
        expect(other.locator('#photo')).to_be_visible()
        # An open dialog legitimately delays cross-tab synchronization.
        other.click('#engine', button='right')
        expect(other.locator('#modal')).to_be_visible()
        page.bring_to_front()
        second = choose(page, '#309970')
        page.reload()
        expect(page.locator('#photo')).to_be_visible()
        third = choose(page, '#2288ff')
        assert page.evaluate("id=>JSON.parse(configStore.previous()).wall===id", second)
        assert other.evaluate("id=>PaperMedia.current===id", first)
        assert all(retained(page, key) for key in [first, second, third])
        other.bring_to_front()
        other.keyboard.press('Escape')
        wait(other, 's=>PaperMedia.current===s&&PaperMedia.record?.blob', third)
        retired(page, first)
        assert not errors, errors
    finally:
        other.close()
    page.bring_to_front()
    page.evaluate("settings('home')")
    page.click('[data-mode=mango]')
    retired(page, second)
    assert retained(page, third)
    page.click('[data-mode=silver]')
    retired(page, third)


def interrupted_project(page):
    # A real silent video in this temporary profile's private file system.
    page.evaluate("settings('wallengine')")
    page.evaluate("""async encoded=>{
      const root=await navigator.storage.getDirectory()
      const dir=await root.getDirectoryHandle('Colors',{create:true})
      async function write(name,content){
        const file=await dir.getFileHandle(name,{create:true}),stream=await file.createWritable()
        await stream.write(content);await stream.close()
      }
      await write('project.json',JSON.stringify({type:'video',file:'clip.webm',title:'Colors'}))
      await write('clip.webm',Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)))
      window.showDirectoryPicker=async()=>dir
    }""", base64.b64encode(movie()).decode())
    page.click('#wallProject')
    tile = page.locator('#weGrid .weTile').filter(has_text='Colors')
    expect(tile).to_be_visible()
    page.evaluate("""()=>{
      const decode=HTMLImageElement.prototype.decode
      HTMLImageElement.prototype.decode=async function(){
        HTMLImageElement.prototype.decode=decode
        await decode.call(this)
        await new Promise(resolve=>window.finishPoster=resolve)
      }
    }""")
    tile.click()
    wait(page, "typeof finishPoster==='function'")
    expect(page.locator('.wePlayer.weOn')).to_be_visible()
    page.evaluate("settings('home')")
    page.click('[data-mode=mango]')
    expect(page.locator('.wePlayer')).to_have_count(0, timeout=1500)
    page.evaluate("finishPoster()")
    wait(page, "PaperMedia.current==='preset:mango'")
    assert page.evaluate("!state.wall&&!PaperMedia.record&&!document.querySelector('.weOn')")


def check(pw, name, dist):
    lite = name.startswith('lite-')
    browser = name.removeprefix('lite-')
    ext = (dist/'lite' if lite else dist)/browser
    if not (ext/'manifest.json').is_file():
        raise ValueError('Build the extension first')
    edge = browser == 'edge'
    url = 'edge://newtab/' if edge else 'chrome://newtab/'
    with pw.chromium.launch_persistent_context(
        '', headless=True, channel='msedge' if edge else 'chromium', offline=True, reduced_motion='reduce',
        args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}']
    ) as ctx:
        page, errors = open_page(ctx, url)
        across_tabs(page, ctx, url, recovery(page))
        if not lite:
            interrupted_project(page)
        assert not errors, errors
    print(name, 'wallpaper retention and switching OK', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('targets', nargs='*')
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets or ['edge', 'lite-edge']:
            check(pw, target, args.dist.resolve())
