"""Settings commands use the selected source and leave the user's home and drafts alone."""
import argparse
from pathlib import Path

from directory import ROOT, expect, isolated, open_page, sync_playwright
from tile_media import finish, stills


def check(ctx, url):
    p, errors = open_page(ctx, url)
    p.evaluate("""async()=>{
      Core.setEnabled(state,'tiles',true)
      state.motion=false
      delete state.tileDesktopPinned
      await view(false)
      settings('search')
    }""")
    engines = p.locator('#engineSettings')
    engines.get_by_role('button', name='管理备选引擎', exact=True).click()
    engines.get_by_role('button', name='添加引擎', exact=True).click()
    draft = engines.locator('.engineEditor input').first
    draft.fill('草稿保留')
    search = p.locator('#findSetting')
    tools = p.locator('#moduleBody')
    media = tools.get_by_role('button', name='添加媒体磁贴', exact=True)
    live = tools.get_by_role('button', name='分组闲置画面', exact=True)
    picture = p.locator('dialog.t-picture-editor[open]')
    editor = p.locator('dialog.t-live-editor[open]')
    settings = p.locator('#studio[open]:not(.wallPeeking)')

    def locate(text, target):
        search.fill(text)
        search.press('Enter')
        expect(target).to_be_focused()
        expect(target).to_be_in_viewport()

    def back(target, home='minimal'):
        expect(settings).to_be_visible()
        expect(target).to_be_focused()
        assert p.evaluate('id=>currentStyleId()===id&&section==="tiles"', home)
        assert p.evaluate('Engines.dirty()')
        assert p.evaluate('()=>{const x=configRepository.value(saved);return x.full?x.layout:"minimal"}') == home

    locate('视频磁贴', media)
    media.press('Enter')
    expect(picture).to_be_visible()
    p.keyboard.press('Escape')
    back(media)
    locate('动态磁贴', live)
    group = tools.locator('select[aria-label="选择磁贴分组"]')
    expect(group).to_be_visible()
    group.select_option(index=1)
    live.click()
    expect(editor).to_be_visible()
    expect(editor.locator('input[aria-label=闲置]')).to_have_value('30')
    expect(editor.locator('input[aria-label=停留]')).to_be_hidden()
    expect(editor.locator('[value=cube]')).to_have_attribute('aria-pressed', 'true')
    expect(editor.locator('[value=wave]')).to_have_attribute('aria-pressed', 'true')
    size_before = p.viewport_size
    p.set_viewport_size(dict(width=720, height=390))
    expect(editor.locator('.t-live-demo')).to_be_in_viewport(ratio=1)
    expect(editor.locator('.t-live-save')).to_be_in_viewport(ratio=1)
    p.set_viewport_size(size_before)
    editor.locator('.t-live-demo').click()
    expect(p.locator('.t-live-layer')).to_have_count(1)
    p.keyboard.press('Escape')
    editor.locator('.t-live-save').click()
    back(live)
    assert p.evaluate('JSON.parse(state.desktopData.tiles).groups.map(g=>!!g.live).indexOf(true)') == 1
    media.click()
    picture.locator('input[type=file]').set_input_files(stills(p)[0])
    finish(picture)
    back(media)
    p.evaluate("settings('search')")
    expect(draft).to_have_value('草稿保留')
    engines.get_by_role('button', name='取消', exact=True).click()
    p.evaluate("closeStudio()")
    p.reload()
    expect(p.locator('body.painted')).to_be_attached()
    assert p.evaluate("""()=>{
        const groups=JSON.parse(state.desktopData.tiles).groups
        return !state.full&&groups[1].live.idle===30&&groups.some(g=>g.pins.some(x=>x.media))
    }""")
    # A different tab may save while the temporary board is visible. Keep
    # this draft open, then return to the saved home when the editor closes.
    p.evaluate("settings('tiles')")
    live.click()
    expect(editor).to_be_visible()
    old_pane = tools.element_handle()
    other = ctx.new_page()
    other.goto(url)
    expect(other.locator('body.painted')).to_be_attached()
    seconds = other.evaluate('()=>{state.seconds=!state.seconds;draw();return state.seconds}')
    p.bring_to_front()
    assert p.evaluate('saved!==readDesktop()')
    expect(editor).to_be_visible()
    p.keyboard.press('Escape')
    old_pane.wait_for_element_state('hidden')
    expect(settings).to_be_visible()
    assert p.evaluate("s=>state.seconds===s&&saved===readDesktop()&&currentStyleId()==='minimal'", seconds)
    other.close()
    p.evaluate("""async()=>{
      closeStudio()
      state.tileDesktopPinned=true
      await view(true,'directory')
      settings('tiles')
    }""")
    media.click()
    expect(picture).to_be_visible()
    assert p.evaluate("configRepository.value(saved).layout==='directory'")
    p.keyboard.press('Escape')
    expect(settings).to_be_visible()
    assert p.evaluate("currentStyleId()==='directory'&&state.tileDesktopPinned")
    p.evaluate("""async()=>{
      closeStudio()
      await view(true,'tiles')
      settings('tiles')
    }""")
    count = p.evaluate('JSON.parse(state.desktopData.tiles).groups.flatMap(g=>g.pins).filter(x=>!x.card).length')
    labels = tools.locator('input[aria-label="图标下方的名称"]')
    expect(labels.locator('..')).to_contain_text('书签行始终显示名称')
    size = tools.get_by_role('button', name='批量调整网站磁贴')
    size.click()
    choices = tools.get_by_role('group', name='批量调整网站磁贴')
    expect(choices).to_contain_text(str(count)+' 项')
    expect(choices.locator('button[data-size] svg')).to_have_count(3)
    original = p.evaluate('state.desktopData.tiles')
    choices.locator('[data-size=strip]').press('Enter')
    undo = tools.get_by_role('button', name='撤销本次调整')
    expect(undo).to_be_focused()
    expect(labels.locator('..')).to_contain_text('当前都是书签行')
    expect(p.locator('.t-board .t-pin:not(.t-widget):not([data-size=strip])')).to_have_count(0)
    undo.press('Enter')
    expect(size).to_be_focused()
    assert p.evaluate('state.desktopData.tiles') == original
    p.click('#studioClose')
    p.click('.t-rail [aria-label=全部网站]')
    query = p.locator('.t-catalog input')
    query.fill('GitHub')
    p.click('.t-rail [aria-label=设置]')
    media.click()
    expect(picture).to_be_visible()
    p.keyboard.press('Escape')
    expect(settings).to_be_visible()
    p.click('#studioClose')
    expect(query).to_be_visible()
    expect(query).to_have_value('GitHub')
    assert p.evaluate('state.desktopData.tiles') == original
    assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('targets', nargs='*', default=['edge', 'extension'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            with isolated(pw, target, args.dist.resolve()) as (ctx, url):
                check(ctx, url)
                print(target, 'settings media, idle group preview, preserved drafts and batch undo OK', flush=True)
