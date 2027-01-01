"""Edge smoke in a temporary profile, using CDP input only within the test browser."""
import argparse
import json
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
import time

from edge_session import Tab, offline_edge

ROOT = Path(__file__).resolve().parents[1]
COMMAND = 'return-to-tablay'


def prepare(build, folder, local):
    out = shutil.copytree(build, folder/'edge')
    manifest = json.loads((out/'manifest.json').read_text(encoding='utf-8'))
    worker = out/manifest['background']['service_worker']
    if local:
        manifest['commands'] = {COMMAND: dict(suggested_key=dict(default='Alt+S'), description='Tablay')}
        (out/'manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
        with worker.open('a', encoding='utf-8') as f:
            f.write('\n'+(ROOT/'kernel'/'return-tab.js').read_text(encoding='utf-8'))
    assert COMMAND in manifest['commands'] and 'tabs' not in manifest['permissions']
    return out, worker.name


def press(tab, delay=.35):
    for event in ('rawKeyDown','keyUp'):
        tab.send('Input.dispatchKeyEvent', dict(type=event, modifiers=1, code='KeyS', key='s',
                                                windowsVirtualKeyCode=83, nativeVirtualKeyCode=83))
    time.sleep(delay)


def check(browser, worker):
    first, second = browser.open(), browser.open()
    reader = browser.open(reading=True)
    targets = browser.send('Target.getTargets')['targetInfos']
    target = next(t['targetId'] for t in targets if t['type']=='service_worker' and t['url'].endswith('/'+worker))
    session = browser.send('Target.attachToTarget', {'targetId':target, 'flatten':True})['sessionId']
    bg = Tab(browser, session, target)
    info = bg.evaluate("""async()=>({
        shortcut:(await chrome.commands.getAll()).find(c=>c.name==='return-to-tablay')?.shortcut,
        bound:chrome.commands.onCommand.hasListeners(),
        contexts:(await chrome.runtime.getContexts({contextTypes:['TAB']})).map(c=>
            [c.frameId,c.documentUrl===chrome.runtime.getURL('index.html')])
    })""")
    print(json.dumps(dict(browser=browser.version, **info)), flush=True)
    assert info['bound'] and info['shortcut']=='Alt+S'
    assert info['contexts'].count([0,True]) == 2
    press(reader)
    assert first.evaluate('!document.hidden') and second.evaluate('document.hidden')
    second.activate()
    press(second)
    assert second.evaluate('!document.hidden')
    reader.activate()
    for tab in (first,second):
        browser.send('Target.closeTarget', {'targetId':tab.target})
    time.sleep(.2)
    press(reader,0)
    press(reader,.65)
    assert bg.evaluate("""async()=>{
        const pages=await chrome.runtime.getContexts({contextTypes:['TAB']})
        const [active]=await chrome.tabs.query({active:true,lastFocusedWindow:true})
        return pages.length===1&&pages[0].tabId===active.id&&pages[0].documentUrl===chrome.runtime.getURL('index.html')
    }""")
    print(json.dumps(dict(cdp_key=True, leftmost=True, current=True, create_once=True)), flush=True)


if __name__=='__main__':
    args=argparse.ArgumentParser(description=__doc__)
    args.add_argument('--build', type=Path, default=ROOT/'dist'/'edge')
    args.add_argument('--local', action='store_true', help='Inject source into an older local test build')
    opts=args.parse_args()
    with TemporaryDirectory(prefix='tablay-return-') as temp:
        build, worker = prepare(opts.build, Path(temp), opts.local)
        with offline_edge(build) as browser:
            check(browser, worker)
