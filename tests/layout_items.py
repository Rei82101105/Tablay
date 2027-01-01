"""Visibility changes are reversible, local to the layout and independent of plugin state."""
import sys
from directory import ROOT, isolated, open_page, sync_playwright, expect
from widget_resize import move, start_edit


def check(ctx,url):
    p,errors=open_page(ctx,url)
    lite=p.evaluate('Core.lite')
    def remove(locator,kind):
        locator.click(button='right')
        if kind=='icon':
            p.locator('#layoutActions').get_by_text('在此布局隐藏',exact=True).click()
        else:
            p.click(f'#layoutActions [data-remove="{kind}"]')
        expect(locator).to_be_hidden()
    def add(kind):
        p.click('#editWidgets')
        p.click(f'#layoutActions [data-widget="{kind}"]')
    def mark(kind):
        if p.locator('#phoneWidgets').is_visible():
            p.click('#phoneWidgets')
            p.click(f'#widgetPicker [data-mark="{kind}"]')
        else:
            add('brand')
            p.click(f'#layoutActions [data-mark="{kind}"]')
        expect(p.locator('#brand')).to_be_visible()
        assert p.locator('#brand img').get_attribute('src')=='wordmark-'+kind+'.svg'
    def restore(uid):
        if p.locator('#phoneWidgets').is_visible():
            p.mouse.click(220,610,button='right')
        else:
            p.click('#editWidgets')
        p.locator('#layoutActions button').filter(has_text='恢复图标').click()
        p.locator('#layoutActions [data-restore="'+uid+'"]').click()
    def switch(style):
        p.click('#doneEditing')
        p.evaluate("layout=>view(layout!=='minimal',layout)",style)
        start_edit(p)

    p.click('#engine')
    p.click('#engineRow [data-engine=bing]')
    start_edit(p)
    if not lite:
        remove(p.locator('#clock'),'clock')
        assert p.evaluate('enabled("clock") && state.clock && state.date')
        p.click('#msg button')
        expect(p.locator('#clock')).to_be_visible()
        remove(p.locator('#clock'),'clock')
    mark('google')
    p.click('#brand')
    assert p.evaluate('organizing && !state.full')
    assert p.evaluate('state.engine')=='bing'
    move(p,'#brand',360,495)
    initial=p.evaluate('state.brand')
    remove(p.locator('#brand'),'brand')
    remove(p.locator('form'),'search')
    p.click('#doneEditing')
    p.reload()
    p.wait_for_function('ready')
    expect(p.locator('#clock:visible,form:visible,#brand:visible')).to_have_count(0)
    p.mouse.click(8,80,button='right')
    p.click('#editMode')
    mark('google')
    assert p.evaluate('state.brand')==initial
    add('search')
    expect(p.locator('form')).to_be_visible()
    p.click('#doneEditing')
    if lite:
        expect(p.locator('#brand[role=button]')).to_have_count(0)
    else:
        # The logo alone should be enough to switch when the clock is hidden.
        for style in ('tablet','directory'):
            p.evaluate('layout=>view(true,layout)',style)
            expect(p.locator('#brand')).to_be_hidden()
            start_edit(p)
            mark('bing')
            p.click('#doneEditing')
            p.click('#brand')
            p.wait_for_function('!state.full')
            expect(p.locator('#clock')).to_be_hidden()
            expect(p.locator('#brand')).to_have_attribute('data-mark','google')
            p.click('#brand')
            p.wait_for_function('layout=>state.full && state.layout===layout',arg=style)
            expect(p.locator('#brand')).to_have_attribute('data-mark','bing')
            p.locator('#brand').press('Enter')
            p.wait_for_function('!state.full')
            assert p.evaluate('state.engine')=='bing'
        start_edit(p)
        switch('tablet')
        expect(p.locator('#clock')).to_be_visible()
        expect(p.locator('#brand')).to_be_visible()
        first=p.locator('#pages a.launch').first
        uid=first.evaluate('b=>b.member.uid')
        name=first.evaluate('b=>b.member.name')
        before=p.evaluate('state.pages.flatMap(p=>p.items).length')
        remove(p.locator('#pages a.launch').filter(has_text=name).first,'icon')
        assert p.evaluate('state.pages.flatMap(p=>p.items).length')==before
        switch('directory')
        target=p.locator('.groupLine').first.locator('.dirLinks a').filter(has_text=name).first
        copies=p.locator('.dirLinks a').filter(has_text=name).count()
        expect(target).to_be_visible()
        remove(target,'icon')
        expect(p.locator('.dirLinks a').filter(has_text=name)).to_have_count(copies-1)
        assert p.evaluate("uid=>current().items.find(n=>n.uid===uid).hidden",uid)=='both'
        restore(uid)
        expect(target).to_be_visible()
        switch('tablet')
        expect(p.locator('#pages a.launch').filter(has_text=name)).to_have_count(0)
        restore(uid)
        expect(p.locator('#pages a.launch').filter(has_text=name).first).to_be_visible()
        switch('minimal')
        expect(p.locator('#clock')).to_be_hidden()
        assert p.evaluate('state.brand')==initial
        add('clock')
        expect(p.locator('#clock')).to_be_visible()
    assert not errors,errors


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','extension','lite-edge','lite-extension']:
            root=ROOT/'dist'
            with isolated(pw,target.removeprefix('lite-'),root/'lite' if target.startswith('lite-') else root) as (ctx,url):
                check(ctx,url)
            print(target,'widget and app visibility OK')
