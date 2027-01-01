"""Optional visual regression probe, run separately from timing benchmarks.

Use offline, temporary Full profiles. Match captured PNGs to animation callbacks
by painting a tiny counter outside the sampled controls. The browser may skip
screencast frames, so check DOM availability on every callback as well. Neither
the screenshots nor the generated site records are written to disk.
"""
import argparse
from pathlib import Path

from directory import ROOT, open_page, sync_playwright

SEED = """async mode => {
 const layout=mode==='grid'||mode==='free'?'tablet':mode
 await view(true,'tablet')
 Core.setEnabled(state,'tiles',true)
 state.engine='bing'
 state.onlineIcons=false
 state.suggestSource='local'
 state.motion=true
 state.seconds=false
 state.snapGrid=mode!=='free'
 state.tileDesktopPinned=true
 delete state.home
 const a=['Alpha','Bravo','Charlie','Delta','Echo'].map((name,i)=>({
    uid:Core.uid(),name,url:'https://example.invalid/local-'+i,slot:i}))
 const dest={uid:Core.uid(),name:'Target',items:[{name:'Existing',uid:Core.uid(),url:'https://example.invalid/existing'}],slot:a.length}
 const page={uid:Core.uid(),name:'Scope',items:[...a,dest]}
 state.pages=[page];state.page=0
 state.placements=[
   {type:'clock',uid:Core.uid(),page:page.uid,x:50,y:9,part:0,timeSize:44,seconds:false},
   {type:'search',uid:Core.uid(),page:page.uid,x:32,y:23,part:0,searchWidth:350,searchHeight:42},
   {type:'search',uid:Core.uid(),page:page.uid,x:70,y:23,part:0,searchWidth:350,searchHeight:42}]
 state.desktopData={tiles:JSON.stringify({
   auto:false,size:96,columns:4,lanes:2,searchCard:'classic',timeCard:'classic',
   groups:[{lane:0,name:'Cards',pins:[{card:'timeCard',size:'w',style:'classic'},{card:'searchCard',size:'w',style:'classic'}]},
           {lane:1,name:'Sites',pins:a.map(({uid})=>({uid,size:'m'}))}]})}
 draw()
 if(layout!=='tablet')await view(true,layout)
 if(layout==='directory'){
   state.pages=[page]
   state.page=0
   draw()
 }
 await document.fonts.ready
 await Promise.all([...document.querySelectorAll('#engine img,.engineCopy img')].map(img=>img.decode().catch(()=>{})))
 if(layout==='tiles'){
   const f=document.querySelector('.t-board .t-query input')
   f.value='local draft';f.dispatchEvent(new Event('input',{bubbles:true}))
 }
 if(document.hidden||state.layout!==layout)throw Error('Layout not visible')
}"""
TRACK = """mode=>{
 const layout=mode==='free'||mode==='grid'?'tablet':mode
 const selectors=layout==='tiles'?{lens:'.t-board .t-query button svg',clock:'.t-board .t-digits',query:'.t-board .t-query input'}:
 {logo:'#engine img',clock:'#clock time',...(layout==='tablet'?{copy:'.miniSearch .engineCopy img'}:{})}
 const marker=document.createElement('div')
 marker.style.cssText='position:fixed;inset:0 auto auto 0;width:8px;height:8px;z-index:2147483647;pointer-events:none'
 document.body.append(marker)
 function sample(){
   const row={}
   for(const [name,selector] of Object.entries(selectors)){
     const el=document.querySelector(selector)
     if(!el){row[name]=null;continue}
     const {x,y,width,height}=el.getBoundingClientRect()
     let opacity=1
     for(let a=el;a&&opacity;a=a.parentElement){
       const css=getComputedStyle(a)
       opacity*=css.visibility==='visible'&&css.display!=='none'?+css.opacity:0
     }
     row[name]={rect:[x,y,width,height].map(Math.round),opacity:+opacity.toFixed(3),
       ok:el.tagName==='IMG'?el.complete&&el.naturalWidth>0:name==='clock'?!!el.textContent.trim():true}
     if(name==='clock')row[name].text=el.textContent
     if(name==='query')row[name].ok=el.value==='local draft'
   }
   return row
 }
 window.paintBase=tag=>{
   marker.style.backgroundColor='rgb(0,13,'+tag+')'
   return sample()
 }
 window.measure=({action,frames,tag})=>new Promise((resolve,reject)=>{
   const rows=[],events=[]
   const observer=new MutationObserver(()=>events.push({index:rows.length,view:sample()}))
   observer.observe(document.body,{subtree:true,childList:true})
   function frame(){
    try{
     const i=rows.length+1
     marker.style.backgroundColor='rgb('+i+',13,'+tag+')'
     if(i===6){
       const page=state.pages[0],name={rename:'Alpha',move:'Bravo',delete:'Charlie'}[action]
       const item=page.items.find(i=>i.name===name)
       if(!item)throw Error('item not found')
       editItem(page,item)
       if(action==='rename')document.querySelector('#title').value='Changed'
       if(action==='move'){
         const dest=document.querySelector('#dest')
         const target=[...dest.options].find(o=>o.textContent.includes('Target'))
         if(!target)throw Error('fixture is missing destination ('+dest.options.length+' options, current page: '+page.items.length+' rows)')
         dest.value=target.value
       }
       if(action==='delete'){
         document.querySelector('#delete').click()
         document.querySelector('#delete + .localAction').click()
       }else document.querySelector('#ok').click()
       if(dlg.open)throw Error('edit did not finish')
       if(action==='rename'&&!page.items.some(i=>i.name==='Changed'))throw Error('rename failed')
       if(action==='move'&&!folders().some(f=>f.name==='Target'&&f.items.some(i=>i.name==='Bravo')))throw Error('move failed')
       if(action==='delete'&&page.items.some(i=>i.name==='Charlie'))throw Error('delete failed')
     }
     rows.push(sample())
     if(i<frames)requestAnimationFrame(frame)
     else {observer.disconnect();resolve({rows,events})}
    }catch(e){observer.disconnect();reject(e)}
   }
   requestAnimationFrame(frame)
 })
}"""


# Decode after the measurement. Score the part of each control's original
# contrast still present at its current position. A blank surface scores zero.
SCORE = """async ({rows,events,images,tag,base})=>{
 const keys=Object.keys(rows[0]), mistakes=[]
 function verify(sample,index,phase){
  for(const key of keys){
   const c=sample[key]
   if(!c?.ok||c.opacity<.1||Math.min(...c.rect.slice(2))<=0)mistakes.push([key,index,phase,'not visible'])
   else if(c.text!==base[key]?.text)mistakes.push([key,index,phase,'clock changed'])
  }
 }
 verify(base,0,'reference')
 rows.forEach((row,i)=>verify(row,i+1,'animation callback'))
 for(const {index,view} of events)verify(view,index,'DOM update')
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true})
 const frames=[]
 function contrast(rect){
  const data=ctx.getImageData(...rect).data
  const tone=new Float32Array(data.length/4)
  let sum=0
  for(let i=0;i<tone.length;i++)sum+=tone[i]=.3*data[i*4]+.59*data[i*4+1]+.11*data[i*4+2]
  const mean=sum/tone.length
  for(let i=0;i<tone.length;i++)tone[i]-=mean
  return tone
 }
 for(const [j,image] of images.entries()){
  const png=Uint8Array.from(atob(image),c=>c.charCodeAt(0))
  const frame=await createImageBitmap(new Blob([png],{type:'image/png'}))
  canvas.width=frame.width;canvas.height=frame.height
  ctx.drawImage(frame,0,0)
  frame.close()
  const [i,g,b]=ctx.getImageData(3,3,1,1).data
  if(g!==13||b!==tag||!i&&j!==0||i>rows.length)continue
  const crops={}
  for(const key of keys){
   const c=(i?rows[i-1]:base)[key]
   if(!c||!base[key])continue
   const [x,y,w,h]=c.rect,[,,width,height]=base[key].rect
   // Fractional scaling can round a text run to either adjacent pixel.
   if(Math.abs(w-width)<=1&&Math.abs(h-height)<=1)crops[key]=contrast([x,y,width,height])
  }
  // Keep every sample. The compositor can paint twice with the same marker.
  frames.push([i,crops])
 }
 const before=frames.shift()
 const indices=frames.map(([i])=>i)
 if(before?.[0]!==0||!indices.some(i=>i>=6&&i<=10))throw Error('Insufficient capture around edit: '+indices)
 for(const key of keys){
  const ref=before[1][key]
  if(!ref)continue // Missing DOM geometry was recorded above.
  const energy=ref.reduce((a,x)=>a+x*x,0)
  if(energy/ref.length<=3)throw Error('No reference contrast for '+key)
  for(const [i,frame] of frames){
   if(i<6)continue
   const pixels=frame[key]
   const score=pixels?.length===ref.length?pixels.reduce((a,x,j)=>a+x*ref[j],0)/energy:0
   if(score<.7)mistakes.push([key,i,'output',score])
  }
 }
 return {mistakes,indices}
}"""


def exercise(page, cdp, target, mode, slowdown):
    # Freeze wall time, keeping animation callbacks and timers running.
    page.clock.set_fixed_time('2026-12-14T14:28:00Z')
    page.evaluate(SEED, mode)
    page.evaluate("""async()=>{
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
      await Promise.allSettled(document.getAnimations().filter(a=>
        a.playState==='running'&&Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a=>a.finished))
    }""")
    page.evaluate(TRACK, mode)
    captured = []

    def receive(event):
        captured.append(event['data'])
        cdp.send('Page.screencastFrameAck', {'sessionId': event['sessionId']})

    cdp.on('Page.screencastFrame', receive)
    count = 36 if slowdown > 1 else 24
    for tag, action in enumerate(['rename', 'move', 'delete'], start=190):
        # Get a separate pre-edit reference even if the screencast starts late.
        base = page.evaluate('tag=>paintBase(tag)', tag)
        reference = cdp.send('Page.captureScreenshot', {'format': 'png'})['data']
        captured.clear()
        cdp.send('Emulation.setCPUThrottlingRate', {'rate': slowdown})
        cdp.send('Page.startScreencast', {'format': 'png', 'everyNthFrame': 1})
        try:
            samples = page.evaluate('opts=>measure(opts)', dict(action=action, frames=count, tag=tag))
            page.wait_for_timeout(80)
        finally:
            cdp.send('Page.stopScreencast')
            cdp.send('Emulation.setCPUThrottlingRate', {'rate': 1})
        result = page.evaluate(SCORE, dict(**samples, images=[reference, *captured], tag=tag, base=base))
        assert not result['mistakes'], (target, mode, action, result)
        indices = result['indices']
        status = 'OK' if 6 in indices else 'unsampled-first-paint'
        print(target, mode, action, count, len(indices), status, indices, flush=True)


def check(pw, dist, target, mode, slowdown):
    path = dist / target
    assert (path / 'manifest.json').is_file(), path
    with pw.chromium.launch_persistent_context(
        '', headless=True, offline=True, reduced_motion='no-preference',
        viewport={'width': 1200, 'height': 820},
        channel='msedge' if target == 'edge' else 'chromium',
        args=[f'--disable-extensions-except={path}', f'--load-extension={path}'],
    ) as ctx:
        page, errors = open_page(ctx, target + '://newtab/')
        exercise(page, ctx.new_cdp_session(page), target, mode, slowdown)
        assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('--slowdown', type=int, choices=[1, 4], default=1)
    parser.add_argument('targets', nargs='*', default=['edge', 'chrome'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            if target not in ('edge', 'chrome'):
                parser.error('Use edge or chrome for the unpacked Full extension.')
            for mode in ('free', 'grid', 'directory', 'tiles'):
                check(pw, args.dist.resolve(), target, mode, args.slowdown)
