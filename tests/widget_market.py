"""Search, inspect and manage individual phone widgets on an offline profile."""
import sys
from directory import ROOT, expect, open_page, sync_playwright


def check(pw, target):
    browser = pw.chromium.launch(channel='msedge' if target == 'edge' else target)
    ctx = browser.new_context(viewport=dict(width=390, height=844), is_mobile=True,
                              has_touch=True, reduced_motion='reduce', offline=True)
    p, errors = open_page(ctx, (ROOT / 'dist' / target / 'index.html').as_uri())
    p.evaluate("async()=>{await view(true,'tablet');state.snapGrid=true;draw();organize(true)}")
    market = p.locator('#widgetPicker')
    trigger = p.locator('#phoneWidgets')
    query = market.get_by_role('searchbox')
    cards = market.locator('[data-widget]')
    before = p.evaluate('state.placements')
    trigger.tap()
    for term, selector in [('时钟','clock'), ('Search','search'), ('月历','calendar'), ('bing','brand')]:
        query.fill(term)
        expect(cards).to_have_count(1)
        expect(cards).to_have_attribute('data-widget', selector)
    query.fill('没有这个小组件')
    expect(cards).to_have_count(0)
    market.get_by_text('清空搜索').tap()
    expect(query).to_have_value('')
    expect(market.locator('[data-mode=week] .calDays [aria-current=date]')).to_have_count(1)
    expect(market.locator('[data-mode=month] .calDays [aria-current=date]')).to_have_count(1)
    assert p.evaluate('state.placements') == before
    market.locator('[data-mode=week]').tap()
    first = p.evaluate('state.placements.at(-1)')
    assert first['mode'] == 'week'
    expect(market).to_be_hidden()
    # The context action takes you directly to this copy, even among duplicates.
    p.locator('[data-placement="'+first['uid']+'"]').tap()
    p.locator('#layoutActions').get_by_text('管理小组件').tap()
    selected = market.locator('.widgetInstance.selected')
    expect(selected).to_have_attribute('data-uid',first['uid'])
    expect(selected.locator('.widgetLocate>span:last-child')).to_have_text('周历')
    expect(selected.locator('.widgetLocate small')).to_have_count(0)
    for action in ['copy', 'remove']:
        button = selected.locator('[data-'+action+']')
        expect(button).to_have_text('')
        expect(button.locator('svg')).to_have_count(1)
        assert button.get_attribute('aria-label')
        rect = button.bounding_box()
        assert rect['width'] >= 44 and rect['height'] >= 44
    selected.locator('[data-copy]').tap()
    copy = p.evaluate('state.placements.at(-1)')
    assert copy['mode'] == 'week' and copy['uid'] != first['uid']
    # Locate the original from a different page with keyboard navigation.
    p.evaluate("()=>goPage([...pages.children].findIndex(s=>s.page===1),false)")
    trigger.tap()
    market.locator('#widgetDiscover').press('ArrowRight')
    expect(market.locator('#widgetAdded')).to_have_attribute('aria-selected','true')
    query.fill('周历')
    expect(market.locator('.widgetInstance')).to_have_count(2)
    market.locator('[data-uid="'+first['uid']+'"] .widgetLocate').tap()
    expect(p.locator('.editFocus[data-placement="'+first['uid']+'"]')).to_be_visible()
    assert p.evaluate('current().uid') == first['page']
    trigger.tap()
    market.locator('#widgetAdded').tap()
    market.locator('[data-uid="'+copy['uid']+'"] [data-remove]').tap()
    expect(market).to_be_hidden()
    assert p.evaluate('state.placements') == before+[first]
    p.locator('#layoutUndo').tap()
    assert p.evaluate('state.placements') == before+[first,copy]
    assert not errors, errors
    browser.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome']:
            check(pw,target)
            print(target,'widget market OK')
