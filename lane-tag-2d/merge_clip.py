#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np

from dataset_gt_lane_aggregator import merge_overlapping_lane_instances


def clip_pixels_to_local(
    points_pixels: np.ndarray,
    u_min: float,
    v_max: float,
    meters_per_pixel: float,
) -> np.ndarray:
    x_local = u_min + points_pixels[:, 0] * meters_per_pixel
    y_local = v_max - points_pixels[:, 1] * meters_per_pixel
    return np.column_stack([x_local, y_local])


def clip_local_to_aligned(
    points_local: np.ndarray,
    origin_xy: np.ndarray,
    clip_rotation: np.ndarray,
) -> np.ndarray:
    return points_local @ clip_rotation + origin_xy


def clip_pixels_to_aligned_new_format(points_pixels: np.ndarray, clip_to_aligned: dict) -> np.ndarray:
    meters_per_pixel = float(clip_to_aligned.get('meters_per_pixel', 0.1))
    u_min = float(clip_to_aligned.get('u_min', clip_to_aligned.get('x_min', 0.0)))
    v_max = float(clip_to_aligned.get('v_max', clip_to_aligned.get('y_max', 0.0)))
    origin_xy = np.asarray(clip_to_aligned['origin_xy'], dtype=np.float64)
    clip_rotation = np.asarray(clip_to_aligned['rotation'], dtype=np.float64)
    points_local = clip_pixels_to_local(points_pixels, u_min, v_max, meters_per_pixel)
    return clip_local_to_aligned(points_local, origin_xy, clip_rotation)


def clip_pixels_to_aligned_old_format(points_pixels: np.ndarray, clip_to_aligned: dict) -> np.ndarray:
    meters_per_pixel = float(clip_to_aligned.get('meters_per_pixel', 0.1))
    x_min = float(clip_to_aligned['x_min'])
    y_max = float(clip_to_aligned['y_max'])
    x = x_min + points_pixels[:, 0] * meters_per_pixel
    y = y_max - points_pixels[:, 1] * meters_per_pixel
    return np.column_stack([x, y])


def clip_pixels_to_aligned(points_pixels: np.ndarray, clip_to_aligned: dict) -> np.ndarray:
    if 'origin_xy' in clip_to_aligned and 'rotation' in clip_to_aligned:
        return clip_pixels_to_aligned_new_format(points_pixels, clip_to_aligned)
    return clip_pixels_to_aligned_old_format(points_pixels, clip_to_aligned)


def aligned_to_full_bev_pixels(points_aligned: np.ndarray, full_map_view: dict) -> np.ndarray:
    meters_per_pixel = float(full_map_view['meters_per_pixel'])
    x_min = float(full_map_view.get('cropped_x_min', full_map_view.get('x_min', 0.0)))
    y_max = float(full_map_view.get('cropped_y_max', full_map_view.get('y_max', 0.0)))
    cols = (points_aligned[:, 0] - x_min) / meters_per_pixel
    rows = (y_max - points_aligned[:, 1]) / meters_per_pixel
    return np.column_stack([cols, rows])


def resolve_manifest_path(path_value: str, base_dir: Path) -> Path:
    path = Path(path_value)
    return path if path.is_absolute() else base_dir / path


def load_clip_lane_instances(clips_dir: Path):
    lane_lines = []
    aligned_map_to_world = None
    manifest = None
    manifest_path = clips_dir / 'clips_manifest.json'
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text())
        clip_metadata = {
            int(clip['clip_id']): clip
            for clip in manifest.get('clips', [])
        }
        lane_json_paths = [
            (int(clip['clip_id']), resolve_manifest_path(clip['directory'], clips_dir) / 'lanes.json')
            for clip in manifest.get('clips', [])
        ]
    else:
        clip_metadata = {}
        lane_json_paths = [(None, path) for path in sorted(clips_dir.glob('clip_*/lanes.json'))]
    used_lane_json_paths = []
    for manifest_clip_id, lane_json_path in lane_json_paths:
        if not lane_json_path.exists():
            continue
        used_lane_json_paths.append(lane_json_path)
        payload = json.loads(lane_json_path.read_text())
        transform = payload['clip_to_aligned_map']
        clip_id = int(payload.get('clip_id', manifest_clip_id if manifest_clip_id is not None else -1))
        clip_info = clip_metadata.get(clip_id)
        if aligned_map_to_world is None:
            aligned_map_to_world = payload.get('aligned_map_to_world')
        for lane in payload.get('lane_instances', []):
            points_image = np.asarray(lane.get('points_image', []), dtype=np.float64)
            if points_image.ndim != 2 or len(points_image) == 0 or points_image.shape[1] < 2:
                continue
            points_aligned_xy = clip_pixels_to_aligned(points_image[:, :2], transform)
            points_aligned = np.column_stack([
                points_aligned_xy,
                np.zeros(len(points_aligned_xy), dtype=np.float64),
            ])
            lane_line = {
                'instance_id': int(lane.get('instance_id', 0) or 0),
                'type': int(lane.get('type', 0) or 0),
                'color': int(lane.get('color', 0) or 0),
                'is_road_boundary': bool(lane.get('is_road_boundary', False)),
                'points': points_aligned,
                'source': 'dataset_gt',
                'render_mode': 'polyline',
            }
            if clip_info is not None:
                lane_line['clip_merge_source'] = {
                    'clip_id': clip_id,
                    'start_distance_meters': float(clip_info['start_distance_meters']),
                    'end_distance_meters': float(clip_info['end_distance_meters']),
                    'center_distance_meters': float(clip_info['center_distance_meters']),
                    'local_points': clip_pixels_to_local(
                        points_image[:, :2],
                        float(transform.get('u_min', transform.get('x_min', 0.0))),
                        float(transform.get('v_max', transform.get('y_max', 0.0))),
                        float(transform.get('meters_per_pixel', 0.1)),
                    ),
                    'points': points_aligned,
                }
            lane_lines.append(lane_line)
    return lane_lines, aligned_map_to_world, len(used_lane_json_paths), manifest


def aligned_points_to_world(points_aligned: np.ndarray, aligned_map_to_world):
    if aligned_map_to_world is None:
        return None
    start_xy = np.asarray(aligned_map_to_world['start_xy'], dtype=np.float64)
    rotation = np.asarray(aligned_map_to_world['rotation'], dtype=np.float64)
    world_xy = points_aligned[:, :2] @ rotation + start_xy
    if points_aligned.shape[1] >= 3:
        z_values = points_aligned[:, 2:3]
    else:
        z_values = np.zeros((len(points_aligned), 1), dtype=np.float64)
    return np.concatenate([world_xy, z_values], axis=1)


def main():
    ap = argparse.ArgumentParser(description='Merge clip lane instances back into complete lane lines in aligned-map coordinates.')
    ap.add_argument('--clips-dir', required=True, help='directory produced by gen_clip.py')
    ap.add_argument('--out', required=True, help='output json path')
    ap.add_argument(
        '--render-target',
        default='rgb_bev',
        help='which full_map_view to use for pixel coordinates (default: rgb_bev)',
    )
    ap.add_argument('--overlap-threshold', type=float, default=0.6, help='minimum point-overlap ratio within two clips shared longitudinal interval')
    args = ap.parse_args()

    clips_dir = Path(args.clips_dir)
    lane_lines, _aligned_map_to_world, clip_count, manifest = load_clip_lane_instances(clips_dir)
    merged_lane_lines = merge_overlapping_lane_instances(
        lane_lines,
        overlap_ratio_threshold=args.overlap_threshold,
    )
    full_map_view = None
    if manifest:
        full_map_views = manifest.get('full_map_views', {})
        full_map_view = full_map_views.get(args.render_target)

    output_lane_lines = []
    for lane_line in merged_lane_lines:
        points_pre_slice = np.asarray(lane_line['points'], dtype=np.float64)
        lane_payload = {
            'instance_id': int(lane_line.get('instance_id', 0) or 0),
            'type': int(lane_line.get('type', 0) or 0),
            'color': int(lane_line.get('color', 0) or 0),
            'is_road_boundary': bool(lane_line.get('is_road_boundary', False)),
            'point_count': len(points_pre_slice),
            'points_aligned': points_pre_slice[:, :2].tolist(),
        }
        if full_map_view is not None:
            lane_payload['points_pixels'] = aligned_to_full_bev_pixels(points_pre_slice[:, :2], full_map_view).tolist()
        output_lane_lines.append(lane_payload)

    output = {
        'clip_count': clip_count,
        'lane_instance_count': len(output_lane_lines),
        'coordinate_system': 'aligned_map',
        'lanelines': output_lane_lines,
    }
    if full_map_view is not None:
        output['full_map_view'] = full_map_view
        output['render_target'] = args.render_target
    if manifest is not None and 'aligned_map_to_world' in manifest:
        output['aligned_map_to_world'] = manifest['aligned_map_to_world']
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(output, ensure_ascii=False, indent=2))
    print(f'Saved merged clip lanes to: {out_path}')


if __name__ == '__main__':
    main()
