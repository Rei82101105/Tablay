"""Source-built scene contract in an offline, disposable Chromium profile."""
from playwright.sync_api import sync_playwright
from wallpaper_local import ROOT, wait

def check(page, with_image):
    page.goto('chrome://newtab/')
    wait(page,"typeof ready!=='undefined'&&ready")
    page.evaluate("""async()=>{
        const frame=document.createElement('iframe')
        frame.sandbox='allow-scripts'
        frame.style.cssText='position:fixed;inset:0;width:480px;height:270px;border:0'
        frame.src=chrome.runtime.getURL('plugins/wallengine/scene.html')
        const loaded=new Promise(resolve=>frame.onload=resolve)
        window.start=performance.now()
        document.body.append(frame)
        await loaded
        const {port1,port2}=new MessageChannel()
        window.exchange=(data,reply)=>new Promise((resolve,reject)=>{
            const t=setTimeout(()=>reject(Error('Scene timeout')),12000)
            port1.onmessage=({data:m})=>{
                if(m.type==='error')reject(Error('Scene failed'))
                if(m.type!==reply)return
                clearTimeout(t);resolve(m)
            }
            if(data.type==='tablay-scene')frame.contentWindow.postMessage(data,'*',[port2])
            else port1.postMessage(data)
        })
    }""")
    frame=next(f for f in page.frames if '/scene.html' in f.url)
    assert frame.evaluate("origin==='null' && !globalThis.chrome?.runtime?.connectNative")
    frame.evaluate("""()=>{
        window.calls={}
        for(const [object,methods] of [[SceneImages,['get','apply','slots']],[SceneClock,['attach','particles']],[SceneMotion,['attach','frame']]]){
            for(const name of methods){
                const f=object[name]
                object[name]=(...args)=>{
                    const key=name==='attach'?(object===SceneClock?'clock':'motion'):name
                    calls[key]=(calls[key]||0)+1
                    if(name==='get')calls.token=args[0]
                    if(name==='frame'&&(!(args[0] instanceof Map)||!(args[3] instanceof Set)||!(args[1]>=0&&args[1]<=.05)))
                        calls.invalid=true
                    return f(...args)
                }
            }
        }
    }""")
    result=page.evaluate("""async custom=>{
        // Two independently decoded bitmaps exercise upload ordering and instance bindings.
        async function image(color){
            const c=new OffscreenCanvas(64,64),g=c.getContext('2d')
            g.fillStyle=color;g.fillRect(0,0,64,64)
            return c.convertToBlob()
        }
        const local=await image('lime')
        const inputs={
            'scene.json':{general:{orthogonalprojection:{width:480,height:270},clearenabled:true,clearcolor:'0 0 1'},
                objects:[{id:1,name:'Test',image:'models/plane.json',size:'300 200',origin:'240 135 0',
                    alpha:{value:1,script:'export function update(value){globalThis.tablayAuthorProbe=true;return value;}'},
                    instance:{usertextures:[{name:'photo'}]}}]},
            'models/plane.json':{material:'materials/base.json',width:300,height:200},
            'materials/base.json':{passes:[{shader:'generic',textures:['red']}]},
            'materials/red.png':await image('red')
        }
        const u=n=>new Uint8Array([n,n>>8,n>>16,n>>24])
        const header=[u(8),'PKGV0001',u(Object.keys(inputs).length)],blobs=[]
        let offset=0
        for(const [path,value] of Object.entries(inputs)){
            const b=value instanceof Blob?value:new Blob([JSON.stringify(value)])
            header.push(u(path.length),path,u(offset),u(b.size));blobs.push(b);offset+=b.size
        }
        const file=new File([...header,...blobs],'scene.pkg')
        const meta={type:'scene',file:'scene.pkg',general:{properties:{
            photo:{type:'scenetexture',value:'https://invalid.test/asset.png'}
        }}}
        const begin=performance.now()
        const data=await exchange({type:'tablay-scene',file,meta,images:custom?{photo:local}:{},
            properties:{},pixels:{width:480,height:270}},'ready')
        return {keys:data.imageKeys,bank:data.bank,mount:performance.now()-begin,ready:performance.now()-start}
    }""",with_image)
    assert result['keys']==['photo'] and result['bank'] is False,result
    wait(frame,"calls.frame>0&&calls.particles>0")
    pixels=page.evaluate("""async()=>{
        const {blob}=await exchange({type:'capture'},'poster')
        const bmp=await createImageBitmap(blob)
        const ctx=new OffscreenCanvas(32,18).getContext('2d')
        ctx.drawImage(bmp,0,0,32,18)
        bmp.close()
        return [[16,9],[1,1]].map(([x,y])=>Array.from(ctx.getImageData(x,y,1,1).data))
    }""")
    calls=frame.evaluate('calls')
    assert calls.get('invalid') is None,calls
    assert pixels[0][int(with_image)]>220 and pixels[0][1-int(with_image)]<20,pixels
    assert pixels[1][2]>220,pixels
    assert frame.evaluate('!globalThis.tablayAuthorProbe')
    assert calls['clock']==calls['motion']==calls['slots']==calls['apply']==1
    assert calls['particles']>0 and calls['frame']>0
    assert calls.get('token')==('tablay-image/0.png' if with_image else None),calls
    return result['mount'],result['ready']

def run(pw,ext):
    args=['--disable-extensions-except='+str(ext),'--load-extension='+str(ext),'--enable-unsafe-swiftshader']
    results=[]
    with pw.chromium.launch_persistent_context('',channel='chromium',headless=True,offline=True,
            viewport=dict(width=960,height=540),args=args) as ctx:
        requests=[];errors=[]
        ctx.on('request',lambda r:requests.append(r.resource_type) if r.url.startswith(('https:','http:')) else None)
        for custom in (False,True):
            p=ctx.new_page()
            p.on('pageerror',lambda err:errors.append(str(err)[:150]))
            results.append(check(p,custom))
            p.close()
        assert not requests,requests
        assert not errors,errors
    return results

if __name__=='__main__':
    with sync_playwright() as pw:
        for mode,(mount,ready) in zip(('default','override'),run(pw,ROOT/'dist/chrome')):
            print(mode,'texture, clock, motion and isolation OK. Mount %.1f ms, ready %.1f ms'%(mount,ready))
