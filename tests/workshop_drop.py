"""Real file drops in a disposable workshop, including interrupted reads."""
from base64 import b64encode
from io import BytesIO
import json
import sys
from zipfile import ZIP_DEFLATED, ZipFile

from tile_workshop import ROOT, RING, art, expect, isolated, open_page, start, sync_playwright


def kit(*pairs):
    items = [dict(host=host, brand='github', size=44, background=bg) for host, bg in pairs]
    return json.dumps(dict(format='tablay-tile-assets-v1', items=items)).encode()


def fixtures():
    archive = BytesIO()
    with ZipFile(archive, 'w', compression=ZIP_DEFLATED) as z:
        z.writestr('tiles.json', kit(('one.test', '#356580'), ('www.two.test', '#112233')))
    return [
        ('故障.json', 'application/json', b'bad'),
        ('收藏夹.HTML', 'text/html', ('<a href="https://www.one.test/order">同域</a>'
                                  '<a href="https://other.test">书签</a>').encode()),
        ('素材包.ZIP', 'application/zip', archive.getvalue()),
        ('第二批.JsOn', 'application/json', kit(('two.test', '#8899AA'), ('three.test', '#101010'))),
    ]


def drop(w, files, target='.workbench'):
    w.locator(target).evaluate("""(el,files)=>{
      const transfer=new DataTransfer()
      for(const [name,type,raw] of files){
        transfer.items.add(new File([Uint8Array.from(atob(raw),c=>c.charCodeAt(0))],name,{type}))
      }
      const event=new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer})
      if(el.dispatchEvent(event))throw Error('Drop was not handled')
    }""", [(name, mime, b64encode(raw).decode()) for name, mime, raw in files])


def ready(w):
    expect(w.locator('.workbench')).not_to_have_attribute('aria-busy', 'true')


def mixed(p):
    files = fixtures()
    w = start(p)
    before = w.locator('.card').count()
    for batch, color in [(files, '#112233'), (files[::-1], '#8899AA')]:
        drop(w, batch)
        ready(w)
        expect(w.locator('.card')).to_have_count(before + 4)
        expect(w.locator('#notice')).to_contain_text('跳过')
        for host, bg in [('one.test', '#356580'), ('two.test', color), ('three.test', '#101010')]:
            expect(w.locator(f'[aria-label="选择 {host}"]')).to_be_checked()
            w.locator(f'[aria-label="编辑 {host}"]').click()
            assert w.locator('#hex').input_value().upper() == bg
        expect(w.locator('[aria-label="编辑 other.test"]')).to_have_count(1)
        w.locator('#undo').click()
        expect(w.locator('.card')).to_have_count(before)
        expect(w.locator('.picked')).to_have_count(0)
        expect(w.locator('#undo')).to_be_disabled()
    w.locator('#close').click()


def targeted(p):
    w = start(p)
    picture = ('测试.SVG', 'image/svg+xml', RING)
    target = '[aria-label="编辑 youtube.com"]'
    w.locator('[aria-label="编辑 github.com"]').click()
    for files in [[picture, picture], [picture, fixtures()[2]], [fixtures()[2], picture]]:
        drop(w, files, target)
        ready(w)
        expect(w.locator('#notice')).to_be_visible()
        expect(w.locator('.picked')).to_have_count(0)
        expect(w.locator('#undo')).to_be_disabled()
    drop(w, [picture], target)
    ready(w)
    expect(w.locator('.picked')).to_have_count(1)
    expect(w.locator('[aria-label="选择 youtube.com"]')).to_be_checked()
    expect(w.locator('[aria-label="选择 github.com"]')).not_to_be_checked()
    expect(w.locator(target)).to_have_attribute('aria-pressed', 'true')
    expect(w.locator('#method')).to_contain_text('描摹')
    w.locator('#undo').click()
    expect(w.locator('.picked')).to_have_count(0)
    w.locator('#close').click()


def pending_color(p):
    picture = ('ring.svg', 'image/svg+xml', RING)
    for host, color in [('youtube.com', '123456'), ('github.com', '123456'), ('youtube.com', 'oops')]:
        w = start(p)
        field = w.locator('#hex')
        original = field.input_value()
        field.fill(color)
        drop(w, [picture], f'[aria-label="编辑 {host}"]')
        ready(w)
        expect(w.locator('#method')).to_have_text('图片描摹')
        expect(w.locator(f'[aria-label="选择 {host}"]')).to_be_checked()
        if host == 'github.com':
            expect(field).to_have_value('#123456')
        # One undo restores the dropped mark. A valid color belongs to the
        # original domain and has a separate undo, even for a same-card drop.
        p.keyboard.press('Control+z')
        expect(w.locator('#method')).not_to_have_text('图片描摹')
        if color == '123456':
            expect(w.locator('.picked')).to_have_count(1)
            expect(w.locator('[aria-label="选择 github.com"]')).to_be_checked()
            w.locator('[aria-label="编辑 github.com"]').click()
            expect(field).to_have_value('#123456')
            p.keyboard.press('Control+z')
            expect(field).to_have_value(original)
        expect(w.locator('.picked')).to_have_count(0)
        expect(w.locator('#undo')).to_be_disabled()
        w.locator('#close').click()


def color_history(p):
    # A misdirected Ctrl+Z would undo this saved desktop edit and remount
    # the entire desktop, discarding the open workshop in the process.
    w = start(p)
    w.locator('#apply').click()
    expect(w).not_to_be_visible()
    saved = art(p)
    assert saved
    w = start(p)
    field = w.locator('#hex')
    original = field.input_value()
    # Native text undo must not pin the suggested color as a custom swatch.
    field.focus()
    field.press('Control+a')
    field.press('9')
    field.press('Control+z')
    expect(field).to_have_value(original)
    field.press('Enter')
    expect(w.locator('.picked')).to_have_count(0)
    expect(w.locator('#undo')).to_be_disabled()
    for color in ('123456', 'ABC'):
        field.fill(color)
        field.press('Enter')
    p.keyboard.press('Control+z')
    expect(field).to_have_value('#123456')
    p.keyboard.press('Control+z')
    expect(field).to_have_value(original)
    p.keyboard.press('Control+z')
    expect(w).to_be_visible()
    p.keyboard.press('Control+y')
    expect(field).to_have_value('#123456')
    field.fill('987654')
    field.press('Escape')
    expect(field).to_have_value('#123456')
    p.keyboard.press('Control+z')
    expect(field).to_have_value(original)
    w.locator('#redo').click()
    expect(field).to_have_value('#123456')
    w.locator('#undo').click()
    p.keyboard.press('Control+y')
    expect(field).to_have_value('#123456')
    assert art(p) == saved
    w.locator('#close').click()
    expect(w).not_to_be_visible()
    p.keyboard.press('Control+z')
    assert not art(p)


def interrupted(p):
    w = start(p)
    w.locator('#notice').evaluate("""el=>{
      window.beforeClose=el
      const original=File.prototype.text
      File.prototype.text=function(){
        if(this.name!=='slow.json')return original.call(this)
        File.prototype.text=original
        return new Promise(resolve=>window.finishDrop=()=>resolve('broken JSON'))
      }
    }""")
    drop(w, [('slow.json', 'application/json', b'bad'), fixtures()[3]])
    p.wait_for_function("typeof finishDrop==='function'")
    w.locator('#close').click()
    w = start(p)
    assert p.evaluate("""async()=>{
      const text=beforeClose.textContent
      finishDrop()
      await new Promise(requestAnimationFrame)
      await new Promise(requestAnimationFrame)
      return beforeClose.textContent===text
    }""")
    expect(w.locator('#notice')).to_be_hidden()
    expect(w.locator('[aria-label="编辑 three.test"]')).to_have_count(0)
    expect(w.locator('.picked')).to_have_count(0)
    w.locator('#close').click()


def run(pw, target):
    with isolated(pw, target, ROOT / 'dist') as (ctx, url):
        p, errors = open_page(ctx, url)
        p.evaluate("async()=>{state.motion=false;Core.setEnabled(state,'tiles',true);await view(true,'tiles');draw()}")
        mixed(p)
        targeted(p)
        pending_color(p)
        color_history(p)
        interrupted(p)
        assert not art(p) and not errors, errors
        print(target, 'workshop mixed drops, targeted image, undo and cancellation OK', flush=True)


if __name__ == '__main__':
    with sync_playwright() as pw:
        for platform in sys.argv[1:] or ['edge', 'extension', 'via']:
            run(pw, platform)
