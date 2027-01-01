"""Repeated switches across Full surfaces, using demo links and real UI motion."""
import argparse
import json
from pathlib import Path
import time

from edge_session import offline_edge
from tab_memory import sample
from tile_performance import ROOT, renderer_id


def mixed(browser, rounds, bookmarks=128):
    tab = browser.open(motion=True)
    pid = renderer_id(tab, tab)
    version = tab.evaluate('chrome.runtime.getManifest().version')
    tab.evaluate("""async n=>{
        state.tileDesktopPinned=true
        state.motion=true
        await ensureCatalog()
        await view(true,'directory')
        current().items=Array.from({length:n},(_,i)=>({
          uid:Core.uid(),name:'Local '+i,url:'https://directory.invalid/'+i
        }))
        if(!draw())throw Error('Failed to save fixture')
    }""", bookmarks)
    time.sleep(.45)
    output = dict(browser=browser.version, version=version, bookmarks=bookmarks, rounds=[])
    for lap in range(1, rounds + 1):
        timings = tab.evaluate("""async n=>{
          const wait=delay=>new Promise(done=>setTimeout(done,delay))
          const times={}
          async function stage(name,fn,delay=215){
            const t=performance.now()
            await fn()
            await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
            times[name]=Math.round(performance.now()-t)
            await wait(delay)
          }
          await stage('directory',()=>view(true,'directory'))
          if(document.querySelectorAll('#directory .siteLink').length!==n)throw Error('Wrong count')
          await stage('settings',()=>settings('home'))
          await stage('tileSettings',()=>settings('tiles'))
          if(!studio.open)throw Error('Settings did not open')
          await stage('closeSettings',closeStudio)
          await stage('desktop',()=>view(true,'tablet'))
          await stage('tiles',()=>view(true,'tiles'))
          if(!document.querySelector('.t-board .t-pin:not(.t-widget)'))throw Error('No tiles')
          await stage('minimal',()=>view(false),320)
          if(currentStyleId()!=='minimal'||studio.open||document.querySelector('.t-board .t-pin'))
            throw Error('Incomplete close')
          return times
        }""", bookmarks)
        record = dict(lap=lap, ms=timings, closed=sample([(tab, pid)]))
        if lap == 1 or lap % 5 == 0 or lap == rounds:
            tab.send('HeapProfiler.collectGarbage')
            record['afterGC'] = sample([(tab, pid)])
        output['rounds'].append(record)
    if renderer_id(tab, tab) != pid:
        raise RuntimeError('Renderer changed during measurement')
    return output


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--build', type=Path, default=ROOT / 'dist' / 'edge')
    parser.add_argument('--edge', type=Path)
    parser.add_argument('--rounds', type=int, default=30)
    args = parser.parse_args()
    if args.rounds < 1:
        parser.error('Expected a positive number of rounds')
    with offline_edge(args.build, args.edge) as session:
        print(json.dumps(mixed(session, args.rounds), indent=2))
