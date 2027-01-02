"""Capture the README walkthrough from the current Full build, in English and Chinese.

Every browser profile and bookmark set is temporary. The extension copy only adds
bookmark permission to the test fixture so the screenshots can show real bookmark
data without a permission prompt. Run after ``npm run build:full``:

    python -B -X utf8 tests/readme_screenshots.py
"""

import argparse
import json
import shutil
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
LANGUAGES = {
    'en': {
        'locale': 'en-US',
        'home': {
            'B站': 'Bilibili',
            '知乎': 'Zhihu',
            'Google 学术': 'Google Scholar',
            '小红书': 'Xiaohongshu',
            '豆瓣': 'Douban',
            '编程开发': 'Coding',
            '中文论文': 'Research',
            '购物比价': 'Shopping',
            '中国知网': 'CNKI',
            '万方数据': 'Wanfang',
            '维普': 'VIP',
            '百度学术': 'Baidu Scholar',
            '维基百科': 'Wikipedia',
            '掘金': 'Juejin',
        },
        'page': 'Daily',
        'search': {
            'query': 'retrieval augmented generation',
            'group': 'Academic research',
            'group_button': 'Academic research',
        },
        'bookmarks': {
            'workspace': 'Workspace',
            'folders': [
                ('Development', [
                    ('MDN Web Docs', 'https://developer.mozilla.org/'),
                    ('npm', 'https://www.npmjs.com/'),
                    ('Stack Overflow', 'https://stackoverflow.com/'),
                ]),
                ('Research', [
                    ('arXiv', 'https://arxiv.org/'),
                    ('Google Scholar', 'https://scholar.google.com/'),
                    ('Semantic Scholar', 'https://www.semanticscholar.org/'),
                ]),
                ('Reading', [
                    ('Wikipedia', 'https://en.wikipedia.org/'),
                    ('Douban', 'https://www.douban.com/'),
                    ('Pinterest', 'https://www.pinterest.com/'),
                ]),
            ],
            'loose': [
                ('GitHub', 'https://github.com/'),
                ('Figma', 'https://www.figma.com/'),
                ('YouTube', 'https://www.youtube.com/'),
            ],
        },
        'tiles': [
            {
                'name': 'Daily',
                'lane': 0,
                'size': 'm',
                'links': [('github', 'GitHub'), ('bilibili', 'Bilibili'), ('zhihu', 'Zhihu'), ('youtube', 'YouTube')],
            },
            {
                'name': 'Development',
                'lane': 1,
                'size': 'full',
                'links': [
                    ('mdn', 'MDN Web Docs', 'Web platform reference'),
                    ('github', 'GitHub', 'Repositories and reviews'),
                    ('npm', 'npm', 'JavaScript packages'),
                    ('stackoverflow', 'Stack Overflow', 'Developer Q&A'),
                ],
            },
            {
                'name': 'Research',
                'lane': 2,
                'size': 'full',
                'links': [
                    ('arxiv', 'arXiv', 'Preprints and papers'),
                    ('scholar', 'Google Scholar', 'Citations and profiles'),
                    ('zenodo', 'Zenodo', 'Open research data'),
                    ('cnki', 'CNKI', 'Journals and theses'),
                    ('wanfang', 'Wanfang', 'Dissertations'),
                ],
            },
            {
                'name': 'Media & reading',
                'lane': 0,
                'size': 'm',
                'links': [
                    ('youtube', 'YouTube'),
                    ('pinterest', 'Pinterest'),
                    ('spotify', 'Spotify'),
                    ('steam', 'Steam'),
                    ('wikipedia', 'Wikipedia'),
                    ('juejin', 'Juejin'),
                    ('douban', 'Douban'),
                ],
            },
        ],
    },
    'zh': {
        'locale': 'zh-CN',
        'home': {},
        'page': '常用网站',
        'search': {
            'query': '检索增强生成',
            'group': '学术研究',
            'group_button': '学术研究',
        },
        'bookmarks': {
            'workspace': '工作台',
            'folders': [
                ('开发资料', [
                    ('MDN Web Docs', 'https://developer.mozilla.org/'),
                    ('npm', 'https://www.npmjs.com/'),
                    ('Stack Overflow', 'https://stackoverflow.com/'),
                ]),
                ('论文检索', [
                    ('arXiv', 'https://arxiv.org/'),
                    ('Google Scholar', 'https://scholar.google.com/'),
                    ('Semantic Scholar', 'https://www.semanticscholar.org/'),
                ]),
                ('阅读清单', [
                    ('维基百科', 'https://zh.wikipedia.org/'),
                    ('豆瓣', 'https://www.douban.com/'),
                    ('Pinterest', 'https://www.pinterest.com/'),
                ]),
            ],
            'loose': [
                ('GitHub', 'https://github.com/'),
                ('Figma', 'https://www.figma.com/'),
                ('YouTube', 'https://www.youtube.com/'),
            ],
        },
        'tiles': [
            {
                'name': '常用网站',
                'lane': 0,
                'size': 'm',
                'links': [('github', 'GitHub'), ('bilibili', '哔哩哔哩'), ('zhihu', '知乎'), ('youtube', 'YouTube')],
            },
            {
                'name': '开发与参考',
                'lane': 1,
                'size': 'full',
                'links': [
                    ('mdn', 'MDN Web Docs', 'Web 开发文档与示例'),
                    ('github', 'GitHub', '收藏的代码仓库'),
                    ('npm', 'npm', 'JavaScript 软件包'),
                    ('stackoverflow', 'Stack Overflow', '开发者问答'),
                ],
            },
            {
                'name': '学术检索',
                'lane': 2,
                'size': 'full',
                'links': [
                    ('arxiv', 'arXiv', '论文预印本'),
                    ('scholar', 'Google 学术', '文献追踪'),
                    ('zenodo', 'Zenodo', '开放研究数据'),
                    ('cnki', '中国知网', '期刊与学位论文'),
                    ('wanfang', '万方数据', '学位论文'),
                ],
            },
            {
                'name': '阅读与影音',
                'lane': 0,
                'size': 'm',
                'links': [
                    ('youtube', 'YouTube'),
                    ('pinterest', 'Pinterest'),
                    ('spotify', 'Spotify'),
                    ('steam', 'Steam'),
                    ('wikipedia', '维基百科'),
                    ('juejin', '稀土掘金'),
                    ('douban', '豆瓣'),
                ],
            },
        ],
    },
}


def authorized_extension(destination):
    """Copy dist/chrome so the demo profile has bookmark data without a prompt."""
    shutil.copytree(ROOT / 'dist' / 'chrome', destination)
    manifest_path = destination / 'manifest.json'
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    assert 'bookmarks' in manifest['optional_permissions']
    manifest['optional_permissions'].remove('bookmarks')
    manifest['permissions'].append('bookmarks')
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False), encoding='utf-8')
    return destination


@contextmanager
def open_extension(pw, extension, locale, width, height):
    with TemporaryDirectory(prefix='tablay-readme-profile-') as profile:
        ctx = pw.chromium.launch_persistent_context(
            str(Path(profile) / 'profile'),
            channel='chromium',
            headless=True,
            offline=True,
            reduced_motion='reduce',
            viewport={'width': width, 'height': height},
            locale=locale,
            timezone_id='Asia/Shanghai',
            args=[f'--disable-extensions-except={extension}', f'--load-extension={extension}'],
        )
        try:
            page = ctx.pages[0] if ctx.pages else ctx.new_page()
            page.set_default_timeout(15000)
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.goto('chrome://newtab/')
            page.wait_for_function("typeof ready !== 'undefined' && ready")
            page.clock.set_fixed_time('2026-10-14T10:24:00+08:00')
            yield page
            assert not errors, errors
        finally:
            ctx.close()


def clear_pointer(page):
    page.mouse.move(1, 1)
    page.evaluate("() => document.activeElement?.blur()")
    page.wait_for_timeout(180)


def shot(page, path, locator=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    clear_pointer(page)
    target = locator if locator is not None else page
    target.screenshot(path=str(path), animations='disabled')


def shot_with_margin(page, path, locator, margin=0):
    """Capture a dialog with the page backdrop, rather than a transparent crop."""
    path.parent.mkdir(parents=True, exist_ok=True)
    clear_pointer(page)
    box = locator.bounding_box()
    viewport = page.viewport_size
    clip = {
        'x': max(0, box['x'] - margin),
        'y': max(0, box['y'] - margin),
    }
    clip['width'] = min(viewport['width'], box['x'] + box['width'] + margin) - clip['x']
    clip['height'] = min(viewport['height'], box['y'] + box['height'] + margin) - clip['y']
    page.screenshot(path=str(path), clip=clip, animations='disabled')


def prepare_home(page, lang):
    page.evaluate("() => view(true, 'tablet')")
    page.wait_for_timeout(250)
    localize_home(page, lang)


def localize_home(page, lang):
    if LANGUAGES[lang]['home']:
        page.evaluate(
            """map => {
                for (const page of state.pages) {
                    for (const item of page.items) {
                        if (map[item.name]) item.name = map[item.name];
                        for (const child of item.items || [])
                            if (map[child.name]) child.name = map[child.name];
                    }
                }
            }""",
            LANGUAGES[lang]['home'],
        )
    page.evaluate("() => { state.snapGrid = true; draw() }")
    page.wait_for_timeout(350)


def desktop_and_navigation(pw, extension, lang, output):
    data = LANGUAGES[lang]
    with open_extension(pw, extension, data['locale'], 1440, 900) as page:
        prepare_home(page, lang)
        shot(page, output / lang / 'desktop.png')
        page.evaluate("() => view(true, 'directory')")
        expect(page.locator('#directory')).to_be_visible()
        # Folders live in each layout's own copy, so switching layouts restores
        # their original demo titles. Localize that copy before capturing it.
        localize_home(page, lang)
        expect(page.locator('.groupLine').first).to_be_visible()
        shot(page, output / lang / 'navigation.png')


def tiles(pw, extension, lang, output):
    data = LANGUAGES[lang]
    with open_extension(pw, extension, data['locale'], 1600, 820) as page:
        page.evaluate(
            """async ({ groups, pageName }) => {
                await view(true, 'tablet');
                Core.setEnabled(state, 'tiles', true);
                state.tileDesktopPinned = true;
                state.motion = false;
                const sites = [], saved = [];
                for (const group of groups) {
                    const pins = group.links.map(link => {
                        const [id, title, description] = link;
                        const item = { uid: Core.uid(), name: title, url: Core.home(id), id };
                        if (description) item.description = description;
                        sites.push(item);
                        return { uid: item.uid, size: group.size };
                    });
                    saved.push({ name: group.name, lane: group.lane, pins });
                }
                state.pages = [{ uid: Core.uid(), name: pageName, items: sites }];
                state.page = 0;
                state.desktopData = {
                    tiles: JSON.stringify({ columns: 4, lanes: 4, groups: saved })
                };
                await view(true, 'tiles');
            }""",
            {'groups': data['tiles'], 'pageName': data['page']},
        )
        expect(page.locator('.t-section')).to_have_count(4)
        page.wait_for_timeout(900)
        shot(page, output / lang / 'tiles.png')


def search(pw, extension, lang, output):
    data = LANGUAGES[lang]
    with open_extension(pw, extension, data['locale'], 1440, 900) as page:
        prepare_home(page, lang)
        page.evaluate("() => view(false)")
        expect(page.locator('#q')).to_be_visible()
        page.fill('#q', data['search']['query'])
        expect(page.locator('#suggest')).to_be_visible()
        page.locator('#suggest [data-tab=groups]').click()
        group = page.locator('#suggest .groupHit').filter(has_text=data['search']['group_button'])
        expect(group).to_have_count(1)
        form = page.locator('main form').bounding_box()
        panel = page.locator('#suggest').bounding_box()
        clip = dict(
            x=max(0, min(form['x'], panel['x']) - 16),
            y=max(0, min(form['y'], panel['y']) - 16),
            width=min(1440, max(form['x'] + form['width'], panel['x'] + panel['width']) + 16),
            height=min(900, max(form['y'] + form['height'], panel['y'] + panel['height']) + 16),
        )
        clip['width'] -= clip['x']
        clip['height'] -= clip['y']
        page.wait_for_timeout(250)
        page.mouse.move(1, 1)
        page.screenshot(path=str(output / lang / 'search-groups.png'), clip=clip, animations='disabled')

        group.first.click()
        dialog = page.locator('dialog[open]')
        expect(dialog).to_be_visible()
        choices = dialog.locator('#choices input[type=checkbox]')
        expect(choices).to_have_count(3)
        choices.nth(2).uncheck()
        expect(dialog.locator('#run')).to_contain_text('2')
        page.wait_for_timeout(250)
        shot_with_margin(page, output / lang / 'search-sites.png', dialog)


def bookmarks(pw, extension, lang, output):
    data = LANGUAGES[lang]
    with open_extension(pw, extension, data['locale'], 1440, 1000) as page:
        prepare_home(page, lang)
        bookmarks = data['bookmarks']
        page.evaluate(
            """async payload => {
                const api = chrome.bookmarks;
                const [root] = await api.getTree();
                const bar = root.children.find(node => node.folderType === 'bookmarks-bar' || node.id === '1');
                // Browser-provided root titles follow the browser UI language and
                // cannot be renamed. Open a named folder instead so the English
                // profile never shows a Chinese root label in the README image.
                const workspace = await api.create({ parentId: bar.id, title: payload.workspace });
                for (const [title, host] of payload.loose)
                    await api.create({ parentId: workspace.id, title, url: host });
                for (const [title, children] of payload.folders) {
                    const folder = await api.create({ parentId: workspace.id, title });
                    for (const [name, url] of children)
                        await api.create({ parentId: folder.id, title: name, url });
                }
            }""",
            {
                'workspace': bookmarks['workspace'],
                'folders': bookmarks['folders'],
                'loose': bookmarks['loose'],
            },
        )
        page.evaluate("() => settings('bookmarks')")
        expect(page.locator('#studio')).to_be_visible()
        expect(page.locator('#bookmarkPanel .shelf')).to_be_visible()
        page.locator('#bookmarkPanel .shelf .bookmark .name').filter(
            has_text=bookmarks['workspace']
        ).click()
        expect(page.locator('#bookmarkPanel .crumb span')).to_have_text(bookmarks['workspace'])
        page.wait_for_timeout(500)
        shot(page, output / lang / 'bookmarks.png')


def minimal(pw, extension, lang, output):
    data = LANGUAGES[lang]
    with open_extension(pw, extension, data['locale'], 1440, 900) as page:
        page.evaluate(
            """() => {
                state.mode = 'ink';
                state.wallpaper = true;
                state.clock = true;
                state.date = true;
                draw();
                view(false);
            }"""
        )
        expect(page.locator('#q')).to_be_visible()
        expect(page.locator('#clock time')).to_be_visible()
        expect(page.locator('#date')).to_be_visible()
        page.wait_for_timeout(550)
        shot(page, output / lang / 'minimal.png')


def settings(pw, extension, lang, output):
    data = LANGUAGES[lang]
    with open_extension(pw, extension, data['locale'], 1440, 1000) as page:
        prepare_home(page, lang)
        page.evaluate("() => settings('home')")
        expect(page.locator('#studio')).to_be_visible()
        page.select_option('select[name=language]', lang)
        page.wait_for_function("lang => document.documentElement.lang === lang", arg=('zh-CN' if lang == 'zh' else 'en'))
        expect(page.locator('#savedHint')).to_have_text('', timeout=5000)
        expect(page.locator('#studioTitle')).to_be_visible()
        page.wait_for_timeout(300)
        shot(page, output / lang / 'appearance.png')
        page.evaluate("() => settings('plugins')")
        expect(page.locator('#studioContent [data-toggle="omni"]')).to_be_visible()
        page.wait_for_timeout(600)
        shot(page, output / lang / 'plugins.png')


CAPTURES = {
    'desktop': desktop_and_navigation,
    'tiles': tiles,
    'search': search,
    'bookmarks': bookmarks,
    'minimal': minimal,
    'settings': settings,
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / 'docs' / 'images' / 'readme')
    parser.add_argument('--language', action='append', choices=sorted(LANGUAGES), dest='languages')
    parser.add_argument('--only', action='append', choices=sorted(CAPTURES), dest='only')
    args = parser.parse_args()
    languages = args.languages or ['en', 'zh']
    only = args.only or list(CAPTURES)
    with TemporaryDirectory(prefix='tablay-readme-extension-') as temp, sync_playwright() as pw:
        extension = authorized_extension(Path(temp) / 'extension')
        for lang in languages:
            for name in only:
                CAPTURES[name](pw, extension, lang, args.output)
                print(f'{lang}: {name}', flush=True)
    print(f'README screenshots written to {args.output}')


if __name__ == '__main__':
    main()
