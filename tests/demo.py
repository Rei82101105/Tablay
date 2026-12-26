"""Capture a short offline interaction walkthrough. No search request is sent."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import shutil,subprocess
dist=Path(__file__).resolve().parents[1]/'dist'
with sync_playwright() as pw:
    b=pw.chromium.launch(channel="msedge")
    ctx=b.new_context(viewport={'width':1440,'height':900},record_video_dir=dist/'video',
        record_video_size={'width':1440,'height':900})
    p=ctx.new_page()
    p.set_default_timeout(4000)
    p.goto((dist/'edge'/'index.html').as_uri())
    def choose(locator, delay=950):
        item=p.locator(locator).first
        item.hover()
        p.wait_for_timeout(360)
        item.click()
        p.wait_for_timeout(delay)
    p.wait_for_timeout(900)
    p.mouse.click(8, 80, button='right')
    choose('#settings')
    choose('#studioNav [data-section=home]')
    choose('[data-style=directory]')
    choose('#studioNav [data-section=plugins]')
    choose('#studioContent [data-toggle=omni]')
    p.fill('#findSetting','站内搜索')
    p.press('#findSetting','Enter')
    p.select_option('[name=desktopSearch]', label='站内搜索')
    p.click('#studioClose')
    p.click('#q')
    p.keyboard.type('ResizeObserver',delay=120)
    p.keyboard.press('Escape')
    p.wait_for_timeout(900)
    choose('#directory .siteLink:has-text("编程开发")')
    choose('.choice:has-text("掘金")',1800)
    choose('#close',800)
    choose('#directory .siteLink:has-text("编程开发")',1500)
    choose('#close')
    choose('#clock',1100)
    video=p.video
    ctx.close()
    b.close()
    if shutil.which('ffmpeg'):
        subprocess.run(['ffmpeg','-v','error','-y','-i',str(video.path()),'-an','-pix_fmt','yuv420p',
                        '-c:v','libx264','-movflags','+faststart',str(dist/'Tablay.mp4')],check=True)
