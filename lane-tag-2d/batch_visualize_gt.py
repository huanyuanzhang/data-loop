#!/usr/bin/env python3
"""Batch visualize GT_HDMAP_V3 frames to a video."""
import argparse
import glob
import json
import os
import subprocess
from multiprocessing import Pool
from pathlib import Path

PYTHON = os.environ.get('PYTHON_BIN', 'python3')
SCRIPT = str(Path(__file__).resolve().with_name('visualize_gt_hdmap_v3.py'))
DEFAULT_WORKERS = 8
DEFAULT_FPS = 10
DEFAULT_CRF = 25


def parse_args():
    parser = argparse.ArgumentParser(description='Batch visualize GT_HDMAP_V3 frames to a video.')
    parser.add_argument('--dataset-root', required=True, help='dataset root directory containing GT_HDMAP_V3 and front_wide_camera')
    parser.add_argument('--workers', type=int, default=DEFAULT_WORKERS, help='number of parallel workers')
    parser.add_argument('--fps', type=int, default=DEFAULT_FPS, help='output video frame rate')
    parser.add_argument('--crf', type=int, default=DEFAULT_CRF, help='H.264 CRF quality (lower is better/larger; 18-28 typical)')
    parser.add_argument('--keep-pngs', action='store_true', help='keep intermediate per-frame PNGs after encoding')
    return parser.parse_args()


def camera_path_for_gt(dataset_root: Path, gt_path: Path) -> Path | None:
    """Return the front_wide_camera image path for a GT JSON, or None if unavailable."""
    payload = json.loads(gt_path.read_text())
    camera_file = payload.get('frame', {}).get('camera_file')
    if camera_file:
        camera_path = Path(camera_file)
        return camera_path if camera_path.is_absolute() else dataset_root / camera_path
    frame_file = payload.get('frame', {}).get('frame_file')
    if not frame_file:
        return None
    frame_path = dataset_root / frame_file
    if not frame_path.exists():
        return None
    frame = json.loads(frame_path.read_text())
    sensors = frame.get('sensors', {})
    camera_name = sensors.get('front_wide_camera')
    if not camera_name:
        return None
    return dataset_root / 'front_wide_camera' / camera_name


def process(args_tuple):
    python, script, dataset_root, json_path, output_path = args_tuple
    cmd = [
        python, script, 'single_gt',
        '--dataset-root', dataset_root,
        '--gt-json', json_path,
        '--out', output_path,
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        return os.path.basename(json_path), False, result.stderr or result.stdout
    return os.path.basename(json_path), True, ''


def main():
    args = parse_args()
    dataset_root = Path(args.dataset_root)
    input_dir = dataset_root / 'GT_HDMAP_V3'
    output_dir = dataset_root / 'GT_HDMAP_V3_vis'
    output_dir.mkdir(parents=True, exist_ok=True)
    output_video = dataset_root / (dataset_root.name + '.mp4')

    json_paths = sorted(
        Path(p) for p in glob.glob(str(input_dir / '*.json'))
        if os.path.basename(p) != 'manifest.json'
    )
    valid = []
    for p in json_paths:
        cp = camera_path_for_gt(dataset_root, p)
        if cp and cp.exists():
            valid.append(p)
        else:
            print(f'SKIP (no camera): {p.name}')
    print(f'Found {len(valid)} GT JSON files to visualize')

    pool_args = [
        (PYTHON, SCRIPT, str(dataset_root), str(p), str(output_dir / (p.stem + '.png')))
        for p in valid
    ]

    successes = 0
    failures = 0
    with Pool(args.workers) as pool:
        for basename, ok, msg in pool.imap_unordered(process, pool_args):
            if ok:
                successes += 1
            else:
                failures += 1
                print(f'FAIL {basename}: {msg}')

    if successes == 0:
        print('No frames rendered; skip video encoding.')
        return

    ffmpeg_cmd = [
        'ffmpeg', '-y',
        '-framerate', str(args.fps),
        '-pattern_type', 'glob',
        '-i', str(output_dir / '*.png'),
        '-pix_fmt', 'yuv420p',
        '-crf', str(args.crf),
        '-preset', 'medium',
        '-c:v', 'libx264',
        '-movflags', '+faststart',
        str(output_video),
    ]
    print(f'Encoding video: {output_video}')
    result = subprocess.run(ffmpeg_cmd, capture_output=True, text=True)
    if result.returncode != 0:
        print(f'ffmpeg failed: {result.stderr}')
        return

    print(f'Video saved: {output_video}')
    if not args.keep_pngs:
        for p in output_dir.glob('*.png'):
            p.unlink()
        print(f'Removed intermediate PNGs from {output_dir}')

    print(f'Done: {successes} succeeded, {failures} failed out of {len(valid)}')


if __name__ == '__main__':
    main()
