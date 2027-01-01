"""Hermetic Chromium/Edge checks for HTML artwork, domain caching and opt-in discovery."""
import sys
from base64 import b64decode, b64encode
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
from directory import open_page

ROOT=Path(__file__).resolve().parents[1]


def check(pw,target):
    ext=ROOT/'dist'/target
    edge=target=='edge'
    with pw.chromium.launch_persistent_context('',headless=True,channel='msedge' if edge else 'chromium',
            args=[f'--disable-extensions-except={ext}',f'--load-extension={ext}']) as ctx:
        requests=[]
        def respond(route):
            url=route.request.url
            requests.append(url)
            host,path=urlsplit(url).hostname,urlsplit(url).path
            headers={'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'}
            if (host,path)==('empty-art.example','/apple-touch-icon.png'):
                route.fulfill(body=transparent,content_type='image/png',headers=headers)
            elif (host,path) in [('example.org','/apple-touch-icon.png'),('time.com','/favicon/android-chrome-192x192.png'),
                               ('quota.example','/apple-touch-icon.png'),
                               ('www.niaogebiji.com','/apple-touch-icon.png'),('www.news.example','/art/logo.png'),
                               ('api.news.example','/art/logo.png'),('icons.duckduckgo.com','/ip3/missing-icon.site.ico')]:
                route.fulfill(path=ROOT/'assets'/'128.png',content_type='image/png',headers=headers)
            elif host in ('www.news.example','api.news.example') and path=='/':
                route.fulfill(body='<head><link rel="icon" href="http://127.0.0.1/bad.png"><link rel="apple-touch-icon" href="/art/logo.png"></head><script>window.ranScript=1</script><img src="https://tracking.example/pixel">',
                              content_type='text/html',headers=headers)
            else:route.fulfill(status=404,content_type='text/plain',body='not found',headers=headers)
        ctx.route('https://**/*',respond)
        ctx.route('http://**/*',respond)
        p,errors=open_page(ctx,'edge://newtab/' if edge else 'chrome://newtab/')
        transparent=b64decode(p.evaluate("""()=>{const el=document.createElement('canvas')
          el.width=el.height=64;return el.toDataURL().split(',')[1]}"""))
        payload=b64encode((ROOT/'assets'/'128.png').read_bytes()).decode()
        html=f"""<DL><DT><H3>书签栏</H3><DL>
        <DT><A HREF="https://embed.example/x" ICON="data:image/png;base64,{payload}">Embedded</A>
        <DT><A HREF="https://example.org/a?private=1" ICON="https://tracking.example/fake.png">First</A>
        <DT><A HREF="https://example.org/b#private">Second</A>
        <DT><H3>资讯</H3><DL>
        <DT><A HREF="https://time.com/">时代周刊</A>
        <DT><A HREF="https://www.niaogebiji.com/">鸟哥笔记</A>
        <DT><A HREF="https://missing-icon.site/story?q=private">External</A>
        <DT><A HREF="https://internal.private/">Internal</A>
        <DT><A HREF="https://member.bilibili.com/test">Video studio</A>
        <DT><A HREF="https://bilibili.com.fake.example/test">Different</A>
        <DT><A HREF="https://separator.mayastudios.com/index.php?t=horz#">─────────</A>
        <DT><A HREF="https://separator.mayastudios.com/index.php?t=horz#">─────资料────</A>
        <DT><H3>子目录</H3><DL><DT><A HREF="https://www.news.example/story">News</A></DL>
        </DL>
        <DT><A HREF="https://127.0.0.1/" ICON="data:image/png;base64,YmFkCg==">Private</A>
        </DL></DL>"""
        p.evaluate("""async text=>{
          await view(false)
          state.tileDesktopPinned=true;state.motion=false;state.onlineIcons=true
          await ensureCatalog()
          const meta=await BookStore.ingest(new File([text],'icon-test.html'))
          window.testBook=await BookStore.open(meta.id)
        }""",html)
        assert requests==[],requests
        assert 'data:image' not in p.evaluate('JSON.stringify(testBook.nodes)')
        p.evaluate("""async()=>{
          state=Core.copyBook(state,testBook,testBook.nodes,['tiles'],TARGET_INDEX).state
          await view(true,'tiles')
        }""")
        def image(label):
            return p.locator(f'.t-pin[aria-label="{label}"] .t-mark > img')
        def resolved(label):
            try:expect(image(label)).to_have_js_property('naturalWidth',128)
            except AssertionError:
                print('image failure',label,errors,requests,p.locator('.t-pin[aria-label="'+label+'"] .t-mark').evaluate('el=>el.innerHTML.slice(0,160)'))
                raise
            assert image(label).evaluate('el=>el.src.startsWith("data:image/png")')
        for label in ['Embedded','First','Second','鸟哥笔记','时代周刊']:
            resolved(label)
        expect(p.locator('.t-section .t-head .t-header span')).to_have_text(['未分类','资讯'])
        expect(p.locator('.t-pin[aria-label="子目录"]')).to_have_count(1)
        expect(p.locator('.t-pin[aria-label="─────────"]')).to_have_count(0)
        expect(p.locator('.t-pin[aria-label="─────资料────"]')).to_have_count(0)
        assert requests.count('https://example.org/apple-touch-icon.png')==1,requests
        assert not any('private' in u or 'tracking' in u or 'embed.example' in u or '127.0.0.1' in u or 'separator.' in u for u in requests),requests
        assert 'data:image' not in p.evaluate('saved')
        expect(p.locator('.t-pin[aria-label="External"] .siteLetter')).to_be_visible()
        expect(image('Video studio')).to_have_class('mini t-fallback')
        expect(p.locator('.t-pin[aria-label="Different"] .siteLetter')).to_be_visible()
        # A failed probe must not keep a browser tab or a login address in
        # a third-party lookup. No third party is enabled on a normal import.
        assert not any('duckduckgo' in url or 'google.com/s2' in url for url in requests)
        p.evaluate("""()=>{
          window.permLog=[]
          window.acceptArt=false
          const permissions=Platform.api.permissions
          const allowed=['https://example.org/*']
          permissions.getAll=async()=>({origins:allowed,permissions:[]})
          permissions.contains=async({origins})=>!!origins?.every(s=>allowed.includes(s))
          permissions.request=async({origins})=>{permLog.push(['ask',origins]);return window.acceptArt}
          permissions.remove=async({origins})=>{permLog.push(['remove',origins]);return true}
          settings('bookmarks')
        }""")
        p.locator('#siteArt').click()
        expect(p.locator('#artSource')).to_have_value(p.evaluate("Core.siteSource(state,'tiles')"))
        expect(p.locator('#artDeep')).to_be_checked()
        expect(p.locator('#artServices')).not_to_be_checked()
        p.locator('#artRun').click()
        expect(p.locator('#artStatus')).to_contain_text('未获得')
        assert [x[0] for x in p.evaluate('permLog')]==['ask']
        p.locator('#artDeep').uncheck()
        expect(p.locator('#artServices')).to_be_disabled()
        p.locator('#artDeep').check()
        p.locator('#artServices').check()
        p.evaluate("window.acceptArt=true")
        p.locator('#artRun').click()
        expect(p.locator('#artRun')).to_have_text('深度补全',timeout=15000)
        expect(p.locator('#artStatus')).to_contain_text('已缓存')
        assert p.evaluate('artProgress.value===artProgress.max')
        actions=p.evaluate('permLog')
        assert [x[0] for x in actions]==['ask','ask','remove'],actions
        assert set(actions[1][1])==set(actions[2][1])
        assert not any('*/*' in pattern or 'private' in pattern or '127.0.0' in pattern or 'time.com' in pattern
                       or 'embed.example' in pattern or 'example.org' in pattern for pattern in actions[1][1]),actions
        shared=[x for x in requests if 'duckduckgo' in x]
        assert 'https://icons.duckduckgo.com/ip3/missing-icon.site.ico' in shared,requests
        assert all(x in {'https://icons.duckduckgo.com/ip3/missing-icon.site.ico',
                         'https://icons.duckduckgo.com/ip3/member.bilibili.com.ico'} for x in shared),shared
        p.locator('#artClose').click()
        p.locator('#studioClose').click()
        resolved('External')
        assert p.evaluate("siteIcon.local({url:'https://embed.example/x'}).then(s=>s.startsWith('data:image/png'))")
        assert p.evaluate("""async()=>{
           const data=Array.from({length:160},(_,n)=>({title:'Item',url:'https://c'+n+'.example/'}))
           const job=new AbortController()
           const stats=await siteIcon.complete(data,{discover:true,signal:job.signal,
             progress:p=>{if(p.done)job.abort()}})
           return stats.done>0&&stats.done<10&&stats.total===160
        }""")
        # Use another origin for a direct API retry, since the modal above
        # just populated the first one and a hit should skip the network.
        before=len(requests)
        await_result=p.evaluate("""async()=>await siteIcon.complete([{url:'https://api.news.example/story?q=private',name:'News'},
           {url:'https://api.news.example/2',name:'News 2'},{url:'https://127.0.0.1/',name:'Private'}],
            {discover:true,retry:true})""")
        assert await_result['found']==1 and await_result['total']==1,await_result
        assert requests[before:].count('https://api.news.example/')==1,requests
        assert not p.evaluate('!!window.ranScript')
        assert all('127.0.0.1' not in url and 'private' not in url and 'tracking' not in url for url in requests)
        blank=p.evaluate("siteIcon.complete([{name:'Empty',url:'https://empty-art.example/page'}])")
        assert blank['done']==1 and blank['found']==blank['saved']==0,blank
        # If persistent storage is denied, keep the usable in-memory bitmap
        # but never promise the user that it will work after closing this tab.
        quota=p.evaluate("""async()=>{
          const save=iconStore.put
          try{
            iconStore.put=async()=>false
            return await siteIcon.complete([{name:'Quota',url:'https://quota.example/'}])
          }finally{iconStore.put=save}
        }""")
        assert quota['done']==quota['found']==1 and quota['saved']==0,quota
        before=len(requests)
        ctx.set_offline(True)
        p.reload()
        for label in ['Embedded','First','Second','鸟哥笔记','时代周刊','External']:
            resolved(label)
        p.locator('.t-pin[aria-label="子目录"]').click()
        resolved('News')
        assert len(requests)==before,requests[before:]
        assert not errors,errors
        print(target,'embedded + 4 domains, duplicate, separator, discovery, offline reopen OK')


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['chrome','edge']:
            check(pw,target)
