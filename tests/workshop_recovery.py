"""Use an isolated profile to verify editable, reversible workshop sessions."""
import sys
from tile_workshop import ROOT, RING, art, expect, isolated, open_page, start, sync_playwright
from workshop_drop import drop, fixtures, ready


def seed(p):
    p.evaluate("""async()=>{
      state.motion=false
      Core.setEnabled(state,'tiles',true)
      await view(true,'tiles')
      draw()
    }""")


def edits(w):
    w.locator('[aria-label="编辑 youtube.com"]').click()
    w.locator('#hex').fill('067B6D')
    w.locator('#hex').press('Enter')


def resume(p):
    """Closing the workbench cannot lose the output of a trace or publish it."""
    w=start(p)
    edits(w)
    w.locator('[aria-label="编辑 github.com"]').click()
    w.locator('#image').set_input_files(dict(name='ring.svg',mimeType='image/svg+xml',buffer=RING))
    expect(w.locator('#method')).to_have_text('图片描摹')
    image=w.locator('#preview img').get_attribute('src')
    p.keyboard.press('Escape')
    expect(w).not_to_be_visible()
    assert not art(p)
    w=start(p)
    expect(w.locator('.picked')).to_have_count(0)
    w.get_by_role('button',name='继续草稿').click()
    expect(w.locator('.picked')).to_have_count(2)
    expect(w.locator('#preview img')).to_have_attribute('src',image)
    expect(w.locator('#original')).to_be_hidden()
    w.locator('#undo').click()
    expect(w.locator('.picked')).to_have_count(0)
    expect(w.locator('#resume')).to_be_visible()
    # Undo a restore and close without making a new edit. The draft must
    # still be recoverable when the workshop opens again.
    w.locator('#close').click()
    w=start(p)
    w.locator('#resume').click()
    expect(w.locator('#preview img')).to_have_attribute('src',image)
    w.locator('#undo').click()
    w.locator('#redo').click()
    expect(w.locator('#resume')).to_be_hidden()
    expect(w.locator('#preview img')).to_have_attribute('src',image)
    w.locator('#apply').click()
    expect(w).not_to_be_visible()
    items=art(p)['items']
    assert items['youtube.com']['bg']=='#067B6D' and items['github.com']['layers']
    w=start(p)
    expect(w.get_by_role('button',name='继续草稿')).not_to_be_visible()
    w.locator('#close').click()
    p.keyboard.press('Control+z')
    assert not art(p)


def discard(p):
    """A discarded edit must not reappear, even in the same tab."""
    w=start(p)
    edits(w)
    w.locator('#close').click()
    w=start(p)
    w.get_by_role('button',name='丢弃草稿').click()
    expect(w.get_by_role('button',name='继续草稿')).not_to_be_visible()
    expect(w.locator('#undo')).to_be_enabled()
    p.keyboard.press('Control+z')
    expect(w.locator('#resume')).to_be_visible()
    w.locator('#redo').click()
    expect(w.locator('#resume')).to_be_hidden()
    w.locator('#close').click()
    w=start(p)
    expect(w.get_by_role('button',name='继续草稿')).not_to_be_visible()
    edits(w)
    w.locator('#close').click()
    p.reload()
    p.wait_for_function('ready')
    seed(p)
    w=start(p)
    expect(w.get_by_role('button',name='继续草稿')).not_to_be_visible()
    assert not art(p)
    w.locator('#close').click()


def pasted(p):
    """The rejected entries alone should stay editable after a partial import."""
    w=start(p)
    w.locator('#import').click()
    urls=w.locator('#urls')
    urls.fill("https://one.test/private?query=redact 拒绝这一条\nhttps://two.test www.one.test")
    w.locator('#add').click()
    expect(w.locator('[aria-label="编辑 one.test"]')).to_have_count(1)
    expect(w.locator('[aria-label="编辑 two.test"]')).to_have_count(1)
    expect(urls).to_have_value('拒绝这一条')
    expect(urls).to_be_focused()
    assert 'redact' not in w.inner_text()
    urls.fill('three.test')
    urls.press('Control+Enter')
    expect(w.locator('#imports')).to_be_hidden()
    expect(w.locator('[aria-label="编辑 three.test"]')).to_be_focused()
    w.locator('#undo').click()
    expect(w.locator('[aria-label="编辑 three.test"]')).to_have_count(0)
    expect(w.locator('[aria-label="编辑 one.test"]')).to_have_count(1)
    w.locator('#close').click()


def mixed(p):
    """One unreadable file must be identifiable after a successful batch."""
    w=start(p)
    drop(w,fixtures())
    ready(w)
    expect(w.locator('[aria-label="选择 one.test"]')).to_be_checked()
    expect(w.get_by_text('故障.json',exact=True)).to_be_visible()
    expect(w.locator('#notice')).to_contain_text('跳过')
    # Import feedback must not cover the automatic-brand toggle.
    notice=w.locator('#notice').bounding_box()
    toggle=w.locator('#auto').bounding_box()
    assert notice['y']+notice['height']<=toggle['y'] or notice['y']>=toggle['y']+toggle['height'],(notice,toggle)
    w.locator('#hideImport').click()
    w.locator('#import').click()
    expect(w.get_by_text('故障.json',exact=True)).to_be_visible()
    w.locator('#close').click()


def locate_error(p):
    """After leaving a failed trace the applied selection can be repaired."""
    w=start(p)
    w.locator('#image').set_input_files(dict(name='ring.svg',mimeType='image/svg+xml',buffer=RING))
    expect(w.locator('#method')).to_have_text('图片描摹')
    w.locator('#mode').select_option('light')
    expect(w.locator('#method.error')).to_be_visible()
    w.locator('#filter').fill('youtube')
    expect(w.locator('[aria-label="编辑 github.com"]')).not_to_be_visible()
    expect(w.locator('#apply')).to_be_disabled()
    w.get_by_role('button',name='查看描摹失败的图标').click()
    expect(w.locator('#domain')).to_contain_text('github.com')
    w.locator('#mode').select_option('alpha')
    expect(w.locator('#apply')).to_be_enabled()
    expect(w.get_by_role('button',name='查看描摹失败的图标')).not_to_be_visible()
    w.locator('#close').click()


def cancel_import(p):
    """Cancel between two files. A late read must not replace a newer import."""
    w=start(p)
    edits(w)
    p.evaluate("""()=>{
      const read=File.prototype.text
      File.prototype.text=function(){
        if(this.name!=='slow.json')return read.call(this)
        File.prototype.text=read
        return new Promise(resolve=>window.endOldRead=()=>resolve(read.call(this)))
      }
    }""")
    files=fixtures()
    drop(w,[files[1],('slow.json',*files[3][1:])])
    p.wait_for_function("typeof endOldRead==='function'")
    w.get_by_role('button',name='取消导入').click()
    ready(w)
    expect(w.locator('[aria-label="编辑 other.test"]')).to_have_count(0)
    expect(w.locator('#hex')).to_have_value('#067B6D')
    drop(w,[files[2]])
    ready(w)
    expect(w.locator('[aria-label="编辑 one.test"]')).to_have_count(1)
    p.evaluate("async()=>{endOldRead();await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame)}")
    expect(w.locator('[aria-label="编辑 three.test"]')).to_have_count(0)
    expect(w.locator('[aria-label="选择 youtube.com"]')).to_be_checked()
    w.locator('#close').click()


def cancel_export(p):
    """Cancellation during rasterization leaves the chosen batch intact."""
    w=start(p)
    w.locator('#all').check()
    before=w.locator('.picked').count()
    downloads=[]
    p.on('download',lambda x:downloads.append(x.suggested_filename))
    p.evaluate("""()=>{
      const decode=HTMLImageElement.prototype.decode
      HTMLImageElement.prototype.decode=function(){
        HTMLImageElement.prototype.decode=decode
        return new Promise(resolve=>window.endOldExport=()=>resolve(decode.call(this)))
      }
    }""")
    w.locator('#export').click()
    w.locator('#download').click()
    p.wait_for_function("typeof endOldExport==='function'")
    expect(w.get_by_role('button',name='取消导出')).to_be_visible()
    p.keyboard.press('Escape')
    ready(w)
    expect(w.locator('#export')).to_be_focused()
    expect(w.locator('.picked')).to_have_count(before)
    p.evaluate("async()=>{endOldExport();await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame)}")
    expect(w.locator('#apply')).to_be_enabled()
    assert not downloads
    w.locator('#close').click()


def find_imported(p):
    """Deduplicated sites can still be found by a different bookmark title."""
    w=start(p)
    count=w.locator('.card').count()
    drop(w,[('标签.html','text/html',(
        '<a href="https://github.com/alpha">演示文档</a>'
        '<a href="https://www.github.com/beta">工作记录</a>'
        '<a href="https://first.test/a">第一份资料</a>'
        '<a href="https://first.test/b">同站不同标题</a>').encode())])
    ready(w)
    for name,domain in [('演示文档','github.com'),('工作记录','github.com'),('同站不同标题','first.test')]:
        w.locator('#filter').fill(name)
        expect(w.locator('.card')).to_have_count(1)
        w.locator('#filter').press('ArrowDown')
        expect(w.locator(f'[aria-label="编辑 {domain}"]')).to_be_focused()
        expect(w.locator('#domain')).to_contain_text(domain)
    w.locator('#undo').click()
    expect(w.locator('.card')).to_have_count(count)
    w.locator('#filter').fill('工作记录')
    expect(w.locator('.card')).to_have_count(0)
    w.locator('#redo').click()
    w.locator('#filter').fill('工作记录')
    expect(w.locator('.card')).to_have_count(1)
    w.locator('#close').click()


def narrow(p):
    """A narrow window needs a direct way back to the active gallery cell."""
    p.set_viewport_size(dict(width=370,height=660))
    w=start(p)
    last=w.locator('.card button').last
    last.click()
    expect(w.locator('#preview')).to_be_in_viewport()
    w.get_by_role('button',name='返回磁贴列表').click()
    expect(last).to_be_focused()
    expect(last).to_be_in_viewport(ratio=0.98)
    w.locator('#close').click()
    p.set_viewport_size(dict(width=1440,height=900))


def unselected(p):
    """Applying a subset should not silently discard other edited marks."""
    w=start(p)
    edits(w)
    w.locator('[aria-label="选择 youtube.com"]').uncheck()
    w.locator('[aria-label="选择 github.com"]').check()
    w.locator('#apply').click()
    expect(w).not_to_be_visible()
    assert list(art(p)['items'])==['github.com']
    w=start(p)
    w.get_by_role('button',name='继续草稿').click()
    expect(w.locator('#domain')).to_contain_text('youtube.com')
    expect(w.locator('#hex')).to_have_value('#067B6D')
    expect(w.locator('.picked')).to_have_count(0)
    w.locator('#apply').click()
    expect(w).not_to_be_visible()
    assert set(art(p)['items'])=={'github.com','youtube.com'}
    p.keyboard.press('Control+z')
    p.keyboard.press('Control+z')
    assert not art(p)


def deferred(p):
    """A quick edit to another domain should not consume a parked draft."""
    w=start(p)
    edits(w)
    w.locator('#close').click()
    w=start(p)
    w.locator('[aria-label="编辑 github.com"]').click()
    w.locator('#theme').click()
    w.locator('#apply').click()
    expect(w).not_to_be_visible()
    assert list(art(p)['items'])==['github.com']
    w=start(p)
    w.get_by_role('button',name='继续草稿').click()
    expect(w.locator('#domain')).to_contain_text('youtube.com')
    expect(w.locator('#hex')).to_have_value('#067B6D')
    w.locator('#close').click()
    p.keyboard.press('Control+z')
    assert not art(p)
    if not p.evaluate("Core.via"):
        p.evaluate("""()=>{
          const tree={id:'0',children:[{id:'1',title:'收藏夹栏',
              children:[{id:'3',title:'Other',url:'https://example.test'}]}]}
          state=Core.syncToolbar(state,tree,TARGET_INDEX,'new-profile','manual',['tiles']).state
          draw()
        }""")
        w=start(p)
        expect(w.locator('#domain')).to_contain_text('example.test')
        expect(w.locator('#resume')).to_be_hidden()
        w.locator('#close').click()


def import_focus(p):
    """Focus must leave the transient progress button for the imported mark."""
    w=start(p)
    drop(w,[fixtures()[2]])
    ready(w)
    expect(w.locator('[aria-label="编辑 one.test"]')).to_be_focused()
    notice=w.locator('#notice').bounding_box()
    toggle=w.locator('#auto').bounding_box()
    assert notice['y']+notice['height']<=toggle['y'] or notice['y']>=toggle['y']+toggle['height'],(notice,toggle)
    w.locator('#deselect').click()
    expect(w.locator('.picked')).to_have_count(0)
    w.locator('#undo').click()
    w.locator('#close').click()


def oversized(p):
    """An oversized batch needs a persistent, file-specific result."""
    w=start(p)
    entries=''.join(f'<a href="https://site-{i}.test">{i}</a>' for i in range(206))
    drop(w,[('超限.html','text/html',entries.encode())])
    ready(w)
    expect(w.locator('#importErrors')).to_contain_text('超限.html')
    expect(w.locator('#importErrors')).to_contain_text('200')
    expect(w.locator('#importErrors')).to_contain_text('跳过 6')
    w.locator('#filter').fill('site-199.test')
    expect(w.locator('.card')).to_have_count(1)
    w.locator('#filter').fill('site-200.test')
    expect(w.locator('.card')).to_have_count(0)
    w.locator('#close').click()


def run(pw,platform):
    with isolated(pw,platform,ROOT/'dist') as (ctx,url):
        for fn in [resume,discard,pasted,mixed,locate_error,cancel_import,cancel_export,find_imported,
                   narrow,unselected,import_focus,oversized,deferred]:
            # A draft intentionally survives an unrelated edit on the same
            # page. Each independent case needs a fresh, disposable mount.
            p,errors=open_page(ctx,url)
            seed(p)
            fn(p)
            assert not errors,errors
            p.close()
        print(platform, 'workshop recovery and import correction OK',flush=True)


if __name__=='__main__':
    with sync_playwright() as pw:
        for platform in sys.argv[1:] or ['edge','extension','via']:
            run(pw,platform)
