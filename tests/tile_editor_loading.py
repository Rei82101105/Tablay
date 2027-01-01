"""No media tools on the playback path. Both editors share one offline load."""

import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from directory import open_page
from integration import ROOT, isolated, tile_tool
from live_tile_groups import panel
from tile_drag_workflow import seed
from tile_media import finish, stills


def check(ctx, url, via):
    page, errors = open_page(ctx, url)
    page.set_default_timeout(6000)
    page.evaluate("""()=>{
      window.tileEditorRequests=[]
      new MutationObserver(list=>{
        for(const record of list)for(const el of record.addedNodes)
          if(el.localName==='script'&&el.src.endsWith('/plugins/tiles/editors.js'))
            tileEditorRequests.push(el.src)
      }).observe(document.head,{childList:true})
    }""")
    seed(page, True)
    assert not page.evaluate('tileEditorRequests')
    expect(page.locator('.tileHome style.t-editor-sheet')).to_have_count(0)
    tile_tool(page, '添加图片磁贴').click()
    editor = page.locator('dialog.t-picture-editor[open]')
    with page.expect_file_chooser() as event:
        editor.locator('.t-photo-pick').click()
    event.value.set_files(stills(page)[0])
    finish(editor)
    expect(page.locator('.t-photo>img')).to_have_count(1)
    group = panel(page)
    group.locator('[value=media]').click()
    group.get_by_role('button', name='选择素材').click()
    expect(editor).to_be_visible()
    editor.locator('.t-photo-close').click()
    expect(editor).to_have_count(0)
    group.locator('.t-live-close').click()
    expect(group).to_have_count(0)
    assert len(page.evaluate('tileEditorRequests')) == (0 if via else 1)
    expect(page.locator('.tileHome style.t-editor-sheet')).to_have_count(1)
    assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('targets', nargs='*', default=['edge', 'extension', 'via'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            with isolated(pw, target, args.dist.resolve()) as (ctx, url):
                check(ctx, url, target == 'via')
            print(target, 'native picker, local editor reuse and nested dialog OK', flush=True)
