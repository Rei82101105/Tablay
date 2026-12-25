"""Windows USB launcher for the isolated Firefox Android probe."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import os
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parent / 'extension'
PORT = 18763
FILES = {'/': ('index.html', 'text/html'), '/probe.js': ('probe.js', 'text/javascript'),
         '/probe.css': ('probe.css', 'text/css'), '/48.png': ('48.png', 'image/png')}

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.headers.get('Host') != f'localhost:{PORT}' or self.path not in FILES:
            self.send_error(404)
            return
        name, kind = FILES[self.path]
        data = (ROOT / name).read_bytes()
        self.send_response(200)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Security-Policy', "default-src 'self'; connect-src 'none'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(data)

def launch(web):
    adb = shutil.which('adb') or str(Path(os.getenv('LOCALAPPDATA', '')) / 'Android/Sdk/platform-tools/adb.exe')
    if not Path(adb).is_file():
        sys.exit('未找到 Android SDK Platform Tools 中的 adb。')
    def read(*args):
        return subprocess.check_output([adb, *args], text=True)
    devices = [line.split()[0] for line in read('devices').splitlines() if line.split()[1:]==['device']]
    if len(devices)!=1:
        sys.exit('请用数据线连接一台安卓设备，打开 USB 调试，解锁并在手机上允许本机调试。')
    serial = devices[0]
    def phone(*args, check=True):
        subprocess.run([adb, '-s', serial, *args], check=check)
    packages = read('-s',serial,'shell','pm','list','packages','org.mozilla').splitlines()
    apps = [p for p in ['org.mozilla.firefox','org.mozilla.firefox_beta','org.mozilla.fenix'] if 'package:'+p in packages]
    if not apps:
        sys.exit('未找到安卓版 Firefox，请安装或更新官方 Firefox。')
    app = apps[0]
    print('使用',app,flush=True)
    if web:
        url=f'http://localhost:{PORT}/'
        port=f'tcp:{PORT}'
        with ThreadingHTTPServer(('127.0.0.1', PORT), Handler) as server:
            phone('reverse','--no-rebind',port,port)
            try:
                print('请保持窗口开启。手机 Firefox 对照页',url,'，结束时按 Ctrl+C。',flush=True)
                phone('shell','am','start','-a','android.intent.action.VIEW','-d',url,'-p',app,check=False)
                server.serve_forever()
            finally:
                phone('reverse','--remove',port,check=False)
    else:
        npm=shutil.which('npm.cmd')
        if not npm:
            sys.exit('未检测到 npm，请使用已配置 Tablay 项目的 Windows 电脑。')
        print('即将重启手机 Firefox 加载临时测试扩展。请保存未提交的内容。')
        if input('手机 Firefox 已开启「通过 USB 远程调试」后，按回车继续，输入 q 退出。').strip():
            return
        subprocess.run([npm,'exec','--offline','--yes','--package=web-ext@10.10.0','--','web-ext','run',
                        '--target=firefox-android','--adb-bin',adb,'--adb-device',serial,'--firefox-apk',app,
                        '--source-dir',str(ROOT),'--no-reload'],check=True,cwd=ROOT.parent)

if __name__=='__main__':
    try:
        launch('--web' in sys.argv)
    except KeyboardInterrupt:
        print('测试已停止。')
    except (OSError,subprocess.CalledProcessError) as e:
        sys.exit(f'启动失败，请检查 USB 调试授权和工具。{type(e).__name__}')
