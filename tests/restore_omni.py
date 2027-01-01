"""Full backup transports OmniSearch settings and per-page layout, without portable grants."""
import sys
from contextlib import contextmanager
from bookmarks import test_extension
from backup_safety import choose, export
from directory import ROOT, expect, isolated, open_page, sync_playwright


@contextmanager
def profile(pw,target):
    if target=='extension':
        # Use only the disposable extension with bookmarks pre-granted.
        # The grouped prompt and refusal are covered in restore_config.py.
        with test_extension(pw,ROOT/'dist/chrome') as ctx:
            yield ctx,'chrome://newtab/'
    else:
        with isolated(pw,target,ROOT/'dist') as active:
            yield active


def check(p):
    p.set_default_timeout(6500)
    p.evaluate("""async()=>{
        await view(true,'tablet')
        state.snapGrid=false
        current().autoArrange=true
        current().freeHeight=1234
        // This fixture never has access to local Steam or picker directories.
        SteamWallpapers.access=async()=>'unsupported'
        WallpaperProjects.handles=async()=>[]
        const key='a'.repeat(32)
        ProjectPrefs.favorite(key,true)
        ProjectPrefs.write('minutes',15)
        ProjectPrefs.save(key,{speed:1.25,fit:'cover',volume:66})
        ProjectPrefs.write('live.'+key,'test-stamp')
        draw()
    }""")
    base=export(p)
    saved=base['projectPreferences']
    assert saved['minutes']==15 and saved['items'][0]['favorite'] is True
    assert saved['items'][0]['preferences']['volume']==66 and 'test-stamp' not in str(base)
    previous=base['omniBackup']
    assert previous['version']==1
    assert 'backups' not in previous['config'] and 'installTokens' not in base
    assert base['pages'][0]['autoArrange'] and base['pages'][0]['freeHeight']==1234
    assert 'limitWidth' not in base
    previous['config']['engines'].append(dict(id='user_private',name='测试搜索',url='https://example.test/q?x=%s'))
    previous['config']['groups'].append(dict(id='g_new',name='迁移测试',ids=['user_private']))
    previous['config']['modifier']='shiftAlt'
    previous['config']['theme']='dark'
    previous['config']['position']={'side':'bottom','center':.37}
    previous['config']['newTab']=True
    previous['config']['backups']=['ignored']
    previous['config']['arbitrary_key']='ignored'
    p.evaluate("""()=>{
        delete current().autoArrange
        delete current().freeHeight
        ProjectPrefs.favorite('a'.repeat(32),false)
        ProjectPrefs.save('a'.repeat(32),{volume:12})
        ProjectPrefs.write('minutes',0)
        draw()
    }""")
    choose(p,base)
    expect(p.locator('#modal')).to_contain_text('OmniSearch 设置和搜索组')
    p.click('#apply')
    expect(p.locator('#modal')).to_be_hidden()
    expect(p.locator('#msg')).to_contain_text('已导入')
    assert p.evaluate('[current().autoArrange,current().freeHeight]')==[True,1234]
    settings="""[ProjectPrefs.read('minutes'),ProjectPrefs.favorite('a'.repeat(32)),
                 ProjectPrefs.get('a'.repeat(32)).volume]"""
    assert p.evaluate(settings)==[15,True,66]
    get='async()=>(await TablayOmni.exportBackup()).config'
    restored=p.evaluate(get)
    assert restored['theme']=='dark' and restored['newTab']
    assert restored['position']==previous['config']['position']
    assert restored['modifier']=='shiftAlt' and restored['groups'][-1]['name']=='迁移测试'
    assert restored['engines'][-1]['name']=='测试搜索'
    assert 'arbitrary_key' not in restored and 'backups' not in restored
    p.locator('#msg button').click()
    p.wait_for_function("async()=>(await TablayOmni.exportBackup()).config.modifier!=='shiftAlt'")
    assert not p.evaluate('!!current().autoArrange || !!current().freeHeight')
    assert p.evaluate(settings)==[0,False,12]
    # Preview rejects a bad engine without sending the rejected content
    # to the manager or losing any of the other desktop settings.
    previous['config']['engines'][-1]['url']='file:///fake/%s'
    p.evaluate("settings('data')")
    choose(p,base)
    expect(p.locator('#modal')).to_contain_text('OmniSearch 备份无效')
    p.click('#apply')
    expect(p.locator('#modal')).to_be_hidden()
    p.reload()
    p.wait_for_function('ready')
    assert p.evaluate('[current().autoArrange,current().freeHeight]')==[True,1234]
    assert all(group['name']!='迁移测试' for group in p.evaluate(get)['groups'])


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','extension']:
            with profile(pw,target) as (ctx,url):
                p,errors=open_page(ctx,url)
                try:
                    check(p)
                    assert not errors,errors
                    print(target,'combined OmniSearch backup OK',flush=True)
                finally:
                    if errors:print(errors,flush=True)
