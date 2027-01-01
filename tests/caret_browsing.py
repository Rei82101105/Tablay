"""F7 caret browsing must not draw a text cursor in non-editable controls."""
from tempfile import TemporaryDirectory
from pathlib import Path
import json

from directory import ROOT, expect, open_page, sync_playwright


def check(p):
    engine = p.locator('#engine')
    engine.click()
    choice = p.locator('#engineRow [data-engine=bing]')
    choice.click()
    engine.click()
    expect(choice).to_be_visible()

    def check_control(node):
        assert node.evaluate("""button=>{
          const quiet=el=>getComputedStyle(el).caretColor==='rgba(0, 0, 0, 0)'
          return getComputedStyle(button).userSelect==='none' && getComputedStyle(button).cursor!=='text' &&
            [button,...button.querySelectorAll('img,svg,span')].every(quiet)
        }""")
        # In caret browsing the selection can be anchored just outside
        # a control. The enclosing surface must not show a caret either.
        assert p.evaluate("""()=>{
          const a=getSelection().anchorNode
          const el=a?.nodeType===1?a:a?.parentElement
          return !el||getComputedStyle(el).caretColor==='rgba(0, 0, 0, 0)'
        }""")

    def check_edit(field):
        field.click()
        assert field.evaluate("el=>getComputedStyle(el).caretColor!=='rgba(0, 0, 0, 0)'")
        field.fill('AB')
        field.press('ArrowLeft')
        field.press('c')
        expect(field).to_have_value('AcB')
        field.press('Control+a')
        assert field.evaluate("el=>el.selectionStart===0&&el.selectionEnd===3")
        field.fill('')

    check_control(engine)
    check_control(choice)
    p.keyboard.press('Escape')
    check_edit(p.locator('#q'))
    # A free-desktop marquee captures the pointer and cancels native focus
    # handling. Clicking its blank surface should end input without erasing it.
    p.evaluate("async()=>{await view(true,'tablet');state.snapGrid=false;draw()}")
    field=p.locator('#q')
    field.fill('留在搜索框')
    field.press('Escape')
    for drag in [False, True]:
        field.focus()
        p.mouse.move(1150,560)
        p.mouse.down()
        if drag:p.mouse.move(1280,640,steps=4)
        p.mouse.up()
        expect(field).not_to_be_focused()
        expect(field).to_have_value('留在搜索框')
        expect(p.locator('#suggest')).to_be_hidden()
        assert field.evaluate("el=>getComputedStyle(el).caretColor==='rgba(0, 0, 0, 0)'")
        p.keyboard.press('/')
        expect(field).to_be_focused()
        assert field.evaluate("el=>getComputedStyle(el).caretColor!=='rgba(0, 0, 0, 0)'")
    field.fill('')
    p.evaluate("settings('home')")
    nav = p.locator('#studioNav [data-section=omni]')
    nav.hover()
    nav.click()
    check_control(nav)
    check_edit(p.locator('#findSetting'))
    p.locator('#studioClose').click()
    engine.press('ArrowDown')
    expect(choice).to_be_focused()
    p.keyboard.press('ArrowLeft')
    expect(p.locator('#engineRow [data-engine=google]')).to_be_focused()
    p.keyboard.press('Escape')


if __name__ == '__main__':
    with sync_playwright() as pw, TemporaryDirectory() as user:
        profile = Path(user) / 'Default'
        profile.mkdir()
        preferences = {'settings':{'a11y':{'caretbrowsing':{'enabled':True,'show_dialog':False}}}}
        (profile/'Preferences').write_text(json.dumps(preferences))
        with pw.chromium.launch_persistent_context(user, channel='msedge', headless=True, offline=True,
                viewport={'width':1440,'height':900}, reduced_motion='reduce') as ctx:
            page, errors = open_page(ctx, (ROOT/'dist/edge/index.html').as_uri())
            check(page)
            assert not errors, errors
            print('Edge F7 controls, editing, selection and keyboard focus OK')
