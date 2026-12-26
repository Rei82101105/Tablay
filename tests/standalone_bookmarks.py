"""Exercise only a temporary extension and its own disposable Chromium profile."""
import sys

from bookmarks import ROOT, desktop_menu, expect, leave_studio, seed, sync_playwright, test_extension, tree
from integration import plugin_list, studio


def check(ctx):
    p = ctx.pages[0] if ctx.pages else ctx.new_page()
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.set_default_timeout(4500)
    p.goto("chrome://newtab/")
    p.wait_for_function("ready")
    seed(p)  # Refuses to run without the test-only, pre-authorized manifest.
    p.evaluate("()=>{state.menuItems.push('bookmarks');draw()}")
    initial = tree(p)
    plugin_list(p)
    p.check('#studioContent [data-toggle=bookmarks]')
    for plugin in ("tiles", "directory", "full"):
        p.click(f'[data-uninstall={plugin}]')
        p.click(f'[data-confirm-remove={plugin}]')
        expect(p.locator(f'[data-install={plugin}]')).to_be_visible()
        assert p.evaluate("enabled('bookmarks')")
    p.reload()
    p.wait_for_function("ready")
    assert p.evaluate("enabled('bookmarks') && !hasDesktop() && !state.full")
    desktop_menu(p)
    for item in ("#importToolbar", "#connectToolbar", "#bookmarkIconMode"):
        expect(p.locator(item)).to_be_hidden()
    p.click("#bookmarks")
    expect(p.locator("#modal #lookup")).to_be_visible()
    expect(p.locator('#modal [title="添加到桌面"]')).to_have_count(0)
    p.keyboard.press("Escape")
    studio(p)
    if not p.locator('#pluginNav').is_visible():
        p.click('#studioNav [data-section=plugins]')
    p.click('#pluginNav [data-section=bookmarks]')
    expect(p.locator('#studioContent .copyOnly,#studioContent .barCopy,#htmlCopy')).to_have_count(0)
    panel = p.locator("#bookmarkPanel")
    expect(panel.locator("#lookup")).to_be_visible()
    # Folder size, search matches and the toolbar at the root should not move
    # the controls following the bookmark browser. Only the list scrolls.
    def check_bounds():
        bounds = panel.bounding_box()
        assert p.eval_on_selector("#studioContent", "el => el.scrollHeight <= el.clientHeight")
        panel.locator(".bookmark .name").filter(has_text="测试资料").click()
        panel.locator(".bookmark .name").filter(has_text="实验数据").click()
        expect(panel.locator(".bookmark")).to_have_count(1)
        entry=panel.locator(".bookmark").element_handle()
        enhancement=p.locator('#studioContent [data-toggle=enhanceIcons]')
        enhancement.click()
        assert entry.evaluate("node=>node.isConnected")
        enhancement.click()
        assert entry.evaluate("node=>node.isConnected")
        assert panel.bounding_box() == bounds
        panel.locator("#lookup").fill("no-match.invalid")
        expect(panel.locator(".bookmark")).to_have_count(0)
        assert panel.bounding_box() == bounds
        for _ in range(4):  # Clear the search, then go up to the root.
            panel.locator("#back").click()
        expect(panel.locator("#back")).to_be_hidden()
        assert panel.bounding_box() == bounds
        panel.locator(".bookmark .name").first.click()
        assert panel.bounding_box() == bounds

    check_bounds()
    viewport = p.viewport_size
    p.set_viewport_size({"width": 390, "height": 844})
    check_bounds()
    p.set_viewport_size(viewport)
    panel.locator("#lookup").fill("仅在其他收藏夹")
    expect(panel.locator(".bookmark")).to_have_count(1)
    panel.locator("#back").click()
    assert tree(p) == initial

    def item(title):
        return panel.locator(".bookmark").filter(has_text=title)

    panel.locator("#makeMark").click()
    panel.locator("#url").fill("example.org/test")
    panel.locator("#url").press("Enter")
    test_link = panel.locator('.bookmark a[href="https://example.org/test"]')
    expect(test_link).to_be_visible()
    test_link.locator("..").locator('[title="编辑原书签"]').click()
    panel.locator("#title").fill("新增测试")
    p.locator('#studioContent [data-toggle=bookmarkRepeats]').click()
    expect(panel.locator("#title")).to_have_value("新增测试")
    panel.locator("#ok").click()
    expect(item("新增测试")).to_have_count(1)
    # Never overwrite a browser edit made after the editor was opened.
    item("新增测试").locator('[title="编辑原书签"]').click()
    p.evaluate("""async()=>{
        const [n]=await chrome.bookmarks.search({title:'新增测试'})
        await chrome.bookmarks.update(n.id,{title:'外部改名'})
    }""")
    panel.locator("#title").fill("迟到的保存")
    panel.locator("#ok").click()
    expect(item("外部改名")).to_have_count(1)
    item("外部改名").locator('[title="编辑原书签"]').click()
    p.once("dialog", lambda d: d.accept())
    panel.locator("#delete").click()
    expect(panel.locator("#lookup")).to_be_visible()
    assert tree(p) == initial

    plugin_list(p)
    for plugin in ("full", "directory"):
        p.click(f"[data-install={plugin}]")
        p.check(f"#studioContent [data-toggle={plugin}]")
        if not p.locator('#pluginNav').is_visible():
            p.click('#studioNav [data-section=plugins]')
        p.click('#pluginNav [data-section=bookmarks]')
        expect(p.locator("#bookmarkPanel #lookup")).to_be_visible()
        expect(p.locator(".copyOnly")).to_be_visible()
        expect(p.locator(".barCopy")).to_have_count(int(plugin == "directory"))
        p.locator(".copyOnly").click()
        expect(p.locator("[data-bookmark-target]")).to_have_count(1 if plugin == "full" else 2)
        expect(p.locator("[data-bookmark-target=tiles]")).to_have_count(0)
        p.keyboard.press("Escape")
        expect(p.locator("#modal")).to_be_hidden()
        check_bounds()
        plugin_list(p)
    p.click('[data-uninstall=bookmarks]')
    p.click('[data-confirm-remove=bookmarks]')
    expect(p.locator('[data-install=bookmarks]')).to_be_visible()
    leave_studio(p)
    desktop_menu(p)
    for item in ("#bookmarks", "#importToolbar", "#connectToolbar"):
        expect(p.locator(item)).to_be_hidden()
    assert p.evaluate("enabled('directory') && enabled('full')")
    assert tree(p) == initial
    assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ["edge", "chrome"]:
            with test_extension(pw, ROOT / "dist" / target) as ctx:
                check(ctx)
            print(target, "standalone bookmark management OK")
