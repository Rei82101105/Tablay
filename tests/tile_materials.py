"""Offline coverage for group headings, material changes and motion without layout changes."""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from directory import open_page
from integration import ROOT, isolated
from tile_performance import seed_wallpaper


def prepare(page):
    page.evaluate("""async()=>{
      await view(false)
      state.motion=false
      state.onlineIcons=false
      state.tileDesktopPinned=true
      Core.setEnabled(state,'tiles',true)
      const sites=[],groups=[]
      function section(name,lane,size,links){
        const pins=links.map(entry=>{
          const [id,title,description]=entry
          const url=Core.home(id)
          if(!url)throw Error('missing fixture: '+id)
          const item={uid:Core.uid(),name:title,url}
          if(description)item.description=description
          sites.push(item)
          return {uid:item.uid,size}
        })
        groups.push({name,lane,pins})
      }
      section('收藏夹栏',0,'m',[['github','GitHub'],['bilibili','哔哩哔哩'],['zhihu','知乎'],['youtube','YouTube'],
        ['scholar','Google 学术'],['douban','豆瓣'],['xiaohongshu','小红书'],['wikipedia','维基百科']])
      section('开发与参考',1,'full',[['mdn','MDN Web Docs','Web 开发文档与示例'],['github','GitHub','收藏的代码仓库'],
        ['npm','npm','JavaScript 软件包'],['stackoverflow','Stack Overflow','开发者问答']])
      section('学术检索',2,'strip',[['arxiv','arXiv','论文预印本'],['zenodo','Zenodo','开放研究数据'],
        ['cnki','中国知网','期刊与学位论文'],['scholar','Google 学术','文献追踪'],['wanfang','万方数据']])
      section('阅读与影音',3,'m',[['youtube','YouTube'],['pinterest','Pinterest'],['spotify','Spotify'],['steam','Steam'],
        ['juejin','稀土掘金'],['bilibili','哔哩哔哩'],['douban','豆瓣电影'],['zhihu','知乎专栏']])
      section('搜索',0,'short',[['google','Google'],['bing','Bing'],['baidu','百度'],['baiduxueshu','百度学术']])
      section('灵感',2,'full',[['pinterest','Pinterest','整理设计参考'],['bilibili','哔哩哔哩','收藏的课程']])
      section('购物',3,'short',[['taobao','淘宝'],['jd','京东'],['tmall','天猫']])
      section('',1,'strip',[['wikipedia','维基百科'],['juejin','稀土掘金','前端专栏']])
      state.pages=[{uid:Core.uid(),name:'常用网站',items:sites}]
      state.page=0
      state.desktopData={tiles:JSON.stringify({columns:4,lanes:4,groups})}
      await view(true,'tiles')
    }""")
    expect(page.locator('.t-section')).to_have_count(8)
    page.mouse.move(1, 1)


def sample(page, material):
    page.evaluate("""mode=>{state.windowsSettings=mode==='windows';syncMaterial()}""", material)
    expect(page.locator('html')).to_have_attribute('data-ui', material)
    page.evaluate("document.fonts.ready")
    return page.evaluate("""()=>{
      const el=s=>document.querySelector(s), style=s=>getComputedStyle(el(s))
      function alpha(s){
        const c=document.createElement('canvas').getContext('2d')
        c.fillStyle=s
        c.fillRect(0,0,1,1)
        return c.getImageData(0,0,1,1).data[3]
      }
      const geometry=[...document.querySelectorAll('.tileHome,.t-rail,.t-column,.t-head,.t-grip,.t-group-toggle,.t-grid,.t-pin,.t-label,.t-name,.t-detail')]
        .map(el=>{const {x,y,width,height}=el.getBoundingClientRect();return [x,y,width,height]})
      return {geometry,columns:document.querySelectorAll('.t-column').length,
        scroll:el('.t-scroll').scrollWidth-el('.t-scroll').clientWidth,
        glass:[...document.querySelectorAll('.tileHome,.tileHome *')].filter(n=>getComputedStyle(n).backdropFilter!=='none').map(n=>n.className),
        marker:getComputedStyle(el('.t-head .t-header'),'::after').backgroundColor,
        fills:['m','full','strip','short'].map(size=>alpha(style('.t-grid .t-pin[data-size='+size+']').backgroundColor)),
        heading:alpha(style('.t-head').backgroundColor),ink:style('.t-head .t-header').color,
        label:getComputedStyle([...document.querySelectorAll('.t-head .t-header span')].find(el=>!el.textContent),'::before').content}
    }""")


def reference_grid(page):
    """Four 515px groups at 125% display scale on a 2560px desktop."""
    from tile_four_cards import seed, settle
    seed(page, size='m', rows=12)
    page.set_viewport_size({'width': 2048, 'height': 1097})
    # ResizeObserver runs after the frame's animation callbacks.
    page.evaluate("new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))")
    settle(page)
    for skin in ('windows', 'modern'):
        sample_geometry = page.evaluate("""mode=>{
          state.windowsSettings=mode==='windows'
          syncMaterial()
          const rect=(q,root=document)=>root.querySelector(q).getBoundingClientRect()
          const site=rect('.t-grid>.t-pin'), icon=rect('.t-pin .t-mark'), label=rect('.t-pin .t-label')
          const cols=[...document.querySelectorAll('.t-column')]
          const header=rect('.t-head .t-header span')
          return [site.y,site.width,site.height,icon.width,icon.height,icon.y-site.y,
            label.left-site.x,header.left-site.x,rect('.t-pin+.t-pin').x-site.right,
            rect('.t-section+.t-section .t-pin').top-rect('.t-grid').bottom,
            ...cols.map(c=>c.getBoundingClientRect().left)].map(n=>Math.round(n*1.25))
        }""",skin)
        target = [129,125,125,40,40,40,10,0,5,70,108,718,1328,1938]
        assert len(sample_geometry)==len(target) and all(abs(a-b)<=1 for a,b in zip(sample_geometry,target)), (skin,sample_geometry)


def check(page, screenshots):
    reference_grid(page)
    page.set_viewport_size({'width': 2002, 'height': 1040})
    prepare(page)
    seed_wallpaper(page)
    for width, height in [(2002,1040), (1366,768), (820,710), (340,645)]:
        page.set_viewport_size({'width': width, 'height': height})
        page.evaluate("new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))")
        pair = {}
        for material in ('modern','windows'):
            pair[material] = sample(page, material)
            if screenshots and width in (2002, 1366, 340):
                screenshots.mkdir(parents=True, exist_ok=True)
                page.screenshot(path=screenshots/f'tiles-{material}-{width}.png')
        a,b = pair.values()
        assert a['geometry'] == b['geometry'], width
        assert a['columns'] == b['columns'] and (width != 2002 or b['columns'] == 4), width
        assert a['scroll'] <= 1 and b['scroll'] <= 1
        assert '未命名分组' in a['label']
        assert a['marker'] == b['marker'] and a['heading'] == b['heading'] == 0
        assert a['fills'] == [255]*4, a['fills']
        assert all(99 <= alpha <= 107 for alpha in b['fills']), b['fills']
        assert not a['glass'] and len([c for c in b['glass'] if 'tileHome' in c]) == 1, (a['glass'],b['glass'])
        assert not any('t-pin' in c or 't-head' in c for c in b['glass'])
    page.set_viewport_size({'width': 1366, 'height': 768})
    original = sample(page, 'windows')
    page.evaluate("()=>{ for(const key of ['--theme-primary','--accent'])document.body.style.setProperty(key,'#7653b7') }")
    changed = sample(page, 'windows')
    assert changed['marker'] != original['marker'] and changed['ink'] == original['ink']
    unnamed = page.locator('.t-head:has(.t-header span:empty)').first
    def hints():
        return unnamed.evaluate("""head=>[getComputedStyle(head.querySelector('.t-header span'),'::before').opacity,
          getComputedStyle(head.querySelector('.t-header'),'::after').opacity,
          getComputedStyle(head.querySelector('.t-group-toggle')).opacity]""")
    assert hints() == ['0']*3, hints()
    unnamed.hover()
    assert all(float(v)>0.5 for v in hints()), hints()
    page.mouse.move(1,1)
    assert hints() == ['0']*3, hints()
    toggle = page.locator('.t-group-toggle').first
    toggle.focus()
    toggle.press('Enter')
    expect(toggle).to_be_focused()
    expect(toggle).to_have_attribute('aria-expanded','false')
    assert toggle.inner_text().isdigit()
    toggle.blur()
    expect(toggle).to_have_css('opacity','1')
    toggle.press('Enter')
    expect(toggle).to_have_attribute('aria-expanded','true')
    expect(toggle).to_be_focused()
    page.emulate_media(forced_colors='active')
    forced = sample(page, 'windows')
    assert forced['geometry'] == changed['geometry']
    assert not forced['glass'], forced['glass']
    page.emulate_media(forced_colors='none',reduced_motion='reduce')
    assert page.evaluate("""()=>[...document.querySelectorAll('.t-head, .t-group-toggle, .t-grip')]
      .every(el=>getComputedStyle(el).transitionDuration==='0s')""")
    # The layout changes immediately, with a small visual follow-through on
    # nearby content in this lane. Neither quick repeats nor reduced motion
    # should leave any intersecting transforms behind.
    page.evaluate("()=>{state.motion=true; UIMotion.sync()}")
    for preference, effect in [('reduce',False),('no-preference',True)]:
        page.emulate_media(reduced_motion=preference)
        result = toggle.evaluate("""async button=>{
          const section=button.closest('.t-section')
          const lane=section.parentElement
          const runs=()=>document.getAnimations().filter(a=>a.id==='tile-disclosure')
          button.focus()
          button.click()
          const closed=runs()
          button.click()
          const open=runs()
          const local=open.every(a=>lane.contains(a.effect.target))&&closed.every(a=>lane.contains(a.effect.target))
          const cancelled=closed.every(a=>a.playState==='idle')
          await Promise.all(open.map(a=>a.finished.catch(()=>{})))
          return [!!closed.length,!!open.length,local,cancelled,runs().length,
            document.activeElement===button,button.getAttribute('aria-expanded')]
        }""")
        assert result == [effect,effect,True,True,0,True,'true'], (preference,result)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('--screenshots', type=Path)
    parser.add_argument('targets', nargs='*')
    args = parser.parse_args()
    with sync_playwright() as pw:
        for name in args.targets or ['edge']:
            with isolated(pw, name, args.dist.resolve()) as (ctx, url):
                page, errors = open_page(ctx, url)
                check(page, args.screenshots)
                assert not errors, errors
                print(name, 'tile materials and geometry OK', flush=True)
