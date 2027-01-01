"""End-to-end configuration restore. Uses disposable builds and offline profiles only."""
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

from backup_safety import (ROOT, choose, delayed_file, expect, export, failed_read, isolated,
                           open_page, restore_clock, sync_playwright)
from bookmarks import test_extension
from persistence import run as large_backup


def build(root, targets):
    subprocess.run(["node", "-e", """
        const {buildProfile,listPlugins}=require('./build.cjs')
        const path=require('node:path'),fs=require('node:fs')
        for(const name of process.argv.slice(2)){
          const dir=path.join(process.argv[1],name)
          fs.mkdirSync(dir)
          if(name==='via')require('./via-build.cjs').buildVia({dir})
          else buildProfile({dir,browser:name==='edge'?'edge':'chrome',lite:name==='lite',
            plugins:name==='test'?['directory','bookmarks','wallpaper','wallengine','clock']:
                    name==='lite'?[]:listPlugins().map(m=>m.id)})
        }
    """, str(root), *targets], cwd=ROOT, check=True)


def preview(p, data):
    p.evaluate("settings('data')")
    choose(p, data)
    expect(p.locator('#apply')).to_be_enabled()


def apply(p):
    p.click('#apply')
    expect(p.locator('#modal')).to_be_hidden()
    expect(p.locator('#msg button')).to_have_text('撤销')


def undo(p, original):
    p.click('#msg button')
    p.wait_for_function("raw=>saved===raw", arg=original)


def local_media(p):
    p.evaluate("settings('home')")
    p.set_input_files('#wallFile', ROOT/'assets/48.png')
    expect(p.locator('#photo')).to_be_visible()
    first = p.evaluate('state.wall')
    data = export(p)
    assert 'wall' not in data and 'bg' not in data
    assert len(data['paperBackup']['digest']) == 64
    assert first not in json.dumps(data)
    assert '48.png' not in json.dumps(data)
    data['minimal']['searchWidth'] = 739
    data['mode'] = 'ink'
    # Same bytes with another name and another local ID should match.
    p.evaluate("settings('home')")
    p.set_input_files('#wallFile', dict(name='another.png', mimeType='image/png',
                                      buffer=(ROOT/'assets/48.png').read_bytes()))
    p.wait_for_function("id=>state.wall!==id && PaperMedia.current===state.wall", arg=first)
    old, key = p.evaluate('[saved,state.wall]')
    preview(p, data)
    apply(p)
    assert p.evaluate('[state.wall,state.mode,state.minimal.searchWidth]') == [key, 'ink', 739]
    undo(p, old)

    # A raw foreign ID cannot select any local storage entry. Old backups
    # lacking a portable media description still keep the current file.
    preview(p, {k:v for k,v in dict(data, wall='f'*32).items() if k!='paperBackup'})
    apply(p)
    assert p.evaluate('state.wall') == key
    undo(p, old)
    preview(p, dict(data, wall='a'*32, paperBackup=dict(version=1,kind='local',digest='b'*64)))
    apply(p)
    expect(p.locator('#msg [role=alert]')).to_contain_text('青岚')
    assert p.evaluate('[state.wall||null,state.mode,state.minimal.searchWidth]') == [None,'silver',739]
    # The preset behind the previous custom photo may already have been
    # silver. Reset the visible layer even when the palette didn't change.
    expect(p.locator('#photo')).to_be_hidden()
    assert p.evaluate("PaperMedia.current==='preset:silver' && $('#land').style.backgroundImage.includes('radial-gradient')")
    undo(p, old)
    expect(p.locator('#photo')).to_be_visible()
    # A new backup which explicitly selected a built-in scene takes priority.
    preview(p, dict(data,wall='tide',wallPaused=True,paperBackup=dict(version=1,kind='preset')))
    apply(p)
    assert p.evaluate("state.wall==='tide' && state.wallPaused")
    undo(p, old)
    expect(p.locator('#photo')).to_be_visible()


def fixture(p):
    # Only our temporary unpacked extension receives these in-memory objects.
    # No user files, Steam folders, real bookmarks or remote web sources.
    p.evaluate("""async()=>{
      const api=Platform.api
      const f=window.fixture={calls:[],approved:true,grants:new Set(),reads:0,writes:0,scans:0}
      const scope=s=>[...s.permissions||[],...s.origins||[],...s.data_collection||[]]
      api.permissions.contains=async s=>scope(s).every(k=>f.grants.has(k))
      api.permissions.request=async s=>{
        f.calls.push({scope:s,active:navigator.userActivation.isActive})
        if(f.pending)await new Promise(r=>f.resume=r)
        if(f.approved)scope(s).forEach(k=>f.grants.add(k))
        return f.approved
      }
      f.tree={id:'0',title:'',children:[{id:'1',title:'bar',children:[
        {id:'99',title:'本机网页',url:'https://example.invalid/local'}]}]}
      api.bookmarks.getTree=async()=>{f.reads++;return [structuredClone(f.tree)]}
      for(const name of ['create','update','remove','removeTree','move'])
        api.bookmarks[name]=()=>{f.writes++;throw Error('unexpected bookmark write')}
      f.blob=await (await fetch('48.png')).blob()
      f.item={ready:true,id:'dir:new/landscape',folder:'landscape',title:'私有标题',
        kind:'image',file:new File([f.blob],'scene.png',{type:'image/png'})}
      SteamWallpapers.access=async()=>f.grants.has('file:///*')?'allowed':'prompt'
      SteamWallpapers.supported=()=>true
      SteamWallpapers.scan=async()=>{f.scans++;return {items:f.missing?[]:[f.item],skipped:0}}
      WallpaperProjects.handles=async()=>[]
      window.fetch=async url=>{throw Error('unexpected access to '+url)}
      const id='dir:old/Private/landscape',key=await ProjectPrefs.identify({id})
      ProjectPrefs.save(key,{x:12,fit:'contain'})
      await PaperMedia.apply({blob:f.blob,label:f.item.title,project:{id,key,kind:'image'}},PaperMedia.begin())
      state.wallPaused=true
      state.suggestSource='bing'
      state.onlineIcons=state.bookmarks=true
      state.minimal.searchWidth=792
      const root=structuredClone(f.tree)
      root.children[0].children=[{id:'77',title:'备份网页',url:'https://example.invalid/backup'}]
      state=Core.syncToolbar(state,root,TARGET_INDEX,'source','manual',['directory']).state
      draw()
    }""")
    data = export(p)
    info = data['paperBackup']
    assert data['useBrowserBookmarks'] is False
    assert info['kind']=='project' and info['paused']
    assert not any(v in json.dumps(data,ensure_ascii=False) for v in ('私有标题','Private','landscape','scene.png'))
    data['origins'] = ['https://untrusted.invalid/*']
    data['permissions'] = ['history','tabs']
    data['paperBackup']['project']['route'] = '../../untrusted'
    data['paperBackup']['project']['url'] = 'https://untrusted.invalid/wall'
    old = p.evaluate("""()=>{
      state=Core.initial()
      // Restore into an existing, explicitly local profile.
      state.suggestSource='local'
      localStorage.removeItem('tablay.suggestions.provider')
      state.onlineIcons=state.bookmarks=false
      state.mode='mist'
      draw()
      return saved
    }""")
    return data, old


def combined(p, data, old):
    preview(p, data)
    expect(p.locator('[data-restore=icons]')).not_to_be_checked()
    expect(p.locator('[data-restore=bookmarks]')).to_be_checked()
    expect(p.locator('[data-restore=project]')).to_be_checked()
    expect(p.locator('[data-restore=suggestions]')).not_to_be_checked()
    for width in (340, 490, 1440):
        p.set_viewport_size(dict(width=width,height=670))
        assert p.evaluate("box.scrollWidth<=box.clientWidth+1")
    p.keyboard.press('Escape')
    assert p.evaluate('[saved,fixture.calls,fixture.reads,fixture.scans]') == [old,[],0,0]
    preview(p, data)
    p.uncheck('[data-restore=bookmarks]')
    expect(p.locator('[data-restore=icons]')).to_be_disabled()
    p.check('[data-restore=bookmarks]')
    p.check('[data-restore=icons]')
    p.check('[data-restore=suggestions]')
    p.evaluate("""()=>{
        const button=$('#apply'),handler=button.onclick,ask=Platform.api.permissions.request
        Platform.api.permissions.request=function(...args){
          fixture.direct=fixture.inClick
          return ask.apply(this,args)
        }
        button.onclick=function(e){
          fixture.inClick=true
          try{return handler.call(this,e)}finally{fixture.inClick=false}
        }
    }""")
    apply(p)
    assert p.evaluate('fixture.direct')
    expected = {'permissions':['bookmarks'],'origins':['file:///*','https://api.bing.com/*']}
    assert p.evaluate('fixture.calls') == [{'active':True,'scope':expected}]
    p.wait_for_function("PaperMedia.record?.project?.id==='dir:new/landscape'")
    assert p.evaluate('ProjectPrefs.get(PaperMedia.record.project.key).x')==12
    assert p.evaluate('[fixture.reads,fixture.writes,fixture.scans,state.onlineIcons]') == [1,0,1,True]
    assert p.evaluate("[state.wallPaused,state.minimal.searchWidth,state.suggestSource]")==[True,792,'bing']
    assert p.evaluate("Core.siteLibrary(state,'manual').pages[0].items.map(x=>x.name)") == ['备份网页','本机网页']
    assert p.evaluate("localStorage.getItem('tablay.suggestions.provider')")== 'bing'
    key = p.evaluate('state.wall')
    undo(p, old)
    assert p.evaluate("localStorage.getItem('tablay.suggestions.provider')") is None
    # Undo puts the import in the recovery slot. Its poster is still needed.
    assert p.evaluate("""async key=>JSON.parse(configStore.previous()).wall===key &&
                      !!(await paperStorage('get',key))""",key)
    # A refusal still restores the rest and leaves the website snapshot intact.
    p.evaluate("()=>{fixture.grants.clear();fixture.approved=false}")
    preview(p,data)
    p.check('[data-restore=suggestions]')
    apply(p)
    expect(p.locator('#msg [role=alert]')).to_contain_text('青岚')
    assert p.evaluate('[fixture.reads,fixture.writes,fixture.scans]') == [1,0,1]
    assert p.evaluate('[state.mode,state.minimal.searchWidth,state.suggestSource]') == ['silver',792,'local']
    assert p.evaluate("Core.siteLibrary(state,'manual').pages[0].items.map(x=>x.name)") == ['备份网页']
    assert p.evaluate("""async key=>{
        const until=performance.now()+3000
        while(await paperStorage('get',key)){
          if(performance.now()>until)return false
          await new Promise(requestAnimationFrame)
        }
        return true
    }""",key), 'the imported poster should retire with the recovery slot'
    undo(p,old)
    p.evaluate("()=>{fixture.approved=true;fixture.missing=true}")
    preview(p,data)
    apply(p)
    expect(p.locator('#msg [role=alert]')).to_contain_text('青岚')
    assert p.evaluate('state.minimal.searchWidth') == 792
    undo(p,old)
    assert p.evaluate('fixture.calls.length') == 3
    p.evaluate("()=>{fixture.missing=false}")
    preview(p,data)
    apply(p)
    assert p.evaluate('fixture.calls.length') == 3
    undo(p,old)


def cancel_and_retry(p,data,old):
    p.evaluate("()=>{fixture.grants.clear();fixture.pending=true}")
    preview(p,data)
    p.check('[data-restore=suggestions]')
    p.click('#apply')
    p.wait_for_function("!!fixture.resume")
    expect(p.locator('#apply')).to_have_text('等待浏览器授权…')
    expect(p.locator('#apply')).to_be_disabled()
    p.keyboard.press('Escape')
    p.evaluate("async()=>{fixture.resume();fixture.pending=false;await new Promise(requestAnimationFrame)}")
    assert p.evaluate("saved") == old
    assert p.evaluate("localStorage.getItem('tablay.suggestions.provider')") is None
    preview(p,data)
    p.check('[data-restore=suggestions]')
    p.evaluate("""()=>{
       const oldSet=Storage.prototype.setItem
       window.restoreSet=()=>{Storage.prototype.setItem=oldSet}
       Storage.prototype.setItem=function(k,v){
         if(k===storeKey)throw new DOMException('full','QuotaExceededError')
         oldSet.call(this,k,v)
       }
    }""")
    p.click('#apply')
    expect(p.locator('#modal')).to_contain_text('保存失败')
    expect(p.locator('#apply')).to_be_enabled()
    assert p.evaluate('saved') == old
    assert p.evaluate("localStorage.getItem('tablay.suggestions.provider')") is None
    p.evaluate('restoreSet()')
    apply(p)
    assert p.evaluate('state.minimal.searchWidth') == 792
    undo(p,old)


def invalid_project(p,data,old):
    p.evaluate("()=>{fixture.grants.clear();fixture.calls=[]}")
    bad = dict(data,bookmarks=False,suggestSource='local',paperBackup={
        'version':1,'kind':'project','project':{'kind':'web','key':'file:///untrusted'}})
    preview(p,bad)
    expect(p.locator('[data-restore]')).to_have_count(0)
    apply(p)
    assert p.evaluate('fixture.calls') == []
    assert p.evaluate('[state.mode,state.minimal.searchWidth]') == ['silver',792]
    undo(p,old)


def scope(p,old):
    p.evaluate("()=>{fixture.calls=[];fixture.grants.clear();fixture.reads=0}")
    basic = dict(schemaVersion=1,kernelVersion=1,engine='browser',mode='ink',bookmarks=True,
                 onlineIcons=True,linkedBar=True,siteSources={'directory':'auto'},
                 paperBackup=dict(version=1,kind='preset'))
    preview(p,basic)
    expect(p.locator('[data-restore]')).to_have_count(0)
    apply(p)
    assert p.evaluate('[state.bookmarks,state.onlineIcons,state.linkedBar,state.mode]') == [False,False,False,'ink']
    undo(p,old)
    # A fresh, unused manager does not prompt. Old exports without a hint
    # retain the direct authorization path, as do active source preferences.
    bare = p.evaluate("({...Core.initial(),bookmarks:true,suggestSource:'local'})")
    preview(p,dict(bare,useBrowserBookmarks=False))
    expect(p.locator('[data-restore]')).to_have_count(0)
    apply(p)
    assert p.evaluate('fixture.calls')==[]
    undo(p,old)
    preview(p,bare)
    expect(p.locator('[data-restore=bookmarks]')).to_be_checked()
    apply(p)
    assert p.evaluate('fixture.calls') == [{'active':True,'scope':{'permissions':['bookmarks']}}]
    assert p.evaluate('fixture.reads')==0
    assert export(p)['useBrowserBookmarks'] is True
    p.evaluate('closeStudio()')
    undo(p,old)

    p.evaluate("()=>{fixture.calls=[];fixture.grants.clear()}")
    preview(p,dict(bare,linkedBar=True,full=True,layout='directory',useBrowserBookmarks=False))
    expect(p.locator('#modal')).to_contain_text('编辑会写回浏览器')
    apply(p)
    assert p.evaluate("LiveBar.active() && LiveBar.rootFolder().items[0].name==='本机网页'")
    assert p.evaluate('[fixture.reads,fixture.writes]')==[1,0]
    assert '本机网页' not in p.evaluate('saved')
    undo(p,old)
    assert not p.evaluate('LiveBar.active()')

    p.evaluate("()=>{fixture.approved=false;fixture.grants.clear()}")
    auto = p.evaluate("""()=>{
      const base={...Core.initial(),bookmarks:true,full:true,layout:'directory',suggestSource:'local'}
      return JSON.parse(JSON.stringify(Core.syncToolbar(base,fixture.tree,TARGET_INDEX,'source','auto',['directory']).state))
    }""")
    preview(p,auto)
    apply(p)
    # Leave enough time for the first automatic observer wake-up.
    p.wait_for_timeout(350)
    expect(p.locator('#msg button')).to_be_visible()
    assert p.evaluate("Core.siteSource(state,'directory')==='auto' && fixture.reads===1")
    undo(p,old)
    p.evaluate("()=>{fixture.approved=true}")


def daily(p, data, old):
    p.evaluate("""()=>{
       fixture.calls=[];fixture.fetches=[]
       window.fetch=async url=>{
         fixture.fetches.push(url)
         const archive='https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=8&mkt=zh-CN'
         const response=r=>Object.defineProperty(r,'url',{value:url})
         if(url===archive)return response(Response.json({images:[{
           url:'/th?id=OHR.Example',urlbase:'/th?id=OHR.Example',enddate:'20251209',copyright:'今日日图'}]}))
         if(url==='https://www.bing.com/th?id=OHR.Example')return response(new Response(fixture.blob))
         throw Error('unexpected URL')
       }
    }""")
    daily = dict(data,bookmarks=False,suggestSource='local',wallpaper=True,
                 paperBackup=dict(version=1,kind='daily',url='https://untrusted.invalid/'))
    preview(p,daily)
    expect(p.locator('[data-restore=daily]')).to_be_checked()
    assert p.evaluate('fixture.fetches')==[]
    apply(p)
    assert p.evaluate('fixture.calls')==[{'active':True,'scope':{
        'origins':['https://www.bing.com/*','https://cn.bing.com/*']}}]
    assert p.evaluate("PaperMedia.record?.daily===true"),p.evaluate("[fixture.fetches,$('#msg').textContent]")
    assert p.evaluate("fixture.fetches.every(url=>url.startsWith('https://www.bing.com/'))")
    assert export(p)['paperBackup']['kind']=='daily'
    p.evaluate('closeStudio()')
    undo(p,old)


def check_extension(pw,root):
    with test_extension(pw,root/'test') as ctx:
        p, errors = open_page(ctx,'chrome://newtab/')
        p.set_default_timeout(8000)
        data,old = fixture(p)
        combined(p,data,old)
        cancel_and_retry(p,data,old)
        invalid_project(p,data,old)
        scope(p,old)
        daily(p,data,old)
        assert not errors,errors
        print('Combined permission, consent, bookmark copies, wallpaper recovery, refusal, undo and quota retry OK',flush=True)


def run():
    targets=sys.argv[1:] or ['test','edge','lite','via','chrome']
    with TemporaryDirectory(prefix='tablay-restore-config-') as tmp, sync_playwright() as pw:
        root=Path(tmp)
        build(root,targets)
        for name in targets:
            if name=='test':
                check_extension(pw,root)
                continue
            if name=='chrome':
                with isolated(pw,'extension',root) as (ctx,url):
                    large_backup(ctx,url)
                continue
            target='edge' if name=='lite' else name
            with isolated(pw,target,root) as (ctx,url):
                if name=='lite':
                    url=(root/'lite/index.html').as_uri()
                p, errors=open_page(ctx,url)
                p.set_default_timeout(8000)
                delayed_file(p)
                if name!='lite':
                    restore_clock(p)
                local_media(p)
                failed_read(p)
                assert not errors,errors
                print(name,'backup checks OK',flush=True)


if __name__=='__main__':
    run()
