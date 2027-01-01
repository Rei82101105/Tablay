"""Offline reading position and focus, using the built directory in a disposable profile."""
import sys

from directory import ROOT, expect, isolated, open_page, sync_playwright


SETUP = """async glass=>{
  await view(true,'directory')
  Object.assign(state,{motion:false,windowsSettings:glass,onlineIcons:false,enhanceIcons:false})
  const site=i=>({uid:'s'+i,name:'Site '+i,url:'https://example.invalid/'+i})
  const folder=(i,child)=>({uid:'f'+i,name:'Level '+i,items:[child]})
  const sites=Array.from({length:200},(_,i)=>site(i))
  sites[155].name=sites[156].name='同名长标题'.repeat(15)
  const tree=folder(1,folder(2,folder(3,site(333))))
  current().items=[...sites,tree,...Array.from({length:12},(_,i)=>folder(i+4,site(i+500)))]
  if(state.pages.length<2)state.pages.push({uid:'second',items:[]})
  state.pages[1].items=[site(400)]
  if(!draw())throw Error('Cannot save fixture')
  const links=()=>[...document.querySelectorAll('.dirList .siteLink')]
  const get=id=>links().find(el=>el.member.uid===id)
  const identify=el=>el.member?.uid||el.id||el.dataset.page||el.tagName
  window.readPoint=id=>{
    const body=$('.dirList'),r=body.getBoundingClientRect()
    const visible=el=>{
      const b=el.getBoundingClientRect()
      return b.height&&b.bottom>r.top&&b.top<r.bottom
    }
    const first=links().find(visible),target=get(id)
    const offset=el=>el&&Math.round(el.getBoundingClientRect().top-r.top)
    const icon=get('s156')?.querySelector('.mini')
    return {focus:identify(document.activeElement),first:first?.member.uid,dy:offset(first),
      top:body.scrollTop,item:offset(target),visible:!!target&&!!visible(target),
      icon:icon?.className,root:scrollY,opened:opened?.uid}
  }
  window.watch=()=>{
    const node=get('s156'),icon=node.querySelector('.mini')
    const report={frames:0,blank:0,missingIcon:0}
    const sample=()=>{
      const b=$('.dirList'),r=b.getBoundingClientRect()
      report.frames++
      if(!r.height||getComputedStyle(b).opacity==='0'||!links().some(el=>{
        const t=el.getBoundingClientRect()
        return t.height&&t.bottom>r.top&&t.top<r.bottom
      }))report.blank++
      if(!get('s156')?.querySelector('.mini')?.offsetWidth)report.missingIcon++
      token=requestAnimationFrame(sample)
    }
    let token
    sample()
    window.finishWatch=()=>{
      cancelAnimationFrame(token)
      return {...report,sameLink:node===get('s156'),sameIcon:icon===get('s156')?.querySelector('.mini')}
    }
  }
}"""


def frames(p):
    p.evaluate('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))')


def run(ctx, url, keyboard):
    p, errors = open_page(ctx, url)
    p.set_viewport_size(dict(width=1100, height=670))
    p.evaluate(SETUP, keyboard)
    expect(p.locator('html')).to_have_attribute('data-ui', 'windows' if keyboard else 'modern')
    frames(p)
    mode = 'keyboard/glass' if keyboard else 'mouse/solid'
    failed = []

    def check(ok, message):
        if not ok:
            failed.append(message)

    def point(stage, uid, focus=None):
        frames(p)
        pos = p.evaluate('readPoint', uid)
        print(mode, stage, pos, flush=True)
        check(pos['visible'] and pos['root'] == 0, stage + ' lost item')
        check(pos['focus'] == (focus or uid), stage + ' focus')
        return pos

    def site(i):
        return p.locator(f'.siteLink[href="https://example.invalid/{i}"]')

    def activate(control):
        if keyboard:
            for _ in range(4):
                if control.evaluate('el=>el===document.activeElement'):
                    break
                p.keyboard.press('Tab')
            expect(control).to_be_focused()
            p.keyboard.press('Enter')
        else:
            control.click()

    def action(item, label):
        if keyboard:
            item.press('Shift+F10')
            p.keyboard.press('End')
            if label == '编辑网址':
                p.keyboard.press('ArrowUp')
                p.keyboard.press('ArrowUp')
            expect(p.locator('#dirMenu :focus')).to_have_text(label)
            p.keyboard.press('Enter')
        else:
            item.click(button='right')
            p.locator('#dirMenu').get_by_text(label, exact=True).click()

    def switch(desktop):
        if keyboard:
            p.keyboard.press('Alt+m')
        else:
            p.mouse.click(8, 80, button='right')
            p.click('#deskModes')
            p.click(f'[data-view-mode={desktop}]')

    # Position each fixture well down the list, then exercise real controls.
    heading = p.locator('.dirHeading').first
    heading.evaluate("b=>b.scrollIntoView({block:'center'})")
    if keyboard:
        site(199).focus()
    activate(heading)
    home = point('level 1', 'f1', 'folderClose')
    for depth in (2, 3):
        activate(p.locator(f'#inside .launch[aria-label="Level {depth}"]'))
        point(f'level {depth}', 'f1', 'folderBack')
    for depth in (3, 2, 1):
        if keyboard:
            p.keyboard.press('Escape')
        else:
            p.click('#folderBack' if depth > 1 else '#folderClose')
        back = point(f'back {depth}', 'f1', f'f{depth}')
        check(back['top'] == home['top'], 'folder scroll')

    site(155).evaluate("b=>b.scrollIntoView({block:'center'})")
    frames(p)
    for i in (155, 156):
        check(site(i).evaluate("""el=>[el.title,el.getAttribute('aria-label')].every(
          text=>text?.includes(el.member.name)&&text.includes(el.member.url))"""), f'name s{i}')
    action(site(155), '编辑网址')
    expect(p.locator('#title')).to_be_focused()
    start = point('editor', 's155', 'title')
    p.fill('#title', 'Renamed')
    p.evaluate('watch()')
    if keyboard:
        p.keyboard.press('Enter')
    else:
        p.click('#ok')
    expect(site(155)).to_contain_text('Renamed')
    edited = point('rename', 's155')
    check(edited['top'] == start['top'], 'rename scroll')
    action(site(155), '移除')
    expect(site(155)).to_have_count(0)
    after = point('remove', 's156')
    icons = p.evaluate('finishWatch()')
    print(mode, 'edit frames', icons)
    check(not icons['blank'] and not icons['missingIcon'], 'empty edit frame')

    # Use the real tab controls and the shared desktop switch. Keep detached
    # references only for this probe, so the lifecycle GC test stays separate.
    site(156).focus()
    p.evaluate("""()=>{window.retired=[$('.dirHeading'),$('.dirBar [data-page="1"]'),
      $('.dirControls input'),$('.dirStyle')]}""")
    for page in (1, 0):
        if keyboard:
            p.keyboard.press('PageDown' if page else 'PageUp')
        else:
            p.click(f'.dirBar [data-page="{page}"]')
        expect(p.locator('.dirBar .active')).to_have_attribute('data-page', str(page))
    returned = point('page return', 's156')
    check(returned['top'] == after['top'], 'page scroll')
    retired = p.evaluate("""()=>{
      const [link,tab,input,layout]=retired
      link.click()
      const stale=!!opened
      if(stale)closeFolder(true)
      tab.click()
      const changed=state.page!==0
      if(changed)goPage(0)
      layout.click()
      const menu=!$('#dirMenu').hidden
      if(menu)DeskContext.dismiss()
      window.retired=null
      return [stale,changed,!!input.oninput,menu]
    }""")
    check(not any(retired), f'retired responses {retired}')

    site(156).focus()
    before = point('before insert', 's156')
    p.evaluate("""()=>{
      current().items.unshift(...Array.from({length:40},(_,i)=>({
        uid:'new'+i,name:'New '+i,url:'https://new.invalid/'+i})))
      if(!draw())throw Error('Insert failed')
    }""")
    inserted = point('insert', 's156')
    check((before['first'], before['dy']) == (inserted['first'], inserted['dy']), 'insert anchor')
    site(156).focus()
    baseline = point('before switch', 's156')
    for repeat in range(2):
        switch('minimal')
        expect(p.locator('#directory > *')).to_have_count(0)
        switch('directory')
        expect(site(156)).to_be_visible()
        resume = point(f'desktop return {repeat}', 's156')
        check(resume['top'] == baseline['top'], 'desktop scroll')

    site(156).focus()
    wide = point('wide', 's156')
    p.set_viewport_size(dict(width=390, height=670))
    narrow = point('narrow', 's156')
    check(abs(narrow['item']-wide['item']) <= 1, 'resize anchor')

    # Return while the host's delayed clear is pending, at two points in
    # the transition. The old cleanup must not take the new view with it.
    p.emulate_media(reduced_motion='no-preference')
    reversals = p.evaluate("""async()=>{
      state.motion=true
      UIMotion.sync()
      const results=[]
      for(const progress of [.3,.7,.3,.7,.3]){
        await view(false)
        await new Promise(done=>setTimeout(done,UIMotion.time.tint*progress))
        await view(true,'directory')
        await new Promise(requestAnimationFrame)
        const {visible,focus,top}=readPoint('s156')
        results.push([visible,focus,top])
      }
      await new Promise(done=>setTimeout(done,UIMotion.time.tint+60))
      return results
    }""")
    print(mode, 'reversals', reversals)
    check(all(row == [True, 's156', narrow['top']] for row in reversals), 'interrupted switch')
    point('settled', 's156')
    p.emulate_media(reduced_motion='reduce')

    # Reading by wheel must work without a focused link, too.
    p.evaluate("()=>{q.focus();$('.dirList').scrollTop=955}")
    frames(p)
    scrolled = p.evaluate("readPoint('s156')")
    p.set_viewport_size(dict(width=1100, height=670))
    frames(p)
    anchor = point('wheel reflow', scrolled['first'], 'q')
    check(abs(anchor['item']-scrolled['dy']) <= 1, 'wheel anchor')
    p.evaluate("()=>{q.focus();renderDirectory()}")
    expect(p.locator('#q')).to_be_focused()

    # A nested folder can be entered directly, skipping its parent heading.
    direct = p.locator('.dirLinks button.siteLink').first
    direct.evaluate("b=>b.scrollIntoView({block:'center'})")
    if keyboard:
        heading.focus()
    activate(direct)
    expect(p.locator('#folderBack')).to_be_focused()
    p.set_viewport_size(dict(width=390, height=670))
    p.wait_for_timeout(200)  # Let the shared tray's debounced layout finish.
    activate(p.locator('#folderClose'))
    point('direct nested return', 'f2')

    # The last item falls back to its predecessor, then to the current tab.
    p.evaluate("""()=>{
      current().items=current().items.filter(x=>['s156','s157'].includes(x.uid))
      draw()
    }""")
    action(site(157), '移除')
    point('last removed', 's156')
    action(site(156), '移除')
    frames(p)
    check(p.evaluate("document.activeElement.matches('.dirBar .active')"), 'empty list focus')

    # In a pair of cards, the right heading precedes the last row on the
    # left visually, even though it follows every left link in DOM order.
    p.set_viewport_size(dict(width=1120, height=670))
    p.evaluate("""()=>{
      q.focus()
      state.directoryStyle='cards'
      current().items=Array.from({length:40},(_,i)=>({uid:'g'+i,name:'Group '+i,
        items:Array.from({length:i%2?6:1},(_,j)=>({uid:'i'+i+'-'+j,
          url:'https://example.invalid/'+i+'-'+j,name:'Card '+i+'-'+j}))}))
      if(!draw())throw Error('Could not save cards')
    }""")
    frames(p)
    p.locator('.siteLink[href="https://example.invalid/5-5"]').evaluate("""el=>{
      const b=$('.dirList')
      b.scrollTop+=el.getBoundingClientRect().top-b.getBoundingClientRect().top+2
    }""")
    frames(p)
    cards = p.evaluate("readPoint('i5-5')")
    p.set_viewport_size(dict(width=700, height=670))
    single = point('cards to single column', cards['first'], 'q')
    check(abs(single['item']-cards['dy']) <= 1, 'paired card offset')
    assert not errors, errors
    return failed


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge']:
            issues = {}
            for keys in (False, True):
                with isolated(pw, target, ROOT/'dist') as pair:
                    problems = run(*pair, keys)
                    if problems:
                        issues['keyboard' if keys else 'mouse'] = problems
            assert not issues, issues
            print(target, 'directory reading position and focus OK')
