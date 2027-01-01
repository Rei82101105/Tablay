"""Tile cards and classic mixed boards across viewport sizes. No profile, live network or private data."""
import sys
from playwright.sync_api import sync_playwright, expect
from integration import ROOT, isolated
from directory import open_page
from bookmarks import test_extension as bookmark_fixture, tree
from tile_drag_workflow import pin, section, settle, rename, center, start, clean
from tile_mixed import intact

def seed(p, *, size='full', count=4, columns=4, rows=5, automatic=False):
    p.set_viewport_size(dict(width=2002, height=1050))
    p.evaluate("""async ([size,lanes,columns,rows,automatic])=>{
        await view(false)
        state.motion=false
        state.onlineIcons=false
        state.tileDesktopPinned=true
        Core.setEnabled(state,'tiles',true)
        const items=[]
        const groups=Array.from({length:lanes*2},(_,i)=>({
          name:'分类 '+i,lane:automatic?undefined:i%lanes,
          pins:Array.from({length:rows},(_,j)=>{
            const item={uid:Core.uid(),name:'网站 '+i+'-'+j,url:'https://s'+i+'.invalid/article/'+j+'?page=2'}
            if(j===0)item.description='读书笔记 '+i+' 设计资料'
            if(j===2){
              item.name+=' 很长的文章标题'.repeat(12)
              item.description='关于颜色、图标和名称层级的一篇长文。'.repeat(8)
            }
            items.push(item)
            return {uid:item.uid,size}
          })
        }))
        state.pages=[{uid:Core.uid(),name:'收藏',items}]
        state.page=0
        state.desktopData={tiles:JSON.stringify({columns,lanes:automatic?0:lanes,auto:true,groups,timeCard:'off',searchCard:'off'})}
        await view(true,'tiles')
    }""",[size,count,columns,rows,automatic])
    expect(p.locator('.t-section')).to_have_count(2*count)
    settle(p)

def original(p):
    return p.evaluate("[state.pages,JSON.parse(state.desktopData.tiles).groups.map(({bookCollapsed,...rest})=>rest)]")

def layout(p):
    seed(p,automatic=True)
    before=original(p)
    b=pin(p,'网站 0-0')
    expect(b.locator('.t-detail')).to_have_text('读书笔记 0 设计资料')
    expect(pin(p,'网站 0-1').locator('.t-detail')).to_have_text('s0.invalid')
    for width in (2002,2560,1920,1600,1440,1366,1280,918,620,380):
        p.set_viewport_size(dict(width=width,height=900))
        p.evaluate("()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))")
        expect(p.locator('.t-group-toggle')).to_have_count(8)
        if width==2002:expect(p.locator('.t-board > .t-column')).to_have_count(4)
        settle(p)
        intact(p)
        metrics=b.evaluate("""b=>{
          const r=e=>e.getBoundingClientRect(), font=e=>parseFloat(getComputedStyle(e).fontSize)
          const n=b.querySelector('.t-name'),d=b.querySelector('.t-detail')
          return {gap:r(b.nextElementSibling).top-r(b).bottom,icon:r(b.querySelector('.t-mark')).width,
            title:font(n),detail:font(d),stack:r(d).top>r(n).bottom&&Math.abs(r(n).left-r(d).left)<1}
        }""")
        assert metrics['gap']>=8 and metrics['title']>metrics['detail']>=14 and metrics['stack'], (width,metrics)
        if width==2002:assert metrics['icon']>=36,metrics
        assert p.locator('.t-board .t-bookmark').evaluate_all("""cards=>cards.every(b=>{
            const box=b.getBoundingClientRect()
            return [...b.querySelectorAll('.t-name,.t-detail,.t-mark')].every(el=>{
                const r=el.getBoundingClientRect()
                return r.top>box.top+1&&r.bottom<box.bottom-1&&r.right<=box.right+.5
            })
        })"""),width
        sizes=p.locator('.t-scroll').evaluate("s=>[s.scrollWidth,s.clientWidth,s.offsetWidth,s.scrollLeft,s.querySelector('.t-board').clientWidth]")
        assert sizes[0]<=sizes[1]+1,(width,sizes)
    p.set_viewport_size(dict(width=2002,height=900))
    settle(p)
    assert original(p)==before
    b.hover()
    expect(p.locator('.t-book-hint')).to_contain_text('https://s0.invalid/article/0?page=2')
    p.mouse.move(5,5)
    expect(p.locator('.t-book-hint')).to_be_hidden()
    b.focus()
    p.keyboard.press('Tab')
    expect(p.locator('.t-book-hint')).to_contain_text('/article/1?page=2')
    expect(pin(p,'网站 0-1')).to_have_attribute('aria-describedby','t-book-hint')
    p.keyboard.press('Escape')
    expect(p.locator('.t-book-hint')).to_be_hidden()
    assert not pin(p,'网站 0-1').get_attribute('aria-describedby')
    expect(p.locator('.t-board')).to_be_visible()

def folding(p,rows):
    seed(p,rows=rows)
    before=original(p)
    first=section(p,'分类 0')
    button=first.locator('.t-group-toggle')
    next_group=section(p,'分类 4')
    pos=next_group.bounding_box()['y']
    button.click()
    expect(button).to_have_attribute('aria-expanded','false')
    expect(first.locator('.t-grid')).to_be_hidden()
    assert next_group.bounding_box()['y']<pos-100
    assert original(p)==before
    p.keyboard.press('/')
    search=p.locator('.t-catalog input[type=search]')
    search.fill('读书笔记 0')
    expect(p.locator('.t-row').filter(has_text='网站 0-0')).to_have_count(1)
    p.keyboard.press('Escape')
    expect(button).to_have_attribute('aria-expanded','false')
    p.reload()
    expect(button).to_have_attribute('aria-expanded','false')
    p.set_viewport_size(dict(width=850,height=720))
    expect(button).to_be_visible()
    expect(pin(p,'网站 0-0')).to_be_hidden()
    p.set_viewport_size(dict(width=2002,height=1050))
    expect(first.locator('.t-grid')).to_be_hidden()
    button.press('Enter')
    expect(pin(p,'网站 0-0')).to_be_visible()
    assert original(p)==before
    rename(p,first.locator('.t-header'),'资料库',True)
    expect(section(p,'资料库').locator('.t-group-toggle')).to_have_accessible_name('收起资料库')
    if rows>60:
        assert p.locator('.t-pin').count()<300
        p.locator('.t-scroll').evaluate('s=>s.scrollTop=s.scrollHeight')
        expect(pin(p,'网站 7-'+str(rows-1))).to_be_visible()

def operations(p):
    seed(p)
    before=original(p)
    first=section(p,'分类 0')
    toggle=first.locator('.t-group-toggle')
    title=first.locator('.t-header span')
    title_x=title.bounding_box()['x']
    p.mouse.move(*center(toggle))
    p.mouse.down()
    assert title.bounding_box()['x']==title_x
    p.mouse.up()
    first.locator('.t-head').click(position=dict(x=14,y=20),button='right')
    expect(p.locator('.t-menu [aria-label=重命名]')).to_be_visible()
    p.keyboard.press('Escape')
    rename(p,first.locator('.t-header'),'新分组名称',True)
    first=section(p,'新分组名称')
    expect(first.locator('.t-group-toggle')).to_have_accessible_name('展开新分组名称')
    first.locator('.t-header').click()
    field=p.get_by_role('textbox',name='分组名称')
    field.fill('未提交')
    field.press('Escape')
    expect(first.locator('.t-grid')).to_be_hidden()
    expect(first.locator('.t-group-toggle')).to_have_accessible_name('展开新分组名称')
    first.locator('.t-group-toggle').click()
    card=pin(p,'网站 0-0')
    name_rect=card.locator('.t-name').bounding_box()
    card.click(button='right')
    p.locator('.t-menu [aria-label=重命名]').click()
    field=p.get_by_role('textbox',name='磁贴名称')
    editor=field.bounding_box()
    assert abs(editor['x']+8-name_rect['x'])<1
    assert abs(editor['y']+editor['height']/2-name_rect['y']-name_rect['height']/2)<1
    field.press('Escape')
    rename(p,pin(p,'网站 0-0'),'简短标题')
    expect(pin(p,'简短标题').locator('.t-detail')).to_have_text('读书笔记 0 设计资料')
    rename(p,pin(p,'简短标题'),'')
    expect(pin(p,'网站 0-0').locator('.t-name')).to_have_text('网站 0-0')
    second=section(p,'分类 1')
    second.locator('.t-group-toggle').click()
    snap=original(p)
    start(p,'网站 0-0',center(second.locator('.t-header')))
    p.mouse.up()
    settle(p)
    clean(p)
    assert original(p)==snap
    second.locator('.t-group-toggle').click()
    r=second.locator('.t-grid').bounding_box()
    start(p,'网站 0-0',(r['x']+r['width']/2,r['y']+r['height']+10))
    expect(p.locator('.t-target')).to_be_visible()
    p.mouse.up()
    settle(p)
    clean(p)
    expect(second.locator('.t-pin')).to_have_count(6)
    expect(second.locator('.t-pin[aria-label="网站 0-0"] .t-detail')).to_have_text('读书笔记 0 设计资料')
    intact(p)
    start(p,'网站 0-0',center(pin(p,'网站 1-0')))
    join=p.locator('.t-pin.t-join')
    expect(join).to_be_visible()
    assert 'inset' in join.evaluate('b=>getComputedStyle(b).boxShadow')
    p.mouse.up()
    expect(p.locator('.t-content .t-name')).to_have_text(['网站 1-0','网站 0-0'])
    p.keyboard.press('Escape')
    second.locator('.t-group-toggle').click()
    expect(pin(p,'文件夹')).to_be_hidden()
    second.locator('.t-group-toggle').click()
    pin(p,'文件夹').click(button='right')
    p.locator('.t-menu [aria-label=转为分组]').click()
    expect(section(p,'文件夹').locator('.t-name')).to_have_text(['网站 1-0','网站 0-0'])
    section(p,'文件夹').locator('.t-header').click(button='right')
    p.locator('.t-menu [aria-label=转为文件夹]').click()
    expect(pin(p,'文件夹')).to_be_visible()
    expect(pin(p,'文件夹')).to_have_attribute('data-size','full')
    assert original(p)[0]==before[0]

def sync_groups(pw):
    with bookmark_fixture(pw,ROOT/'dist'/'chrome') as ctx:
        p,errors=open_page(ctx,'chrome://newtab/')
        p.set_viewport_size(dict(width=1440,height=900))
        parent=p.evaluate("""async()=>{
            if(location.protocol!=='chrome-extension:'||!chrome.runtime.getManifest().permissions.includes('bookmarks'))
                throw Error('Temporary authorized profile required')
            const api=chrome.bookmarks
            const [root]=await api.getTree()
            const bar=root.children.find(n=>n.folderType==='bookmarks-bar'||n.id==='1')
            let parent
            for(let i=0;i<8;i++){
                const folder=await api.create({parentId:bar.id,title:'同步组 '+i})
                if(i===0)parent=folder.id
                await api.create({parentId:folder.id,title:'网页 '+i,url:'https://docs.invalid/'+i})
            }
            state.motion=state.onlineIcons=false
            await view(true,'tablet')
            settings('bookmarks')
            return parent
        }""")
        p.locator('.copyOnly').click()
        p.locator('#bookmarkAll').check()
        p.click('#previewSource')
        p.click('#applySource')
        expect(p.locator('#modal')).to_be_hidden()
        p.evaluate("async()=>{if(studio.open)closeStudio();state.tileDesktopPinned=true;await view(true,'tiles')}")
        expect(p.locator('.t-pin:not(.t-widget):not([data-size=full])')).to_have_count(0)
        first=section(p,'同步组 0')
        first.locator('.t-group-toggle').click()
        rename(p,first.locator('.t-header'),'笔记',True)
        p.evaluate("""async parentId=>{
           await chrome.bookmarks.create({parentId,title:'刚加入的文章',url:'https://docs.invalid/article'})
        }""",parent)
        source=tree(p)
        expect(pin(p,'刚加入的文章')).to_have_count(1)
        expect(pin(p,'刚加入的文章')).to_have_attribute('data-size','full')
        expect(section(p,'笔记').locator('.t-group-toggle')).to_have_attribute('aria-expanded','false')
        expect(p.locator('.t-column').first).to_be_visible()
        p.reload()
        section(p,'笔记').locator('.t-group-toggle').click()
        expect(pin(p,'刚加入的文章')).to_be_visible()
        assert tree(p)==source
        assert not errors,errors

def corners(p):
    seed(p)
    before=original(p)
    first=section(p,'分类 0')
    first.locator('.t-group-toggle').click()
    b=pin(p,'网站 1-0')
    radius=lambda: b.evaluate('b=>parseFloat(getComputedStyle(b).borderRadius)')
    assert 1.5<=radius()<=3
    for label,low,high in [('直角',0,0),('大圆角',8,12),('柔圆卡片',30,40),('微圆角',1.5,3)]:
        p.click('.t-rail [aria-label=设置]')
        picker=p.locator('select[aria-label=磁贴边角]')
        expect(picker).to_have_count(1)
        picker.select_option(label=label)
        assert low<=radius()<=high
        p.click('#studioClose')
        p.reload()
        expect(first.locator('.t-group-toggle')).to_have_attribute('aria-expanded','false')
        assert low<=radius()<=high and original(p)==before

def all_styles(p):
    for kwargs in (dict(count=3),dict(columns=3),dict(size='m'),dict(size='strip'),dict(size='short')):
        seed(p,**kwargs)
        before=original(p)
        for width in (918,320,1440,2002):
            p.set_viewport_size(dict(width=width,height=980))
            settle(p)
            expect(p.locator('.t-group-toggle').first).to_be_visible()
            assert p.locator('.t-head .t-header').first.evaluate("""e=>{
                const mark=getComputedStyle(e,'::after')
                return mark.width==='3px' && mark.opacity==='1' && mark.backgroundColor!=='rgba(0, 0, 0, 0)'
            }""")
            b=pin(p,'网站 0-0')
            assert b.evaluate('e=>parseFloat(getComputedStyle(e).borderTopLeftRadius)>0')
            assert b.get_attribute('data-size')==kwargs.get('size','full')
        p.mouse.move(2,2)
        p.evaluate('()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))')
        b.hover()
        expect(p.locator('.t-book-hint')).to_contain_text('/article/0?page=2')
        if kwargs.get('size')=='m':expect(p.locator('.t-book-hint')).to_contain_text('读书笔记 0')
        assert original(p)==before
        intact(p)

if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['extension']:
            with isolated(pw,target,ROOT/'dist') as (ctx,url):
                p,errors=open_page(ctx,url)
                layout(p)
                folding(p,5)
                folding(p,125)
                operations(p)
                corners(p)
                all_styles(p)
                assert not errors,errors
                print(target,'responsive tile styles, hints, folding, search, large collections and isolation OK')
            if target=='extension':sync_groups(pw)
