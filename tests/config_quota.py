"""Migrate a v1 primary that fits only once in an offline browser's real storage quota."""
import argparse
from pathlib import Path

from config_database import flush
from directory import ROOT, open_page, sync_playwright
from store_recovery import reload


def seed(page, with_backup):
    # Four independent, valid opaque layouts. Chromium accounts for UTF-16
    # storage units, even when the browser can compress identical text on disk.
    return page.evaluate("""withBackup=>{
        const base=configRepository.value(saved)
        const previous=encodeConfig({...base,shade:24})
        const desktopData={...base.desktopData}
        for(let i=0;i<4;i++)desktopData['tiles-'+i]=JSON.stringify({i,text:'图'.repeat(800000)})
        const legacy=encodeConfig({...base,desktopData,shade:55})
        localStorage.setItem(storeKey+'.previous',previous)
        localStorage.setItem(storeKey,legacy)
        let blocked=false
        try{localStorage.setItem(storeKey+'.previous',legacy)}
        catch(e){if(e.name!=='QuotaExceededError')throw e;blocked=true}
        if(!blocked)throw Error('Fixture did not exceed the browser quota')
        if(configStore.read()!==legacy||configStore.previous()!==previous)throw Error('Failed quota probe changed storage')
        if(!withBackup)localStorage.removeItem(storeKey+'.previous')
        return {units:legacy.length,previous:withBackup?previous:null}
    }""",with_backup)


def intact(page, shade):
    assert page.evaluate("""expected=>{
        if(!ready||state.shade!==expected||saved!==configStore.read())return false
        for(let i=0;i<4;i++){
            if(state.desktopData?.['tiles-'+i]!==JSON.stringify({i,text:'图'.repeat(800000)}))return false
        }
        return true
    }""", shade)


def check(pw, browser, dist, with_backup):
    ext=dist/browser
    if not (ext/'manifest.json').is_file():
        raise ValueError('Build the requested Full extension first')
    edge=browser=='edge'
    with pw.chromium.launch_persistent_context(
        '', channel='msedge' if edge else 'chromium', headless=True, offline=True, reduced_motion='reduce',
        args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}']
    ) as ctx:
        page,errors=open_page(ctx,'edge://newtab/' if edge else 'chrome://newtab/')
        page.set_default_timeout(15000)
        fixture=seed(page,with_backup)
        reload(page)
        intact(page,55)
        assert page.evaluate('JSON.parse(saved).schemaVersion')==2, 'A full-size v1 backup prevented migration'
        assert page.evaluate('configStore.previous()')==fixture['previous'], 'Migration replaced the existing backup'
        migrated=flush(page)
        assert migrated['head']<fixture['units']*.01
        assert page.evaluate('()=>{state.shade=31;return draw()}'), 'A small edit is still blocked by the old quota'
        edited=flush(page)
        assert edited['parts']==migrated['parts']
        assert page.evaluate('JSON.parse(configStore.previous()).shade')==55
        reload(page)
        intact(page,31)
        assert not errors,errors
        print(browser,'backup' if with_backup else 'first migration','v1 units',fixture['units'],
              'v2 head units',migrated['head'],'quota, edit and reload OK',flush=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('targets',nargs='*')
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    options=parser.parse_args()
    with sync_playwright() as pw:
        for target in options.targets or ['edge','chrome']:
            for with_backup in (True,False):
                check(pw,target,options.dist.resolve(),with_backup)
