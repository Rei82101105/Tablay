"""Check real, already decoded tile pixels on every animation frame during edits."""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from directory import open_page
from integration import ROOT, isolated
from tile_drag_workflow import pin, rename, settle
from tile_standby import seed_media
from tile_virtual_cards import frames, populate, scroll_folder


def mount(page, motion):
    populate(page)
    seed_media(page)
    page.emulate_media(reduced_motion='no-preference' if motion else 'reduce')
    page.evaluate("""motion=>{
      state.motion=motion
      const key='tiles-'+Core.siteSource(state,'tiles')
      const model=JSON.parse(state.desktopData[key]),pins=model.groups[1].pins
      model.groups[1].pins=[...pins.filter(p=>p.media),...pins.filter(p=>!p.media)]
      state.desktopData={...state.desktopData,[key]:JSON.stringify(model)}
      if(!draw())throw Error('could not save fixture')
    }""", motion)
    page.evaluate("""()=>{
      const pixel=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
      const verified=new WeakSet(),seen=new Set()
      function artwork(mark){
        const el=mark?.querySelector('canvas,img')
        if(!el||el.closest('.pendingIcon'))return false
        if(el.localName==='img'?!el.complete||!el.naturalWidth:!el.width||!el.height)return false
        if(!verified.has(el)){
          pixel.clearRect(0,0,1,1)
          pixel.drawImage(el,0,0,1,1)
          if(String(pixel.getImageData(0,0,1,1).data)!=='51,102,153,255')return false
          verified.add(el)
        }
        return true
      }
      function visible(){
        const cells=new Map()
        for(const b of document.querySelectorAll('.t-board .t-pin')){
          const r=(b.querySelector('.t-mark')||b).getBoundingClientRect()
          if(r.top>=innerHeight||r.bottom<=0)continue
          const site=b.site
          if(site?.items){
            const preview=b.querySelectorAll('.t-mark i')
            for(const [i,cell] of preview.entries())cells.set(site.uid+':'+i,artwork(cell))
          }else if(site)cells.set(site.uid,artwork(b))
          else if(b.entry?.media)cells.set(b.entry.media,artwork(b))
          else if(b.entry?.card==='searchCard')cells.set('search',!!b.querySelector('input')&&!!b.querySelector('button svg'))
        }
        return cells
      }
      window.checkTiles={
        ready(){
          const cells=visible()
          return cells.size>=3&&[...cells.values()].every(Boolean)
        },
        start(anchor){
          const keys=visible()
          for(const key of keys.keys())seen.add(key)
          const report=this.report={watch:keys.size,frames:0,missing:0,blank:0}
          const sample=()=>{
            report.frames++
            const now=visible()
            // The edited tile may intentionally leave. Check every survivor,
            // plus known sites as soon as an undo brings them back.
            for(const [key,ok] of now)if(seen.has(key)&&!ok){
              report.blank++
              report.first??=[...document.querySelectorAll('.t-pin')].find(b=>key.startsWith(b.site?.uid||b.entry?.media||'-'))?.title||key
            }
            if(anchor&&!now.has(anchor))report.missing++
            this.frame=requestAnimationFrame(sample)
          }
          sample()
        },
        stop(){cancelAnimationFrame(this.frame);return this.report}
      }
    }""")
    expect(page.locator('.t-photo img')).to_have_count(4)


def action(page, name, label):
    pin(page, name).click(button='right')
    page.locator(f'.t-menu [aria-label="{label}"]').click()


def edit_picture(page, measure):
    # A decorative image becomes a linked button. Only its presentation
    # changes, so keep the loaded source even when the button is replaced.
    photo = page.locator('.t-board .t-photo').first
    image = photo.locator('img')
    expect(photo).to_be_in_viewport()
    expect(image).to_have_js_property('naturalWidth', 960)
    media = photo.evaluate('el=>el.entry.media')
    src = image.get_attribute('src')
    assert src and src.startswith('blob:')
    href = 'https://image.example/'
    photo.click(button='right')
    page.locator('.t-menu [aria-label=编辑图片磁贴]').click()
    dialog = page.locator('.t-picture-editor')
    dialog.locator('[aria-label=完整显示]').click()
    dialog.locator('input[type=url]').fill(href)
    save = dialog.locator('.t-photo-save')
    # Check the commit itself, too. An IndexedDB read can finish before
    # the next animation frame on a fast machine.
    save.evaluate("""el=>el.addEventListener('click',()=>{
      const img=document.querySelector('.t-board .t-photo img')
      checkTiles.saved=[img?.getAttribute('src'),img?.naturalWidth]
    },{once:true})""")

    def verify(fit, link):
        assert photo.evaluate('el=>[el.entry.media,el.entry.fit,el.entry.href]') == [media, fit, link]
        expect(image).to_have_css('object-fit', fit)
        assert image.get_attribute('src') == src

    measure('edit picture fit and link', save.click, media=media)
    expect(dialog).to_have_count(0)
    assert page.evaluate('checkTiles.saved') == [src, 960]
    verify('contain', href)
    measure('undo picture edit', lambda: page.keyboard.press('Control+z'), media=media)
    verify('cover', None)


def exercise(page, motion):
    mount(page, motion)
    total = 0
    checks = 0

    def measure(label, commit, anchor=None, *, media=None):
        nonlocal total, checks
        page.wait_for_function('()=>checkTiles.ready()')
        uid = pin(page, anchor).evaluate('el=>el.site.uid') if anchor else media
        page.evaluate('uid=>checkTiles.start(uid)', uid)
        commit()
        frames(page)
        settle(page)
        frames(page)
        report = page.evaluate('checkTiles.stop()')
        assert report['frames'] >= 6 and not report['missing'] and not report['blank'], (label, report)
        total += report['frames']
        checks += 1

    def undo():
        page.keyboard.press('Control+z')

    edit_picture(page, measure)
    measure('rename', lambda: rename(page, pin(page, 'S0-2'), 'Renamed'))
    expect(pin(page, 'Renamed')).to_be_visible()
    measure('undo rename', undo)
    measure('unpin', lambda: action(page, 'S0-2', '从“开始”屏幕取消固定'))
    expect(pin(page, 'S0-2')).to_have_count(0)
    measure('undo unpin', undo)
    expect(pin(page, 'S0-2')).to_be_visible()
    measure('new group', lambda: action(page, 'S0-3', '移到新分组'))
    measure('undo move', undo)
    pin(page, 'Folder').click()
    settle(page)
    measure('child rename', lambda: rename(page, pin(page, 'C-1'), 'Renamed'))
    measure('undo child rename', undo)
    measure('remove preview child', lambda: action(page, 'C-2', '从文件夹移除'), 'C-3')
    expect(pin(page, 'C-2')).to_have_count(0)
    measure('undo child removal', undo, 'C-3')
    expect(pin(page, 'C-2')).to_be_visible()

    # The folder supplies almost the entire scroll height. An intermediate
    # board without its open child grid would clamp scrollTop to zero.
    page.evaluate("""()=>{
      const key='tiles-'+Core.siteSource(state,'tiles')
      const model=JSON.parse(state.desktopData[key])
      model.groups=[{name:'Only',lane:0,pins:[model.groups[0].pins[1]]}]
      model.lanes=1
      state.desktopData={...state.desktopData,[key]:JSON.stringify(model)}
      if(!draw())throw Error('could not save single group')
    }""")
    pin(page, 'Folder').click()
    settle(page)
    scroll_folder(page, .5)
    expect(pin(page, 'C-174')).to_be_in_viewport()
    top = page.locator('.t-scroll').evaluate('el=>el.scrollTop')
    measure('deep rename', lambda: rename(page, pin(page, 'C-173'), 'Deep'), 'C-174')
    measure('deep undo', undo, 'C-174')
    measure('deep removal', lambda: action(page, 'C-173', '从文件夹移除'), 'C-174')
    expect(pin(page, 'C-173')).to_have_count(0)
    measure('deep undo removal', undo, 'C-174')
    assert page.locator('.t-scroll').evaluate('el=>el.scrollTop') == top
    expect(pin(page, 'C-173')).to_be_in_viewport()
    print(f'{checks} edits, {total} frames, motion={motion}', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('targets', nargs='*', default=['edge', 'extension'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            with isolated(pw, target, args.dist.resolve()) as (ctx, url):
                page, errors = open_page(ctx, url)
                exercise(page, target == 'edge')
                assert not errors, errors
