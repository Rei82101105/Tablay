"""Compare isolated offline tile runs on one machine, or recheck saved JSON samples.

Use BOOK --baseline OLD_BUILD --candidate NEW_BUILD to run interleaved browser tests.
Use --synthetic in place of BOOK to generate a fixed, anonymous workload.
Omit BOOK and pass lists of JSON files to --baseline and --candidate to replay them.
Exit 0 for a pass, 1 for a regression, 2 for an invalid or incomplete comparison.
"""
import argparse
import json
import math
import statistics
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from tile_fixture import FIXTURE, generate, verify_fixture


LAYOUTS = {'current': None, 'square': 'm', 'strip': 'strip', 'full': 'full'}
GLASS_MODES = ('classic', 'clear')
# Reports from earlier builds are still comparable within their own mode.
REPLAY_GLASS_MODES = (*GLASS_MODES, 'frost', 'liquid')


def scenario_values(scenario, pins):
    """Only compare like-for-like settings. Legacy builds style the settings panel alone."""
    material, layout = scenario['material'], scenario['layout']
    wallpaper, sizes = scenario['complex_wallpaper'], scenario['sizes']
    if (material not in ('modern', 'windows') or layout not in LAYOUTS or type(wallpaper) is not bool
            or scenario['material_scope'] not in ('settings', 'global')):
        raise ValueError('Invalid material, layout or wallpaper mode')
    if (not isinstance(sizes, dict) or set(sizes) - {'s', 'm', 'w', 'l', 'short', 'strip', 'full', 'widgets'}
            or any(type(n) is not int or n <= 0 for n in sizes.values()) or sum(sizes.values()) != pins):
        raise ValueError('Inconsistent tile size counts')
    sites = pins - sizes.get('widgets', 0)
    if not sites or (layout != 'current' and sizes.get(LAYOUTS[layout]) != sites):
        raise ValueError('Actual site tile sizes do not match the requested layout')
    workload = dict(material=material, layout=layout, complex_wallpaper=wallpaper, sizes=sizes)
    # Older reports have neither field. An explicit classic run also changes
    # the corners and must stay distinct from an unverified default.
    if 'glass' in scenario or 'book_corners' in scenario:
        if (material != 'windows' or scenario['material_scope'] != 'global'
                or scenario.get('glass') not in REPLAY_GLASS_MODES or scenario.get('book_corners') != 'soft'):
            raise ValueError('Expected a verified WinUI glass effect with soft tile corners')
        workload.update(glass=scenario['glass'], book_corners='soft')
    return workload


def icon_samples(run):
    cleaned = {}
    checks = [('jumps', 5), ('scroll', 4)]
    if 'settled' in run['coverage']:
        checks.append(('settled', 5))
    for key, count in checks:
        samples = run['coverage'][key]
        if not isinstance(samples, list) or len(samples) != count:
            raise ValueError('Incomplete icon coverage samples')
        cleaned[key] = []
        for sample in samples:
            seen, shown = sample['visible'], sample['displayed']
            if type(seen) is not int or type(shown) is not int or not (0 <= shown <= seen and seen > 0):
                raise ValueError('Invalid visible or displayed icon count')
            cleaned[key].append(dict(visible=seen, displayed=shown))
    return cleaned


def raw_samples(run):
    """Copy only numeric samples checked by sample_values, never arbitrary fixture metadata."""
    data = {'reopens_ms': run['reopens_ms'], 'rename_ms': run['edits']['rename_ms'],
            'undo_ms': run['edits']['undo_ms']}
    if 'scenario' in run:
        data['jump_samples_ms'] = run['jump_samples_ms']
        data['frame_samples_ms'] = run['frame_samples_ms']
        if 'synthetic_icons' in run:
            data['coverage'] = icon_samples(run)
    return data


def sample_values(run, strict=False):
    """Keep only aggregate fields, validating counts and per-run medians before pooling."""
    try:
        imported = run['import']
        counts = {key: imported[key] for key in ('links', 'added', 'duplicates')}
        counts['total_pins'] = run['total_pins']
        if 'synthetic_icons' in run:
            counts['synthetic_icons'] = run['synthetic_icons']
        if any(type(n) is not int or n < (0 if key == 'duplicates' else 1) for key, n in counts.items()):
            raise ValueError('Expected nonempty, integer workload counts')
        if (type(imported['raw']) is not bool or type(run['closed']['mounted']) is not int
                or run['closed']['mounted'] != 0):
            raise ValueError('Invalid import mode or tiles left mounted after closing')
        if run['channel'] not in ('msedge', 'chromium'):
            raise ValueError('Unknown browser channel')
        for key in ('version', 'browser'):
            if not isinstance(run[key], str) or not all(part.isdecimal() for part in run[key].split('.')):
                raise ValueError('Expected browser and build versions')
        workload = dict(counts, raw=imported['raw'], channel=run['channel'], browser=run['browser'])
        metrics = {key: run[key] for key in ('expanded_ms', 'jump_median_ms', 'frame_p95_ms', 'reload_ms')}

        def positive(n):
            return type(n) in (int, float) and math.isfinite(n) and n > 0

        detailed = 'scenario' in run
        if strict and (not detailed or 'synthetic_icons' not in run):
            raise ValueError('Strict checks require complete --edits and --warm-art measurements')
        for key in ('initial_layout_ms', 'frame_mean_ms', 'jump_max_ms', 'catalog_ms'):
            if detailed or key in run:
                metrics[key] = run[key]
        if detailed or 'ms' in imported:
            metrics['import_ms'] = imported['ms']
        if detailed:
            workload.update(scenario_values(run['scenario'], counts['total_pins']))
            jumps = run['jump_samples_ms']
            if (not isinstance(jumps, list) or len(jumps) != 25 or not all(map(positive, jumps))
                    or statistics.median(jumps) != run['jump_median_ms'] or max(jumps) != run['jump_max_ms']
                    or sorted(jumps)[23] != run['jump_p95_ms']):
                raise ValueError('Incomplete jump samples or inconsistent jump statistics')
            metrics['jump_p95_ms'] = run['jump_p95_ms']
            frames = run['frame_samples_ms']
            # Individual intervals were rounded to tenths after computing the mean.
            if (not isinstance(frames, list) or len(frames) != 120 or not all(map(positive, frames))
                    or sorted(frames)[113] != run['frame_p95_ms']
                    or abs(statistics.mean(frames)-run['frame_mean_ms']) > 0.100001):
                raise ValueError('Incomplete frame samples or inconsistent frame statistics')
        for key, samples, count, data in [('reopen', 'reopens_ms', 3, run),
                                          ('rename', 'rename_ms', 5, run['edits']),
                                          ('undo', 'undo_ms', 5, run['edits'])]:
            values = data[samples]
            label = key+'_median_ms'
            if (not isinstance(values, list) or len(values) != count or not all(map(positive, values))
                    or statistics.median(values) != data[label]):
                raise ValueError('Incomplete samples or inconsistent median for '+key)
            metrics[label] = data[label]
        private = 'private_MiB' in run['expanded_idle']
        phases = ['expanded_idle', 'after_gc', 'closed']
        if detailed:
            phases += ['after_25_jumps', 'catalog_idle', 'peak']
        for phase in phases:
            metrics[phase+'.uss_MiB'] = run[phase]['uss_MiB']
            if private != ('private_MiB' in run[phase]):
                raise ValueError('Incomplete private memory measurements')
            if private:
                metrics[phase+'.private_MiB'] = run[phase]['private_MiB']
        if not all(map(positive, metrics.values())):
            raise ValueError('Expected finite, positive memory and timing measurements')
        if detailed:
            for field in ('uss_MiB', 'private_MiB') if private else ('uss_MiB',):
                if any(run[phase][field] > run['peak'][field] for phase in phases):
                    raise ValueError('Reported peak is smaller than a recorded memory sample')
            if 'synthetic_icons' in run:
                for key, samples in icon_samples(run).items():
                    seen = sum(s['visible'] for s in samples)
                    shown = sum(s['displayed'] for s in samples)
                    metrics[key+'_icon_pct'] = round(100 * shown / seen, 4)
        if 'fixture' in run:
            workload['fixture'] = run['fixture']
            verify_fixture(workload)
        return workload, metrics
    except (KeyError, TypeError, OverflowError) as error:
        raise ValueError('Incomplete sample. Use the short benchmark with --edits') from error


def check_tolerances(timing_pct, memory_pct):
    if not all(math.isfinite(x) and x >= 0 for x in (timing_pct, memory_pct)):
        raise ValueError('Tolerances must be finite, non-negative percentages')


def upper_bound(value, percent, floor):
    # Do not fail an exact decimal boundary such as 40.4 + 16.7 == 57.1.
    return round(value + max(floor, value * percent / 100), 6)


def compare(baseline, candidate, timing_pct=20, memory_pct=15, *, strict=False):
    if len(baseline) != len(candidate) or len(baseline) < 3:
        raise ValueError('Expected equal numbers of runs, at least three per build')
    check_tolerances(timing_pct, memory_pct)
    workload, reference = sample_values(baseline[0], strict)
    groups, scopes, samples = [], {}, {}
    for side, runs in [('baseline', baseline), ('candidate', candidate)]:
        rows = []
        for run in runs:
            details, values = sample_values(run, strict)
            if (details != workload or values.keys() != reference.keys() or
                    run['version'] != runs[0]['version']):
                raise ValueError('Workload, browser, memory fields or build version changed between runs')
            if 'scenario' in run:
                scope = run['scenario']['material_scope']
                if scopes.setdefault(side, scope) != scope:
                    raise ValueError('Material scope changed within the same build')
            rows.append(values)
        groups.append(rows)
        samples[side] = [raw_samples(run) for run in runs]
    metrics, regressions, fluctuations = {}, [], []
    required = math.ceil(len(baseline)*0.75)
    for key in reference:
        before, after = ([row[key] for row in rows] for rows in groups)
        old, new = statistics.median(before), statistics.median(after)
        if key.endswith('_icon_pct'):
            if strict and old <= 0:
                raise ValueError('No usable baseline icon coverage')
            limit = max(0, round(old - 5, 4))
            over = sum(b < round(a - 5, 4) for a, b in zip(before, after))
            failed = new < limit
            change = {'change_points': round(new-old, 2)}
        else:
            # Require both a percentage change and an absolute change. One frame
            # of scheduling noise is significant for a short two-frame action.
            percent, floor = (memory_pct, 12) if key.endswith('_MiB') else (timing_pct, 16.7)
            limit = upper_bound(old, percent, floor)
            over = sum(b > upper_bound(a, percent, floor) for a, b in zip(before, after))
            failed = new > limit
            change = {'change_pct': round(100*(new-old)/old, 1)}
        # A slow process launch can skew independent medians. Confirm on
        # contemporaneous pairs, preserving all results and the same limits.
        if failed:
            (regressions if over >= required else fluctuations).append(key)
        metrics[key] = {'baseline': old, 'candidate': new, 'limit': limit,
                        'baseline_runs': before, 'candidate_runs': after, **change,
                        'over_limit_pairs': over, 'passed': not failed if strict else key not in regressions}
    return {'passed': all(metric['passed'] for metric in metrics.values()), 'strict': strict,
            'runs': len(baseline), 'required_pairs': required,
            'regressions': regressions, 'fluctuations': fluctuations,
            'baseline': baseline[0]['version'], 'candidate': candidate[0]['version'],
            'workload': workload, 'material_scope': scopes, 'metrics': metrics, 'samples': samples}


def collect(args):
    if getattr(args, 'glass', None) is not None and args.material != 'windows':
        raise ValueError('--glass requires --material windows')
    if not getattr(args, 'synthetic', False):
        return collect_book(args, args.book)
    if args.book is not None:
        raise ValueError('Use either a local HTML file or --synthetic')
    with TemporaryDirectory(prefix='tablay-tiles-') as folder:
        book = Path(folder) / 'mixed.html'
        book.write_bytes(generate().encode('utf-8'))
        return collect_book(args, book, synthetic=True)


def collect_book(args, book, synthetic=False):
    if len(args.baseline) != 1 or len(args.candidate) != 1 or not book or not book.is_file():
        raise ValueError('Expected one local HTML file and two unpacked Full builds')
    builds = {'baseline': args.baseline[0], 'candidate': args.candidate[0]}
    if not all((root/'manifest.json').is_file() for root in builds.values()):
        raise ValueError('Expected two unpacked Full builds')
    runs = args.runs if args.runs is not None else 3
    if runs < 3:
        raise ValueError('At least three runs per build are required')
    if args.save_dir:
        args.save_dir.mkdir(parents=True, exist_ok=False)
    script = Path(__file__).with_name('tile_performance.py')
    command = [sys.executable, '-B', '-X', 'utf8', script, book, '--edits']
    for flag in ('raw', 'warm_art', 'chromium', 'complex_wallpaper'):
        if getattr(args, flag):
            command.append('--'+flag.replace('_', '-'))
    if args.material:
        command += ['--material', args.material]
    glass = getattr(args, 'glass', None)
    if glass is not None:
        command += ['--glass', glass]
    command += ['--layout', args.layout]
    samples = {'baseline': [], 'candidate': []}
    for i in range(runs):
        for side in (builds if i % 2 == 0 else reversed(builds)):
            print(f'{side} {i+1}/{runs}', file=sys.stderr, flush=True)
            child = subprocess.run([*command, '--build', builds[side]], capture_output=True,
                                   encoding='utf-8', timeout=300)
            # A browser error or a Playwright log may include bookmark data.
            if child.returncode:
                raise ValueError(f'{side} run {i+1} failed. Check the build and fixture with --edits')
            sample = json.loads(child.stdout)
            if not isinstance(sample, dict):
                raise ValueError('Invalid benchmark output')
            if synthetic:
                sample['fixture'] = FIXTURE
            workload, _ = sample_values(sample, getattr(args, 'strict', False))
            if (workload.get('layout') != args.layout or workload['complex_wallpaper'] != args.complex_wallpaper
                    or (args.material and workload['material'] != args.material)
                    or workload.get('glass') != glass
                    or workload['raw'] != args.raw or ('synthetic_icons' in workload) != args.warm_art
                    or workload['channel'] != ('chromium' if args.chromium else 'msedge')):
                raise ValueError('Actual benchmark settings differ from the requested options')
            samples[side].append(sample)
            if args.save_dir:
                with (args.save_dir/f'{side}-{i+1}.json').open('x', encoding='utf-8') as out:
                    json.dump(sample, out, indent=2)
    return samples['baseline'], samples['candidate']


def print_summary(result):
    """Keep stdout machine-readable and disclose only validated aggregates."""
    w = result['workload']
    mode = '严格' if result['strict'] else '配对'
    status = '通过' if result['passed'] else '未通过'
    print(f"{mode}检查{status}  {result['baseline']} → {result['candidate']}  "
          f"{result['runs']} 对  {w['links']} 条链接  {w['total_pins']} 枚磁贴", file=sys.stderr)
    if 'glass' in w:
        print(f"WinUI  柔圆卡片  {w['glass']}", file=sys.stderr)
    print('指标  基线 → 新版  限值  超限对数  结果', file=sys.stderr)
    for key, metric in result['metrics'].items():
        coverage = key.endswith('_icon_pct')
        unit = '%' if coverage else ' MiB' if key.endswith('_MiB') else ' ms'
        direction = '≥' if coverage else '≤'
        label = '回退' if key in result['regressions'] else '波动' if key in result['fluctuations'] else '通过'
        print(f"{key}  {metric['baseline']:g} → {metric['candidate']:g}{unit}  "
              f"{direction}{metric['limit']:g}{unit}  {metric['over_limit_pairs']}/{result['runs']}  {label}",
              file=sys.stderr)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('book', nargs='?', type=Path)
    parser.add_argument('--synthetic', action='store_true', help='Use the built-in 5000-link offline fixture')
    parser.add_argument('--strict', action='store_true', help='Require icon coverage and fail any over-limit median')
    parser.add_argument('--summary', action='store_true', help='Write a readable comparison table to stderr')
    parser.add_argument('--baseline', nargs='+', type=Path, required=True)
    parser.add_argument('--candidate', nargs='+', type=Path, required=True)
    parser.add_argument('--runs', type=int, help='Paired runs per build, minimum and default 3')
    parser.add_argument('--save-dir', type=Path, help='New directory for individual aggregate JSON reports')
    parser.add_argument('--raw', action='store_true')
    parser.add_argument('--warm-art', action='store_true')
    parser.add_argument('--chromium', action='store_true')
    parser.add_argument('--material', choices=['modern', 'windows'], help='Set and verify the same material on both builds')
    parser.add_argument('--glass', choices=GLASS_MODES,
                        help='Test the same soft cards and glass effect on both builds. Requires --material windows')
    parser.add_argument('--layout', choices=LAYOUTS, default='current', help='Apply the same batch layout to both builds')
    parser.add_argument('--complex-wallpaper', action='store_true', help='Apply a deterministic local PNG to both builds')
    parser.add_argument('--timing-pct', type=float, default=20)
    parser.add_argument('--memory-pct', type=float, default=15)
    args = parser.parse_args()
    try:
        if args.book or args.synthetic:
            if args.strict:
                args.warm_art = True
            check_tolerances(args.timing_pct, args.memory_pct)
            baseline, candidate = collect(args)
        else:
            if (args.save_dir or args.runs is not None or args.raw or args.warm_art or args.chromium
                    or args.material or args.glass or args.layout != 'current' or args.complex_wallpaper):
                parser.error('Browser options require a local HTML file')
            reports = args.baseline + args.candidate
            if len({p.resolve() for p in reports}) != len(reports):
                raise ValueError('Each report may be used only once')
            baseline, candidate = ([json.loads(p.read_text(encoding='utf-8-sig')) for p in paths]
                                   for paths in (args.baseline, args.candidate))
        result = compare(baseline, candidate, args.timing_pct, args.memory_pct, strict=args.strict)
    except (OSError, UnicodeError, json.JSONDecodeError, subprocess.TimeoutExpired):
        parser.error('Could not read or create reports, or a browser run timed out')
    except ValueError as error:
        parser.error(str(error))
    if args.summary:
        print_summary(result)
    print(json.dumps(result, indent=2))
    return 0 if result['passed'] else 1


if __name__ == '__main__':
    sys.exit(main())
