"""Pointer tracking and cancellation in the picture crop and workshop previews."""
import argparse
from base64 import b64decode
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from directory import open_page
from integration import ROOT, isolated, tile_tool
from tile_drag_workflow import center, seed
from tile_workshop import RING, start


def crop_gestures(page):
    tile_tool(page, '添加图片磁贴').click()
    dialog = page.locator('dialog.t-picture-editor')
    raw = page.evaluate("""()=>{
      const c=document.createElement('canvas'),g=c.getContext('2d')
      c.width=960
      c.height=480
      g.fillStyle='#0a6978'
      g.fillRect(0,0,480,480)
      g.fillStyle='#e1caa1'
      g.fillRect(480,0,480,480)
      return c.toDataURL().split(',')[1]
    }""")
    dialog.locator('input[type=file]').set_input_files(
        dict(name='two.png', mimeType='image/png', buffer=b64decode(raw)))
    expect(dialog.locator('.t-photo-save')).to_be_enabled()
    dialog.locator('button[data-size=tall]').click()
    crop = dialog.locator('.t-crop')
    extra = crop.evaluate('c=>2*c.clientHeight-c.clientWidth')
    x, y = center(crop)

    def offset():
        return extra*crop.evaluate('c=>parseFloat(c.firstElementChild.style.objectPosition)')/100

    original = offset()
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x+1, y)
    assert abs(offset()-original+1)<.1
    edge = x+extra/2+75
    page.mouse.move(edge, y)
    assert offset() == 0
    page.mouse.move(edge-7, y)
    assert abs(offset()-7)<.1, offset()
    page.keyboard.press('Escape')
    page.mouse.up()
    expect(dialog).to_be_visible()
    assert offset() == original
    expect(dialog.get_by_role('button', name='居中')).to_be_disabled()

    crop.evaluate("c=>c.addEventListener('pointerdown',e=>c.pointer=e.pointerId,{once:true})")
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x-33, y)
    crop.dispatch_event('pointercancel', dict(pointerId=52))
    assert abs(offset()-original-33)<.1
    crop.evaluate("c=>c.dispatchEvent(new PointerEvent('pointercancel',{pointerId:c.pointer}))")
    page.mouse.move(x-48, y)
    page.mouse.up()
    assert offset() == original
    crop.press('ArrowLeft')
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x+30, y)
    page.mouse.up()
    expected = round(52-3000/extra)
    assert abs(offset()-expected*extra/100)<.1
    dialog.locator('.t-photo-save').click()
    expect(dialog).to_have_count(0)
    assert page.locator('.t-board .t-photo').evaluate('el=>el.entry.fx') == expected


def workshop_ranges(page):
    workshop = start(page)
    size = workshop.locator('#size')
    preview = workshop.locator('#preview img')
    # Wait for the entry transition to finish before reusing track coordinates
    # across several complete gestures.
    size.hover()
    initial = size.input_value()
    image = preview.element_handle()
    rect = size.bounding_box()
    y = rect['y']+rect['height']/2
    x = rect['x']+14
    end = rect['x']+rect['width']-14
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(end, y, steps=8)
    assert size.input_value() != initial
    expect(workshop.locator('#ratio')).to_have_text(size.input_value()+'%')
    assert preview.evaluate('(el,old)=>old===el', image)
    for sample in (preview, workshop.locator('.card.focused img')):
        scale, clipped = sample.evaluate("""el=>{
          const style=getComputedStyle(el)
          return [+style.scale,style.clipPath!=='none']
        }""")
        assert abs(scale-int(size.input_value())/int(initial))<.001 and clipped
    page.keyboard.press('Escape')
    page.mouse.up()
    expect(size).to_have_value(initial)
    expect(workshop.locator('#ratio')).to_have_text(initial+'%')
    expect(workshop.locator('.picked')).to_have_count(0)
    expect(workshop.locator('#undo')).to_be_disabled()
    expect(workshop.locator('.sizing')).to_have_count(0)
    image.dispose()

    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(end, y, steps=8)
    page.mouse.up()
    expect(workshop.locator('.picked')).to_have_count(1)
    expect(workshop.locator('#undo')).to_be_enabled()
    page.keyboard.press('Control+z')
    expect(size).to_have_value(initial)
    expect(workshop.locator('.picked')).to_have_count(0)
    expect(workshop.locator('#undo')).to_be_disabled()

    # Pausing on a threshold can finish a trace. Cancelling that gesture must
    # still preserve the original artwork, selection and the previous history.
    workshop.locator('#image').set_input_files(dict(name='ring.svg', mimeType='image/svg+xml', buffer=RING))
    expect(workshop.locator('#method')).to_have_text('图片描摹')
    workshop.locator('#deselect').click()
    source = preview.get_attribute('src')
    cut = workshop.locator('#cut')
    cut.hover()
    initial = cut.input_value()
    point = cut.bounding_box()
    page.mouse.move(point['x']+18, point['y']+point['height']/2)
    page.mouse.down()
    page.wait_for_timeout(170)
    assert cut.input_value() != initial
    page.keyboard.press('Escape')
    page.mouse.up()
    expect(cut).to_have_value(initial)
    expect(workshop.locator('#threshold')).to_have_text(initial)
    expect(workshop.locator('#method')).to_have_text('图片描摹')
    expect(workshop.locator('.picked')).to_have_count(0)
    assert preview.get_attribute('src') == source
    # Passing back through the start is a no-op. A later release after two
    # pauses commits a single trace, so one undo must undo the whole drag.
    mid_x = point['x']+point['width']/2
    mid_y = point['y']+point['height']/2
    page.mouse.move(mid_x, mid_y)
    page.mouse.down()
    page.mouse.move(mid_x+30, mid_y)
    page.mouse.move(mid_x, mid_y)
    page.mouse.up()
    expect(cut).to_have_value(initial)
    expect(workshop.locator('.picked')).to_have_count(0)
    page.mouse.down()
    for dx in (25, -30):
        page.mouse.move(mid_x+dx, mid_y)
        page.wait_for_timeout(170)
    changed = cut.input_value()
    page.mouse.up()
    expect(cut).to_have_value(changed)
    expect(workshop.locator('#method')).to_have_text('矢量描摹')
    expect(workshop.locator('.picked')).to_have_count(1)
    page.keyboard.press('Control+z')
    expect(cut).to_have_value(initial)
    expect(workshop.locator('.picked')).to_have_count(0)
    page.keyboard.press('Control+z')
    expect(workshop.locator('#tracing')).to_be_hidden()
    workshop.locator('#close').click()


def check(ctx, url):
    page, errors = open_page(ctx, url)
    page.set_viewport_size(dict(width=1500, height=890))
    seed(page, True)
    crop_gestures(page)
    workshop_ranges(page)
    assert not errors, errors
    page.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('targets', nargs='*')
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets or ['edge']:
            with isolated(pw, target, args.dist.resolve()) as (ctx, url):
                check(ctx, url)
            print(target, 'tile editor gestures OK')
