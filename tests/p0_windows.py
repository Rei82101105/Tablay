"""Offline Windows desktop appearance, editing and large-library checks."""
import argparse
from pathlib import Path

from directory import ROOT, expect, isolated, open_page, sync_playwright
from windows_desktop import seed


def corner(p, shots, name):
    button = p.locator('#cornerSettings')
    expect(button).to_have_accessible_name('打开 Tablay 设置')
    for mode in [False, True]:
        p.evaluate('win=>{state.windowsSettings=win;syncMaterial()}', mode)
        p.mouse.move(250, 80)
        button.blur()
        assert button.evaluate("""b=>{
          const s=getComputedStyle(b,'::before')
          return s.backgroundColor.endsWith(', 0)') && s.boxShadow==='none' && s.backdropFilter==='none'
        }""")
        button.hover()
        data = button.evaluate("""b=>{
          const box=b.getBoundingClientRect(),svg=b.querySelector('svg')
          const face=getComputedStyle(b,'::before')
          return [box.width,box.height,face.width,face.height,svg.getBoundingClientRect().width,
            svg.querySelector('path').getAttribute('d')===icons.cornerSettings.d]
        }""")
        assert min(data[:2]) >= 44 and data[2:] == ['34px', '34px', 20, True], data
        if shots:
            button.screenshot(path=shots/(name+'-corner-'+str(mode)+'.png'))
        button.press('Enter')
        expect(p.locator('#studio')).to_be_visible()
        p.keyboard.press('Escape')
        expect(button).to_be_focused()


def check(p, shots):
    seed(p)
    p.evaluate("""()=>{
      state.motion=false
      state.mode='black'
      current().items=slots([site('GitHub','github.com'),site('CourseGrading','example.invalid'),
        site('YouTube','youtube.com')])
      draw()
    }""")
    items = p.locator('#pages .sheet:first-child .app')
    github = items.first.locator('.darkMark')
    shortcut = items.nth(1)
    for light in [False, True]:
        p.evaluate("""light=>{
          document.body.classList.add('mediaPaper')
          document.body.classList.toggle('paperDarkInk',light)
          document.body.classList.toggle('darkInk',light)
        }""", light)
        expect(github).to_have_css('filter','none')
        expect(github).to_have_css('background-color','rgb(255, 255, 255)')
        expect(github).to_have_css('border-radius','50%')
        label=shortcut.locator('.caption')
        expect(label).to_have_css('text-shadow','none')
        expect(label).to_have_css('box-shadow','none')
        expect(label).to_have_css('background-color','rgba(0, 0, 0, 0)')
    for width,size in [(1440,'small'),(1440,'large'),(360,'medium'),(360,'large'),(1440,'medium')]:
        p.set_viewport_size(dict(width=width,height=800))
        p.evaluate("s=>{state.desktopIconSize=s;draw()}",size)
        shortcut.locator('.launch').focus()
        p.keyboard.press('F2')
        field = p.locator('.desktopRename')
        expect(field).to_be_focused()
        a,b=shortcut.bounding_box(),field.bounding_box()
        assert a['width']==b['width'] and a['x']==b['x'] and b['y']+b['height']<=a['y']+a['height'],(a,b)
        assert field.evaluate('e=>e.selectionEnd-e.selectionStart===e.value.length')
        if shots and size=='medium':
            p.screenshot(path=shots/('rename-'+str(width)+'.png'),clip=dict(x=0,y=0,width=min(250,width),height=320))
        field.press('Escape')
        expect(shortcut.locator('.launch')).to_be_focused()
    p.evaluate('organize(true)')
    items.first.locator('.launch').focus()
    p.keyboard.press('ArrowDown')
    expect(shortcut.locator('.launch')).to_be_focused()
    p.keyboard.press('F2')
    expect(p.locator('.desktopRename')).to_be_focused()
    p.keyboard.press('Escape')
    assert p.evaluate('organizing&&!DeskBatch.active()')
    expect(shortcut.locator('.launch')).to_be_focused()
    r=shortcut.locator('.launch').bounding_box()
    p.mouse.move(r['x']+r['width']/2, r['y']+r['height']/2)
    p.mouse.down()
    p.mouse.move(286,275,steps=7)
    preview=p.locator('#pages .gridPreview.openTarget')
    expect(preview).to_be_visible()
    assert preview.evaluate("""e=>{
      const s=getComputedStyle(e,'::before')
      return [s.borderStyle,s.borderWidth,s.boxShadow,s.backgroundColor]
    }""")==['dashed','1px','none','rgba(0, 0, 0, 0)']
    expect(p.locator('#dragItem .caption')).to_have_text('CourseGrading')
    if shots:
        p.screenshot(path=shots/'drag.png',clip=dict(x=0,y=0,width=405,height=390))
    p.keyboard.press('Escape')
    p.mouse.up()
    expect(p.locator('#dragItem,.gridPreview,.app.source')).to_have_count(0)
    p.evaluate('organize(false)')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('--screenshots',type=Path)
    parser.add_argument('targets',nargs='*',default=['edge','lite-edge'])
    args=parser.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as pw:
        for name in args.targets:
            lite=name.startswith('lite-')
            dist=args.dist.resolve()
            with isolated(pw,name.removeprefix('lite-'),dist/'lite' if lite else dist) as (ctx,url):
                page, errors=open_page(ctx,url)
                corner(page,args.screenshots,name)
                if not lite:
                    check(page,args.screenshots)
                assert not errors,errors
                print(name,'corner settings and desktop checks OK',flush=True)
