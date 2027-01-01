"""Keyboard repeats, long completions, draft protection and reentrant search groups."""
import sys
from directory import ROOT, expect, isolated, open_page, sync_playwright


def hold_enter(p):
    for _ in range(4):
        p.keyboard.down('Enter')
    p.keyboard.up('Enter')


def check(ctx, url, lite):
    p, errors = open_page(ctx, url)
    p.evaluate("""()=>{
      window.submissions=[]
      Platform.search=async text=>submissions.push(text)
    }""")
    q = p.locator('#q')
    q.fill('一次')
    hold_enter(p)
    assert p.evaluate('submissions.splice(0)') == ['一次']
    q.fill('test')
    p.locator('#engine').press('ArrowDown')
    hold_enter(p)
    expect(q).to_be_focused()
    assert p.evaluate('submissions') == []
    q.fill('ff')
    q.press('ArrowDown')
    hold_enter(p)
    assert p.evaluate('submissions.splice(0)') == ['FFmpeg']

    # Do not silently discard a draft via either close gesture.
    q.fill('测试词')
    p.click('#engine')
    p.locator('#engineRow [data-engine=bing]').click(button='right')
    draft = p.locator('#quickEngines input').first
    draft.fill('未保存的名字')
    p.once('dialog', lambda dialog: dialog.dismiss())
    p.keyboard.press('Escape')
    expect(draft).to_have_value('未保存的名字')
    p.once('dialog', lambda dialog: dialog.dismiss())
    p.click('#close')
    expect(draft).to_have_value('未保存的名字')
    p.once('dialog', lambda dialog: dialog.accept())
    p.keyboard.press('Escape')
    expect(draft).to_have_count(0)
    expect(q).to_have_value('测试词')

    p.set_viewport_size(dict(width=320, height=568))
    q.fill('长关键词测试'*8)
    parts = p.locator('.suggestParts').first
    expect(parts).to_be_visible()
    p.wait_for_function("""()=>{
      const el=document.querySelector('.suggestParts')
      if(!el)return false
      const prefix=el.querySelector('b'),suffix=el.querySelector('span')
      const row=el.closest('.wordLine').getBoundingClientRect()
      const tail=suffix.getBoundingClientRect()
      return prefix.scrollWidth>prefix.clientWidth&&suffix.clientWidth>0&&
        suffix.clientWidth>=suffix.scrollWidth&&tail.right<=row.right&&row.right<=innerWidth
    }""")
    if not lite and p.evaluate("typeof omniData!=='undefined' && enabled('omni')"):
        check_groups(p)
        check_rapid_reopen(p)
        if p.evaluate("feature('full') && enabled('full')"):
            check_reserved_queries(p)
            check_hidden_sites(p)
            check_multiselect_fields(p)
    assert not errors, errors


def check_rapid_reopen(p):
    # close is queued. A second preview can already own the same dialog.
    p.locator('#q').fill('机器学习')
    p.locator('[data-tab=groups]').click()
    restored, blocked = p.evaluate("""async()=>{
      const groups=()=>sug.querySelectorAll('.groupHit')
      groups()[0].click()
      const closed=new Promise(resolve=>dlg.addEventListener('close',resolve,{once:true}))
      dlg.close()
      Suggestions.resume('groups')
      const second=groups()[1], id=second.dataset.group
      second.click()
      await closed
      await new Promise(resolve=>setTimeout(resolve,0))
      const key=new KeyboardEvent('keydown',{key:'Enter',repeat:true,bubbles:true,cancelable:true})
      $('#run').dispatchEvent(key)
      return [id,key.defaultPrevented]
    }""")
    assert blocked, 'closing the old preview disabled Enter repeat protection'
    p.keyboard.press('Escape')
    expect(p.locator('.groupHit:focus')).to_have_attribute('data-group', restored)
    p.keyboard.press('Escape')


def check_reserved_queries(p):
    # The manager must not copy a reserved query into its own quick panel.
    q = p.locator('#q')
    q.fill('   ::synthetic-alias')
    p.evaluate('()=>TablayOmni.quick(q.value)')
    quick = p.locator('#tablay-omnisearch #quick #queryBox input')
    expect(quick).to_have_value('')
    p.keyboard.press('Escape')
    expect(q).to_have_value('   ::synthetic-alias')
    if not p.evaluate('Platform.extension'):
        # In the offline file build, Shift+Alt+1 opens a new tab via window.open.
        p.evaluate("""()=>{
          window.tabAttempts=[]
          window.savedOpen=window.open
          window.open=()=>({location:{replace:url=>tabAttempts.push(url)}})
        }""")
        try:
            p.keyboard.press('Shift+Alt+1')
            assert p.evaluate('tabAttempts') == []
            p.evaluate('()=>TablayOmni.quick()')
            quick.fill('::synthetic-alias')
            quick.press('Shift+Enter')
            assert p.evaluate('tabAttempts') == []
            p.keyboard.press('Escape')
            q.fill('public')
            p.keyboard.press('Shift+Alt+1')
            assert p.evaluate("tabAttempts.length===1&&tabAttempts[0].includes('public')")
        finally:
            p.evaluate('window.open=window.savedOpen')


def check_hidden_sites(p):
    p.evaluate("""async()=>{
      await view(true,'tablet')
      q.value='query'
      window.opens=[]
      Platform.open=async url=>opens.push(url)
      preview('桌面文件夹',[
        {id:'google',name:'隐藏原件',hidden:'tablet'},
        {id:'google',name:'公开副本'},
        {id:'baidu',name:'公开原件'},
        {id:'baidu',name:'隐藏副本',hidden:'both'},
        {name:'隐藏子目录',hidden:'tablet',items:[{id:'github',name:'隐藏后代'}]},
        {name:'公开目录',items:[{id:'bing',name:'另一桌面隐藏',hidden:'directory'},
                              {id:'bilibili',name:'内部隐藏',hidden:'both'}]}
      ])
    }""")
    choices = p.locator('#choices')
    expect(choices.locator('.choice span')).to_have_text(['公开副本','公开原件'])
    assert '隐藏' not in choices.inner_text()
    p.locator('#deep').check()
    expect(choices.locator('.choice span')).to_have_text(['公开副本','公开原件','另一桌面隐藏'])
    expect(choices.locator('.skip')).to_have_count(0)
    p.click('#run')
    expect(p.locator('#run')).to_have_text('完成')
    assert p.evaluate('opens.length') == 3
    p.click('#run')
    expect(p.locator('#modal')).to_be_hidden()


def check_multiselect_fields(p):
    p.evaluate("""async()=>{
      await view(true,'tablet')
      state.motion=false
      const field=state.placements.find(w=>w.type==='search')
      state.placements.push({...field,uid:Core.uid(),y:65})
      draw()
      toggleSelect()
      selection.add({name:'测试站点',id:'github'})
      refreshSelection()
      window.opens=[]
      Platform.open=async url=>opens.push(url)
    }""")
    q = p.locator('#q')
    original = p.locator('form.miniSearch').get_attribute('data-placement')
    for i, text in enumerate([':', '   ::synthetic-alias']):
        if i:
            p.locator('.miniSearch:not(form) input').click()
            expect(q).to_be_focused()
            assert p.locator('form.miniSearch').get_attribute('data-placement') != original
        q.fill(text)
        p.click('#review')
        assert not p.evaluate('dlg.open'), 'reserved keyword reached the preview'
        expect(q).to_have_value(text)
    assert p.evaluate('opens') == []
    q.fill('public')
    p.click('#review')
    p.click('#run')
    expect(p.locator('#run')).to_have_text('完成')
    assert p.evaluate('opens') == ['https://github.com/search?q=public']
    p.click('#run')
    p.click('#doneEditing')


def check_groups(p):
    p.wait_for_function('!!omniData')
    q = p.locator('#q')
    p.set_viewport_size(dict(width=390, height=360))
    q.fill('机器学习')
    q.press('ArrowDown')
    p.keyboard.press('ArrowLeft')
    focus = p.locator('.groupHit:focus')
    expect(focus).to_have_count(1)
    group = focus.get_attribute('data-group')
    hold_enter(p)
    run = p.locator('#run')
    expect(run).to_be_visible()
    assert run.evaluate('e=>{const r=e.getBoundingClientRect();return r.y>=0&&r.bottom<=innerHeight}')
    assert p.evaluate('submissions') == []
    p.keyboard.press('Escape')
    expect(focus).to_have_attribute('data-group',group)
    expect(q).to_have_value('机器学习')

    # A slow opener, a dismissed dialog and a second click still describe one batch.
    p.set_viewport_size(dict(width=1280,height=820))
    p.evaluate("""()=>{
      window.opens=[]
      const gate=new Promise(resolve=>window.releaseBatch=resolve)
      Platform.open=async url=>{
        opens.push(url)
        const attempt=opens.length
        await gate
        if(attempt===1)throw Error('test retry')
      }
    }""")
    p.on('dialog',lambda d:d.accept())
    def preview():
        q.fill('GitHub')
        p.locator('[data-tab=groups]').click()
        p.locator('.groupHit').first.click()
        expect(run).to_be_enabled()
    preview()
    count = p.locator('#choices input:checked').count()
    assert count > 1
    run.click()
    p.wait_for_function('opens.length>0')
    p.keyboard.press('Escape')
    preview()
    run.click()
    p.evaluate('releaseBatch()')
    expect(run).to_have_text('仅重试失败的 1 项')
    assert p.evaluate('[opens.length,new Set(opens).size]') == [count,count]
    run.click()
    expect(run).to_have_text('完成')
    assert p.evaluate('[opens.length,opens.at(-1)===opens[0]]') == [count+1,True]
    run.click()
    expect(p.locator('#modal')).to_be_hidden()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','lite-edge','via','extension']:
            lite = target.startswith('lite-')
            root = ROOT / 'dist'
            with isolated(pw,target.removeprefix('lite-'),root/'lite' if lite else root) as (ctx,url):
                check(ctx,url,lite)
                print(target, 'search interactions OK')
