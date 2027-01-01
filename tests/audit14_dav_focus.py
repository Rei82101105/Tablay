"""Return focus to the current WebDAV opener only. Disposable profiles and loopback only."""
import contextlib
import sys
import tempfile

from dav_browser import ROOT, PROFILE, account, data, device, event, expect, server, sync_playwright


def ready(p):
    p.wait_for_function("""()=>!dlg.open&&!$('#davRun').disabled&&
      ['连接网盘','立即同步'].includes($('#davRun').textContent)""")
    expect(p.locator('.davSheet')).not_to_be_attached()


def dismiss(p, selector, escape):
    if escape:
        p.keyboard.press('Escape')
    else:
        event(p, 'cancel')
    ready(p)
    button = p.locator(selector)
    expect(button).to_be_focused()
    expect(button).to_be_in_viewport()
    if escape:
        assert button.evaluate("b=>b.matches(':focus-visible')")


def matrix(p, connected):
    selector = '#davPrefs' if connected else '#davRun'
    button = p.locator(selector)
    for width, height in ((320, 540), (390, 844), (1280, 720)):
        p.set_viewport_size(dict(width=width, height=height))
        for glass in (False, True):
            p.evaluate("win=>{state.windowsSettings=win;syncMaterial()}", glass)
            expect(p.locator('html')).to_have_attribute('data-ui', 'windows' if glass else 'modern')
            for reduced in (False, True):
                p.emulate_media(reduced_motion='reduce' if reduced else 'no-preference')
                for escape in (True, False):
                    if escape:
                        button.press('Enter')
                    else:
                        button.click()
                    expect(p.locator('#davRun')).to_be_disabled()
                    expect(p.locator('#davPrefs')).to_be_hidden()
                    if connected:
                        expect(p.locator('#davAuto')).to_be_visible()
                    else:
                        expect(p.locator('#davURL')).to_be_focused()
                    top = p.evaluate('content.scrollTop')
                    dismiss(p, selector, escape)
                    assert p.evaluate('content.scrollTop') == top
            print(selector, width, 'glass' if glass else 'solid', 'Esc/cancel, motion/reduced OK', flush=True)


def interruptions(p):
    p.emulate_media(reduced_motion='no-preference')
    p.set_viewport_size(dict(width=390, height=844))
    p.evaluate("""()=>{
      window.returns=0
      document.addEventListener('focusin',e=>{if(e.target.id==='davRun')returns++})
    }""")
    for case in ('replace', 'supersede', 'page', 'reopen', 'transfer'):
        p.click('#davRun')
        expect(p.locator('#davURL')).to_be_focused()
        p.evaluate("""name=>{
          returns=0
          if(name!=='replace')$('[data-dav=cancel]').click()
          if(name==='replace'||name==='supersede'){
            pop('Replacement','<input id="another">')
            $('#another').focus()
            if(name==='supersede')dlg.close()
          }
          if(name==='page'){settings('home');settings('data')}
          if(name==='reopen'){closeStudio();settings('data')}
          if(name==='transfer')$('#export').focus()
        }""", case)
        expect(p.locator('#davRun')).to_be_enabled()
        if case == 'replace':
            expect(p.locator('#another')).to_be_focused()
            p.keyboard.press('Escape')
        ready(p)
        p.evaluate('Promise.allSettled(dlg.getAnimations().map(a=>a.finished))')
        if case == 'transfer':
            expect(p.locator('#export')).to_be_focused()
        if case == 'reopen':
            expect(p.locator('#studioClose')).to_be_focused()
        assert p.evaluate('returns') == 0, case
        print(case, 'OK', flush=True)

    # Reopen on the very redraw that enables the button, before the old
    # dialog's close event and exit animation can finish.
    p.click('#davRun')
    expect(p.locator('#davURL')).to_be_focused()
    p.evaluate("""()=>{
      const trigger=$('#davRun')
      window.oldInput=$('#davURL')
      const ready=new MutationObserver(()=>{
        if(trigger.disabled)return
        ready.disconnect()
        trigger.click()
      })
      ready.observe(trigger,{attributes:true,attributeFilter:['disabled']})
      $('[data-dav=cancel]').click()
    }""")
    p.wait_for_function("dlg.open&&$('#davURL')&&$('#davURL')!==oldInput")
    expect(p.locator('#davURL')).to_be_focused()
    dismiss(p, '#davRun', True)
    print('rapid reconnect opening OK', flush=True)


def run(p, db):
    p.evaluate("()=>{state.motion=true;UIMotion.sync()}")
    data(p)
    matrix(p, False)
    interruptions(p)
    assert not db.calls and not p.evaluate("key=>localStorage.getItem(key)", PROFILE)

    # A real handoff on the local in-memory server. Cancelling the direction
    # must retain the test connection without publishing any backup.
    account(p, db, None, remember=False)
    dismiss(p, '#davRun', False)
    expect(p.locator('#davRun')).to_have_text('立即同步')
    profile = p.evaluate("key=>localStorage.getItem(key)", PROFILE)
    assert profile and set(db.files) == {'/dav/Tablay/history-check.txt'}
    initial = db.files.copy()
    p.click('#davRun')
    expect(p.locator('[data-dav=local]')).to_be_visible()
    dismiss(p, '#davRun', True)
    before = len(db.calls)
    matrix(p, True)
    for action, marker in [('connect', '#davPassword'), ('disconnect', '[data-dav=disconnect].primary')]:
        p.click('#davPrefs')
        event(p, action)
        expect(p.locator(marker)).to_be_visible()
        if action == 'connect':
            expect(p.locator(marker)).to_be_focused()
        dismiss(p, '#davPrefs', action == 'connect')
    assert len(db.calls) == before and db.files == initial
    assert p.evaluate("key=>localStorage.getItem(key)", PROFILE) == profile
    print('connected sync, manage, reconnect and disconnect handoffs OK', flush=True)


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge']:
            with tempfile.TemporaryDirectory() as folder, server() as db, contextlib.ExitStack() as stack:
                page, errors = device(stack, pw, target, ROOT/'dist', folder, db)
                run(page, db)
                assert not errors, errors
