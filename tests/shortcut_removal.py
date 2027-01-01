"""Right-click removal deletes only the selected site from its Tablay library."""
import argparse
from pathlib import Path
from directory import ROOT, isolated, open_page, sync_playwright, expect


def check(ctx, url):
    p, errors = open_page(ctx, url)
    p.evaluate("""async()=>{
        await view(true,'tablet')
        state.motion=false
        const url='https://example.org/same'
        const folder={uid:'folder',name:'常用',items:slots([site('内层',url),site('保留',url)])}
        const a={...site('待移除',url),hidden:'directory'}
        state.pages=[{uid:'phone',items:slots([a,site('同址',url),folder])}]
        state.page=0
        delete state.otherDesktop
        delete state.home
        delete state.placements
        draw()
    }""")

    def launch(name):
        return p.locator('.launch[aria-label="'+name+'"]:visible')

    def choose(name, label, editing=False):
        launch(name).click(button='right')
        menu=p.locator('#layoutActions' if editing else '#dirMenu')
        menu.get_by_text(label,exact=True).click()

    def sites(layout='tablet'):
        return p.evaluate("""layout=>{
            const s=Core.validate(JSON.parse(readDesktop()),TARGET_INDEX)
            Core.switchLayout(s,layout)
            function walk(item){return item.items?item.items.flatMap(walk):[item.name]}
            return s.pages.flatMap(walk).sort()
        }""",layout)

    # A hidden flag on another desktop must not determine the feedback here.
    choose('待移除','移除')
    expect(p.locator('#msg')).to_contain_text('已移除「待移除」')
    keep=sorted(['同址','内层','保留'])
    for layout in ('tablet','directory','tiles'):
        assert sites(layout)==keep,layout
    assert not p.evaluate('Widgets.hasMissingIcons()')
    p.click('#msg button')
    expect(launch('待移除')).to_be_visible()
    assert p.evaluate("current().items.find(x=>x.name==='待移除').hidden")=='directory'
    p.keyboard.press('Control+y')
    assert sites()==keep
    p.reload()
    expect(p.locator('body.painted')).to_be_attached()
    assert sites()==keep
    launch('常用').click()
    choose('内层','移除')
    assert sites()==sorted(['同址','保留'])
    p.click('#msg button')
    expect(launch('内层')).to_be_visible()
    p.click('#folderClose')
    p.evaluate('organize(true)')
    choose('同址','在此布局隐藏',True)
    expect(p.locator('#msg')).to_contain_text('已隐藏「同址」')
    assert sites()==keep and p.evaluate('Widgets.hasMissingIcons()')
    p.click('#msg button')
    choose('同址','移除',True)
    assert sites()==sorted(['内层','保留']) and not p.evaluate('Widgets.hasMissingIcons()')
    choose('常用','移除',True)
    expect(p.locator('#removeFolder')).to_be_visible()
    assert sites()==sorted(['内层','保留'])
    p.click('#removeFolder')
    assert sites()==[]
    p.click('#msg button')
    assert sites()==sorted(['内层','保留'])
    p.click('#doneEditing')

    # Removing the last website should release all emptied ancestors, never
    # a folder with a hidden sibling. Undo returns to the exact open folder.
    p.evaluate("""()=>{
        createDesktop()
        const folder=(name,children)=>({uid:Core.uid(),name,items:slots(children)})
        const last=site('最后一项','https://example.org/last')
        const hidden={...site('隐藏项','https://example.org/hidden'),hidden:'tablet'}
        current().items=slots([folder('外层',[folder('子目录',[last,hidden])])])
        draw()
    }""")
    launch('外层').click()
    launch('子目录').click()
    choose('最后一项','移除')
    assert p.evaluate("current().items[0].items[0].items[0].name==='隐藏项' && Widgets.hasMissingIcons()")
    p.click('#msg button')
    p.evaluate("()=>{opened.items.pop(); draw()}")
    choose('最后一项','移除')
    expect(p.locator('#folderLayer')).to_be_hidden()
    assert p.evaluate('current().items.length===0 && !Widgets.hasMissingIcons()')
    p.click('#msg button')
    expect(p.locator('#folderTitle')).to_have_text('子目录')
    expect(launch('最后一项')).to_be_visible()
    choose('最后一项','编辑网址')
    p.click('#delete')
    p.locator('.localAction[aria-label="删除快捷方式"]').click()
    expect(p.locator('#folderLayer')).to_be_hidden()
    # Windows manages workspaces through the numbered desktop switcher.
    p.locator('#pager .current').click(button='right')
    p.locator('#dirMenu').get_by_role('menuitem',name='删除页面',exact=True).click()
    assert p.evaluate('state.pages.length===1 && !Widgets.hasMissingIcons()')

    # Browser copies reconcile by browser node ID. A rename must not reimport
    # a removed copy, even if another bookmark points to exactly the same URL.
    def sync(mode, updated):
        p.evaluate("""([mode,updated])=>{
            const url='https://example.org/same'
            const children=[{id:'2',title:updated?'改名':'副本',url},{id:'3',title:'同址',url}]
            if(updated)children.push({id:'4',title:'新增',url})
            const tree={id:'0',children:[{id:'1',title:'收藏夹栏',children}]}
            state=Core.syncToolbar(state,tree,TARGET_INDEX,'test-profile',mode,['tablet','directory','tiles']).state
            draw()
        }""",[mode,updated])

    for mode in ('manual','auto'):
        sync(mode,False)
        choose('副本','移除')
        assert sites()==['同址']
        sync(mode,True)
        for layout in ('tablet','directory','tiles'):
            assert sites(layout)==sorted(['同址','新增']),(mode,layout)
        assert p.evaluate("Core.siteLibrary(state,'local').pages[0].items[0].items.length")==2
    assert not errors,errors


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('targets',nargs='*',default=['edge','extension'])
    args=parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            with isolated(pw,target,args.dist.resolve()) as (ctx,url):
                check(ctx,url)
            print(target,'shortcut hide, remove, undo, reload and bookmark sync OK')
