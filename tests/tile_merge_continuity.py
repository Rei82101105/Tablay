"""Read the actual icon pixels as a tile becomes a thumbnail or folder member."""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from directory import open_page
from integration import ROOT, isolated
from tile_drag_workflow import center, pin, settle, start
from tile_virtual_cards import check_bitmap, frames, populate


def short_board(page, motion):
    page.emulate_media(reduced_motion='no-preference' if motion else 'reduce')
    page.evaluate("""async motion=>{
      await view(false)
      Object.assign(state,{motion,tileDesktopPinned:true,onlineIcons:false,enhanceIcons:false})
      Core.setEnabled(state,'tiles',true)
      // Keep the board short, but use the four-cell preview of a large library.
      const names='ABCDEFGH',colors=new Map()
      const host=i=>'https://merge'+i+'.example'
      const nodes=Array.from({length:241},(_,i)=>({title:names[i]||'Extra '+i,url:host(i)+'/'}))
      const canvas=document.createElement('canvas')
      canvas.width=canvas.height=80
      const ctx=canvas.getContext('2d',{willReadFrequently:true})
      for(const [i,name] of [...names].entries()){
        const rgb=[20+i*24,115,173]
        colors.set(name,[...rgb,255].join())
        ctx.fillStyle='rgb('+rgb.join()+')'
        ctx.fillRect(0,0,80,80)
        const {key}=await iconStore.lookup('book-icon/2/host/'+host(i))
        if(!await iconStore.put(key,canvas.toDataURL(),80,86400000,true))throw Error('Missing test artwork')
      }
      const data=Core.copyBook(state,{id:'merge',name:'Merge'},nodes,['tiles'],TARGET_INDEX)
      state=data.state
      const key=data.results[0].key,items=Core.siteLibrary(state,key).pages[0].items
      const groups=['Left','Right'].map((name,lane)=>({name,lane,
        pins:items.slice(lane*4,lane*4+4).map(({uid})=>({uid,size:'m'}))}))
      state.desktopData={['tiles-'+key]:JSON.stringify({auto:false,size:100,columns:4,lanes:2,
        timeCard:'off',searchCard:'off',imported:items.map(s=>s.uid),groups})}
      await view(true,'tiles')

      function check(){
        const seen=new Set()
        function verify(cell,name,kind='tile'){
          const label=kind+' '+name
          const el=cell?.querySelector('canvas.mini,img.mini')
          if(!el)throw Error(label+' has no image')
          if(el.closest('.pendingIcon'))throw Error(label+' placeholder')
          if(el.localName==='img'?!el.complete||!el.naturalWidth:!el.width||!el.height)throw Error(label+' not decoded')
          ctx.clearRect(0,0,1,1)
          ctx.drawImage(el,0,0,1,1)
          if(ctx.getImageData(0,0,1,1).data.join()!==colors.get(name))throw Error(label+' wrong pixels')
          seen.add(name)
        }
        for(const b of document.querySelectorAll('.t-board .t-pin')){
          const site=b.site
          if(!site.items)verify(b,site.name)
          else{
            const preview=b.querySelectorAll('.is-folder > i')
            site.items.slice(0,4).forEach((s,i)=>verify(preview[i],s.name,'preview'))
          }
        }
        if(seen.size!==names.length)throw Error('Missing icons, saw '+[...seen].join())
      }
      window.mergePixels={
        ready(){try{check();return true}catch{return false}},
        // The renderer already registered its handler. Check the release in
        // this same event, before a fast async read can hide a blank frame.
        observe(el,event){
          const result=this.result={frames:0}
          const sample=()=>{
            try{check()}catch(e){result.error=e.message;return}
            result.frames++
            this.frame=requestAnimationFrame(sample)
          }
          el.addEventListener(event,sample,{once:true})
        },
        stop(){cancelAnimationFrame(this.frame);return this.result}
      }
    }""", motion)
    expect(page.locator('.t-board .t-pin')).to_have_count(8)
    page.wait_for_function('()=>mergePixels.ready()')
    settle(page)


def check_frames(page,name):
    frames(page)
    settle(page)
    report=page.evaluate('mergePixels.stop()')
    assert not report.get('error') and report['frames']>=3,(name,report)


def drop(page,name,target,join=True):
    start(page,name,target,1)
    expect(page.locator('.t-join' if join else '.t-grid > .t-target')).to_be_visible()
    page.locator('.tileHome').evaluate("el=>mergePixels.observe(el,'pointerup')")
    page.mouse.up()
    check_frames(page,'drop '+name)


def edits(page):
    folder=page.locator('.t-section > .t-grid > .t-pin[aria-expanded]')
    members=page.locator('.t-content .t-pin')

    def menu(owner,label):
        owner.click(button='right')
        action=page.locator(f'.t-menu [aria-label="{label}"]')
        action.evaluate("el=>mergePixels.observe(el,'click')")
        action.click()
        check_frames(page,label)

    right=page.locator('.t-head .t-header[aria-label=Right]')
    menu(right,'转为文件夹')
    menu(folder,'转为分组')
    menu(right,'转为文件夹')
    expect(folder.locator('.is-folder > i')).to_have_count(4)
    drop(page,'A',center(folder))
    expect(members).to_have_count(5)
    expect(folder.locator('.is-folder > i')).to_have_count(4)
    menu(folder,'解散文件夹')
    drop(page,'C',center(pin(page,'B')))
    expect(members).to_have_count(2)
    original=pin(page,'C').locator('canvas.mini').element_handle()
    x,y=center(pin(page,'G'))
    drop(page,'C',(x,y+62),False)
    expect(members).to_have_count(0)
    assert pin(page,'C').evaluate("(el,img)=>el.querySelector('canvas.mini')===img",original)
    original.dispose()
    menu(folder,'解散文件夹')
    expect(page.locator('.t-board .t-pin')).to_have_count(8)


def repeated_site_extraction(page):
    # A is pinned beside and inside a local folder. Removing its only child
    # deletes that folder, moving the fifth item (also A) into preview slot 4.
    uid=page.evaluate("""()=>{
      const source=Core.siteSource(state,'tiles'),key='tiles-'+source
      const layout=JSON.parse(state.desktopData[key])
      const [a,b,c,d,...right]=Core.siteLibrary(state,source).pages[0].items.slice(0,8).map(s=>s.uid)
      const inner={uid:'tile-folder-inner',name:'Inner',items:[a]}
      const parent={uid:'tile-folder-parent',name:'Parent',items:[inner,b,c,d,a]}
      const pin=uid=>({uid,size:'m'})
      layout.folders=[parent]
      layout.groups=[{name:'Left',lane:0,pins:[pin(parent.uid)]},{name:'Right',lane:1,pins:right.map(pin)}]
      state.desktopData={...state.desktopData,[key]:JSON.stringify(layout)}
      if(!draw())throw Error('Could not create the nested folder')
      return a
    }""")
    parent=pin(page,'Parent')
    expect(parent.locator('.is-folder > i')).to_have_count(4)
    parent.click()
    settle(page)
    pin(page,'Inner').click()
    settle(page)
    expect(pin(page,'A').locator('canvas.mini')).to_be_visible()
    x,y=center(pin(page,'G'))
    drop(page,'A',(x,y+62),False)
    # The shared frame probe checks the actual color in both locations.
    # Confirm that neither occurrence disappeared or changed identity.
    expect(parent).to_have_attribute('aria-expanded','false')
    assert parent.evaluate('el=>el.site.items.map(s=>s.name)')==list('BCDA')
    assert parent.evaluate('el=>el.site.items[3].uid')==pin(page,'A').evaluate('el=>el.site.uid')==uid


def deep_extraction(page):
    # populate() sets up its own library while the tile source is inactive.
    page.evaluate("()=>view(true,'tablet')")
    populate(page)
    pin(page,'Folder').click()
    frames(page)
    # Drop into the first rows below the open folder. Closing it moves that
    # destination far above the virtual window, so the mark cannot move yet.
    scroller=page.locator('.t-scroll')
    scroller.evaluate("s=>s.scrollTop+=s.querySelector('.t-content').getBoundingClientRect().bottom-250")
    frames(page)
    icon=pin(page,'C-339').locator('canvas.mini')
    check_bitmap(icon)
    slot=pin(page,'S0-4').bounding_box()
    start(page,'C-339',(slot['x']+3,slot['y']+8),1)
    expect(page.locator('.t-section > .t-grid > .t-target')).to_be_visible()
    page.mouse.up()
    expect(page.locator('.t-content')).to_have_count(0)
    scroller.evaluate('s=>s.scrollTop=0')
    frames(page)
    check_bitmap(icon)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('targets',nargs='*',default=['edge','extension'])
    args=parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            with isolated(pw,target,args.dist.resolve()) as (ctx,url):
                page,errors=open_page(ctx,url)
                short_board(page,target=='edge')
                edits(page)
                repeated_site_extraction(page)
                deep_extraction(page)
                assert not errors,errors
                print(target,'folder and tile icon continuity OK',flush=True)
