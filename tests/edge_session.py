"""Drive only a disposable, offline Edge instance, without Network.enable.

A protocol client that records response bodies changes renderer retention.
Each target below is a tab of one window. Never attach to a running profile.
"""
import json
import os
import subprocess
import time
from contextlib import closing, contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory

import psutil
import websocket


class Browser:
    def __init__(self, socket):
        self.socket = socket
        self.serial = 0
        self.handlers = {}
        self.version = self.send('Browser.getVersion')['product'].split('/')[-1]

    def send(self, method, params=None, session=None):
        self.serial += 1
        call = dict(id=self.serial, method=method, params=params or {})
        if session:
            call['sessionId'] = session
        self.socket.send(json.dumps(call))
        while True:
            message = json.loads(self.socket.recv())
            if message.get('id') == self.serial:
                if 'error' in message:
                    raise RuntimeError(f"{method} failed ({message['error']['code']})")
                return message['result']
            callback = self.handlers.get((message.get('sessionId'), message.get('method')))
            if callback:
                callback(message['params'])

    def open(self, *, reading=False, motion=False):
        url = 'data:text/html,<title>Reading</title><main>Offline page</main>' if reading else 'edge://newtab/'
        target = self.send('Target.createTarget', {'url': url, 'newWindow': False})['targetId']
        session = self.send('Target.attachToTarget', {'targetId': target, 'flatten': True})['sessionId']
        tab = Tab(self, session, target)
        tab.send('Emulation.setDeviceMetricsOverride', dict(width=1920, height=1040, screenWidth=1920,
                                                           screenHeight=1040, deviceScaleFactor=1, mobile=False))
        tab.send('Emulation.setEmulatedMedia', {'features': [{'name': 'prefers-reduced-motion', 'value': 'no-preference' if motion else 'reduce'}]})
        tab.send('Network.overrideNetworkState', dict(offline=True, latency=0, downloadThroughput=0, uploadThroughput=0))
        deadline = time.monotonic() + 25
        while time.monotonic() < deadline:
            try:
                if tab.evaluate("document.title==='Reading'&&!document.hidden" if reading else
                                "typeof ready==='boolean'&&ready&&!document.hidden&&!navigator.onLine"
                                "&&document.body.classList.contains('painted')"):
                    return tab
            except RuntimeError:  # A provisional navigation can replace the execution context.
                pass
            time.sleep(.05)
        raise RuntimeError('Temporary tab did not become ready')


class Tab:
    def __init__(self, browser, session, target):
        self.browser, self.session, self.target = browser, session, target

    def send(self, method, params=None):
        return self.browser.send(method, params, self.session)

    def on(self, method, callback):
        self.browser.handlers[self.session, method] = callback

    def remove_listener(self, method, callback):
        if self.browser.handlers.get((self.session, method)) == callback:
            del self.browser.handlers[self.session, method]

    def activate(self):
        self.browser.send('Target.activateTarget', {'targetId': self.target})

    def evaluate(self, expression, *args, gesture=False):
        if args or expression.lstrip().startswith(('()=>', 'async()=>', 'async (')):
            expression = '(' + expression + ')(' + ','.join(map(json.dumps, args)) + ')'
        result = self.send('Runtime.evaluate', dict(expression=expression, returnByValue=True,
                                                    awaitPromise=True, userGesture=gesture))
        if 'exceptionDetails' in result:
            # Never include a fixture, URL or page text in the error.
            raise RuntimeError('Page evaluation failed at line ' + str(result['exceptionDetails'].get('lineNumber')))
        return result['result'].get('value')

    def click(self, selector):
        self.evaluate('selector=>document.querySelector(selector).click()', selector, gesture=True)

    def wait_for_timeout(self, ms):
        time.sleep(ms / 1000)
        if (self.session, 'Tracing.dataCollected') in self.browser.handlers:
            self.send('Runtime.getHeapUsage')  # Pump the asynchronous trace until renderer identification.


def _connect(profile, process):
    token = Path(profile) / 'DevToolsActivePort'
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline and process.poll() is None:
        if token.exists() and len(lines := token.read_text().splitlines()) == 2:
            port, route = lines
            if port.isdigit() and route.startswith('/devtools/browser/'):
                return websocket.create_connection('ws://127.0.0.1:' + port + route, timeout=60,
                                                   suppress_origin=True, http_no_proxy=['127.0.0.1'])
        time.sleep(.05)
    raise RuntimeError('Unable to connect to the disposable browser')


def _children(process):
    if process.poll() is not None:
        return []
    try:
        return psutil.Process(process.pid).children(recursive=True)
    except (psutil.NoSuchProcess, psutil.AccessDenied):
        return []


def _shutdown(process, children):
    # Never look up browsers by name. Only handle descendants observed
    # before closing this specific temporary instance. psutil verifies
    # process identity again before terminating a lingering child.
    try:
        process.wait(8)
    except subprocess.TimeoutExpired:
        process.terminate()
        process.wait(5)
    _, pending = psutil.wait_procs(children, timeout=3)
    for child in pending:
        try:
            child.terminate()
        except psutil.NoSuchProcess:
            pass
    if pending:
        psutil.wait_procs(pending, timeout=3)


@contextmanager
def offline_edge(build, executable=None):
    edge = executable or Path(os.environ.get('ProgramFiles(x86)', '')) / 'Microsoft/Edge/Application/msedge.exe'
    build = build.resolve()
    if not edge.is_file() or not (build / 'manifest.json').is_file():
        raise ValueError('Expected an Edge executable and an unpacked extension')
    with TemporaryDirectory(prefix='tablay-standby-') as profile:
        flags = ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-sync',
                 '--disable-component-update', '--disable-background-networking', '--disable-default-apps',
                 '--disable-features=msEdgeSidebarV2,msEdgeShoppingAssistant,msShowFirstRunExperience',
                 '--mute-audio', '--window-size=1920,1040', '--force-device-scale-factor=1',
                 '--proxy-server=http://127.0.0.1:9', '--host-resolver-rules=MAP * ~NOTFOUND',
                 '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', '--user-data-dir=' + profile,
                 '--disable-extensions-except=' + str(build), '--load-extension=' + str(build)]
        process = subprocess.Popen([str(edge), *flags, 'about:blank'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        children = None
        try:
            with closing(_connect(profile, process)) as socket:
                browser = Browser(socket)
                try:
                    yield browser
                finally:
                    children = _children(process)
                    try:
                        browser.send('Browser.close')
                    except (OSError, RuntimeError, websocket.WebSocketException):
                        pass
        finally:
            _shutdown(process, _children(process) if children is None else children)
