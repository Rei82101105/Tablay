"""Settings finder. Search actual tasks and check where Enter lands."""
import sys
from directory import ROOT, expect, isolated, open_page, sync_playwright


def check(ctx, url, lite=False):
    p,errors=open_page(ctx,url)
    p.evaluate("settings('home')")
    field=p.get_by_role('combobox',name='搜索设置')
    missing=[]

    def find(word):
        field.fill(word)
        return p.locator('#'+field.get_attribute('aria-controls'))

    for word,selector in [
        ('换壁纸','.wallGrid [aria-pressed=true]'),
        ('搜索 位置','#editSearch'),
        ('主题 颜色','#accentMode'),
        ('备份 导出','#export'),
        ('Ｇｏｏｇｌｅ','#engineSettings .engineList [aria-pressed=true]'),
    ]+([] if lite else [
        ('桌面风格','[name=snapGrid]'),
        ('切换桌面','#layoutStyles [aria-pressed=true]'),
        ('手机 桌面','[name=snapGrid]'),
        ('桌面 图标大小','[name=desktopIconSize]'),
        ('Windows 桌面','[name=snapGrid]'),
        ('时间 字号','#timeSize'),
    ]):
        results=find(word)
        if not results.get_by_role('option').count():
            missing.append((word,'no results'))
            continue
        field.press('Enter')
        p.wait_for_timeout(65)
        focused=p.evaluate("selector=>document.activeElement.matches(selector)",selector)
        if not focused:
            missing.append((word,p.evaluate("document.activeElement.outerHTML.slice(0,124)")))
    assert not missing,missing
    for theme in ('Tablay','WinUI'):
        p.evaluate("settings('home')")
        field.fill('')
        p.locator('[name=windowsSettings]').select_option(label=theme)
        for width in [1440,1080,741]:
            p.set_viewport_size(dict(width=width,height=570))
            result=find('联想').get_by_role('option').first
            expect(result).to_be_visible()
            r,b=result.bounding_box(),field.bounding_box()
            assert 0<r['y']-b['y']-b['height']<36,(theme,r,b)
            assert r['x']<b['x']+b['width']/2<r['x']+r['width'],(theme,r,b)
            assert 0<=r['x'] and r['x']+r['width']<=width
            field.press('Escape')
            expect(p.locator('#studio')).to_be_visible()
            expect(field).to_have_value('')
        p.set_viewport_size(dict(width=978,height=395))
        find('搜索').evaluate("el=>el.parentElement.scrollTop=el.parentElement.scrollHeight")
        first=find('联想' if lite else '图标').get_by_role('option').first
        expect(first).to_be_in_viewport(ratio=0.95)
        field.press('Tab')
        p.locator('#settingResults').get_by_role('option').last.focus()
        p.keyboard.press('Tab')
        expect(p.locator('#settingResults')).to_be_hidden()
        p.set_viewport_size(dict(width=720,height=525))
        expect(p.locator('.studioSide #findSetting')).to_have_count(1)
        find('搜索')
        field.press('ArrowLeft')
        p.set_viewport_size(dict(width=770,height=525))
        expect(p.locator('.studioSide #findSetting')).to_have_count(0)
        expect(field).to_be_focused()
        p.keyboard.insert_text('检')
        expect(field).to_have_value('搜检索')
        field.press('Escape')
    if not lite:
        for word,selector in [('选择项目目录','#wallProject'),('自动查找壁纸','#weAuto')]:
            if not find('调整壁纸').get_by_role('option').count():
                break
            field.press('Enter')
            expect(p.locator('#weTune')).to_have_attribute('aria-selected','true')
            find(word)
            field.press('Enter')
            expect(p.locator('#weBrowse')).to_have_attribute('aria-selected','true')
            target=p.locator(selector) if p.locator(selector).is_visible() else p.locator('#wallProject')
            expect(target).to_be_focused()
            expect(target).to_be_in_viewport()
    assert not errors,errors


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','lite-edge','extension']:
            lite=target.startswith('lite-')
            with isolated(pw,target.removeprefix('lite-'),ROOT/('dist/lite' if lite else 'dist')) as (ctx,url):
                check(ctx,url,lite)
            print(target,'settings query routing, anchoring and Escape OK')
