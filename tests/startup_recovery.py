"""Test incomplete installs using disposable copies, never modify an installation."""
import json
import shutil
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from directory import ROOT, expect, isolated, sync_playwright


def check(ctx,base,browser,lite):
    valid=ctx.new_page()
    valid.goto((base/browser/'index.html').as_uri())
    valid.wait_for_function("document.body.classList.contains('painted')")
    fixture=valid.evaluate("()=>{state.engine='google';save();return localStorage.getItem(storeKey)}")
    assert json.loads(fixture)['engine']=='google'
    valid.close()
    for missing in (['base.js','app.js','studio.css'] if lite else ['plugins.js','core.js','launch-2.js','launch.css','startup.js','boot.js']):
        with TemporaryDirectory(prefix='tablay-start-') as temporary:
            src=base/browser
            copy=Path(temporary)/'extract'
            shutil.copytree(src,copy,ignore=shutil.ignore_patterns(missing))
            p=ctx.new_page()
            p.set_viewport_size(dict(width=340,height=465))
            p.add_init_script("""{
                if(!sessionStorage.getItem('visited')){
                    sessionStorage.setItem('visited','yes')
                    localStorage.removeItem('tablay.config.v1.previous')
                    localStorage.setItem('tablay.config.v1',__RAW__)
                }
            }""".replace('__RAW__',json.dumps(fixture)))
            p.goto((copy/'index.html').as_uri())
            error=p.get_by_role('alert').filter(has_text='Tablay')
            expect(error).to_be_visible(timeout=2200)
            expect(error).to_contain_text(missing)
            retry=error.get_by_role('button',name='重新加载',exact=True)
            expect(retry).to_be_in_viewport()
            assert p.evaluate("""fixture=>getComputedStyle(document.body).opacity==='1'&&
                localStorage.getItem('tablay.config.v1')===fixture&&
                !localStorage.getItem('tablay.config.v1.previous')""",fixture)
            shutil.copy2(src/missing,copy/missing)
            with p.expect_navigation():
                retry.click()
            p.wait_for_function("document.body.classList.contains('painted')")
            assert p.evaluate("state.engine==='google'")
            expect(error).to_have_count(0)
            p.close()
            print(browser,missing,'recovered and preserved config')


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','lite-edge']:
            lite=target.startswith('lite-')
            base=ROOT/('dist/lite' if lite else 'dist')
            browser=target.removeprefix('lite-')
            with isolated(pw,browser,base) as (ctx,url):
                check(ctx,base,browser,lite)
