#!/usr/bin/env python3
"""Generate per-frame ego-coordinate HD map labels from merged clip lanes and curbs."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np


EPSILON = 1e-9


def load_json(path: Path) -> dict:
    return json.loads(path.read_text())


def transform_points(points_aligned: np.ndarray, global2ego: np.ndarray) -> np.ndarray:
    """Transform aligned-map XYZ points with a column-vector 4x4 matrix."""
    homogeneous = np.column_stack([points_aligned[:, :3], np.ones(len(points_aligned))])
    return (global2ego @ homogeneous.T).T[:, :3]


def clip_segment_to_forward_range(point_a: np.ndarray, point_b: np.ndarray, x_min: float, x_max: float):
    """Clip one 3D segment against the inclusive ego-x interval."""
    delta_x = float(point_b[0] - point_a[0])
    if abs(delta_x) < EPSILON:
        if x_min <= point_a[0] <= x_max:
            return point_a, point_b
        return None

    t0 = (x_min - point_a[0]) / delta_x
    t1 = (x_max - point_a[0]) / delta_x
    enter, exit = max(0.0, min(t0, t1)), min(1.0, max(t0, t1))
    if enter > exit:
        return None
    return point_a + enter * (point_b - point_a), point_a + exit * (point_b - point_a)


def append_point(points: list[np.ndarray], point: np.ndarray) -> None:
    """Append a point unless it duplicates the previous point."""
    if not points or np.linalg.norm(point - points[-1]) > EPSILON:
        points.append(point)


def clip_polyline_forward(points_ego: np.ndarray, x_min: float, x_max: float) -> list[np.ndarray]:
    """Return contiguous polyline pieces within the ego forward range."""
    pieces: list[np.ndarray] = []
    current: list[np.ndarray] = []
    for point_a, point_b in zip(points_ego[:-1], points_ego[1:]):
        clipped = clip_segment_to_forward_range(point_a, point_b, x_min, x_max)
        if clipped is None:
            if len(current) >= 2:
                pieces.append(np.asarray(current, dtype=np.float64))
            current = []
            continue
        clipped_a, clipped_b = clipped
        if current and np.linalg.norm(clipped_a - current[-1]) > EPSILON:
            if len(current) >= 2:
                pieces.append(np.asarray(current, dtype=np.float64))
            current = []
        append_point(current, clipped_a)
        append_point(current, clipped_b)
    if len(current) >= 2:
        pieces.append(np.asarray(current, dtype=np.float64))
    return pieces


def make_line_item(
    lane: dict,
    piece: np.ndarray,
    piece_index: int,
    output_instance_id: int,
) -> dict:
    """Create one clipped line item preserving all semantic attributes."""
    return {
        'instance_id': output_instance_id,
        'source_instance_id': int(lane.get('instance_id', 0) or 0),
        'piece_index': piece_index,
        'type': int(lane.get('type', 0) or 0),
        'class': lane.get('class'),
        'subclass': lane.get('subclass'),
        'color': lane.get('color'),
        'orientation': lane.get('orientation'),
        'legacy_color': int(lane.get('legacy_color', 0) or 0),
        'is_road_boundary': bool(lane.get('is_road_boundary', False)),
        'points': piece.tolist(),
    }


def process_lines(
    lines: list[dict],
    global2ego: np.ndarray,
    x_min: float,
    x_max: float,
) -> tuple[list[dict], dict[int, list[int]]]:
    """Transform and clip one category (lanes or curbs) to ego frame.

    Returns the list of line items and a mapping from source_instance_id to
    per-frame instance_ids for that category.
    """
    output: list[dict] = []
    source_to_instance_ids: dict[int, list[int]] = {}
    output_instance_id = 1
    for lane in lines:
        source_instance_id = int(lane.get('instance_id', 0) or 0)
        points_aligned = np.asarray(lane.get('points_aligned', []), dtype=np.float64)
        if points_aligned.ndim != 2 or len(points_aligned) < 2 or points_aligned.shape[1] < 2:
            continue
        if points_aligned.shape[1] == 2:
            points_aligned = np.column_stack([points_aligned, np.zeros(len(points_aligned))])
        points_ego = transform_points(points_aligned, global2ego)
        for piece_index, piece in enumerate(clip_polyline_forward(points_ego, x_min, x_max)):
            output.append(make_line_item(lane, piece, piece_index, output_instance_id))
            source_to_instance_ids.setdefault(source_instance_id, []).append(output_instance_id)
            output_instance_id += 1
    return output, source_to_instance_ids


def build_frame_groups(
    merged_groups: list[dict],
    source_to_instance_ids: dict[int, list[int]],
) -> list[dict]:
    """Map merged group line_ids (source_instance_id) to per-frame instance_ids."""
    frame_groups = []
    for group in merged_groups:
        group_id = int(group.get('group_id', 0) or 0)
        group_type = str(group.get('type', ''))
        line_ids = []
        for source_id in group.get('line_ids', []):
            source_id = int(source_id)
            if source_id in source_to_instance_ids:
                line_ids.extend(source_to_instance_ids[source_id])
        if not line_ids:
            continue
        frame_groups.append({
            'group_id': group_id,
            'type': group_type,
            'line_ids': sorted(set(line_ids)),
            'source_group_ids': list(group.get('source_group_ids', [])),
        })
    return frame_groups


def make_frame_payload(
    frame: dict,
    lanes: list[dict],
    curbs: list[dict],
    lane_groups: list[dict],
    curb_groups: list[dict],
    x_min: float,
    x_max: float,
) -> dict:
    """Create one V3 GT JSON payload in the source frame's ego coordinates."""
    global2ego = np.asarray(frame['global2ego'], dtype=np.float64)
    lanelines, lane_source_to_ids = process_lines(lanes, global2ego, x_min, x_max)
    curblines, curb_source_to_ids = process_lines(curbs, global2ego, x_min, x_max)
    frame_lane_groups = build_frame_groups(lane_groups, lane_source_to_ids)
    frame_curb_groups = build_frame_groups(curb_groups, curb_source_to_ids)

    return {
        'coordinate_system': 'ego',
        'global_coordinate_system': 'aligned_map',
        'forward_range_meters': [float(x_min), float(x_max)],
        'frame': {
            'selected_pose_index': frame.get('selected_pose_index'),
            'sampled_traj_index': frame.get('sampled_traj_index'),
            'frame_file': frame.get('frame_file'),
            'camera_file': frame.get('camera_file'),
            'ts': frame.get('ts'),
        },
        'global2ego_convention': 'column_vector: ego_xyz_h = global2ego @ aligned_map_xyz_h',
        'global2ego': frame['global2ego'],
        'lanelines': lanelines,
        'curblines': curblines,
        'lane_group': frame_lane_groups,
        'curb_group': frame_curb_groups,
        'meta': {
            'source': 'merged_lanes_v2',
            'is_in_tunnel': False,
        },
    }


def output_filename(frame: dict) -> str:
    frame_file = frame.get('frame_file')
    if frame_file:
        return Path(frame_file).name
    pose_index = frame.get('selected_pose_index')
    if pose_index is None:
        raise ValueError('frame_global2ego record has neither frame_file nor selected_pose_index')
    return f'{int(pose_index):06d}.json'


def main() -> None:
    parser = argparse.ArgumentParser(
        description='Convert merged aligned-map lanes and curbs to ego-frame GT_HDMAP_V3 JSON labels.',
    )
    parser.add_argument('--clips-dir', required=True, help='clips_200x100 directory; used to resolve the default V3 output directory')
    parser.add_argument('--merged-json', required=True, help='merged_lanes_v2.json produced by merge_clip_2.py')
    parser.add_argument('--outdir', default='', help='output directory; defaults to <clips-dir>/../GT_HDMAP_V3')
    parser.add_argument('--forward-min', type=float, default=0.0, help='minimum retained ego x in meters')
    parser.add_argument('--forward-max', type=float, default=150.0, help='maximum retained ego x in meters')
    parser.add_argument('--target', default='both', choices=['lanes', 'curbs', 'both'], help='generate lanes, curbs, or both')
    parser.add_argument('--overwrite', action='store_true', help='allow overwriting existing per-frame JSON files')
    args = parser.parse_args()

    if args.forward_max <= args.forward_min:
        raise ValueError('--forward-max must be greater than --forward-min')

    clips_dir = Path(args.clips_dir)
    merged_path = Path(args.merged_json)
    output_dir = Path(args.outdir) if args.outdir else clips_dir.parent / 'GT_HDMAP_V3'
    merged = load_json(merged_path)

    lanes = merged.get('lanelines', []) if args.target in ('lanes', 'both') else []
    curbs = merged.get('curblines', []) if args.target in ('curbs', 'both') else []
    lane_groups = merged.get('lane_group', []) if args.target in ('lanes', 'both') else []
    curb_groups = merged.get('curb_group', []) if args.target in ('curbs', 'both') else []
    frames = merged.get('frame_global2ego', [])
    if not frames:
        raise ValueError('merged JSON has no frame_global2ego records; rerun merge_clip_2.py first')

    output_dir.mkdir(parents=True, exist_ok=True)
    written = 0
    total_lanes = 0
    total_curbs = 0
    total_lane_groups = 0
    total_curb_groups = 0
    for frame in frames:
        output_path = output_dir / output_filename(frame)
        if output_path.exists() and not args.overwrite:
            raise FileExistsError(f'output already exists: {output_path}; use --overwrite to replace it')
        payload = make_frame_payload(frame, lanes, curbs, lane_groups, curb_groups, args.forward_min, args.forward_max)
        output_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2))
        written += 1
        total_lanes += len(payload['lanelines'])
        total_curbs += len(payload['curblines'])
        total_lane_groups += len(payload['lane_group'])
        total_curb_groups += len(payload['curb_group'])

    manifest = {
        'format': 'GT_HDMAP_V3',
        'coordinate_system': 'ego',
        'global_coordinate_system': 'aligned_map',
        'forward_range_meters': [float(args.forward_min), float(args.forward_max)],
        'source_merged_json': str(merged_path),
        'target': args.target,
        'frame_count': written,
        'total_frame_lanelines': total_lanes,
        'total_frame_curblines': total_curbs,
        'total_frame_lane_groups': total_lane_groups,
        'total_frame_curb_groups': total_curb_groups,
    }
    (output_dir / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2))
    print(f'Saved {written} frame labels with {total_lanes} lane pieces, {total_curbs} curb pieces, {total_lane_groups} lane groups, and {total_curb_groups} curb groups to: {output_dir}')


if __name__ == '__main__':
    main()
