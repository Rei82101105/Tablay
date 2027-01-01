"""Mixed-language local search in a disposable, offline MV3 profile."""
import argparse
from pathlib import Path

from bookmarks import ROOT, seed, sync_playwright, test_extension, tree
from directory import expect, open_page


def check(ctx):
    page, errors = open_page(ctx, 'chrome://newtab/')
    seed(page)
    before = tree(page)
    requests = []
    page.on('request', lambda req: requests.append(req.url) if req.url.startswith('http') else None)
    page.evaluate("""async ()=>{
      const site=(name,path,description)=>({name,uid:Core.uid(),url:'https://local.invalid/'+path,description})
      state.suggestSource='local'
      state.initialized=true
      state.bookmarks=true
      state.layout='tablet'
      state.pages[0].items=[
       {name:'专题',uid:Core.uid(),items:[
        site('排版笔记','one','CSS 网格与列间距 <img>'),
        site('样式参考','two','CSS网格'),
        site('ＣＳＳ 网格','three','模板'),
        site('网格与 CSS 教程','four','栅格系统'),
        {...site('隐藏项目','hidden','不可泄漏的说明'),hidden:'both'}]}]
      draw()
      window.calls={reads:[],grants:0}
      Platform.api.permissions.request=async()=>{calls.grants++;return false}
      const search=Platform.api.bookmarks.search
      Platform.api.bookmarks.search=async term=>{calls.reads.push(term);return search(term)}
    }""")
    field = page.locator('#q')
    hits = page.locator('#suggest .localHit')
    field.fill('Ｃss 网格')
    expect(hits).to_have_count(3)
    expect(hits.first.locator('span')).to_have_text('ＣＳＳ 网格')
    expect(hits.nth(1).locator('span')).to_have_text('网格与 CSS 教程')
    expect(hits.nth(1).locator('span b')).to_have_count(2)
    field.fill('专题/ＣＳＳ列间距')
    expect(hits).to_have_count(1)
    expect(hits.locator('small')).to_have_text('CSS 网格与列间距 <img>')
    expect(hits.locator('small b')).to_have_count(2)
    expect(hits.locator('img')).to_have_count(0)
    field.press('ArrowDown')
    expect(hits).to_be_focused()
    page.wait_for_timeout(250)
    expect(hits).to_be_focused()
    page.keyboard.press('ArrowUp')
    expect(field).to_be_focused()
    expect(field).to_have_value('专题/ＣＳＳ列间距')
    field.fill('专题 泄漏')
    page.wait_for_timeout(260)
    expect(hits).to_have_count(0)
    page.evaluate('calls.reads=[]')
    field.fill('测试资料/实验数据/样本记录')
    expect(hits).to_have_count(1)
    expect(hits.locator('small')).to_contain_text('测试资料 / 实验数据')
    assert page.evaluate('calls.reads') == ['样本记录']
    field.fill('')
    page.evaluate("""async ()=>{
      await view(false)
      const archive=[{title:'资源',children:[
       {title:'手册',url:'https://outside.invalid/ui',description:'React 组件示例'},
       ...Array.from({length:65},(_,i)=>({title:'组件 '+i,children:[
        {title:'资料 '+i,url:'https://outside.invalid/'+i}]}))
      ]}]
      const {id}=await BookStore.ingest(new File([JSON.stringify(archive)],'前端资料.json'))
      await BookStore.update(id,{globalSearch:true})
      window.localBook=id
    }""")
    field.fill('前端资料 资源 Ｒｅａｃｔ组件')
    expect(hits).to_have_count(1)
    expect(hits.locator('span')).to_have_text('手册')
    expect(hits.locator('small')).to_have_text('React 组件示例')
    expect(hits.locator('em')).to_have_text('书签库')
    field.fill('')
    page.evaluate('BookmarkFiles.show(null,{id:localBook})')
    panel = page.locator('#modal .bookScreen')
    lookup = panel.locator('#lookup')
    rows = panel.locator('.bookmark .name')
    lookup.fill('前端资料 资源 React组件')
    expect(rows).to_have_count(1)
    expect(rows.locator('small')).to_have_text('React 组件示例')
    lookup.fill('组件 ')
    expect(rows).to_have_count(60)
    lookup.press('ArrowDown')
    expect(rows.first).to_be_focused()
    page.keyboard.press('ArrowUp')
    expect(lookup).to_be_focused()
    lookup.press('ArrowUp')
    expect(rows.nth(59)).to_be_focused()
    page.keyboard.press('ArrowDown')
    expect(rows.nth(60)).to_be_focused()
    page.keyboard.press('ArrowRight')
    expect(rows).to_have_count(1)
    expect(rows).to_contain_text('资料 60')
    expect(rows.first).to_be_focused()
    page.keyboard.press('ArrowLeft')
    expect(rows.nth(60)).to_be_focused()
    lookup.fill('组件 19')
    lookup.press('Enter')
    expect(rows).to_have_count(1)
    expect(rows).to_contain_text('资料 19')
    expect(rows.first).to_be_focused()
    assert page.evaluate('calls.grants') == 0
    assert tree(page) == before
    assert not requests, requests
    assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('targets', nargs='*', default=['chrome'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            with test_extension(pw, args.dist.resolve()/target) as ctx:
                check(ctx)
            print(target, 'mixed search, path, descriptions, keyboard, privacy OK')
