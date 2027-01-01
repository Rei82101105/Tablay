"""Offscreen image and asset round trips, independent of any installed extension."""
import base64
import json
import sys
from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
TILES = ROOT / 'plugins' / 'community' / 'tiles'


def fixture(method, damaged=False):
    # The standalone Tile Kit v1 only wrote custom paths to marks/*.svg.
    result = BytesIO()
    with ZipFile(result, 'w', compression=method) as archive:
        body = ('<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 384 384">'
                '<g fill-rule="evenodd" transform="translate(0 0) scale(1)">'
                '<path fill="#fff" d="M 8 8 L 376 8 L 376 376 L 8 376 Z M 100 100 L 284 100 L 284 284 L 100 284 Z "/>'
                '</g></svg>')
        archive.writestr('marks/001-one.org.svg', body)
        archive.writestr('marks/002-two.org.svg', body.replace(
            'fill="#fff"', 'fill="rgb(255,66,0)" stroke="rgb(255,66,0)" stroke-width="0.45" stroke-linejoin="round"'))
        archive.writestr('marks/003-three.org.svg', body.replace('</g>', '<text>not a trace</text></g>'))
        items = [dict(host=host, size=44, background='#004672', mark=f'marks/{i:03}-{host}.svg', brand=None)
                 for i, host in enumerate(['one.org', 'two.org', 'three.org'], start=1)]
        # Legacy path references can include Chinese and decomposed accents.
        # Never guess between two canonically identical mark names.
        for index, host, name in [(4, '例子.测试', '中文'), (5, 'accent.test', 'Café'), (6, 'ambiguous.test', 'Å')]:
            mark = f'marks/{index:03}-{name}.svg'
            archive.writestr(mark.replace('é', 'e\u0301'), body)
            items.append(dict(host=host, background='#004672', size=44, mark=mark))
        archive.writestr('marks/006-A\u030a.svg', body)
        items.append(dict(host='github.com', size=44, background='#162743', brand='github'))
        archive.writestr('tiles.json', json.dumps(dict(format='tablay-tile-assets-v1', items=items), ensure_ascii=False))
        start = archive.getinfo('tiles.json').header_offset + 30 + len('tiles.json')
    if damaged:
        result.getbuffer()[start] ^= 0xff
    return base64.b64encode(result.getvalue()).decode()


def install(page):
    db = json.loads((TILES / 'brands.json').read_text(encoding='utf-8'))
    db['icons'] = {key: db['icons'][key] for key in set(db['hosts'].values())}
    scripts = ['art.js', 'imagetracer.js', 'trace.js', 'assets.js']
    page.add_script_tag(content='const db=' + json.dumps(db) + ';\nfunction tilePalette(){return db}\n' +
                                '\n;\n'.join((TILES / name).read_text(encoding='utf-8') for name in scripts))


def test_archive(page):
    for compression in [ZIP_STORED, ZIP_DEFLATED]:
        result = page.evaluate("""async raw=>{
          const file=new File([Uint8Array.from(atob(raw),c=>c.charCodeAt(0))],'磁贴包.ZIP')
          // The first ZIP member is a legacy mark. Close just as its header
          // is read and ensure the rest of the archive is left alone.
          let closed=false,lateReads=0
          const slice=file.slice.bind(file)
          file.slice=(start,end)=>{
            if(closed)lateReads++
            if(start===0)closed=true
            return slice(start,end)
          }
          const aborted=await TileAssets.manifest(file,()=>!closed)
          if(aborted!==undefined||!closed||lateReads)throw Error('Continued reading after close')
          delete file.slice
          const rows=TileAssets.entries(await TileAssets.manifest(file))
          const blob=await TileAssets.pack(rows,true,()=>true)
          const roundtrip=TileAssets.entries(await TileAssets.manifest(new File([blob],'current.zip')))
          return [rows,rows.skipped,roundtrip]
        }""", fixture(compression))
        rows, skipped, new = result
        hosts = ['one.org', 'two.org', 'xn--fsqu00a.xn--0zwm56d', 'accent.test', 'github.com']
        assert [r['host'] for r in rows] == hosts, result
        assert skipped == 2 and new == rows
        assert rows[0]['skin']['layers'][0][0] == '#FFFFFF'
        assert rows[1]['skin']['layers'][0][0] == '#FF4200'
        error = page.evaluate("""async raw=>{
          const file=new File([Uint8Array.from(atob(raw),c=>c.charCodeAt(0))],'broken.zip')
          try{await TileAssets.manifest(file)}catch(error){return error.message}
        }""", fixture(compression, damaged=True))
        assert 'tiles.json' in error, error


def test_marks(page):
    # In the single-file edition Chromium can hold canvas.toBlob callbacks
    # indefinitely after the SVG download, even though clicks are accepted.
    # A stalled idle callback must not strand the workshop in its busy state.
    result = page.evaluate("""async()=>{
      const proto=HTMLCanvasElement.prototype,encode=proto.toBlob
      let timer
      try{
        proto.toBlob=()=>{}
        const skin=TileArt.brand('github')
        const png=await Promise.race([
          TileAssets.png(skin),
          new Promise(resolve=>{timer=setTimeout(resolve,2200)})
        ])
        return png?Array.from(png.slice(0,8)):null
      }finally{clearTimeout(timer);proto.toBlob=encode}
    }""")
    assert result == [137, 80, 78, 71, 13, 10, 26, 10], 'PNG stalled on a deferred canvas callback'
    result = page.evaluate("""async()=>{
      const bright={...TileArt.brand('github'),bg:'#FFFFFF'}
      const dark={...bright,bg:'#162743'}
      const result=[]
      for(const skin of [bright,dark])for(const clear of [true,false]){
        const blob=new Blob([await TileAssets.png(skin,clear)],{type:'image/png'})
        const bmp=await createImageBitmap(blob)
        const canvas=document.createElement('canvas')
        canvas.width=canvas.height=512
        const ctx=canvas.getContext('2d')
        ctx.drawImage(bmp,0,0)
        bmp.close()
        const pixels=ctx.getImageData(0,0,512,512).data
        let white=0,ink=0
        for(let i=0;i<pixels.length;i+=4){
          if(pixels[i+3]!==255)continue
          if(pixels[i]>235)white++
          if(pixels[i]<60)ink++
        }
        result.push([pixels[3],white,ink])
      }
      return result
    }""")
    assert [r[0] for r in result] == [0, 255, 0, 255], result
    assert result[0][2] > 5000 and result[1][2] > 5000, result
    assert result[2][1] > 5000 and result[3][1] > 5000, result


def test_trace(page):
    # Inspect the final SVG as pixels. Looking only at the path count misses
    # vanishing thin lines, oversized margins and white-on-white results.
    marks = page.evaluate("""async()=>{
      const out={}
      const circle=(r,fill,opacity=1)=>'<circle cx="64" cy="64" r="'+r+'" fill="'+fill+'" opacity="'+opacity+'"/>'
      const bg=fill=>'<rect width="128" height="128" fill="'+fill+'"/>'
      const draw=async(name,body,side=128)=>{
        const source='<svg xmlns="http://www.w3.org/2000/svg" width="'+side+'" height="'+side+
          '" viewBox="0 0 128 128">'+body+'</svg>'
        const photo=await TileTrace.read(new Blob([source],{type:'image/svg+xml'}))
        const shape=TileTrace.trace(photo)
        const img=TileArt.image(shape,true)
        await img.decode()
        const canvas=document.createElement('canvas')
        canvas.width=canvas.height=200
        const ctx=canvas.getContext('2d')
        ctx.drawImage(img,0,0,200,200)
        let left=200,right=0,count=0
        const data=ctx.getImageData(0,0,200,200).data
        for(let i=0;i<data.length;i+=4){
          if(data[i+3]<120)continue
          const x=(i/4)%200
          left=Math.min(x,left);right=Math.max(x,right);count++
        }
        out[name]={width:right-left+1,count,mode:photo.mode}
      }
      await draw('original',circle(27,'blue'))
      await draw('shadow',circle(58,'black',.22)+circle(27,'blue'))
      await draw('faint',circle(27,'blue',.27))
      await draw('fine','<circle cx="64" cy="64" r="48" stroke="black" fill="none" stroke-width="1.5"/>',16)
      await draw('rounded','<rect width="128" height="128" rx="26" fill="blue"/>')
      await draw('gradient','<linearGradient id="g"><stop stop-color="red"/><stop offset="1" stop-color="yellow"/></linearGradient>'
        +bg('url(#g)')+circle(35,'white'))
      await draw('subtle',bg('#183047')+circle(38,'#202630'))
      await draw('near',bg('#203040')+circle(36,'#273741'))
      await draw('multicolor',bg('#ff0000')+'<rect fill="green" width="64" height="128"/>')
      return out
    }""")
    for name in ['original', 'shadow', 'faint', 'gradient', 'subtle', 'near']:
        assert marks[name]['width'] >= 190 and 27000 < marks[name]['count'] < 33000, (name, marks)
    assert marks['fine']['count'] > 1100, marks
    assert marks['rounded']['mode'] == 'alpha', marks
    assert marks['multicolor']['mode'] == 'original', marks


def test_boundaries(page):
    result = page.evaluate("""async()=>{
      const file=body=>new File(['<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128">'+
        body+'</svg>'],'图标.SVG') // Dragged SVGs can have an empty MIME type.
      const rect='<rect width="128" height="128" fill="#E5213A"/>'
      const photo=await TileTrace.read(file(rect+'<rect width="63" height="128" fill="#3567AA"/>'))
      const shape=TileTrace.trace(photo)
      const img=TileArt.image(shape,true)
      await img.decode()
      const canvas=document.createElement('canvas')
      canvas.width=canvas.height=512
      const ctx=canvas.getContext('2d')
      ctx.drawImage(img,0,0)
      const line=ctx.getImageData(200,256,100,1).data
      let alpha=255
      for(let i=3;i<line.length;i+=4)alpha=Math.min(alpha,line[i])
      const errors=[]
      const dense=Array.from({length:4096},(_,i)=>
        '<rect x="'+(i%64*2)+'" y="'+(Math.floor(i/64)*2)+'" width="1" height="1"/>').join('')
      for(const invalid of [rect,'',dense]){
        try{TileTrace.trace(await TileTrace.read(file(invalid)))}catch(e){errors.push(e.message)}
      }
      const ring=await TileTrace.read(file('<path fill-rule="evenodd" d="'+
        'M0 0H128V128H0Z M18 18H110V110H18Z M38 38H90V90H38Z M58 58H70V70H58Z"/>'))
      const outline=TileArt.image(TileTrace.trace(ring,{fine:true}),true)
      await outline.decode()
      ctx.clearRect(0,0,512,512)
      ctx.drawImage(outline,0,0)
      const samples=[32,116,190,256].map(x=>ctx.getImageData(x,256,1,1).data[3])
      return {errors,samples,alpha,colors:shape.layers.map(v=>v[0]).sort(),
        stable:JSON.stringify(TileTrace.trace(photo))===JSON.stringify(shape)}
    }""")
    assert result['alpha'] >= 235, result
    assert result['samples'] == [255, 0, 255, 0], result
    assert result['stable'] and result['colors'] == ['#3567AA', '#E5213A'], result
    assert len(result['errors']) == 3 and '纯色' in result['errors'][0] and '细节' in result['errors'][2], result


def test_cached(page):
    # These tiny bundled bitmaps contain high-contrast foreground details
    # that a generic color-distance mask can accidentally reverse or erase.
    expected = {'jd': 'light', 'tmall': 'light', 'cnki': 'dark', 'cqvip': 'dark', 'wanfang': 'light',
                'cambridge': 'contrast', 'watchuseek': 'contrast'}
    catalog = json.loads((ROOT / 'assets' / 'targets.json').read_text(encoding='utf-8'))
    images = {item['id']: item['icon'] for item in catalog if item['id'] in expected}
    modes = page.evaluate("""async images=>{
      const result={}
      for(const [id,src] of Object.entries(images)){
        const photo=await TileTrace.read(src)
        const skin=TileTrace.trace(photo)
        if(id==='cambridge'&&TileTrace.trace(photo,{mode:'original'}).layers.length<2)
          throw Error('Original color mode lost the crest')
        if(skin.layers.length===1&&skin.layers[0][0]==='#FFFFFF')result[id]=photo.mode
      }
      return result
    }""", images)
    assert modes == expected, modes


def test_batch(page):
    result = page.evaluate("""async()=>{
      const rows=Object.entries(db.hosts).map(([host,id])=>({host,skin:TileArt.brand(id)}))
      const path={box:24,layers:[['#FFFFFF','M0 0L24 0L24 24L0 24Z M6 6L18 6L18 18L6 18Z']]}
      while(rows.length<200){
        const i=rows.length
        const skin={...i%2?path:{letter:'名'},bg:i%3?'#FFFFFF':'#cc0033',size:20+i%61}
        rows.push({host:'site'+i+'.example',skin})
      }
      let progress=0
      const archive=await TileAssets.pack(rows,false,(index,total)=>index===++progress&&total===200)
      const list=TileAssets.entries(await TileAssets.manifest(new File([archive],'kit.zip')))
      const same=list.every(({host,skin},i)=>host===rows[i].host&&TileArt.svg(skin)===TileArt.svg(rows[i].skin))
      const stopped=await TileAssets.pack(rows,false,index=>index<2)
      return [list.length,progress,list.skipped,same,stopped===undefined]
    }""")
    assert result == [200, 200, 0, True, True], result


def run(pw, target):
    if target == 'firefox':
        exe = next((ROOT / 'dist' / 'test-browsers').glob('firefox-*/firefox/firefox.exe'), None)
        browser = pw.firefox.launch(headless=True, executable_path=exe)
    else:
        browser = pw.chromium.launch(headless=True, channel='msedge' if target == 'edge' else target)
    try:
        page = browser.new_page(offline=True)
        install(page)
        test_archive(page)
        test_marks(page)
        test_trace(page)
        test_boundaries(page)
        test_cached(page)
        test_batch(page)
        print(target, 'workshop assets OK', flush=True)
    finally:
        browser.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for name in sys.argv[1:] or ['edge', 'firefox']:
            run(pw, name)
