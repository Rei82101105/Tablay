"""Generate a deterministic Netscape bookmark tree for offline tile benchmarks."""
import argparse
from html import escape
from pathlib import Path


# Version the workload, never user files. Changing its URLs, ordering, titles
# or folder shape requires a new identifier to keep saved runs comparable.
FIXTURE = 'mixed-5000-v2'
TOPICS = ('设计', '工程', '阅读', '数学', '自然', '声音', '语言', '摄影', '工具', '艺术')
ORIGINS = 3200
# Six of 46 links in each group use the application's bundled icons. Even
# these paths are invented. All other sites exercise the local PNG cache.
BUNDLED = ('www.bing.com', 'www.jd.com', 'www.tmall.com', 'www.cnki.net', 'zenodo.org', 'www.cqvip.com')


def origin(group, slot, cache_only):
    if cache_only:
        return f'site-{(group * 46 + slot) % ORIGINS:04d}.example'
    if slot % 8 == 0:
        return BUNDLED[slot // 8]
    serial = group * (46 - len(BUNDLED)) + slot - (slot + 7) // 8
    return f'site-{serial % (ORIGINS - len(BUNDLED)):04d}.example'


def generate(*, cache_only=False):
    """Return UTF-8-ready text. No clocks, random sources, files or network."""
    rows = ['<!DOCTYPE NETSCAPE-Bookmark-file-1>',
            '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
            '<TITLE>磁贴合成样本</TITLE>', '<DL><p>']

    def link(url, title):
        rows.append(f'<DT><A HREF="{escape(url)}">{escape(title)}</A>')

    def folder(group, topic, level):
        # Each top-level collection has three branches with two leaves each.
        # All 100 folders contain their own addresses, including the parents.
        rows.append(f'<DT><H3>{topic}资料 {group:02d}</H3><DL><p>')
        for slot in range(46):
            number = group * 46 + slot
            url = f'https://{origin(group, slot, cache_only)}/page/{number}?set={group}&part={slot}'
            if slot % 5 == 0:
                title = (f'{topic}资料 {number:04d} · 关于目录结构、布局切换与长标题显示的中文合成示例，'
                         '包含多层文件夹、重复条目、数字编号和不同宽度下的换行检查')
            elif slot % 3 == 0:
                title = f'Index {number} & {topic}'
            else:
                title = f'{topic}笔记 {number}'
            link(url, title)
            if slot in (2, 34):
                link(url, f'同目录副本 {number}')
            if slot == 20:
                # The importer recognizes this literal marker. The benchmark
                # runs offline and blocks all HTTP(S) requests.
                link(f'https://separator.mayastudios.com/index.php?t=horz#group-{group}', '──────')
        link('https://reference.example/handbook', f'{topic}共用手册 {group}')
        if level == 1:
            for offset in (1, 4, 7):
                folder(group + offset, topic, 2)
        elif level == 2:
            for offset in (1, 2):
                folder(group + offset, topic, 3)
        rows.append('</DL><p>')

    for i, topic in enumerate(TOPICS):
        folder(i * 10, topic, 1)
    return '\n'.join(rows + ['</DL><p>', ''])


def verify_fixture(workload):
    """Check the expected cardinalities even if both builds lose the same rows."""
    raw = workload['raw']
    expected = {'links': 5000, 'added': 4800 if raw else 4700, 'duplicates': 200}
    if 'synthetic_icons' in workload:
        expected['synthetic_icons'] = ORIGINS + 1 + int(raw)
    if (workload.get('fixture') not in ('mixed-5000-v1', FIXTURE) or any(workload.get(k) != n for k, n in expected.items())
            or workload['total_pins'] - workload.get('sizes', {}).get('widgets', 0) != 4700):
        raise ValueError('Synthetic bookmark workload differs from the expected import, icon or pin counts')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path, help='New local HTML file; existing files are never overwritten')
    parser.add_argument('--cache-only', action='store_true', help='Replace bundled icons with cache-only hosts for diagnosis')
    args = parser.parse_args()
    try:
        with args.output.open('xb') as out:
            out.write(generate(cache_only=args.cache_only).encode('utf-8'))
    except OSError:
        parser.error('Could not create a new fixture. Choose a writable directory and a new file name.')


if __name__ == '__main__':
    main()
