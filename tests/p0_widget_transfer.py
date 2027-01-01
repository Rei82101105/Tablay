"""A real JSON restore and two local-only browser profiles sharing a synthetic DAV."""
from contextlib import ExitStack
import json
from tempfile import TemporaryDirectory
import sys

from playwright.sync_api import expect, sync_playwright
from backup_safety import choose, export
from dav_browser import ROOT, account, device, done, event, review, server


def run(pw, target, history):
    with TemporaryDirectory() as tmp, server() as db, ExitStack() as stack:
        a, errors_a = device(stack, pw, target, ROOT / 'dist', tmp, db)
        b, errors_b = device(stack, pw, target, ROOT / 'dist', tmp, db)
        initial = a.evaluate("""async()=>{
          await view(true,'tablet')
          state.engineOptions.push({id:'option-test',name:'本机测试',url:'https://example.invalid/?q=%s'})
          const rows=[
            {type:'search',engine:'bing'}, {type:'search',engine:'option-test'},
            {type:'clock',timeZone:'Asia/Shanghai'}, {type:'clock',timeZone:'America/New_York'},
            {type:'weather',weather:{name:'东京',lat:35.676,lon:139.65}},
            {type:'weather',weather:{name:'上海',lat:31.23,lon:121.474}}
          ]
          state.placements=rows.map((row,i)=>({...row,uid:'widget-'+i,page:current().uid,part:0,
            x:i<2?50:25+50*(i%2),y:[16,28,51,51,76,76][i]}))
          Core.setEnabled(state,'tiles',true)
          const pins=[{card:'timeCard',timeZone:rows[3].timeZone,size:'w'},
            {card:'weatherCard',weather:rows[4].weather,size:'w'},
            {card:'searchCard',engine:rows[1].engine,size:'w'}]
          state.desktopData={tiles:JSON.stringify({tileFrame:'panel',glass:'clear',
            groups:[{name:'旅行',pins,live:{source:'wallpaper',effect:'cube',order:'together',idle:30,hold:8,loop:true}}]})}
          localStorage.setItem('tablay.weather.allowed.v1',JSON.stringify(['local-consent-sentinel']))
          if(!draw())throw Error('fixture write')
          return state.placements
        }""")
        def check_tiles(page):
            tiles = page.evaluate('JSON.parse(state.desktopData.tiles)')
            assert tiles['tileFrame'] == 'panel' and tiles['glass'] == 'clear'
            group = tiles['groups'][0]
            assert group['live']['source'] == 'wallpaper' and group['live']['effect'] == 'cube'
            clock, weather, search = group['pins']
            assert clock['timeZone'] == initial[3]['timeZone']
            assert weather['weather'] == initial[4]['weather'] and search['engine'] == initial[1]['engine']
        backup = export(a)
        assert backup['placements'] == initial
        assert 'local-consent-sentinel' not in json.dumps(backup)
        a.evaluate("()=>{state.placements=[];state.desktopData={};draw()}")
        choose(a, backup)
        expect(a.locator('#apply')).to_be_enabled()
        a.click('#apply')
        expect(a.locator('#modal')).to_be_hidden()
        assert a.evaluate('state.placements') == initial
        check_tiles(a)
        a.evaluate('closeStudio()')
        account(a, db, None, history=history, remember=False)
        event(a, 'local')
        base = done(a)
        assert base['base'] and not base['paused']
        assert all(b'local-consent-sentinel' not in value for value in db.files.values())
        account(b, db, None, history=history, remember=False)
        event(b, 'remote')
        peer = review(b)
        assert peer['base']['revision'] == base['base']['revision']
        assert b.evaluate('state.placements') == initial
        check_tiles(b)
        assert b.evaluate("Engines.find('option-test').name") == '本机测试'
        assert b.evaluate("localStorage.getItem('tablay.weather.allowed.v1')") is None
        # A second independent edit travels in the other direction.
        updated = b.evaluate("""()=>{
          const rows=state.placements
          rows[0].engine='google'
          rows[3].timeZone='Europe/London'
          rows[4].weather={name:'新加坡',lat:1.352,lon:103.82}
          if(!draw())throw Error('second fixture write')
          return rows
        }""")
        b.locator('#davRun').click()
        again = done(b)
        assert again['base']['revision'] != base['base']['revision']
        a.locator('#davRun').click()
        review(a)
        assert a.evaluate('state.placements') == updated
        assert all(updated[i] == initial[i] for i in [1, 2, 5])
        a.reload()
        a.wait_for_function('ready')
        assert a.evaluate('state.placements') == updated
        assert a.evaluate("JSON.parse(localStorage.getItem('tablay.weather.allowed.v1'))") == ['local-consent-sentinel']
        check_tiles(a)
        assert not errors_a + errors_b, errors_a + errors_b
        print(target, 'history' if history else 'conditional', 'widget backup and loopback DAV OK', flush=True)


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge']:
            for history in [False, True]:
                run(pw, target, history)
