"""Exercise history connection conflicts on loopback with temporary Edge profiles."""
import argparse
from contextlib import ExitStack
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

from dav_browser import Dav, PASSWORD, ROOT, USER, data, device, event, seed, server, step

PARENT = '/dav/Tablay/'
HISTORY = PARENT + 'history/'


class ConflictDav(Dav):
    def respond(self, code, data=b'', etag=None):
        # Keep the shared fixture's authentication, storage and request log.
        db, depth = self.server, self.headers.get('Depth')
        if self.command == 'MKCOL' and self.path == PARENT and code == 405:
            code = 409
        elif self.command == 'PROPFIND' and code == 404:
            if self.path == HISTORY and depth == '1' and PARENT not in db.folders:
                code = 409
            elif self.path == PARENT and depth == '0' and PARENT in db.folders and db.confirm:
                code = 207
                data = (
                    '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">'
                    f'<d:response><d:href>{PARENT}</d:href><d:propstat>'
                    '<d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop>'
                    '<d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>'
                    '</d:multistatus>'
                ).encode()
        db.trace.append((self.command, self.path, depth, code))
        super().respond(code, data, etag)


def run(pw, dist, scenario):
    with TemporaryDirectory() as tmp, server() as db, ExitStack() as stack:
        db.RequestHandlerClass = ConflictDav
        db.trace = []
        db.confirm = scenario != 'unconfirmed'
        if scenario != 'missing':
            db.folders.add(PARENT)
        page, errors = device(stack, pw, 'edge', dist, tmp, db)
        seed(page)
        data(page)
        page.locator('#davRun').click()
        expect(page.locator('#davHistory')).to_have_value('yes')
        page.locator('#davURL').fill(db.url)
        page.locator('#davUser').fill(USER)
        page.locator('#davPassword').fill(PASSWORD)
        event(page, 'connect')
        step(page, """() => !!document.querySelector('[data-dav=local]') ||
             document.querySelector('#davRun')?.textContent === '连接网盘'""")
        label = page.locator('#savedLabel').inner_text()
        print(scenario, label, db.trace, flush=True)
        assert not errors, errors
        choice = page.locator('[data-dav=local]')
        if scenario == 'unconfirmed':
            assert '409' in label and not choice.count(), label
            assert not db.files and db.folders == {PARENT}
            assert db.trace == [
                ('PROPFIND', HISTORY, '1', 404),
                ('MKCOL', PARENT, None, 409),
                ('PROPFIND', PARENT, '0', 404),
            ], db.trace
            return
        assert choice.count(), label
        expect(choice).to_be_visible()
        expect(choice).to_have_text('上传到云端')
        existing = scenario == 'existing'
        expected = [
            ('PROPFIND', HISTORY, '1', 404 if existing else 409),
            ('MKCOL', PARENT, None, 409 if existing else 201),
        ]
        if existing:
            expected.append(('PROPFIND', PARENT, '0', 207))
        expected.extend([
            ('MKCOL', HISTORY, None, 201),
            ('PROPFIND', HISTORY, '1', 207),
        ])
        requests = iter(db.trace)
        assert all(request in requests for request in expected), db.trace
        assert set(db.files) == {PARENT + 'history-check.txt'}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    args = parser.parse_args()
    failed = []
    with sync_playwright() as playwright:
        for case in ('existing', 'missing', 'unconfirmed'):
            try:
                run(playwright, args.dist.resolve(), case)
            except AssertionError as error:
                failed.append((case, str(error)))
    assert not failed, failed
    print('Edge history connection conflicts: PASS')
