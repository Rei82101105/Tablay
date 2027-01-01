"""The same manual shortcuts must survive split-screen and return to their homes."""
import sys
from directory import ROOT, isolated, open_page, sync_playwright, expect

def seed(p):
    p.set_viewport_size(dict(width=2000,height=1104))
    p.evaluate("""async()=>{
      await view(true,'tablet')
      delete state.home
      const names=['GitHub','哔哩哔哩','YouTube','Monkeytype','Z-Library','Bangumi 番组计划','CourseGrading','上网认证','CourseGrading','隧道列表 | Sakura']
      const items=names.map((name,i)=>({name,uid:'s'+i,slot:i,url:'https://example.test/'+i}))
      Object.assign(state,{page:0,snapGrid:false,motion:false,horizontal:true,onlineIcons:false,
       pages:[{uid:'first',items}],placements:[
       {uid:'wc',page:'first',part:0,type:'clock',x:18.3,y:12.5,timeSize:72,dateSize:14},
       {uid:'ws',page:'first',part:0,type:'search',x:18.3,y:23.7,searchHeight:46,searchWidth:600}]})
      draw()
      const m=pages.children[0].firstElementChild.metrics
      items.forEach((item,i)=>{item.pos=[(55+i%5*116)/(m.width-m.w),(338+Math.floor(i/5)*116)/(m.height-m.h)]})
      draw()
    }""")

def check(p):
    seed(p)
    p.evaluate("""()=>{window.anchors=[...pages.querySelectorAll('.app')];window.start=saved}""")
    initial=None
    for width,height in [(2000,1104),(1388,680),(1660,680),(1660,830),(1975,830),
                         (1140,760),(860,620),(460,1104),(386,740),(310,540),(2000,1104)]:
        p.set_viewport_size(dict(width=width,height=height))
        p.wait_for_function("()=>planeWidth===innerWidth&&planeHeight===innerHeight")
        result=p.evaluate("""()=>{
          const plane=pages.children[0].firstElementChild,m=plane.metrics
          const pts=current().items.map(item=>m.placed.get(item))
          const bar=m.widgets.get(state.placements[1])
          return {
            pts:pts.map(p=>[Math.round(p.x),Math.round(p.y)]),
            clear:pts.every((p,i)=>p.x>=-.01&&p.x+m.w<=m.width+.01&&p.y>=bar.y+bar.h+5.99&&
              p.y+m.h<=m.height+.01&&!m.blocked(p)&&
              pts.slice(0,i).every(q=>Math.abs(p.x-q.x)>=m.w-.01||Math.abs(p.y-q.y)>=m.h-.01)),
            unchanged:saved===window.start&&localStorage.getItem(storeKey)===window.start,
            reused:anchors.every(node=>node.isConnected),
            fits:m.cols>=5
          }
        }""")
        pts=result['pts']
        assert result['clear'] and result['unchanged'],(width,height,result)
        assert pts==sorted(pts,key=lambda p:(p[1],p[0])),(width,height,result)
        if result['fits']:
            assert len(set(y for x,y in pts))==2,(width,height,pts)
            assert [x for x,y in pts[:5]]==[x for x,y in pts[5:]],(width,height,pts)
        if width in (310,386):
            # On these narrow screens four cells fit. Do not leave two
            # orphaned rows of one shortcut from the original 5 + 5.
            heights=[y for x,y in pts]
            assert [heights.count(y) for y in sorted(set(heights))]==[4,4,2],(width,pts)
        if not initial:
            initial=pts
        elif width==2000:
            assert pts==initial,(initial,pts)
        assert result['reused'],(width,height,'replaced visible shortcuts')
    p.reload()
    expect(p.locator('#pages .app')).to_have_count(10)
    assert p.evaluate("""()=>current().items.map(item=>{
      const p=pages.children[0].firstElementChild.metrics.placed.get(item)
      return [Math.round(p.x),Math.round(p.y)]
    })""")==initial


def check_mixed(p):
    # The second desktop contains an expanded folder, imported bookmarks
    # and a row of pinned sites. Check the actual DOM as well as the model.
    for horizontal in [True,False]:
        p.set_viewport_size(dict(width=1330,height=800))
        p.evaluate("""horizontal=>{
          const link=i=>({uid:'l'+i,slot:i,name:'收藏夹里很长的网站名称 '+i,url:'https://example.test/'+i})
          const items=Array.from({length:84},(_,i)=>link(i))
          for(let i=0;i<5;i++)items[i].pos=[.28+i*.1,.52]
          items.push({name:'群组',uid:'big',largeFolder:true,slot:84,items:[link(104),link(105)],pos:[.03,.07]})
          const first={uid:'a',items:[link(120)]},second={uid:'b',items}
          Object.assign(state,{page:0,pages:[first,second],placements:[
            {uid:'bar',page:'b',part:0,type:'search',x:66,y:14,searchHeight:46,searchWidth:460}],
            horizontal,desktopIconSize:'large'})
          draw()
          goPage(1,false)
          window.nodes=[...pages.querySelectorAll('.app')]
          window.snapshotBefore=JSON.stringify(state.pages)
        }""",horizontal)
        p.wait_for_function('()=>sheetIndex===1 && planeWidth===innerWidth')
        assert p.evaluate('pages.children[1].querySelectorAll(".largeFolder").length')==0
        assert p.evaluate("current().items.at(-1).largeFolder && pages.children[1].querySelectorAll('.stack').length===1")
        p.evaluate("""()=>{pages.scrollTo({top:sheetPosition(pages.children[1]).top+156,behavior:'instant'})}""")
        p.wait_for_timeout(120)
        def page_offset():
            return p.evaluate("""()=>Math.round(pages.getBoundingClientRect().top-
                pages.children[1].getBoundingClientRect().top)""")
        initial=page_offset()
        assert abs(initial-156)<2,(horizontal,initial)
        for w,h in [(1015,700),(741,680),(660,555),(437,820),(340,560),(1330,800)]:
            p.set_viewport_size(dict(width=w,height=h))
            p.wait_for_function('()=>planeWidth===innerWidth && planeHeight===innerHeight')
            status=p.evaluate("""()=>{
              const sheet=pages.children[1],el=sheet.firstElementChild,m=el.metrics,r=el.getBoundingClientRect()
              const viewport=pages.getBoundingClientRect()
              const bad=[],boxes=[]
              for(const tile of el.children){
                const box=tile.getBoundingClientRect(),p=m.placed.get(tile.item)
                const caption=tile.querySelector('.caption').getBoundingClientRect()
                if(!p||m.blocked(p)||box.left<r.left-.1||box.right>r.right+.1||box.top<r.top-.1||
                   box.bottom>r.bottom+.1||Math.abs(box.left-r.left-p.x)>.1||Math.abs(box.top-r.top-p.y)>.1||
                   caption.left<box.left-.1||caption.right>box.right+.1)bad.push(['bounds',tile.item.name])
                for(const peer of boxes)if(peer.left<box.right-.1&&peer.right>box.left+.1&&
                    peer.top<box.bottom-.1&&peer.bottom>box.top+.1)bad.push(['overlap',tile.item.name])
                boxes.push(box)
              }
              return [bad.slice(0,3),Math.round(r.left+r.width/2-viewport.left-viewport.width/2),
               state.page,sheetIndex,boxes.length,JSON.stringify(state.pages)===snapshotBefore,
               nodes.every(tile=>tile.isConnected)]
            }""")
            assert status==[[],0,1,1,85,True,True],(w,h,horizontal,status)
            assert abs(page_offset()-initial)<2,(w,h,horizontal,initial,page_offset())


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome','firefox','extension','via']:
            with isolated(pw,target,ROOT/'dist') as (ctx,url):
                p,errors=open_page(ctx,url)
                check(p)
                check_mixed(p)
                assert not errors,errors
                print(target,'free desktop preserves rows, nodes and saved positions across resize OK',flush=True)
