"""Deterministic workload and strict-gate checks. No browser or user data."""
import io
import json
import subprocess
import sys
import unittest
from copy import deepcopy
from html.parser import HTMLParser
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

from compare_tile_performance import collect, compare, print_summary
from test_compare_tile_performance import detailed
from tile_fixture import BUNDLED, FIXTURE, generate


class Tree(HTMLParser):
    """Read only the generated Netscape subset, independently of its generator."""

    def __init__(self):
        super().__init__()
        self.root = []
        self.stack = []
        self.node = None
        self.depth = 0

    def handle_starttag(self, tag, attrs):
        if tag == 'dl':
            self.stack.append(self.node['children'] if self.stack else self.root)
            self.depth = max(self.depth, len(self.stack))
        elif tag in ('a', 'h3'):
            self.node = {'title': ''}
            if tag == 'a':
                self.node['url'] = dict(attrs)['href']
            else:
                self.node['children'] = []
            self.stack[-1].append(self.node)

    def handle_data(self, data):
        if self.node and data.strip():
            self.node['title'] += data.strip()

    def handle_endtag(self, tag):
        if tag == 'dl':
            self.stack.pop()


class MixedFixture(unittest.TestCase):
    def test_repeatable_mixed_tree_and_actual_copy_rules(self):
        text = generate()
        self.assertEqual(text, generate())
        parser = Tree()
        parser.feed(text)
        parser.close()
        self.assertEqual(parser.stack, [])
        self.assertEqual(parser.depth, 4)
        self.assertNotIn('<script', text.lower())
        self.assertTrue(any(len(line) > 126 and '资料' in line for line in text.splitlines()))
        # Use the real Node model for URL, divider and per-folder duplicate rules.
        program = """
        const Core=require('./src/core')
        const nodes=JSON.parse(require('node:fs').readFileSync(0,'utf8'))
        const {links,folders,repeats}=Core.indexBook(nodes)
        const original=Core.initial()
        // Node registers the built-in tablet. The browser test exercises
        // the optional Tiles renderer on the same shared file-copy model.
        const copy=Core.copyBook(original,{id:'mixed',name:'Mixed'},nodes,['tablet'],{})
        const roots=Core.siteLibrary(copy.state,copy.results[0].key)
        let dividers=0
        const hosts=new Set()
        function inspect(item){
          if(item.items)return item.items.forEach(inspect)
          if(Core.bookDivider(item))dividers++
          else hosts.add(new URL(item.url).hostname)
        }
        roots.pages.forEach(inspect)
        console.log(JSON.stringify([links,folders,repeats,dividers,copy.added,copy.duplicates,[...hosts]]))
        """
        out = subprocess.run(['node','-e',program],cwd=Path(__file__).resolve().parents[1],
                             input=json.dumps(parser.root),text=True,capture_output=True,check=True)
        *counts,hosts = json.loads(out.stdout)
        self.assertEqual(counts, [5000,100,299,100,4800,200])
        self.assertEqual(len(hosts), 3201)
        self.assertEqual({host for host in hosts if not host.endswith('.example')}, set(BUNDLED))

    def test_standalone_output_is_utf8_and_never_overwrites_an_existing_file(self):
        with TemporaryDirectory() as temp:
            out=Path(temp)/'book.html'
            command=[sys.executable,'-B',Path(__file__).with_name('tile_fixture.py'),out]
            self.assertEqual(subprocess.run(command,capture_output=True).returncode,0)
            self.assertEqual(out.read_bytes(),generate().encode())
            out.write_text('original',encoding='utf-8')
            self.assertEqual(subprocess.run(command,capture_output=True).returncode,2)
            self.assertEqual(out.read_text(encoding='utf-8'),'original')

    def test_cache_only_diagnostic_changes_origins_without_changing_bookmark_shape(self):
        cold = generate(cache_only=True)
        mixed = generate()
        self.assertEqual(cold.count('<DT><A '), 5000)
        self.assertEqual(cold.count('<DT><H3>'), 100)
        for host in BUNDLED:
            self.assertNotIn('https://' + host + '/', cold)
            self.assertEqual(mixed.count('https://' + host + '/'), 100)
        self.assertEqual(cold.count('.example/'), 4900)
        self.assertEqual(mixed.count('.example/'), 4300)


def synthetic():
    row=detailed()
    row['fixture']=FIXTURE
    row['import'].update(links=5000,added=4800,duplicates=200)
    row.update(total_pins=4702,synthetic_icons=3202)
    row['scenario']['sizes']={'m':4700,'widgets':2}
    return row


class StrictGate(unittest.TestCase):
    def setUp(self):
        self.base=[synthetic() for _ in range(3)]
        self.new=deepcopy(self.base)

    def test_median_over_limit_does_not_pass_as_a_fluctuation_in_strict_mode(self):
        for row in self.new[:2]:
            row['expanded_ms']=121
        self.assertTrue(compare(self.base,self.new)['passed'])
        result=compare(self.base,self.new,strict=True)
        self.assertFalse(result['passed'])
        self.assertFalse(result['metrics']['expanded_ms']['passed'])
        self.assertEqual(result['regressions'],[])
        self.assertEqual(result['fluctuations'],['expanded_ms'])

    def test_equal_workloads_cannot_hide_missing_entries_or_incomplete_measurements(self):
        for change in [lambda row: row['import'].update(links=4999),
                       lambda row: row['import'].update(duplicates=100,added=4900),
                       lambda row: row.update(synthetic_icons=3100),
                       lambda row: row.update(fixture='untrusted fixture'),
                       lambda row: row['scenario']['sizes'].update(m=4699,widgets=3),
                       lambda row: row.pop('scenario'),
                       lambda row: (row.pop('coverage'),row.pop('synthetic_icons')),
                       lambda row: row['closed'].update(mounted=False),
                       lambda row: row['edits']['rename_ms'].pop(),
                       lambda row: row['frame_samples_ms'].pop(),
                       lambda row: row['coverage']['scroll'].pop()]:
            row=synthetic()
            change(row)
            with self.subTest(change=change), self.assertRaises(ValueError):
                compare([row]*3,[row]*3,strict=True)
        with self.assertRaises(ValueError):
            compare(self.base[:2],self.new[:2],strict=True)

    def test_summary_reports_thresholds_without_fixture_payloads(self):
        self.new[0]['private']='private sentinel'
        for row in self.new:
            row['closed']['uss_MiB']=150
        result=compare(self.base,self.new,strict=True)
        with patch('sys.stderr',new_callable=io.StringIO) as out:
            print_summary(result)
        self.assertIn('5000',out.getvalue())
        self.assertIn('MiB',out.getvalue())
        self.assertIn('3/3',out.getvalue())
        self.assertNotIn('private sentinel',json.dumps(result)+out.getvalue())

    def test_live_generator_has_one_temporary_input_and_propagates_failures(self):
        with TemporaryDirectory() as temp:
            build=Path(temp)
            (build/'manifest.json').touch()
            args=SimpleNamespace(book=None,synthetic=True,strict=True,baseline=[build],candidate=[build],
                raw=True,warm_art=True,chromium=False,save_dir=None,runs=3,layout='square',
                material='windows',complex_wallpaper=True)
            paths=[]
            def run(command,**kwargs):
                book=next(Path(value) for value in command if str(value).endswith('.html'))
                paths.append(book)
                self.assertEqual(book.read_bytes(),generate().encode())
                sample=synthetic()
                sample.pop('fixture')
                return SimpleNamespace(returncode=0,stdout=json.dumps(sample))
            with patch('compare_tile_performance.subprocess.run',side_effect=run):
                a,b=collect(args)
            self.assertEqual(len(paths),6)
            self.assertEqual(len(set(paths)),1)
            self.assertFalse(paths[0].exists())
            self.assertEqual(compare(a,b,strict=True)['workload']['fixture'],FIXTURE)
            with patch('compare_tile_performance.subprocess.run',return_value=SimpleNamespace(
                    returncode=1,stdout='private sentinel',stderr='private sentinel')):
                with self.assertRaisesRegex(ValueError,'baseline run 1 failed'):
                    collect(args)
            args.book=build/'another.html'
            with self.assertRaisesRegex(ValueError,'either a local HTML'):
                collect(args)

    def test_a_missing_baseline_does_not_look_like_stable_icon_coverage(self):
        for sample in self.base:
            for item in sample['coverage']['jumps']:
                item['displayed']=0
        with self.assertRaisesRegex(ValueError,'baseline icon coverage'):
            compare(self.base,self.new,strict=True)

    def test_pre_filtered_fixture_checks_its_own_counts(self):
        for row in self.base+self.new:
            row['import'].update(raw=False,added=4700)
            row.update(synthetic_icons=3201)
        self.assertTrue(compare(self.base,self.new,strict=True)['passed'])
        self.new[0]['import']['added']=4800
        with self.assertRaisesRegex(ValueError,'Synthetic bookmark workload'):
            compare(self.base,self.new,strict=True)

    def test_replay_codes_keep_json_and_human_summary_separate(self):
        with TemporaryDirectory() as temp:
            paths=[Path(temp)/f'{i}.json' for i in range(6)]
            for path in paths:
                path.write_text(json.dumps(synthetic()),encoding='utf-8')
            command=[sys.executable,'-B','-X','utf8',Path(__file__).with_name('compare_tile_performance.py'),
                     '--strict','--summary','--baseline',*paths[:3],'--candidate',*paths[3:]]
            def replay():
                return subprocess.run(command,capture_output=True,encoding='utf-8')
            result=replay()
            self.assertEqual(result.returncode,0,result.stderr)
            self.assertTrue(json.loads(result.stdout)['passed'])
            self.assertIn('MiB',result.stderr)
            for path in paths[-2:]:
                path.write_text(json.dumps(dict(synthetic(),expanded_ms=180)),encoding='utf-8')
            self.assertEqual(replay().returncode,1)
            paths[-1].write_text('{}',encoding='utf-8')
            self.assertEqual(replay().returncode,2)


if __name__=='__main__':
    unittest.main()
