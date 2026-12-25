"""Use a virtual authenticator and an isolated offline loopback origin."""
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from start import Handler, PORT, ThreadingHTTPServer

url=f'http://localhost:{PORT}/'
def chromium(pw,prf):
    b=pw.chromium.launch(channel='msedge')
    try:
        ctx=b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
        p=ctx.new_page()
        cdp=ctx.new_cdp_session(p)
        cdp.send('WebAuthn.enable')
        cdp.send('WebAuthn.addVirtualAuthenticator',{'options':dict(protocol='ctap2',ctap2Version='ctap2_1',
          transport='internal',hasResidentKey=True,hasUserVerification=True,isUserVerified=True,
          automaticPresenceSimulation=True,hasPrf=prf)})
        errors=[]
        p.on("pageerror",lambda e:errors.append(str(e)))
        p.goto(url)
        p.set_default_timeout(5000)
        def spread():
            rect=p.locator('#pad').bounding_box()
            def fire(name,x):
                cdp.send('Input.dispatchTouchEvent',{'type':'touch'+name,
                  'touchPoints':[dict(id=i,x=v,y=rect["y"]+rect["height"]/2) for i,v in enumerate(x)]})
            fire('Start',[155,235])
            for k in range(1,6):fire('Move',[155-k*12,235+k*12])
            fire('End',[])
        def report():
            print(p.locator('main').inner_text().replace('\n',' / '),flush=True)
            assert not errors,errors
        spread()
        expect(p.locator('#go')).to_be_enabled()
        report()
        expect(p.locator('#make')).to_have_text('已创建')
        for n in range(2):
            p.locator('#go').tap()
            expect(p.locator('#go')).to_be_enabled()
            report()
            expect(p.locator('#verify')).to_have_text('已通过')
            if not prf or p.locator('#decrypt').inner_text()=='解锁成功':break
        expect(p.locator('#decrypt')).to_have_text('解锁成功' if prf else '未返回 PRF')
        assert p.evaluate('localStorage.length')==0
    finally:
        b.close()

def firefox(pw):
    path=next(Path('dist/test-browsers').glob('firefox-*/firefox/firefox.exe'))
    b=pw.firefox.launch(executable_path=path)
    try:
        p=b.new_page(viewport={'width':360,'height':740})
        p.goto(url)
        expect(p.locator('#go')).to_be_enabled()
        assert p.evaluate('document.body.scrollWidth===innerWidth')
        p.evaluate("""()=>{navigator.credentials.create=async()=>{throw new DOMException('','NotAllowedError')}}""")
        p.locator('#go').click()
        expect(p.locator('#notice')).to_contain_text('NotAllowedError')
        expect(p.locator('#go')).to_be_enabled()
        p.goto((Path(__file__).parent/'extension/index.html').resolve().as_uri())
        expect(p.locator('#go')).to_be_disabled()
        print('Firefox: local page, cancelled request, file detection OK')
    finally:
        b.close()
with ThreadingHTTPServer(('127.0.0.1',PORT),Handler) as server, sync_playwright() as pw:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        firefox(pw)
        chromium(pw,True)
        chromium(pw,False)
    finally:server.shutdown()
