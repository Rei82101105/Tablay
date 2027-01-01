"""Offline icon coverage, request counts and frame order. No timing thresholds."""
import json
import sys

from directory import ROOT, command, expect, isolated, open_page, sync_playwright
from tile_drag_workflow import pin, rename
from tile_virtual_cards import frames


# Use the same file copy on all three surfaces. As in audits 03/06/07, keep
# the edit subject out of the pixel sample and account for missing rows separately.
SETUP = """async ([layout,windows])=>{
  await view(false)
  await ensureCatalog()
  Object.assign(state,{motion:false,onlineIcons:false,enhanceIcons:true,snapGrid:true,
    windowsSettings:windows,tileDesktopPinned:true})
  Core.setEnabled(state,'tiles',true)
  const book={id:'audit09',name:'Local'}
  const hosts={4:'tiny.example',5:'custom.example',6:'missing.invalid',7:'wide.example'}
  const nodes=Array.from({length:256},(_,i)=>({
    title:'S'+i,url:'https://'+(hosts[i]||'same.example')+'/'+i
  }))
  function png(rgb,w,h=w){
    const c=document.createElement('canvas')
    c.width=w;c.height=h
    const ctx=c.getContext('2d')
    ctx.fillStyle=rgb
    ctx.fillRect(0,0,w,h)
    return c.toDataURL()
  }
  const art=siteIcon.importImages()
  art.add(nodes[3].url,png('#993366',64))
  await art.save(book.id)
  for(const [i,color,w,h=w] of [[0,'#336699',96],[4,'#669933',16],
                              [5,'#663399',64],[7,'#996633',192,96]]){
    const {key}=await iconStore.lookup('book-icon/2/host/'+new URL(nodes[i].url).origin)
    if(!await iconStore.put(key,png(color,w,h),Math.min(w,h),86400000,true))throw Error('seed')
  }
  const copy=Core.copyBook(state,book,nodes,[layout],TARGET_INDEX)
  state=copy.state
  const key=copy.results[0].key,lib=Core.siteLibrary(state,key)
  if(layout==='directory')lib.pages.push({uid:Core.uid(),name:'Empty',items:[]})
  if(layout==='tiles'){
    const imported=lib.pages[0].items.map(item=>item.uid)
    const groups=[0,1].map(lane=>({lane,name:'Group '+lane,
      pins:imported.slice(lane*128,lane*128+128).map(uid=>({uid,size:'m'}))}))
    const art={auto:false,items:{'custom.example':{bg:'#123456',size:44,letter:'Z'}}}
    state.desktopData={['tiles-'+key]:JSON.stringify({auto:false,columns:4,lanes:2,
      timeCard:'off',searchCard:'off',groups,imported,art})}
  }

  const observed=new Set(),io=IntersectionObserver.prototype
  for(const name of ['observe','unobserve']){
    const original=io[name]
    io[name]=function(el){
      if(el.matches('img.mini'))observed[name==='observe'?'add':'delete'](el)
      return original.call(this,el)
    }
  }
  // Count actual IndexedDB reads and encoded inputs separately from bitmap
  // copies, explicit img.decode() calls and normal browser image load events.
  let report,token
  const get=IDBObjectStore.prototype.get,bitmap=createImageBitmap,decode=HTMLImageElement.prototype.decode
  IDBObjectStore.prototype.get=function(...args){
    const request=get.apply(this,args),r=report
    if(this.name==='icons'){
      r.reads++
      request.addEventListener('success',()=>{if(request.result?.src)r.hits++})
    }
    return request
  }
  window.createImageBitmap=function(input,...args){
    if(input instanceof Blob)report.decodes++
    if(input instanceof ImageBitmap)report.copies++
    return bitmap(input,...args)
  }
  const transfer=ImageBitmapRenderingContext.prototype.transferFromImageBitmap
  ImageBitmapRenderingContext.prototype.transferFromImageBitmap=function(handle){
    if(this.canvas.matches('.mini'))report.transfers++
    return transfer.call(this,handle)
  }
  HTMLImageElement.prototype.decode=function(){
    report.explicit++
    return decode.call(this)
  }
  document.addEventListener('load',e=>{
    if(e.target.matches?.('img.mini,.t-art img'))report.loads++
  },true)
  const selector=layout==='tablet'?'#pages .launch':'.dirList .siteLink'
  const row=i=>document.querySelector(layout==='tiles'?'.t-board .t-pin[aria-label="S'+i+'"]':
    selector+'[href="'+nodes[i].url+'"]')
  const image=i=>row(i)?.querySelector('canvas.mini,img.mini,.t-art img')
  const pixel=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
  const colors={3:'153,51,102',4:'102,153,51',5:'102,51,153',7:'153,102,51'}
  function issue(i){
    const cell=row(i),el=image(i)
    if(!cell)return 'missing'
    if(cell.querySelector('.pendingIcon,.siteLetter'))return 'placeholder'
    if(!el||!(el.localName==='img'?el.complete&&el.naturalWidth:el.width&&el.height))return 'blank'
    const box=el.getBoundingClientRect()
    if(!el.checkVisibility({opacityProperty:true,visibilityProperty:true})||!box.width||!box.height||
       box.right<=0||box.bottom<=0||box.top>=innerHeight||box.left>=innerWidth)return 'hidden'
    if(i===5&&layout==='tiles'){
      return el.closest('.t-art')&&decodeURIComponent(el.src).includes('>Z</text>')?'':'wrong'
    }
    pixel.clearRect(0,0,1,1)
    pixel.drawImage(el,0,0,1,1)
    return pixel.getImageData(0,0,1,1).data.join()===(colors[i]||'51,102,153')+',255'?'':'wrong'
  }
  const anchors=[0,1,3,4,5,7]
  function start(ids=anchors){
    const before=ids.map(image)
    report={reads:0,hits:0,decodes:0,copies:0,transfers:0,explicit:0,loads:0,frames:0,issues:{}}
    const sample=()=>{
      report.frames++
      for(const reason of new Set(ids.map(issue)))if(reason)
        report.issues[reason]=(report.issues[reason]||0)+1
      token=requestAnimationFrame(sample)
    }
    token=requestAnimationFrame(sample)
    return ()=>{
      cancelAnimationFrame(token)
      report.reused=ids.filter((i,k)=>before[k]&&before[k]===image(i)).length
      report.observed=observed.size
      report.detached=[...observed].filter(el=>!el.isConnected).length
      return report
    }
  }
  window.audit09={start,issue,image,ready:()=>anchors.every(i=>!issue(i))&&
    !!row(6)?.querySelector('.siteLetter')&&!row(6).querySelector('.pendingIcon')}
  if(layout==='tablet'){
    // Release the enhancement lookup during a real page turn. The original
    // must already be visible when the 80 ms refinement branch runs.
    const lookup=enhancedStore.lookup,timer=window.setTimeout
    const gate=new Promise(done=>audit09.release=done)
    enhancedStore.lookup=async id=>{
      const result=await lookup(id)
      audit09.waiting=true
      await gate
      return result
    }
    audit09.turn=[]
    window.setTimeout=function(fn,delay,...args){
      if(delay===80&&pages.classList.contains('panning'))
        audit09.turn.push([image(4)?.naturalWidth,issue(4)])
      return timer(fn,delay,...args)
    }
  }
  if(layout==='tiles'){
    const timer=window.setTimeout
    window.setTimeout=function(fn,delay,...args){
      if(fn.name!=='previewLanding')return timer(fn,delay,...args)
      report.previewDelay=delay
      return timer(()=>{
        report.beforePreview=[report.frames,issue(255)]
        fn()
      },delay,...args)
    }
  }
  audit09.stop=start()
  await view(true,layout)
}"""


def exercise(ctx, url, layout, windows, failures):
    requests = []
    ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith(('http:', 'https:')) else None)
    p, errors = open_page(ctx, url)
    p.evaluate(SETUP, [layout, windows])
    ui = 'windows' if windows else 'modern'
    expect(p.locator('html')).to_have_attribute('data-ui', ui)
    p.wait_for_function('audit09.ready()')
    frames(p)
    cold = p.evaluate('audit09.stop()')
    print(layout, ui, 'cold', json.dumps(cold), flush=True)
    if layout == 'tablet':
        p.wait_for_function('audit09.waiting')
        p.emulate_media(reduced_motion='no-preference')
        p.evaluate("""()=>{
          state.motion=true
          goPage(1,true)
          audit09.release()
        }""")
        p.wait_for_function("!pages.classList.contains('panning')&&audit09.image(4)?.naturalWidth===128")
        turn = p.evaluate("()=>{goPage(0,false);state.motion=false;return audit09.turn}")
        print(layout, ui, 'turn', turn, flush=True)
        assert turn and turn[0] == [16, ''], turn
    p.wait_for_function('audit09.ready()')
    p.evaluate('()=>{audit09.stop=audit09.start()}')
    if layout == 'tiles':
        rename(p, pin(p, 'S2'), 'Renamed')
        subject = pin(p, 'Renamed')
        subject.click(button='right')
        p.click('.t-menu [aria-label="从“开始”屏幕取消固定"]')
    else:
        links = '#pages .launch' if layout == 'tablet' else '.dirList .siteLink'
        subject = p.locator(links + '[href="https://same.example/2"]')
        command(p, '编辑网址', subject)
        p.fill('#title', 'Renamed')
        p.click('#ok')
        expect(subject).to_contain_text('Renamed')
        command(p, '移除', subject)
    expect(subject).to_have_count(0)
    p.keyboard.press('Control+z')
    expect(subject).to_be_visible()
    frames(p)
    hot = p.evaluate('audit09.stop()')
    print(layout, ui, 'hot', json.dumps(hot), flush=True)
    assert hot['frames'] >= 3 and not hot['issues'], hot
    assert not hot['detached'], hot
    if layout == 'directory':
        assert hot['observed'] > 0
        p.evaluate('()=>{audit09.stop=audit09.start([])}')
        p.click('.dirBar [data-page="1"]')
        expect(p.locator('.dirBar .active')).to_have_attribute('data-page', '1')
        expect(p.locator('.dirList .siteLink')).to_have_count(0)
        frames(p)
        empty = p.evaluate('audit09.stop()')
        print(layout, ui, 'empty', empty, flush=True)
        if empty['detached']:
            failures.append((layout, ui, 'observers survived an empty page', empty))
        p.click('.dirBar [data-page="0"]')
        p.wait_for_function('audit09.ready()')
    if layout == 'tiles':
        if not 0 < cold['decodes'] < cold['transfers']:
            failures.append((layout, ui, 'duplicate source decodes', cold))
        p.evaluate("""()=>{
          audit09.stop=audit09.start([255])
          const el=document.querySelector('.t-scroll')
          el.scrollTop=el.scrollHeight
        }""")
        p.wait_for_function('!audit09.issue(255)')
        frames(p)
        landing = p.evaluate('audit09.stop()')
        print(layout, ui, 'landing', landing, flush=True)
        assert not landing['detached'], landing
        if not 0 < landing['decodes'] < landing['transfers']:
            failures.append((layout, ui, 'duplicate landing decodes', landing))
    print(layout, ui, 'external requests', len(requests), flush=True)
    assert not requests and not errors, (requests, errors)


if __name__ == '__main__':
    failures = []
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge']:
            for layout in ('tablet', 'tiles', 'directory'):
                for windows in (False, True):
                    with isolated(pw, target, ROOT / 'dist') as (ctx, url):
                        exercise(ctx, url, layout, windows, failures)
    assert not failures, failures
