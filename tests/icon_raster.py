"""Limit decoded previews to the display. Keep full offline source art and alpha."""
import sys
from directory import open_page
from integration import ROOT, isolated, sync_playwright


def verify(ctx, url):
    p, errors = open_page(ctx, url)
    p.evaluate("""async () => {
        await view(false)
        state.tileDesktopPinned=true
        state.motion=false
        state.onlineIcons=false
        await ensureCatalog()
        const data=document.createElement('canvas')
        const art = async (i,w,h) => {
            data.width=w
            data.height=h
            const g=data.getContext('2d')
            g.fillStyle='#1965cc'
            g.fillRect(0,0,w*.75,h)
            const image=data.toDataURL()
            const {key}=await iconStore.lookup('book-icon/2/host/https://h'+i+'.raster.example')
            if(!await iconStore.put(key,image,Math.min(w,h),86400000,true))throw Error('seed failed')
        }
        await Promise.all([[192,192],[192,96],[96,192],[32,32]].map(([w,h],i)=>art(i,w,h)))
        const html='<DL>'+Array.from({length:500},(_,i)=>
            '<DT><A HREF="https://h'+i%4+'.raster.example/'+i+'">Art '+i+'</A>').join('')+'</DL>'
        const meta=await BookStore.ingest(new File([html],'raster.html'))
        const book=await BookStore.open(meta.id)
        state=Core.copyBook(state,book,book.nodes,['tiles'],TARGET_INDEX).state
        await view(true,'tiles')
        window.checkSizes = async () => {
            const visible = [...document.querySelectorAll('.t-board .t-mark > canvas.mini')]
            const entries=new Set()
            for (const icon of visible) {
                const g=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
                g.drawImage(icon,0,0,8,8)
                if(g.getImageData(2,4,1,1).data[3]<253||g.getImageData(7,4,1,1).data[3]>2)throw Error('lost alpha')
                entries.add(icon.width+'x'+icon.height)
            }
            return [...entries].sort()
        }
    }""")
    p.wait_for_function("()=>document.querySelectorAll('.t-board .t-mark > canvas.mini').length>22")
    sizes = p.evaluate("checkSizes()")
    assert sizes == sorted(['32x32', '48x48', '48x24', '24x48']), sizes
    p.evaluate("""() => {
        const s=document.querySelector('.t-scroll')
        s.scrollTop=s.scrollHeight
    }""")
    p.wait_for_function("""()=>document.querySelector('.t-board [aria-label="Art 499"] canvas.mini')&&
        document.querySelectorAll('.t-board .t-mark > canvas.mini').length>=8""")
    assert p.evaluate("checkSizes()") == sizes
    # Move between displays. Keep the existing canvases in place until the
    # larger versions have been decoded, including already mounted rows.
    dev = p.context.new_cdp_session(p)
    # With the same logical window size there is no ResizeObserver callback.
    viewport = p.viewport_size
    dev.send('Emulation.setDeviceMetricsOverride',dict(**viewport,deviceScaleFactor=2,mobile=False))
    # Headless Edge occasionally suppresses the resolution event too.
    # In that case a first scroll is enough to reconcile the active scale.
    p.evaluate("document.querySelector('.t-scroll').scrollTop-=12")
    p.wait_for_function("""()=>document.querySelectorAll('.t-board canvas[width="96"]').length>=4&&
        !document.querySelector('.t-board canvas[width="48"][height="48"],.t-board canvas[width="24"],.t-board canvas[height="24"]')""")
    assert p.evaluate("checkSizes()") == sorted(['32x32', '96x96', '96x48', '48x96'])
    assert p.evaluate("""async () => {
        const {entry}=await iconStore.lookup('book-icon/2/host/https://h0.raster.example')
        const img=new Image()
        img.src=entry.src
        await img.decode()
        return img.width===192 && img.height===192
    }"""), 'viewport mutated the stored source'
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        for browser in sys.argv[1:] or ['extension']:
            with isolated(pw,browser,ROOT/'dist') as (ctx,url):
                verify(ctx,url)
            print(browser,'raster dimensions, alpha and unmodified originals OK')
