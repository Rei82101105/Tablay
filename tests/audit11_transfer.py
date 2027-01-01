"""Compare real file and cloud projections in one disposable offline profile."""
import json

from backup_safety import export
from directory import ROOT, isolated, open_page, sync_playwright
from portable_compat import deny_permissions


def capture(page):
    # Expose the local adapter only inside the in-memory copy of this build.
    # No WebDAV account, transport, host permission or network is needed.
    bundle = (ROOT / 'dist/chrome/webdav.js').read_text(encoding='utf-8')
    hook = 'document.currentScript?.connectDav?.(createWebDavService)'
    assert bundle.count(hook) == 1
    page.evaluate(bundle.replace(hook, 'window.auditSnapshot=createDavSnapshot(ConfigIndex);'
                                'window.auditLocal=createDavLocal(auditSnapshot)'))
    return page.evaluate("""async()=>{
      const snapshot=await auditLocal.capture()
      await snapshot.hydrate()
      const names=[...snapshot.assets.keys()].filter(k=>!k.startsWith('record:'))
      const doc=await auditSnapshot.unpack(snapshot)
      const book=await snapshot.assets.get('book:'+doc.davBooks[0].id).text()
      const tile=snapshot.assets.get('tile:'+'a'.repeat(32))
      const paper=snapshot.assets.get('paper:active')
      return {doc,names,book:JSON.parse(book),tile:tile.size,paper:paper.size}
    }""")


def check(page):
    deny_permissions(page)
    fixture = page.evaluate("""async()=>{
      const nodes=[{title:'Original',url:'https://fixture.invalid/original'}]
      const book=await BookStore.ingest(new File([JSON.stringify(nodes)],'sample.json'))
      state=Core.copyBook(state,book,nodes,['directory'],TARGET_INDEX).state
      const canvas=document.createElement('canvas')
      canvas.width=canvas.height=32
      canvas.getContext('2d').fillRect(0,0,32,32)
      const blob=await new Promise(resolve=>canvas.toBlob(resolve))
      const media='a'.repeat(32),wall='b'.repeat(32)
      await Core.adapters.find(a=>a.tileMediaSync).tileMediaSync().stage(media,blob)
      await paperStorage('put',wall,{blob,label:'D:/private/only-here.png'})
      const pins=[{card:'imageCard',media,size:'m'}]
      state.desktopData={tiles:JSON.stringify({groups:[{name:'test',pins}]})}
      Object.assign(state,{wall,onlineIcons:false,suggestSource:'local',motion:false})
      if(!save())throw Error('fixture save')
      await configRepository.flush()
      return {id:book.id,size:blob.size,wall,media}
    }""")
    file = export(page)
    assert page.evaluate('f=>ConfigEnvelope.inspect(f)', file) == 'verified'
    cloud = capture(page)
    doc = cloud['doc']
    common = ('pages', 'desktopData', 'fileSources', 'siteLibraries', 'paperBackup', 'motion')
    for field in common:
        assert file[field] == doc[field], field
    assert len(file['fileSources']) == 1
    assert 'davBooks' not in file and file['tilePictures'][fixture['media']].startswith('data:image/png;')
    assert 'tilePictures' not in doc and [b['id'] for b in doc['davBooks']] == [fixture['id']]
    assert set(cloud['names']) == {'paper:active', 'book:' + fixture['id'], 'tile:' + fixture['media']}
    assert cloud['book'] == [{'title': 'Original', 'url': 'https://fixture.invalid/original'}]
    assert cloud['tile'] == cloud['paper'] == fixture['size']
    for data in (file, doc):
        assert not {'bg', 'installTokens', 'wall', 'tablayStorage'} & data.keys()
        assert all(token not in json.dumps(data) for token in (fixture['wall'], 'only-here.png'))
        assert data['paperBackup']['kind'] == 'local'
        assert len(data['paperBackup']['digest']) == 64
        result = page.evaluate("""async data=>{
          const tools=createConfigTransfer({Core,workspace,current:()=>state,modules,ensureCatalog,
            builtin,targetIndex:TARGET_INDEX,synchronizing:!!data.davBooks})
          const input={...data,wall:'d'.repeat(32),bg:'fake',installTokens:{tiles:'foreign'},
            privateSpace:{note:'secret'},permissions:['bookmarks'],path:'D:/private/incoming',
            onlineIcons:true,linkedBar:true,bookmarks:true}
          // Model a user selecting the offered actions but receiving no grants.
          const selected=new Set()
          const plan=await tools.preview(input,0,id=>selected.add(id),data.paperBackup)
          const tx={source:state,next:structuredClone(plan.next),current:()=>true,
            allowed:new Set(),selected,effects:[],notes:[],warn(){}}
          try{
            await plan.restore(tx)
            const s=tx.next
            return [s.wall===state.wall,!s.bg,s.installTokens?.tiles!=='foreign',
              !s.privateSpace&&!s.path&&!s.permissions,selected.has('bookmarks')&&selected.has('icons'),
              !s.onlineIcons&&!s.linkedBar]
          }finally{for(const effect of tx.effects)await effect.cancel?.()}
        }""", data)
        assert all(result), result
    assert page.evaluate('[audit.requests,audit.reads,audit.writes]') == [[], 0, 0]


if __name__ == '__main__':
    with sync_playwright() as pw, isolated(pw, 'extension', ROOT / 'dist') as (ctx, url):
        page, errors = open_page(ctx, url)
        check(page)
        assert not errors, errors
        print('File copies, cloud originals, media and device-local restore boundaries OK')
