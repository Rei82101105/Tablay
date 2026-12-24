"""Verify Firefox override via a disposable extension fixture. No live profile."""
import json, shutil, tempfile, time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from selenium import webdriver

dist=Path(__file__).resolve().parents[1]/'dist'
class Probe(BaseHTTPRequestHandler):
    result=None
    def do_GET(self):
        Probe.result=self.path
        self.send_response(204)
        self.end_headers()

options=webdriver.FirefoxOptions()
options.add_argument('-headless')
exe=next((dist/'drivers').glob('firefox/win64/*/firefox.exe'),None)
if exe:
    options.binary_location=str(exe)
with tempfile.TemporaryDirectory() as temp, HTTPServer(('127.0.0.1',0),Probe) as server, webdriver.Firefox(options=options) as driver:
    tmp=Path(temp)/'tablay'
    shutil.copytree(dist/'firefox',tmp)
    with (tmp/'app.js').open('a',encoding='utf-8') as script:
        script.write("""
;window.addEventListener('load', async () => {
 let status='failed'
 try {
   if(Platform.icons.allowed) throw Error('Remote icons enabled without consent')
   const sample=siteIcon({name:'Offline',url:'https://example.org/path',bookmarkId:'test'})
   if(sample.includes('favicon.ico')) throw Error('Unapproved remote icon')
   if(!document.querySelector('#q') || !browser.search?.query) throw Error('search')
   const clock=document.querySelector('#clock')
   for(let retry=0;!clock.onclick&&retry<80;retry++)await new Promise(resolve=>setTimeout(resolve,50))
   if(!clock.onclick)throw Error('desktop not ready')
   clock.click()
   await new Promise(resolve=>setTimeout(resolve,800))
   if(!document.querySelector('.launch')) throw Error('desktop')
   if(!document.querySelector('.stack')) throw Error('folder')
   await TablayOmni.enable(true)
   const config=await TablayOmni.get()
   if(config.engines.length!==4 || config.allEngines.length!==579 || TablayOmni.canSidebar) throw Error('catalog '+config.allEngines.length)
   await TablayOmni.open('groups')
   if(!TablayOmni.active()) throw Error('manager')
   status='pass'
 }catch(e){status=encodeURIComponent(e.message.slice(0,60))}
 await browser.tabs.create({url:'http://127.0.0.1:PORT/'+status})
})
""".replace('PORT',str(server.server_port)))
    print('Firefox',driver.capabilities['browserVersion'],driver.install_addon(str(tmp),temporary=True))
    time.sleep(1)
    helper=Path(temp)/'opener'
    helper.mkdir()
    (helper/'manifest.json').write_text(json.dumps(dict(manifest_version=2,name='New tab test',version='1.0',background={'scripts':['open.js']})))
    (helper/'open.js').write_text("browser.tabs.create({})")
    driver.install_addon(str(helper),temporary=True)
    server.timeout=10
    server.handle_request()
    assert Probe.result=='/pass',Probe.result
    print('Firefox new tab, search API, desktop, folders and OmniSearch passed')
