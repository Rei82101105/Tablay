"""Keep editing and choosing results safe across delayed network responses."""
import sys
from directory import ROOT, expect, isolated, open_page, sync_playwright


def check(ctx,url,target):
    p,errors=open_page(ctx,url)
    q=p.locator('#q')
    p.evaluate("""()=>{
        window.searches=[]
        Platform.search=async text=>searches.push(text)
    }""")
    issues=[]
    def verify(ok,message):
        if not ok:
            issues.append(message)
    for term in ['GitHub','github','论文','Python 下载','FFmpeg 官方文档','天气预报','在线翻译','FF']:
        values=p.evaluate('name=>Completion.local(name).values',term)
        verify(len(values)>=8 and len(set(values))==len(values),(term,values))
        verify(all(not s.lower().endswith(' '+s.split(' ')[-1].lower()+' '+s.split(' ')[-1].lower())
                   and s.lower()!=term.lower()+' '+term.lower() for s in values),(term,values))
        if term=='FF':
            verify(values[:3]==['FFmpeg','FF14','FFlogs'] and any(s.startswith('FF14 ') for s in values),(term,values))
    if target=='extension':
        p.evaluate("""()=>{
          window.fetch=async()=>({ok:true,json:()=>new Promise(resolve=>{
           window.releaseHits=()=>resolve({AS:{Results:[{Suggests:[{Txt:'winter 在线'}]}]}})
          })})
        }""")
        q.fill('winter')
        p.wait_for_function('()=>!!window.releaseHits')
        first=p.locator('.wordLine .result').first
        first.hover()
        previous=first.inner_text()
        p.evaluate('releaseHits()')
        p.wait_for_timeout(130)
        verify(first.inner_text()==previous,'a delayed result took the place beneath the pointer')
        q.hover()
        expect(first).to_have_text('winter 在线',timeout=1800)
        q.press('Escape')
    q.fill('abc')
    q.press('ArrowDown')
    p.keyboard.press('d')
    verify(q.input_value()=='abcd' and q.evaluate('el=>el===document.activeElement'),'letter lost after keyboard movement')
    q.fill('abc')
    q.press('ArrowUp')
    p.keyboard.press('Backspace')
    verify(q.input_value()=='ab' and q.evaluate('el=>el===document.activeElement'),'backspace lost on suggestion')
    q.fill('orig')
    q.press('ArrowDown')
    p.keyboard.press('Tab')
    verify(q.input_value()=='orig 是什么','Tab did not complete the original query')
    assert p.evaluate('searches')==[]
    assert not errors,errors
    assert not issues,issues


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','lite-edge','extension']:
            root=ROOT/'dist'
            with isolated(pw,target.removeprefix('lite-'),root/'lite' if target.startswith('lite-') else root) as (ctx,url):
                check(ctx,url,target)
            print(target,'suggestion focus, offline topics and deferred online updates OK')
