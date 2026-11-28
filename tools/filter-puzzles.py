#!/usr/bin/env python3
"""Build the puzzle candidate file from a Lichess puzzle CSV export."""
import argparse
import csv
import gzip
import json
import shutil
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent


def open_csv(path):
    if path.suffix == '.zst':
        if not shutil.which('zstd'):
            raise RuntimeError('zstd is required for .zst input (install zstd or pass an uncompressed .csv)')
        proc = subprocess.Popen(
            ['zstd', '-dc', str(path)],
            stdout=subprocess.PIPE,
            text=True,
            encoding='utf-8',
        )
        return proc, proc.stdout
    if path.suffix == '.gz':
        return None, gzip.open(path, 'rt', encoding='utf-8', newline='')
    return None, path.open('r', encoding='utf-8', newline='')


def main():
    parser = argparse.ArgumentParser(description='Filter Lichess puzzles into game candidates.')
    parser.add_argument(
        '--input', '-i',
        default=str(HERE / 'lichess_puzzles.csv.zst'),
        help='Lichess puzzle CSV, optionally .zst or .gz (default: tools/lichess_puzzles.csv.zst)',
    )
    parser.add_argument(
        '--output', '-o',
        default=str(HERE / 'puzzle_candidates.json'),
        help='output JSON (default: tools/puzzle_candidates.json)',
    )
    args = parser.parse_args()

    path = Path(args.input)
    if not path.is_file():
        parser.error(
            'input file not found: %s\n'
            'Download the Lichess puzzle database (CC0) and pass it with --input, '
            'or use node tools/validate-puzzles.js to validate the built-in set.' % path
        )

    proc = None
    stream = None
    try:
        proc, stream = open_csv(path)
        reader = csv.DictReader(stream)
        buckets = defaultdict(list)
        seen = set()
        total = 0
        for row in reader:
            total += 1
            try:
                rating = int(row['Rating'])
                pop = int(row['Popularity'])
                plays = int(row['NbPlays'])
                moves = row['Moves'].split()
                themes = set(row['Themes'].split())
                fen = row['FEN']
            except Exception:
                continue
            if pop < 88 or plays < 800:
                continue
            key = fen
            if key in seen:
                continue
            base = {
                'id': row['PuzzleId'],
                'fen': fen,
                'moves': moves,
                'rating': rating,
                'themes': sorted(themes),
                'popularity': pop,
                'plays': plays,
            }
            if 'mateIn1' in themes and len(moves) == 2 and 350 <= rating <= 1050:
                buckets['mate1'].append(base)
            elif 'mateIn2' in themes and len(moves) == 4 and 650 <= rating <= 1400:
                buckets['mate2'].append(base)
            elif (themes & {'fork', 'pin', 'skewer', 'discoveredAttack', 'doubleCheck', 'attraction', 'deflection'}) and not (themes & {'mate', 'mateIn1', 'mateIn2'}) and 3 <= len(moves) <= 7 and 650 <= rating <= 1550:
                buckets['tactics'].append(base)
            elif 'endgame' in themes and 3 <= len(moves) <= 7 and 650 <= rating <= 1600 and not (themes & {'mate', 'mateIn1', 'mateIn2'}):
                buckets['endgame'].append(base)

        targets = {'mate1': 650, 'mate2': 1050, 'tactics': 1100, 'endgame': 1150}
        out = {}
        for k, items in buckets.items():
            items.sort(key=lambda x: x['rating'])
            picked = []
            seen_sig = set()
            for it in items:
                sig = (it['moves'][0], it['moves'][1] if len(it['moves']) > 1 else '', it['rating'] // 150)
                if sig in seen_sig:
                    continue
                seen_sig.add(sig)
                picked.append(it)
            if len(picked) > 40:
                step = len(picked) / 40
                picked = [picked[int(i * step)] for i in range(40)]
            picked.sort(key=lambda x: abs(x['rating'] - targets[k]))
            out[k] = picked[:30]
            print(k, 'candidates', len(items), 'picked', len(out[k]), file=sys.stderr)

        output = Path(args.output)
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding='utf-8')
        print('rows', total, 'wrote', output, file=sys.stderr)
    finally:
        if stream is not None:
            stream.close()
        if proc is not None:
            proc.wait()


if __name__ == '__main__':
    main()
