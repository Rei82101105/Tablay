"""Windows functional checks in disposable offline profiles. Requires Playwright and pwsh.

Run with a store directory, msedge or chrome, and optionally Full, Lite or Store.
Native prompts use the temporary browser process only (Chinese or English UI).
"""
import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
import time

from playwright.sync_api import expect, sync_playwright

from audit12_outputs import DIST, VERSION, WORKER, check_extension, inventory
from store_package import check_store


def start(pw, channel, folder):
    args = ['--disable-sync', '--disable-background-networking', '--disable-component-update',
            '--proxy-server=http://127.0.0.1:9', '--host-resolver-rules=MAP * ~NOTFOUND']
    args.append('--force-renderer-accessibility')
    if channel == 'chrome':
        # Playwright's private pipe, no listening port. Load into this new profile only.
        args.append('--enable-unsafe-extension-debugging')
    else:
        args.extend(['--disable-extensions-except=' + str(folder), '--load-extension=' + str(folder)])
    return pw.chromium.launch_persistent_context(
        '', headless=False, channel=channel, offline=True, reduced_motion='reduce',
        ignore_default_args=['--disable-extensions'], args=args)


def wait_until(page, check, label):
    # Playwright wait_for_function uses string eval, which the MV3 page CSP can reject.
    deadline = time.monotonic() + 7
    while not check():
        if time.monotonic() >= deadline:
            raise AssertionError(f'Timed out waiting for {label}')
        page.wait_for_timeout(50)


def answer(ctx, allow):
    # Native browser dialogs are outside the page DOM. Never send desktop keystrokes.
    cdp = ctx.browser.new_browser_cdp_session()
    processes = cdp.send('SystemInfo.getProcessInfo')['processInfo']
    pid = next(p['id'] for p in processes if p['type'] == 'browser')
    cdp.detach()
    command = r"""
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName UIAutomationClient
    $element = [System.Windows.Automation.AutomationElement]
    $scope = [System.Windows.Automation.TreeScope]
    $own = [System.Windows.Automation.PropertyCondition]::new($element::ProcessIdProperty, [int]%d)
    $view = [System.Windows.Automation.PropertyCondition]::new($element::ClassNameProperty, 'RootView')
    $dialogFilter = [System.Windows.Automation.AndCondition]::new($own, $view)
    $deadline = [DateTime]::UtcNow.AddSeconds(7)
    do {
        foreach ($window in $element::RootElement.FindAll($scope::Children, $own)) {
            foreach ($dialog in $window.FindAll($scope::Descendants, $dialogFilter)) {
                if ($dialog.Current.Name -notmatch 'Tablay( Lite)?.*(请求.*权限|request.*permission)') {continue}
                foreach ($button in $dialog.FindAll($scope::Descendants, $own)) {
                    if ($button.Current.IsEnabled -and $button.Current.ClassName -eq 'MdTextButton' -and $button.Current.Name -match '^(%s)$') {
                        $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
                        exit 0
                    }
                }
            }
        }
        Start-Sleep -Milliseconds 150
    } while ([DateTime]::UtcNow -lt $deadline)
    throw 'No matching Tablay permission dialog in the temporary browser'
    """ % (pid, '允许|Allow' if allow else '拒绝|Deny')
    result = subprocess.run(['pwsh', '-NoProfile', '-NonInteractive', '-Command', command],
                            timeout=12, creationflags=subprocess.CREATE_NO_WINDOW,
                            capture_output=True, encoding='utf-8', errors='replace')
    if result.returncode:
        raise RuntimeError(f'Tablay prompt failed (allow={allow}): {result.stderr.strip()}')


def bookmarks(ctx, page):
    scope = "chrome.permissions.contains({permissions:['bookmarks']})"
    page.evaluate("async () => { await view(true,'tablet'); settings('bookmarks') }")
    grant = page.locator('#bookmarkPanel #grant')
    grant.click()
    answer(ctx, False)
    expect(page.locator('#bookmarkPanel')).to_contain_text('尚未授权')
    assert not page.evaluate(scope)
    grant.click()
    answer(ctx, True)
    expect(page.locator('#bookmarkPanel .shelf')).to_be_visible()
    assert page.evaluate(scope)
    page.evaluate("chrome.bookmarks.create({title:'Audit12 sample',url:'https://audit.invalid/'})")
    page.locator('#refreshLibrary').click()
    page.locator('#lookup').fill('Audit12 sample')
    expect(page.locator('#bookmarkPanel .shelf')).to_contain_text('Audit12 sample')
    page.evaluate('closeStudio()')
    assert page.evaluate("chrome.permissions.remove({permissions:['bookmarks']})")
    assert not page.evaluate(scope)
    print('native bookmarks denied, retry, synthetic bookmark and revoke OK', flush=True)


def site_access(ctx, page):
    # Only the response is synthetic. Chrome/Edge own the permission state.
    site = {'origins': ['https://suggestqueries.google.com/*']}
    has_access = 'scope => chrome.permissions.contains(scope)'
    assert not page.evaluate(has_access, site)
    page.evaluate("""() => {
        localStorage.setItem('tablay.suggestions.provider','google')
        state.suggestSource = 'google'
        state.basicSuggestions = true
        window.auditSite = {calls:[],answers:[],grants:[]}
        const contains = chrome.permissions.contains.bind(chrome.permissions)
        chrome.permissions.contains = async scope => {
            const result = await contains(scope)
            if(scope.origins?.[0] === 'https://suggestqueries.google.com/*') window.auditSite.grants.push(result)
            return result
        }
        window.fetch = async url => {
            window.auditSite.calls.push(url)
            return Response.json(['Git',['Audit12 online']])
        }
    }""")
    for index, granted in enumerate((True, False, True), 1):
        if granted:
            page.evaluate("""scope => {
                window.auditGranted = null
                chrome.permissions.request(scope).then(ok => window.auditGranted = ok)
            }""", site)
            if index == 1:
                answer(ctx, True)
            wait_until(page, lambda: page.evaluate('window.auditGranted === true'), 'site grant')
        else:
            assert page.evaluate('scope => chrome.permissions.remove(scope)', site)
        assert page.evaluate(has_access, site) == granted
        page.evaluate("""() => {
            q.focus()
            q.value = 'Git'
            window.auditSite.local = Completion.local(q.value).values
            // Count only the application's check, excluding the test's own contains() probe.
            window.auditSite.grants = []
            Completion.schedule(q.value, hits => window.auditSite.answers.push(hits))
        }""")
        wait_until(page, lambda: page.evaluate('window.auditSite.grants.length > 0'), 'provider permission check')
        count = 1 if index < 3 else 2
        if granted:
            wait_until(page, lambda: page.evaluate('window.auditSite.answers.length') == count, 'provider response')
        sample = page.evaluate('window.auditSite')
        assert sample['grants'] == [granted], sample
        assert 'GitHub' in sample['local']
        assert sample['answers'] == [['Audit12 online']] * count, sample
        assert len(sample['calls']) == count and all(
            url.startswith('https://suggestqueries.google.com/') for url in sample['calls']), sample
    print('native site grant -> revoke -> regrant, synthetic fetch counts 1/0/1 OK', flush=True)


def restart(ctx, page):
    # Stop the actual extension worker, then let an extension event wake it.
    session = ctx.new_cdp_session(page)
    script = page.evaluate('name => chrome.runtime.getURL(name)', WORKER)
    status = {}

    def updated(event):
        for item in event['versions']:
            if item['scriptURL'] == script and item['status'] != 'redundant':
                status.update(item)

    def wait_for(state):
        wait_until(page, lambda: status.get('runningStatus') == state, f'{WORKER} {state}')

    session.on('ServiceWorker.workerVersionUpdated', updated)
    session.send('ServiceWorker.enable')
    mount = "chrome.runtime.sendMessage({type:'mount'})"
    assert page.evaluate(mount) == {'ok': False}
    wait_for('running')
    session.send('ServiceWorker.stopWorker', {'versionId': status['versionId']})
    wait_for('stopped')
    page.evaluate("chrome.storage.local.set({'tablay.omni.sidebar':true})")
    wait_for('running')
    wait_until(page, lambda: page.evaluate("""async () =>
        (await chrome.storage.local.get('tablay.omni.sidebar'))['tablay.omni.sidebar'] === false"""),
        'sidebar reset')
    assert not page.evaluate("chrome.scripting.getRegisteredContentScripts({ids:['omnisearch-gate']})")
    assert page.evaluate(mount) == {'ok': False}
    assert page.evaluate("""async () => {
        const sw = (await navigator.serviceWorker.getRegistration())?.active
        if(!sw) return false
        const channel = new MessageChannel()
        return new Promise(resolve => {
            const timer = setTimeout(() => resolve(false), 3000)
            channel.port1.onmessage = e => { clearTimeout(timer); resolve(e.data === true) }
            sw.postMessage('tablay-video-claim', [channel.port2])
        })
    }""")
    session.detach()


def run(pw, channel, edition, files):
    with TemporaryDirectory(prefix='tablay-audit12-') as tmp:
        folder = Path(tmp)
        for name, data in files.items():
            file = folder / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(data)
        with start(pw, channel, folder) as ctx:
            if channel == 'chrome':
                session = ctx.browser.new_browser_cdp_session()
                loaded = session.send('Extensions.loadUnpacked', {'path': str(folder)})['id']
                session.detach()
            p = ctx.pages[0]
            p.set_default_timeout(6500)
            errors = []
            p.on('pageerror', lambda error: errors.append(str(error)))
            url = ('edge' if channel == 'msedge' else 'chrome') + '://newtab/'
            p.goto(url, wait_until='domcontentloaded')
            # Wait for the rendered extension without string evaluation during new-tab navigation.
            expect(p.locator('body.painted #q')).to_have_count(1)
            assert p.evaluate("ready && !!chrome.runtime.id")
            installed = p.evaluate("chrome.runtime.getManifest()")
            assert installed['version'] == VERSION and installed['name'] == json.loads(files['manifest.json'])['name']
            assert p.evaluate("location.href === chrome.runtime.getURL('index.html') && !navigator.onLine")
            if channel == 'chrome':
                assert p.evaluate('chrome.runtime.id') == loaded
            print(channel, ctx.browser.version, edition, VERSION, 'loaded', flush=True)
            if edition != 'Lite':
                assert p.evaluate('TablayBundle.storeEdition === true') == (edition == 'Store')
                assert not p.evaluate("chrome.permissions.contains({permissions:['bookmarks']})")
                assert not p.evaluate("chrome.permissions.contains({origins:['file:///*']})")
                restart(ctx, p)
                print('worker running -> stopped -> running, sidebar reset without broad access and video claim OK', flush=True)
                bookmarks(ctx, p)
            else:
                assert installed['background'] == {'service_worker':'return-tab.js'}
                assert all(worker.url.endswith('/return-tab.js') for worker in ctx.service_workers)
            site_access(ctx, p)
            assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('store', type=Path, help='directory with both Store ZIPs and SHA256SUMS.txt')
    parser.add_argument('channel', choices=['msedge', 'chrome', 'chromium'])
    parser.add_argument('editions', nargs='*', help='Full, Lite or Store (default: all)')
    args = parser.parse_args()
    if not __debug__:
        parser.error('Run without -O so assertions are enabled')
    if any(item not in ('Full', 'Lite', 'Store') for item in args.editions):
        parser.error('unknown edition, expected Full, Lite or Store')
    target = 'edge' if args.channel == 'msedge' else 'chrome'
    # Preflight every input before starting Playwright, including same-version ZIP drift.
    try:
        packages = {'Full': inventory(DIST / target), 'Lite': inventory(DIST / 'lite' / target)}
        for name, contents in packages.items():
            check_extension(contents, target, name)
        packages['Store'] = check_store(args.store, compare=True)[target]
    except (ValueError, OSError, KeyError) as error:
        parser.error(str(error))
    with sync_playwright() as pw:
        for edition in args.editions or packages:
            run(pw, args.channel, edition, packages[edition])
