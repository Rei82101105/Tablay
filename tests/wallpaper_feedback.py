"""Exercise the real wallpaper controls against a silent, disposable player."""
import argparse
from pathlib import Path

from directory import ROOT, expect, isolated, open_page, sync_playwright
from wallpaper_local import wait


def check(p):
    # Allow both pages to finish startup before mounting the disposable
    # editor. The peer writes without taking focus from the captured pointer.
    peer = p.context.new_page()
    try:
        peer.goto(p.url)
        expect(peer.locator('body.painted')).to_be_attached()
        p.bring_to_front()
        controls(p, peer)
    finally:
        peer.close()


def remote_during_drag(p, peer):
    issues = []
    for key, label, remote in [('x','水平位置',23), ('volume','原声音量',0)]:
        field = p.locator('#weEditor input[aria-label="'+label+'"]')
        for cancel in (True, False):
            field.scroll_into_view_if_needed()
            field.press('Home')
            field.press('End')
            if key == 'volume':
                wait(p, 'probe().gain===1')
            old = p.evaluate('probe()')
            assert old['settings'][key] == 100
            rect = field.bounding_box()
            # Grab the thumb at its upper bound and return to the same
            # pointer coordinate. This gesture produces no change event.
            start = rect['x']+rect['width']-9
            y = rect['y']+rect['height']/2
            p.mouse.move(start, y)
            p.mouse.down()
            p.mouse.move(rect['x']+rect['width']/2, y, steps=3)
            assert 40 <= field.evaluate('el=>el.valueAsNumber') <= 60
            if key == 'volume':
                assert .4 <= p.evaluate('probe().gain') <= .6
            peer.evaluate("""([key,value])=>ProjectPrefs.save('feedback',
              {...ProjectPrefs.get('feedback'),[key]:value})""", [key, remote])
            wait(p, 's=>probe().changes>s', old['changes'])
            p.mouse.move(start, y)
            if cancel:
                p.keyboard.press('Escape')
            p.mouse.up()
            now = p.evaluate('()=>new Promise(done=>requestAnimationFrame(()=>done(probe())))')
            shown, text = field.evaluate('el=>[el.valueAsNumber,el.nextElementSibling.value]')
            actual = now['gain']*100 if key=='volume' else int(now['position'].split()[0].rstrip('%'))
            result = (now['settings'][key], shown, text, actual, now['writes']-old['writes'])
            if result != (remote, remote, f'{remote}%', remote, 0):
                issues.append((key, 'Escape' if cancel else 'release', remote, result))
    assert not issues, issues


def controls(p, peer):
    p.evaluate("""() => {
      settings('home')
      const panel=document.createElement('div'),root=document.createElement('div')
      panel.id='wallWEPanel';root.id='weEditor'
      panel.append(root)
      document.querySelector('#studioContent').replaceChildren(panel)
      const player={el:document.createElement('video'),volume(value){this.gain=value}}
      const item={historyKey:'feedback',kind:'video',meta:{general:{properties:{}}}}
      ProjectEditor.build(root,item,{video:true,project:{}},()=>{})
      ProjectPlayback.bind(item.historyKey,player,null,false)
      const save=ProjectPrefs.save, get=ProjectPrefs.get, bind=ProjectSignal.bind
      let writes=0,reads=0,binds=0,changes=0
      addEventListener('storage',e=>{if(e.key===ProjectPrefs.prefix+'prefs.'+item.historyKey)changes++})
      ProjectPrefs.save=(...args)=>{writes++;return save(...args)}
      ProjectPrefs.get=(...args)=>{reads++;return get(...args)}
      ProjectSignal.bind=(...args)=>{binds++;return bind(...args)}
      window.probe=()=>({writes,reads,binds,changes,gain:player.gain,settings:get(item.historyKey),
        position:player.el.style.objectPosition,speed:player.el.playbackRate})
      window.remoteChange=()=>save(item.historyKey,{...get(item.historyKey),flipX:true})
    }""")
    for key, label in [('x','水平位置'), ('y','垂直位置'), ('speed','播放速度'), ('volume','原声音量')]:
        field = p.locator('#wallWEPanel input[aria-label="'+label+'"]')
        field.scroll_into_view_if_needed()
        rect = field.bounding_box()
        x, y, w = rect['x'], rect['y']+rect['height']/2, rect['width']
        for cancel in (True, False):
            old = p.evaluate('probe()')
            p.mouse.move(x+w*.2, y)
            p.mouse.down()
            p.mouse.move(x+w*.9, y, steps=13)
            live = p.evaluate('probe()')
            value = field.evaluate('f=>f.valueAsNumber')
            assert value != old['settings'][key], (key, value)
            for name in ('writes', 'reads', 'binds', 'settings'):
                assert live[name] == old[name], (key, name, old, live)
            if key in ('x', 'y'):
                assert live['position'].split()[int(key=='y')] == str(value)+'%', live
            elif key == 'speed':
                assert abs(live['speed']-value) < .001, live
            if cancel:
                p.keyboard.press('Escape')
            elif key == 'x':
                p.evaluate('remoteChange()')
            p.mouse.up()
            now = p.evaluate('probe()')
            assert now['writes'] == old['writes']+int(not cancel), (key, now)
            if cancel:
                assert now['settings'] == old['settings'], now
                for prop in ('position','speed'):
                    assert now[prop] == old[prop], (old,now)
            else:
                assert now['settings'][key] == value, now
                assert now['settings']['flipX'], now
        field.press('ArrowLeft')
        after = p.evaluate('probe()')
        assert after['writes'] == now['writes']+1, (key, now, after)
        assert after['settings'][key] == field.evaluate('f=>f.valueAsNumber'), after
    remote_during_drag(p, peer)
    # Closing the editor or selecting another item must not redirect the
    # outstanding input to the newly bound player.
    p.evaluate("""() => {
      const second={el:document.createElement('video'),volume(){}}
      ProjectPlayback.bind('other',second,null,false)
      ProjectPlayback.preview('feedback','x',12)
      if(second.el.style.objectPosition!=='50% 50%')throw Error('stale preview')
      ProjectPlayback.bind(null,null,null,true)
    }""")


if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('targets', nargs='*', default=['edge','extension'])
    args=parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            with isolated(pw,target,args.dist.resolve()) as (ctx,url):
                p,errors=open_page(ctx,url)
                check(p)
                assert not errors,errors
                print(target,'wallpaper live preview, remote updates, cancel and single commit OK', flush=True)
