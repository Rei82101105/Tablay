"""Exercise operations that share a URL but must keep independent pins."""
import sys
from directory import ROOT, expect, isolated, open_page, sync_playwright
from tile_drag_workflow import pin, rename


def check(ctx, url):
    p, errors = open_page(ctx, url)
    p.evaluate("""async()=>{
      await view(true,'tablet')
      Core.setEnabled(state,'tiles',true)
      state.tileDesktopPinned=true
      state.motion=false
      const site=(name,path)=>({uid:Core.uid(),name,url:'https://example.org/'+path})
      const a=site('原名','a'),b=site('资料','b'),c=site('另一份','a'),d=site('散站','d')
      const f={uid:Core.uid(),name:'研究',items:[a,b]}
      state.pages=[{uid:Core.uid(),items:[f,c,d]}]
      state.page=0
      state.desktopData={tiles:JSON.stringify({
        auto:false,size:100,lanes:2,timeCard:'classic',searchCard:'off',
        groups:[{name:'工具',lane:0,pins:[{uid:a.uid,size:'s'},{uid:f.uid}]},
                {name:'常用',lane:1,pins:[{uid:c.uid},{card:'timeCard',style:'classic',size:'w'}]}],
        folders:[{uid:f.uid,name:f.name,items:[a.uid,b.uid,d.uid]}]
      })}
      await view(true,'tiles')
    }""")
    original = p.evaluate('state.pages')
    before = p.evaluate('state.desktopData.tiles')
    unpin = p.locator('.t-menu [aria-label="从“开始”屏幕取消固定"]')
    pin(p, '研究').click(button='right')
    unpin.click()
    expect(pin(p, '研究')).to_have_count(0)
    p.locator('#msg button').click()
    assert p.evaluate('state.desktopData.tiles') == before
    p.keyboard.press('Control+y')
    expect(pin(p, '研究')).to_have_count(0)
    p.keyboard.press('Control+z')
    expect(pin(p, '研究')).to_be_visible()
    pin(p, '研究').click()
    expect(pin(p, '散站')).to_be_visible()
    p.keyboard.press('Escape')

    rename(p, pin(p, '原名'), '旅行计划')
    p.keyboard.press('/')
    search = p.locator('.t-catalog input')
    expect(search).to_be_focused()
    search.press_sequentially('example.org/a')
    expect(search).to_have_value('example.org/a')
    rows = p.locator('.t-row')
    expect(rows).to_have_count(1)
    search.fill('原名')
    expect(rows).to_have_count(1)
    search.fill('旅行计划')
    expect(rows).to_have_accessible_name('旅行计划')
    expect(rows.locator('.t-mark')).to_have_attribute('aria-hidden', 'true')
    expect(rows.locator('span:not(.t-mark)').last).to_have_text('旅行计划')
    rows.first.click(button='right')
    unpin.click()
    choices = p.locator('.t-flyout button')
    expect(choices).to_have_count(2)
    choices.filter(has_text='常用').click()
    p.locator('.t-rail [aria-label="已固定"]').click()
    expect(pin(p, '旅行计划')).to_be_visible()
    expect(pin(p, '另一份')).to_have_count(0)
    p.reload()
    p.wait_for_function('ready')
    expect(pin(p, '旅行计划')).to_be_visible()
    expect(pin(p, '另一份')).to_have_count(0)

    p.locator('.t-rail [aria-label="设置"]').click()
    convert = p.get_by_role('button', name='将文件夹转为分组', exact=True)
    confirm = p.get_by_role('button', name='确认转换', exact=True)
    undo = p.get_by_role('button', name='撤销本次转换', exact=True)
    convert.click()
    p.select_option('select[aria-label="时间卡片"]', 'night')
    confirm.click()
    expect(p.locator('#moduleBody')).to_contain_text('请重新预览')
    snapshot = p.evaluate('state.desktopData.tiles')
    converted = None
    for _ in range(2):
        convert.click()
        confirm.click()
        expect(undo).to_be_visible()
        groups = p.evaluate('JSON.parse(state.desktopData.tiles).groups')
        assert [g['name'] for g in groups].count('研究') == 1
        assert converted is None or groups == converted
        converted = groups
        pins = [x for g in groups for x in g['pins']]
        assert next(x for x in pins if x.get('card'))['style'] == 'night'
        assert original[0]['items'][2]['uid'] in [x.get('uid') for x in pins]
    undo.click()
    assert p.evaluate('state.desktopData.tiles') == snapshot
    assert p.evaluate('state.pages') == original
    p.click('#studioClose')
    p.reload()
    p.wait_for_function('ready')
    expect(pin(p, '研究')).to_be_visible()
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'extension', 'via']:
            with isolated(pw, target, ROOT / 'dist') as (ctx, url):
                check(ctx, url)
                print(target, 'tile recovery OK')
