"""Offline tests for the core wallpaper tools and optional library. No real profile or external requests."""
from integration import ROOT, isolated, sync_playwright, expect
import base64
import json
import sys
from tempfile import TemporaryDirectory
from pathlib import Path


def check(ctx, url, target):
    p = ctx.pages[0] if ctx.pages else ctx.new_page()
    p.set_default_timeout(5000)
    errors, requests = [], []
    p.on('pageerror', lambda error: errors.append(str(error)))
    p.on('request', lambda r: requests.append(r.url) if r.url.startswith('https://') else None)
    p.goto(url)
    p.wait_for_function('ready')
    p.evaluate("settings('home')")
    expect(p.locator('#wallBlur,#wallFile')).to_have_count(2)
    expect(p.locator('#wallBing,#wallTerm,#wallFolder,#studioContent [data-toggle=clock],#studioContent [data-toggle=date]')).to_have_count(0)
    if target != 'via':
        p.click('#wallQuickProjects')
        expect(p.locator('#wallWEPanel')).to_be_visible()
        expect(p.locator('#studioTitle')).to_have_text('壁纸引擎')
        expect(p.locator('#wallLib,#wallBing,.wallTabs')).to_have_count(0)
    p.click('#studioNav [data-section=plugins]')
    p.fill('#findPlugin','图库')
    expect(p.locator('.pluginGrid article:visible')).to_have_count(1)
    expect(p.locator('.pluginGrid article:visible')).to_have_attribute('data-module','wallpaper')
    p.fill('#findPlugin','Wallpaper Engine')
    expect(p.locator('.pluginGrid article:visible')).to_have_count(1)
    expect(p.locator('.pluginGrid article:visible')).to_have_attribute('data-module','wallengine')
    p.fill('#findPlugin','')
    # The old search term must still lead to both distinct destinations.
    results = p.locator('#settingResults [role=option]')
    p.fill('#findSetting','壁纸库')
    expect(results.filter(has_text='在线壁纸库')).to_be_visible()
    results.filter(has_text='本机壁纸库').click()
    expect(p.locator('#weBrowse')).to_have_text('本机壁纸库')
    p.click('#weTune')
    expect(p.locator('#wePickCurrent')).to_have_text('前往本机壁纸库')
    p.fill('#findSetting','壁纸库')
    results.filter(has_text='在线壁纸库').click()
    expect(p.locator('#studioTitle')).to_have_text('在线壁纸库')
    expect(p.locator('#wallSample')).to_be_visible()
    if target != 'extension':
        expect(p.locator('#wallBing')).to_have_count(0)
    for width in (1440, 740, 390, 320):
        p.set_viewport_size(dict(width=width, height=760))
        for plugin, selector, missing in [('wallpaper','#wallLib','#wallWEPanel'), ('wallengine','#wallProject','#wallLib')]:
            p.evaluate('id=>settings(id)',plugin)
            expect(p.locator(selector)).to_be_visible()
            expect(p.locator(missing)).to_have_count(0)
            assert p.evaluate('content.scrollWidth<=content.clientWidth'), (target, width, plugin)
            label = p.locator('#weBrowse' if plugin == 'wallengine' else '#studioTitle')
            assert label.evaluate('el=>el.scrollWidth<=el.clientWidth+1 && el.scrollHeight<=el.clientHeight+1'), (target,width,plugin)
    p.click('#studioNav [data-section=home]')
    p.click('[data-scene=aurora]')
    expect(p.locator('#wallMedia.aurora.still')).to_have_count(1)
    p.locator('#wallBlur').press('End')
    p.locator('#shadeLevel').press('End')
    assert p.evaluate("state.wallBlur===40&&state.shade===70")
    p.locator('#wallSample').hover()
    p.mouse.down()
    assert p.evaluate("studio.classList.contains('wallPeeking')")
    p.mouse.up()
    assert p.evaluate("!studio.classList.contains('wallPeeking')")
    p.reload()
    p.wait_for_function("ready&&state.wall==='aurora'&&state.wallBlur===40")
    p.emulate_media(reduced_motion='no-preference')
    p.evaluate("settings('home')")
    p.click('#wallPause')
    assert p.evaluate("state.wallPaused")
    p.click('#pluginNav [data-section=wallpaper]')
    p.click('#studioPower input')
    expect(p.locator('#wallBing,#wallTerm,#wallFolder')).to_have_count(0)
    assert p.evaluate("!state.wallpaper&&$('#wallMedia').style.filter==='blur(40px)'")
    p.evaluate("settings('wallengine')")
    expect(p.locator('#wallProject')).to_be_visible()
    expect(p.locator('#weSearch')).to_be_hidden()
    assert p.evaluate("!state.wallpaper&&state.wallengine")
    p.evaluate("settings('wallpaper')")
    p.click('#studioPower input')
    expect(p.locator('#wallMedia.aurora.still')).to_have_count(1)
    p.click('#studioNav [data-section=home]')
    p.click('#wallClear')
    p.locator('#wallBlur').press('Home')
    p.evaluate("closeStudio()")
    p.set_viewport_size(dict(width=390,height=780))
    # The quick picker belongs to the phone layout. Start it explicitly
    # now that fresh desktop profiles use Windows by default.
    p.evaluate("()=>{state.snapGrid=true;return view(true,'tablet')}")
    p.evaluate("organize(true)")
    p.click('#phoneWallpaper')
    p.click('#phoneWallPlugin')
    expect(p.locator('#wallSample')).to_be_visible()
    p.evaluate("closeStudio();organize(false);settings('home')")
    data = base64.b64decode(p.evaluate("document.createElement('canvas').toDataURL().split(',')[1]"))
    p.set_input_files('#wallFile', dict(name='sky.png', mimeType='image/png', buffer=data))
    expect(p.locator('#photo')).to_be_visible()
    assert p.evaluate("!state.bg&&$('#photo').src.startsWith('blob:')")
    p.reload()
    p.wait_for_function("ready&&!$('#photo').hidden")
    p.evaluate("settings('wallengine')")
    with TemporaryDirectory() as temp:
        folder = Path(temp) / 'sample'
        folder.mkdir()
        project = folder / 'project.json'
        project.write_text('{"type":"scene","title":"Sample scene","file":"scene.json"}')
        (folder / 'scene.pkg').write_bytes(b'fixture')
        (folder / 'preview.png').write_bytes(data)
        p.set_input_files('#wallFolder', str(folder))
        card = p.locator('#weGrid .weTile')
        expect(card).to_have_count(1)
        expect(card).to_contain_text('场景 · 封面')
        card.click()
        expect(p.locator('#wallName')).to_have_text('Sample scene')
        expect(p.locator('#wallKind')).to_contain_text('仅封面')
        if target == 'edge':
            import subprocess
            subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','color=c=blue:s=128x72:r=12',
                            '-t','1','-c:v','libvpx',str(folder/'clip.webm')],check=True)
            project.write_text('{"type":"video","file":"clip.webm"}')
            p.set_input_files('#wallFolder', str(folder))
            expect(card).to_contain_text('视频')
            expect(p.locator('#weSearch')).to_be_visible()
            card.click()
            p.wait_for_function("$('#wallMedia video')?.paused===false")
            assert p.evaluate("$('#wallMedia video').muted&&$('#wallMedia video').loop")
            p.evaluate("""()=>{
                Object.defineProperty(document,'hidden',{configurable:true,value:true})
                document.dispatchEvent(new Event('visibilitychange'))
            }""")
            assert p.evaluate("$('#wallMedia video').paused")
            p.evaluate("delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))")
            p.wait_for_function("!$('#wallMedia video').paused")
            p.click('#wallPause')
            assert p.evaluate("$('#wallMedia video').paused")
            # Even instant/reduced-motion startup has to wait for a frame.
            p.add_init_script("""(()=>{
                const media=HTMLMediaElement.prototype
                const src=Object.getOwnPropertyDescriptor(media,'src')
                Object.defineProperty(media,'src',{...src,set(value){
                    if(this.tagName==='VIDEO'&&value.startsWith('blob:')&&!window.startMovie){
                        window.startMovie=()=>src.set.call(this,value)
                        document.documentElement.dataset.movie='pending'
                    }else src.set.call(this,value)
                }})
            })()""")
            p.reload()
            p.locator('html[data-movie=pending]').wait_for(state='attached')
            p.wait_for_timeout(350)
            expect(p.locator('#paperIntro.waitForMedia')).to_be_visible()
            p.evaluate('startMovie()')
            p.wait_for_function("ready&&$('#wallMedia video')?.readyState>=2")
            expect(p.locator('#paperIntro')).to_have_count(0)
            assert p.evaluate("state.wallPaused&&$('#wallMedia video').paused")
            p.evaluate("settings('wallengine')")
    p.click('#studioPower input')
    assert p.evaluate("state.wallpaper&&!state.wallengine")
    p.evaluate("settings('home')")
    expect(p.locator('#wallQuickProjects')).to_have_count(0)
    p.evaluate("settings('wallpaper')")
    expect(p.locator('#wallTerm')).to_be_visible()
    assert not requests, requests
    # Simulate denial, a valid archive, network failure and Wikimedia results.
    p.route('https://**/*', lambda r:r.fulfill(status=200,body=data,content_type='image/png',
            headers={'Access-Control-Allow-Origin':'*'}))
    p.evaluate("""() => {
        window.allowed=false;window.calls=[];window.asked=[]
        Platform.extension=true
        Platform.api={permissions:{
          request:async q=>{asked.push(q.origins);return allowed},contains:async()=>true
        }}
        const blob=new Blob([Uint8Array.from(atob(document.createElement('canvas').toDataURL().split(',')[1]),c=>c.charCodeAt(0))],{type:'image/png'})
        window.fetch=async url=>{
         calls.push(url)
         const images=Array.from({length:8},(_,n)=>({url:'/th?id=OHR.'+n,urlbase:'/th?id=OHR.'+n,enddate:'20260710',copyright:'sky'}))
         const query={pages:{'1':{title:'File:Sky.png',pageid:1,imageinfo:[{width:2400,height:1200,thumburl:'https://upload.wikimedia.org/preview.png',url:'https://upload.wikimedia.org/sky.png'}]}}}
         if(url.includes('generator=categorymembers')&&!url.includes('gcmcontinue='))return {url,ok:true,json:async()=>({query,continue:{continue:'gcmcontinue||',gcmcontinue:'abc'}})}
         if(url.includes('generator=search')&&!url.includes('incategory'))return {url,ok:true,json:async()=>({error:{code:'cirrussearch-too-busy-error'}})}
         return {url,ok:!window.failRequest,status:503,json:async()=>({images,query}),blob:async()=>blob}
        }
        renderStudio()
    }""")
    p.click('#wallBing')
    expect(p.locator('#wallNote')).to_contain_text('未获得')
    assert p.evaluate('!calls.length&&asked.length===1')
    p.evaluate('allowed=true')
    p.click('#wallBing')
    expect(p.locator('.wallGallery button')).to_have_count(8)
    p.click('.wallDaily')
    expect(p.locator('#wallStop')).to_be_visible()
    assert p.evaluate("!$('#wallMedia video')")
    assert p.evaluate("calls.some(url=>url.endsWith('OHR.0_UHD.jpg')) && PaperMedia.record.blob.type==='image/png'")
    yesterday = p.evaluate('state.wall')
    p.evaluate("""async()=>{
        const db=await new Promise(resolve=>{
          const req=indexedDB.open('tablay.wallpapers.v1')
          req.onsuccess=()=>resolve(req.result)
        })
        await new Promise(resolve=>{
          const tx=db.transaction('media','readwrite'),store=tx.objectStore('media')
          const req=store.get(state.wall)
          req.onsuccess=()=>store.put({...req.result,day:'2000-01-01'},state.wall)
          tx.oncomplete=resolve
        })
        db.close()
        PaperMedia.record.day='2000-01-01'
        changePower('wallpaper',false)
        changePower('wallpaper',true)
    }""")
    p.wait_for_function("old=>state.wall!==old",arg=yesterday)
    assert p.evaluate('asked.length===2')
    p.click('#wallStop')
    expect(p.locator('#wallStop')).to_be_hidden()
    previous = p.evaluate('state.wall')
    p.evaluate('window.failRequest=true')
    p.click('#wallBing')
    expect(p.locator('#wallNote')).to_contain_text('503')
    assert p.evaluate('state.wall') == previous
    p.evaluate('window.failRequest=false')
    p.click('#wallLib')
    p.click('[data-category=mountains]')
    p.click('.wallPager [aria-label=下一页]')
    expect(p.locator('.wallPager span')).to_have_text('2')
    assert p.evaluate("calls.at(-1).includes('gcmcontinue=abc')")
    p.click('.wallPager [aria-label=上一页]')
    expect(p.locator('.wallPager span')).to_have_text('1')
    p.fill('#wallTerm','sky')
    p.press('#wallTerm','Enter')
    expect(p.locator('.wallGallery button')).to_have_count(1)
    assert p.evaluate("calls.at(-1).includes('incategory')")
    p.click('[data-category=""]')
    p.click('#wallFind')
    p.click('.wallGallery button')
    expect(p.locator('#wallKind')).to_have_text('Wikimedia Commons')
    assert p.evaluate('state.wall') != previous
    assert p.evaluate("calls.some(url=>url.includes('gapprefix=Sky'))")
    assert p.evaluate("""calls.at(-1)==='https://upload.wikimedia.org/sky.png' &&
        !calls.at(-2).includes('iiurlwidth') && !calls.some(url=>url.includes('iiurlwidth=1920'))""")
    p.click('#studioNav [data-section=data]')
    with p.expect_download() as download:
        p.click('#export')
    config=json.loads(download.value.path().read_bytes())
    assert 'wall' not in config and 'bg' not in config and 'wallPaused' not in config
    p.click('#studioNav [data-section=home]')
    p.click('[data-mode=silver]')
    assert p.evaluate("!state.wall&&state.mode==='silver'&&$('#photo').hidden")
    assert not errors, errors
    print(target,'wallpaper plugin OK',flush=True)


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','extension','via']:
            with isolated(pw,'edge' if target=='via' else target,ROOT/'dist') as (ctx,url):
                if target=='via':
                    url=(ROOT/'dist/via/Tablay.html').as_uri()
                check(ctx,url,target)
