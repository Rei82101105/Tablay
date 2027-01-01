"""Check file selection order and focus in the embedded OmniSearch backup page."""
import json
from copy import deepcopy
from pathlib import Path
import sys

from directory import ROOT, expect, isolated, open_page, sync_playwright


def check(p):
    p.evaluate("settings('data')")
    p.click('#omniBackup')
    manager = p.locator('#workspace[open]')
    section = manager.locator('section')
    tab = manager.locator('nav [data-page=data]')
    expect(tab).to_have_text('搜索备份')
    expect(tab).to_have_attribute('title', '仅备份搜索配置')
    expect(section.locator('h2')).to_have_text('仅备份搜索配置')
    expect(section.locator('.backup-action').first).to_contain_text('搜索配置')
    viewport = p.viewport_size
    for width in (1366, 390, 320):
        p.set_viewport_size(dict(width=width, height=760))
        assert tab.evaluate('b=>b.scrollWidth<=b.clientWidth+1 && b.scrollHeight<=b.clientHeight+1'), width
        assert section.evaluate('s=>s.scrollWidth<=s.clientWidth+1'), width
    p.set_viewport_size(viewport)
    pick = section.locator('.backup-import')
    cancel = section.get_by_role('button', name='取消', exact=True)
    toast = manager.locator('#toast')
    with p.expect_download() as download:
        section.get_by_role('button', name='导出配置', exact=True).click()
    original = json.loads(download.value.path().read_text(encoding='utf-8'))

    # Hold the completions independently so both possible orders are reproducible.
    p.evaluate("""()=>{
        const read=File.prototype.text
        window.waiting=new Map()
        File.prototype.text=async function(){
            const text=await read.call(this)
            if(!this.name.startsWith('wait-'))return text
            return new Promise((resolve,reject)=>waiting.set(this.name,ok=>{
                waiting.delete(this.name)
                if(ok)resolve(text)
                else reject(Error('private-read-error'))
            }))
        }
    }""")

    def choose(label, name=None, broken=False):
        filename = name or 'wait-'+label+'.json'
        data = deepcopy(original)
        data['engines'].append(dict(id='user_'+label, name='Platform '+label,
                                    url='https://example.invalid/'+label+'/?q=%s'))
        data['groups'].append(dict(id='g_'+label, name='Group '+label, ids=['user_'+label]))
        payload = b'{"private-data":invalid}' if broken else json.dumps(data).encode()
        with p.expect_file_chooser() as event:
            pick.click()
        event.value.set_files(dict(name=filename, mimeType='application/json', buffer=payload))
        if filename.startswith('wait-'):
            p.wait_for_function('name=>waiting.has(name)', arg=filename)
        return filename

    def finish(filename, ok=True):
        p.evaluate("""async ([name,ok])=>{
            waiting.get(name)(ok)
            await new Promise(requestAnimationFrame)
        }""", [filename, ok])

    def preview(filename, label):
        expect(cancel).to_be_focused()
        expect(section.locator('.backup-file')).to_have_text(filename)
        expect(cancel).to_have_accessible_description(filename)
        expect(section).to_contain_text('Group '+label)
        expect(section).not_to_contain_text('Group old')
        assert section.evaluate("el=>el.scrollWidth<=el.clientWidth+1")

    # First to finish cannot win if the user already selected a newer file.
    p.set_viewport_size(dict(width=320, height=560))
    old = choose('old')
    latest = choose('new', 'wait-中文-'+'long-name-'*10+'.json')
    finish(old)
    expect(pick).to_have_attribute('aria-busy', 'true')
    expect(cancel).to_have_count(0)
    finish(latest)
    preview(latest, 'new')
    p.keyboard.press('Enter')
    expect(pick).to_be_focused()
    assert p.evaluate("async()=>(await TablayOmni.exportBackup()).config.groups") == original['groups']

    # A stale failure cannot overwrite the new preview or announce a false error.
    old = choose('old')
    latest = choose('new')
    finish(latest)
    finish(old, False)
    preview(latest, 'new')
    expect(toast).to_be_hidden()
    p.keyboard.press('Enter')
    expect(pick).to_be_focused()

    # Rejecting the current file invalidates all earlier reads, including on
    # the size check before File.text() runs. Never echo private file contents.
    p.set_viewport_size(dict(width=1050, height=700))
    old = choose('old')
    choose('bad', 'bad.json', broken=True)
    expect(toast).to_contain_text('无法导入')
    expect(toast).not_to_contain_text('private-data')
    finish(old)
    expect(pick).to_be_enabled()
    expect(pick).not_to_have_attribute('aria-busy', 'true')
    old = choose('old')
    section.locator('input[type=file]').evaluate("""input=>{
        const transfer=new DataTransfer()
        transfer.items.add(new File([new Uint8Array(32*1024*1024+1)],'large.json'))
        input.files=transfer.files
        input.dispatchEvent(new Event('change'))
    }""")
    expect(toast).to_contain_text('32 MB')
    finish(old)
    expect(pick).to_have_text('导入配置')
    expect(cancel).to_have_count(0)

    # Switching pages retires the old input even if this page is reopened.
    old = choose('old')
    manager.locator('nav [data-page=preferences]').click()
    manager.locator('nav [data-page=data]').click()
    finish(old)
    expect(pick).to_be_visible()
    latest = choose('new')
    finish(latest)
    preview(latest, 'new')
    p.keyboard.press('Tab')
    expect(section.get_by_role('button', name='确认导入')).to_be_focused()
    p.keyboard.press('Enter')
    expect(pick).to_be_focused()
    groups = p.evaluate("async()=>(await TablayOmni.exportBackup()).config.groups")
    assert [g['name'] for g in groups] == [g['name'] for g in original['groups']] + ['Group new']
    section.get_by_role('button', name='预览并恢复').first.click()
    expect(cancel).to_be_focused()
    expect(section.locator('.backup-file')).to_have_count(0)


if __name__ == '__main__':
    dist = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / 'dist'
    with sync_playwright() as pw, isolated(pw, 'extension', dist) as (ctx, url):
        page, errors = open_page(ctx, url)
        check(page)
        assert not errors, errors
        print('OmniSearch file selection, preview, keyboard and import OK')
