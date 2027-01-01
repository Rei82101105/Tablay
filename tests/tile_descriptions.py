"""End-to-end, offline. Neither the user's sites nor any real permissions are used."""
import sys
from playwright.sync_api import sync_playwright, expect
from integration import ROOT,isolated,tile_tool
from directory import open_page
from tile_four_cards import seed,original
from tile_drag_workflow import pin,section,settle
from tile_mixed import choose

def prepare(p):
    seed(p,rows=4)
    p.evaluate("""async()=>{
      await view(false)
      const items=state.pages[0].items
      const targets=[
        'github.com/demo/blue?utm_source=test#readme','github.com/demo/green','github.com/demo/blue',
        'zhuanlan.zhihu.com/p/42','www.bilibili.com/video/BV111/?spm_id_from=3',
        'www.youtube.com/watch?v=j97d8GUt89Y&list=omit','www.example.com/a','www.example.com/b',
        'comments.example.com/written','example.org/private?token=SECRET','localhost/hidden','10.0.0.1/a',
        'www.empty.com/empty','x.com/demo/status/1234','www.example.com/','www.unsafe.com/signout',
        'www.canva.com/','www.instagram.com/reel/123/','www.bilibili.com/video/BV222/'
      ]
      items.forEach((s,i)=>{
        delete s.description
        s.name='收藏 '+i
        s.url='https://'+(targets[i]||'inside.local/'+i)
      })
      items[8].description='自己写的简介'
      await view(true,'tiles')
    }""")
    expect(pin(p,'收藏 0')).to_be_visible()
    assert not p.evaluate("performance.getEntriesByType('resource').some(r=>r.name.endsWith('/tiles/descriptions.js'))")
    mock(p)

def mock(p):
    p.evaluate("""()=>{
       const responses={
          'github.com/demo/blue':'<meta name="description" content="蓝色开发工具集。 Contribute to demo/blue development by creating an account on GitHub.">',
          'github.com/demo/green':'<meta property="og:description" content="轻量的 Markdown 工具 - demo/green">',
          'zhuanlan.zhihu.com/p/42':'<meta name="description" content="知乎，有问题就会有答案"><script type="application/ld+json">'+
             JSON.stringify({'@graph':[{'@type':'Organization',description:'全站描述'},{'@type':'Article',abstract:'离散几何中的图形算法'}]})+'</script>',
          'www.bilibili.com/video/BV111/':'<meta itemprop="description" content="流体力学实验课程, 视频播放量 10240、弹幕量 35"><img src="https://not-allowed.example/test">',
          'www.youtube.com/watch?v=j97d8GUt89Y':'<meta content="制作自己的 &amp; 控制台" name="twitter:description">',
          'www.example.com/a':'<title>Just a moment...</title><meta name="description" content="Checking your browser before accessing this page">',
          'www.example.com/b':'<html lang="zh"></html>',
          'www.example.com/':'<script type="application/ld+json">{"@type":"Organization","slogan":"面向学习者的文档"}</script>',
          'www.empty.com/empty':'<script>window.XSS=1</script><iframe src="https://not-allowed.example/"></iframe>',
          'www.canva.com/':'<title>Unsupported client – Canva</title><meta name="description" content="Unsupported client – Canva">',
          'www.instagram.com/reel/123/':'<meta name="description" content="Create an account or log in to Instagram">',
          'www.bilibili.com/video/BV222/':'<title>验证码_哔哩哔哩</title><meta name="description" content="出错了">',
          'www.bilibili.com/':'<meta name="description" content="哔哩哔哩社区">',
          'x.com/demo/status/1234':'<meta property="og:description" content="&lt;img src=x onerror=window.XSS=2&gt; 社交短文">'
       }
       window.logs={calls:[],grant:[],remove:[],allow:true,block:false}
       chrome.permissions.getAll=async()=>({origins:['https://github.com/*']})
       chrome.permissions.request=async({origins})=>{logs.grant.push(origins);return logs.allow}
       chrome.permissions.remove=async({origins})=>{logs.remove.push(origins);return true}
       const native=window.fetch
       window.fetch=async (url,opts={})=>{
          if(!String(url).startsWith('https://'))return native(url,opts)
          const {credentials,referrerPolicy,redirect}=opts
          const key=String(url).slice(8)
          logs.calls.push({key,credentials,referrerPolicy,redirect})
          if(logs.block)await new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(Error('stop')),{once:true}))
          return new Response(responses[key]||'',{status:key in responses?200:404,headers:{'content-type':'text/html;charset=UTF-8'}})
       }
    }""")

def launch(p):
    tile_tool(p,'批量调整磁贴').click()
    p.locator('.t-batch-menu [aria-label="补全书签简介"]').click()
    dlg=p.locator('dialog.tileDescriptions[open]')
    expect(dlg).to_be_visible()
    return dlg

def checks(p):
    prepare(p)
    before=original(p)
    dlg=launch(p)
    start=dlg.get_by_role('button',name='开始获取')
    expect(start).to_be_enabled()
    assert not p.evaluate('logs.calls.length||logs.grant.length')
    p.evaluate('logs.allow=false')
    start.click()
    expect(dlg).to_contain_text('未获得')
    assert not p.evaluate('logs.calls.length')
    p.evaluate('logs.allow=true')
    start.click()
    apply=dlg.get_by_role('button',name='应用所选')
    expect(apply).to_be_enabled(timeout=17000)
    logs=p.evaluate('logs')
    calls=[c['key'] for c in logs['calls']]
    assert len(calls)==len(set(calls)),calls
    assert all(c['credentials']=='omit' and c['redirect']=='error' and c['referrerPolicy']=='no-referrer' for c in logs['calls'])
    assert set(calls)==set(['github.com/demo/blue','github.com/demo/green','zhuanlan.zhihu.com/p/42',
        'www.bilibili.com/video/BV111/','www.youtube.com/watch?v=j97d8GUt89Y','www.example.com/a',
        'www.example.com/b','www.example.com/','www.empty.com/empty','www.empty.com/','x.com/demo/status/1234',
        'www.canva.com/','www.instagram.com/reel/123/','www.instagram.com/','www.bilibili.com/video/BV222/','www.bilibili.com/']),calls
    assert logs['grant'][1:]==logs['remove'] and len(logs['remove'])==1
    assert all(not v.startswith('https://github.com/') and '*' not in v[:-1] for v in logs['remove'][0])
    assert not p.evaluate("window.XSS||performance.getEntriesByType('resource').some(r=>r.name.includes('not-allowed.example'))")
    assert original(p)==before
    apply.click()
    expect(dlg).to_have_count(0)
    expected={0:'蓝色开发工具集。',1:'轻量的 Markdown 工具',2:'蓝色开发工具集。',3:'离散几何中的图形算法',
              4:'流体力学实验课程',5:'制作自己的 & 控制台',6:'面向学习者的文档',7:'面向学习者的文档',
              8:'自己写的简介',9:'example.org',10:'localhost',11:'10.0.0.1',12:'www.empty.com',14:'面向学习者的文档',
              16:'www.canva.com',17:'www.instagram.com',18:'哔哩哔哩社区'}
    for i,v in expected.items():expect(pin(p,'收藏 '+str(i)).locator('.t-detail')).to_have_text(v)
    expect(pin(p,'收藏 13').locator('.t-detail')).to_contain_text('社交短文')
    assert original(p)==before
    choose(p,pin(p,'收藏 3'),'m')
    expect(pin(p,'收藏 0').locator('.t-detail')).to_have_text(expected[0])
    pin(p,'收藏 3').hover()
    expect(p.locator('.t-book-hint')).to_contain_text(expected[3])
    choose(p,pin(p,'收藏 3'),'full')
    expect(pin(p,'收藏 0').locator('.t-detail')).to_have_text(expected[0])
    before=original(p)
    p.reload()
    expect(pin(p,'收藏 1').locator('.t-detail')).to_have_text(expected[1])
    assert original(p)==before
    section(p,'分类 0').locator('.t-group-toggle').click()
    p.keyboard.press('/')
    p.locator('.t-catalog input[type=search]').fill('蓝色开发工具集')
    expect(p.locator('.t-row').filter(has_text='收藏 0')).to_have_count(1)
    p.keyboard.press('Escape')
    mock(p)
    dlg=launch(p)
    p.evaluate('logs.block=true')
    dlg.get_by_role('button',name='开始获取').click()
    p.wait_for_function('logs.calls.length>0')
    p.keyboard.press('Escape')
    p.wait_for_function('logs.remove.length===1')
    assert original(p)==before and not p.evaluate('logs.calls.some(c=>c.key.startsWith("github.com/"))')
    expect(pin(p,'收藏 4').locator('.t-detail')).to_have_text(expected[4])

if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['extension']:
            with isolated(pw,target,ROOT/'dist') as (ctx,url):
                p,errors=open_page(ctx,url)
                p.set_default_timeout(6000)
                checks(p)
                assert not errors,errors
                print(target,'descriptions, metadata, permissions, cancellation, persistence and isolated search OK')
