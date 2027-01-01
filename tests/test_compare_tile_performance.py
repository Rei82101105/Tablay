"""Deterministic checks for the offline performance gate. No browser required."""
import json
import subprocess
import sys
import unittest
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

from compare_tile_performance import collect, compare


def sample():
    return {
        'version': '1.0', 'browser': '155.0', 'channel': 'msedge',
        'import': {'links': 5300, 'added': 5100, 'duplicates': 200, 'raw': True},
        'synthetic_icons': 3600, 'total_pins': 5000,
        'expanded_idle': {'uss_MiB': 100, 'private_MiB': 130},
        'after_gc': {'uss_MiB': 140, 'private_MiB': 155},
        'closed': {'uss_MiB': 120, 'private_MiB': 130, 'mounted': 0},
        'expanded_ms': 100, 'jump_median_ms': 40, 'frame_p95_ms': 50, 'reload_ms': 300,
        'reopens_ms': [100, 120, 104], 'reopen_median_ms': 104,
        'edits': {'rename_ms': [30] * 5, 'undo_ms': [100] * 5,
                  'rename_median_ms': 30, 'undo_median_ms': 100}
    }


def detailed():
    row = sample()
    row['import']['ms'] = 80
    row.update(
        scenario={'material': 'windows', 'material_scope': 'settings', 'layout': 'square',
                  'sizes': {'m': 4999, 'widgets': 1}, 'complex_wallpaper': True},
        initial_layout_ms=200, jump_samples_ms=[40]*23+[60, 75], jump_p95_ms=60, jump_max_ms=75,
        frame_mean_ms=31.2, frame_samples_ms=[30]*113+[50]*7, catalog_ms=90,
        peak={'uss_MiB': 230, 'private_MiB': 260},
        after_25_jumps={'uss_MiB': 220, 'private_MiB': 250},
        catalog_idle={'uss_MiB': 160, 'private_MiB': 190},
        coverage={key: [{'visible': 100, 'displayed': 95} for _ in range(n)]
                  for key, n in [('jumps', 5), ('scroll', 4)]})
    return row


class PerformanceGate(unittest.TestCase):
    def setUp(self):
        self.base = [sample() for _ in range(3)]
        self.new = deepcopy(self.base)
        for run in self.new:
            run['version'] = '2.0'

    def test_medians_ignore_one_slow_run_and_allow_one_frame_of_noise(self):
        self.new[0]['expanded_ms'] = 1000
        for before, run in zip(self.base, self.new):
            before['jump_median_ms'] = 40.4
            run['jump_median_ms'] = 57.1  # exactly 16.7 ms, including floating-point rounding
            run['expanded_idle']['uss_MiB'] += 15
        result = compare(self.base, self.new)
        self.assertTrue(result['passed'])
        self.assertEqual(result['metrics']['expanded_ms']['candidate'], 100)

    def test_independent_latency_edit_and_memory_regressions_fail(self):
        for run in self.new:
            run['expanded_ms'] = 121
            run['jump_median_ms'] = 80
            run['edits']['undo_ms'] = [128] * 5
            run['edits']['undo_median_ms'] = 128
            run['closed']['private_MiB'] = 170
        result = compare(self.base, self.new)
        self.assertFalse(result['passed'])
        failed = {name for name, row in result['metrics'].items() if not row['passed']}
        self.assertEqual(failed, {'expanded_ms', 'jump_median_ms', 'undo_median_ms', 'closed.private_MiB'})

    def test_group_over_limit_requires_consistent_paired_regressions(self):
        for run in self.new[:2]:
            run['expanded_ms'] = 140
        result = compare(self.base, self.new)
        self.assertTrue(result['passed'])
        self.assertEqual(result['fluctuations'], ['expanded_ms'])
        self.assertEqual(result['metrics']['expanded_ms']['over_limit_pairs'], 2)
        # Four of five pairs now exceed both the relative and absolute limits.
        for _ in range(2):
            self.base.append(sample())
            self.new.append(deepcopy(self.new[0]))
        result = compare(self.base, self.new)
        self.assertFalse(result['passed'])
        self.assertEqual(result['regressions'], ['expanded_ms'])

    def test_reject_incomparable_datasets_even_when_faster(self):
        for key, value in [('total_pins', 4900), ('synthetic_icons', 1000), ('channel', 'chromium'),
                           ('browser', '156.0'), ('version', '2.1')]:
            runs = deepcopy(self.new)
            runs[1][key] = value
            with self.subTest(key=key), self.assertRaises(ValueError):
                compare(self.base, runs)
        self.new[0]['import']['raw'] = False
        with self.assertRaises(ValueError):
            compare(self.base, self.new)

    def test_reject_partial_invalid_or_stale_runs(self):
        for runs in [self.new[:2], self.new + [sample()], [{}] * 3]:
            with self.assertRaises(ValueError):
                compare(self.base, runs)
        for value in [0, -1, float('nan'), float('inf'), True, 'fast']:
            self.new[0]['jump_median_ms'] = value
            with self.subTest(value=value), self.assertRaises(ValueError):
                compare(self.base, self.new)
        self.new[0]['jump_median_ms'] = 40
        self.new[0]['edits']['rename_ms'] = [500] * 5
        with self.assertRaises(ValueError):
            compare(self.base, self.new)

    def test_replay_exit_codes_and_aggregate_only_output(self):
        script = Path(__file__).with_name('compare_tile_performance.py')
        with TemporaryDirectory() as folder:
            files = [Path(folder)/f'{i}.json' for i in range(6)]
            for n, row in enumerate(self.base+self.new):
                files[n].write_text(json.dumps(dict(row, note='private sentinel')), encoding='utf-8')

            def replay(inputs):
                return subprocess.run([sys.executable, '-B', script, '--baseline', *inputs,
                                       '--candidate', *files[3:]], capture_output=True, text=True)

            good = replay(files[:3])
            self.assertEqual(good.returncode, 0)
            self.assertTrue(json.loads(good.stdout)['passed'])
            self.assertNotIn('private sentinel', good.stdout+good.stderr)
            self.assertEqual(replay([files[0]]*3).returncode, 2)
            for path in files[3:]:
                path.write_text(json.dumps(dict(sample(), expanded_ms=150)), encoding='utf-8')
            self.assertEqual(replay(files[:3]).returncode, 1)


class DetailedGate(unittest.TestCase):
    def setUp(self):
        self.base = [detailed() for _ in range(3)]
        self.new = deepcopy(self.base)
        for row in self.new:
            row['scenario']['material_scope'] = 'global'
            row['version'] = '2.0'

    def test_material_scope_and_raw_runs_are_preserved_without_untrusted_fields(self):
        self.new[0]['initial_layout_ms'] = 800
        self.new[1]['scenario']['name'] = 'private sentinel'
        self.new[1]['edits']['url'] = 'private sentinel'
        self.new[1]['coverage']['jumps'][0]['note'] = 'private sentinel'
        result = compare(self.base, self.new)
        self.assertTrue(result['passed'])
        self.assertNotIn('private sentinel', json.dumps(result))
        self.assertEqual(result['material_scope'], {'baseline': 'settings', 'candidate': 'global'})
        self.assertEqual(result['workload']['material'], 'windows')
        self.assertEqual(result['workload']['sizes'], {'m': 4999, 'widgets': 1})
        expected = {'initial_layout_ms', 'expanded_ms', 'reopen_median_ms', 'rename_median_ms',
                    'undo_median_ms', 'frame_p95_ms', 'jump_p95_ms', 'peak.uss_MiB', 'peak.private_MiB'}
        for key in expected:
            self.assertEqual(len(result['metrics'][key]['baseline_runs']), 3)
            self.assertEqual(len(result['metrics'][key]['candidate_runs']), 3)
        self.assertEqual(result['metrics']['initial_layout_ms']['candidate_runs'], [800, 200, 200])
        data = result['samples']['candidate'][1]
        self.assertEqual(data['reopens_ms'], [100, 120, 104])
        self.assertEqual(data['rename_ms'], [30]*5)
        self.assertEqual(data['undo_ms'], [100]*5)
        self.assertEqual(data['jump_samples_ms'], self.new[1]['jump_samples_ms'])
        self.assertEqual(data['frame_samples_ms'], self.new[1]['frame_samples_ms'])
        self.assertEqual(data['coverage'], self.base[1]['coverage'])

    def test_glass_replay_requires_the_same_verified_windows_effect_and_soft_corners(self):
        plain = deepcopy(self.new)
        for mode in ('classic', 'clear', 'frost', 'liquid'):
            rows = deepcopy(plain)
            for row in rows:
                row['scenario'].update(glass=mode, book_corners='soft')
            with self.subTest(mode=mode):
                result = compare(rows, rows)
                self.assertEqual(result['workload']['glass'], mode)
                self.assertEqual(result['workload']['book_corners'], 'soft')
                with self.assertRaises(ValueError):
                    compare(plain, rows)
                mixed = deepcopy(rows)
                mixed[1]['scenario']['glass'] = 'classic' if mode != 'classic' else 'liquid'
                with self.assertRaises(ValueError):
                    compare(mixed, mixed)
        legacy = compare(self.base, self.new)['workload']
        self.assertNotIn('glass', legacy)
        self.assertNotIn('book_corners', legacy)

    def test_replay_rejects_incomplete_or_unsupported_glass_even_on_both_sides(self):
        for overrides in [dict(glass='frost'), dict(book_corners='soft'),
                          dict(glass=None, book_corners='soft'), dict(glass='private sentinel', book_corners='soft'),
                          dict(glass='liquid', book_corners='square'),
                          dict(glass='liquid', book_corners='soft', material='modern'),
                          dict(glass='liquid', book_corners='soft', material_scope='settings')]:
            row = deepcopy(self.new[0])
            row['scenario'].update(overrides)
            with self.subTest(overrides=overrides), self.assertRaises(ValueError):
                compare([row]*3, [row]*3)

    def test_glass_command_requires_windows_and_cannot_override_replayed_samples(self):
        script = Path(__file__).with_name('compare_tile_performance.py')

        def run(*args):
            return subprocess.run([sys.executable, '-B', script, '--glass', 'clear',
                                   '--baseline', 'old', '--candidate', 'new', *args],
                                  capture_output=True, text=True)

        for mode in ([], ['--material', 'modern']):
            refused = run('--synthetic', *mode)
            self.assertEqual(refused.returncode, 2)
            self.assertIn('--glass requires --material windows', refused.stderr)
        replay = run('--material', 'windows')
        self.assertEqual(replay.returncode, 2)
        self.assertIn('Browser options', replay.stderr)

    def test_follow_up_logo_check_is_independent_and_backward_compatible(self):
        self.assertTrue(compare(self.base, self.new)['passed'])
        for row in self.base + self.new:
            row['coverage']['settled'] = [dict(visible=100, displayed=95) for _ in range(5)]
        for row in self.new:
            row['coverage']['settled'][0]['displayed'] = 50
        result = compare(self.base, self.new)
        self.assertFalse(result['passed'])
        self.assertEqual(result['metrics']['settled_icon_pct']['candidate'], 86)
        self.new[0]['coverage']['settled'].pop()
        with self.assertRaises(ValueError):
            compare(self.base, self.new)

    def test_detect_peak_jump_p95_initial_layout_and_weighted_icon_coverage_drop(self):
        for row in self.new:
            row['peak']['private_MiB'] = 325
            row['initial_layout_ms'] = 260
            row['jump_samples_ms'][-2:] = [80, 88]
            row.update(jump_p95_ms=80, jump_max_ms=88)
            row['coverage']['jumps'][-1] = {'visible': 600, 'displayed': 370}
            for frame in row['coverage']['scroll']:
                frame['displayed'] = 90  # Exactly five percentage points lower.
        result = compare(self.base, self.new)
        self.assertEqual(set(result['regressions']), {'initial_layout_ms', 'jump_p95_ms',
                                                      'peak.private_MiB', 'jumps_icon_pct'})
        self.assertEqual(result['metrics']['jumps_icon_pct']['candidate'], 75)
        self.assertEqual(result['metrics']['scroll_icon_pct']['change_points'], -5)
        self.assertEqual(result['metrics']['scroll_icon_pct']['limit'], 90)

    def test_reject_mismatched_or_unverified_conditions(self):
        for key, value in [('material', 'modern'), ('material_scope', 'settings'), ('layout', 'strip'),
                           ('complex_wallpaper', False), ('sizes', {'m': 4998, 'widgets': 2})]:
            rows = deepcopy(self.new)
            rows[1]['scenario'][key] = value
            with self.subTest(key=key), self.assertRaises(ValueError):
                compare(self.base, rows)
        for change in [lambda r: r['scenario'].update(sizes={'m': 5}),
                       lambda r: r['scenario'].update(sizes={'full': 5000}),
                       lambda r: r['scenario'].update(sizes={'private sentinel': 5000}),
                       lambda r: r['scenario'].update(material='private sentinel'),
                       lambda r: r['peak'].update(uss_MiB=175),
                       lambda r: r['coverage']['jumps'].pop(),
                       lambda r: r['coverage']['scroll'][2].update(displayed=110),
                       lambda r: r['coverage']['scroll'][2].update(visible=0, displayed=0),
                       lambda r: r['jump_samples_ms'].pop(),
                       lambda r: r['frame_samples_ms'].pop(),
                       lambda r: r.update(frame_p95_ms=40),
                       lambda r: r.update(frame_mean_ms=80),
                       lambda r: r.update(jump_p95_ms=75),
                       lambda r: r.pop('initial_layout_ms')]:
            row = detailed()
            change(row)
            with self.subTest(change=change), self.assertRaises(ValueError):
                compare([row]*3, [row]*3)

    def test_no_icon_warmup_has_no_bitmap_coverage_gate(self):
        for row in self.base+self.new:
            del row['synthetic_icons'], row['coverage'], row['peak']['private_MiB']
            for phase in ('expanded_idle', 'after_25_jumps', 'after_gc', 'catalog_idle', 'closed'):
                del row[phase]['private_MiB']
        report = compare(self.base, self.new)
        self.assertTrue(report['passed'])
        self.assertNotIn('scroll_icon_pct', report['metrics'])
        self.assertNotIn('peak.private_MiB', report['metrics'])

    def test_collect_forwards_options_to_both_sides_and_rejects_ignored_overrides(self):
        with TemporaryDirectory() as folder:
            directory = Path(folder)
            (directory/'manifest.json').touch()
            book = directory/'book.html'
            book.touch()
            args = SimpleNamespace(book=book, baseline=[directory], candidate=[directory], runs=3,
                                   raw=True, warm_art=True, chromium=False, save_dir=None,
                                   layout='square', material='windows', complex_wallpaper=True)
            child = SimpleNamespace(returncode=0, stdout=json.dumps(detailed()))
            with patch('compare_tile_performance.subprocess.run', return_value=child) as launch:
                collect(args)
                self.assertEqual(launch.call_count, 6)
                for call in launch.call_args_list:
                    cmd = call.args[0]
                    self.assertIn('--complex-wallpaper', cmd)
                    self.assertNotIn('--glass', cmd)
                    self.assertEqual(cmd[cmd.index('--material')+1], 'windows')
                    self.assertEqual(cmd[cmd.index('--layout')+1], 'square')
                args.material = 'modern'
                with self.assertRaises(ValueError):
                    collect(args)
                args.glass = 'classic'
                for material in (None, 'modern'):
                    args.material = material
                    launch.reset_mock()
                    with self.assertRaisesRegex(ValueError, '--material windows'):
                        collect(args)
                    launch.assert_not_called()
                args.material = 'windows'
                with self.assertRaises(ValueError):
                    collect(args)  # The child ignored the request.
                row = deepcopy(self.new[0])
                row['scenario'].update(glass='clear', book_corners='soft')
                child.stdout = json.dumps(row)
                with self.assertRaises(ValueError):
                    collect(args)  # The child reported another WinUI mode.
                args.glass = 'clear'
                launch.reset_mock()
                collect(args)
                self.assertEqual(launch.call_count, 6)
                for call in launch.call_args_list:
                    cmd = call.args[0]
                    self.assertEqual(cmd[cmd.index('--glass')+1], 'clear')
                args.glass = None
                with self.assertRaises(ValueError):
                    collect(args)


if __name__ == '__main__':
    unittest.main()
