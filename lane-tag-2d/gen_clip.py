#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import cv2
import numpy as np

from bev_mapping import (
    BEV_METERS_PER_PIXEL,
    align_world_xy,
    build_bev_alignment,
    build_complete_map_data,
    crop_nonempty_bev,
    draw_trajectory_on_bev,
    get_world_pose,
    make_path_relative,
    make_source_frames_relative,
    rasterize_color_points,
)


CLIP_LENGTH_METERS = 200.0
CLIP_HEIGHT_METERS = 100.0
CLIP_OVERLAP_METERS = 10.0


def interpolate_polyline_xy(points_xy: np.ndarray, cumulative_distances: np.ndarray, distance_meters: float) -> np.ndarray:
    if len(points_xy) == 0:
        return np.zeros(2, dtype=np.float64)
    if len(points_xy) == 1 or len(cumulative_distances) <= 1:
        return points_xy[0].astype(np.float64, copy=True)

    clamped_distance = float(np.clip(distance_meters, cumulative_distances[0], cumulative_distances[-1]))
    right_index = int(np.searchsorted(cumulative_distances, clamped_distance, side='right'))
    if right_index <= 0:
        return points_xy[0].astype(np.float64, copy=True)
    if right_index >= len(points_xy):
        return points_xy[-1].astype(np.float64, copy=True)

    left_index = right_index - 1
    left_distance = float(cumulative_distances[left_index])
    right_distance = float(cumulative_distances[right_index])
    if right_distance - left_distance < 1e-6:
        return points_xy[left_index].astype(np.float64, copy=True)

    ratio = (clamped_distance - left_distance) / (right_distance - left_distance)
    return points_xy[left_index] * (1.0 - ratio) + points_xy[right_index] * ratio


def estimate_tangent_direction(
    points_xy: np.ndarray,
    cumulative_distances: np.ndarray,
    distance_meters: float,
    sample_radius_meters: float,
) -> np.ndarray:
    if len(points_xy) == 0:
        return np.array([1.0, 0.0], dtype=np.float64)
    if len(points_xy) == 1 or len(cumulative_distances) <= 1:
        return np.array([1.0, 0.0], dtype=np.float64)

    center_distance = float(np.clip(distance_meters, cumulative_distances[0], cumulative_distances[-1]))
    delta = max(float(sample_radius_meters), 1.0)
    prev_xy = interpolate_polyline_xy(points_xy, cumulative_distances, center_distance - delta)
    next_xy = interpolate_polyline_xy(points_xy, cumulative_distances, center_distance + delta)
    direction = next_xy - prev_xy
    norm = float(np.linalg.norm(direction))
    if norm < 1e-6:
        diffs = np.diff(points_xy, axis=0)
        lengths = np.linalg.norm(diffs, axis=1)
        valid = lengths > 1e-6
        if np.any(valid):
            direction = diffs[np.argmax(valid)]
            norm = float(np.linalg.norm(direction))
    if norm < 1e-6:
        return np.array([1.0, 0.0], dtype=np.float64)
    return direction / norm


def build_clip_rotation(direction_xy: np.ndarray) -> np.ndarray:
    yaw = math.atan2(float(direction_xy[1]), float(direction_xy[0]))
    cos_yaw = math.cos(-yaw)
    sin_yaw = math.sin(-yaw)
    return np.array([
        [cos_yaw, -sin_yaw],
        [sin_yaw, cos_yaw],
    ], dtype=np.float64)


def transform_points_to_clip_frame(points_xy: np.ndarray, origin_xy: np.ndarray, rotation: np.ndarray) -> np.ndarray:
    if len(points_xy) == 0:
        return np.empty((0, 2), dtype=np.float64)
    return (points_xy - origin_xy) @ rotation.T


def _override_yaw(rotation_matrix: np.ndarray, new_yaw: float) -> np.ndarray:
    matrix = np.asarray(rotation_matrix, dtype=np.float64)
    cp = math.sqrt(matrix[2, 0] ** 2 + matrix[2, 2] ** 2)
    if cp < 1e-6:
        cy = math.cos(new_yaw)
        sy = math.sin(new_yaw)
        return np.array([[cy, -sy, 0], [sy, cy, 0], [0, 0, 1]], dtype=np.float64)

    roll = math.atan2(matrix[2, 1], matrix[2, 2])
    pitch = math.atan2(-matrix[2, 0], cp)
    cy = math.cos(new_yaw)
    sy = math.sin(new_yaw)
    cr = math.cos(roll)
    sr = math.sin(roll)
    cpitch = math.cos(pitch)
    spitch = math.sin(pitch)
    rx = np.array([[1, 0, 0], [0, cr, -sr], [0, sr, cr]], dtype=np.float64)
    ry = np.array([[cpitch, 0, spitch], [0, 1, 0], [-spitch, 0, cpitch]], dtype=np.float64)
    rz = np.array([[cy, -sy, 0], [sy, cy, 0], [0, 0, 1]], dtype=np.float64)
    return rz @ ry @ rx


def build_cumulative_distances(aligned_traj_xy: np.ndarray) -> np.ndarray:
    if len(aligned_traj_xy) == 0:
        return np.zeros(0, dtype=np.float64)
    if len(aligned_traj_xy) == 1:
        return np.zeros(1, dtype=np.float64)
    segment_lengths = np.linalg.norm(np.diff(aligned_traj_xy, axis=0), axis=1)
    return np.concatenate([[0.0], np.cumsum(segment_lengths)])


def build_clip_windows(
    aligned_traj_xy: np.ndarray,
    clip_length_meters: float,
    clip_height_meters: float,
    overlap_meters: float,
):
    if len(aligned_traj_xy) == 0:
        return [], np.zeros(0, dtype=np.float64)

    cumulative_distances = build_cumulative_distances(aligned_traj_xy)
    total_distance = float(cumulative_distances[-1])
    step = max(clip_length_meters - overlap_meters, 1.0)

    final_start = max(0.0, total_distance - clip_length_meters)
    starts = [0.0]
    while starts[-1] + step < final_start - 1e-6:
        starts.append(starts[-1] + step)
    if abs(starts[-1] - final_start) > 1e-6:
        starts.append(final_start)

    deduped_starts = []
    for start in starts:
        if deduped_starts and abs(start - deduped_starts[-1]) < 1e-6:
            continue
        deduped_starts.append(start)

    windows = []
    for clip_index, start_distance in enumerate(deduped_starts):
        end_distance = min(start_distance + clip_length_meters, total_distance)
        mask = (cumulative_distances >= start_distance) & (cumulative_distances <= end_distance)
        segment = aligned_traj_xy[mask]
        if len(segment) == 0:
            start_index = int(np.searchsorted(cumulative_distances, start_distance, side='left'))
            start_index = min(max(start_index, 0), len(aligned_traj_xy) - 1)
            end_index = int(np.searchsorted(cumulative_distances, end_distance, side='right')) - 1
            end_index = min(max(end_index, start_index), len(aligned_traj_xy) - 1)
            segment = aligned_traj_xy[start_index:end_index + 1]
        center_distance = 0.5 * (start_distance + end_distance)
        tangent_direction = estimate_tangent_direction(
            aligned_traj_xy,
            cumulative_distances,
            center_distance,
            sample_radius_meters=min(max(clip_length_meters * 0.1, 3.0), 20.0),
        )
        rotation = build_clip_rotation(tangent_direction)
        center_xy = interpolate_polyline_xy(aligned_traj_xy, cumulative_distances, center_distance)
        local_segment = transform_points_to_clip_frame(segment, center_xy, rotation)
        local_center_v = float(np.mean(local_segment[:, 1])) if len(local_segment) > 0 else 0.0
        u_min = -clip_length_meters * 0.5
        u_max = clip_length_meters * 0.5
        v_min = local_center_v - clip_height_meters * 0.5
        v_max = local_center_v + clip_height_meters * 0.5
        windows.append({
            'clip_id': clip_index,
            'origin_xy': center_xy.astype(np.float64).tolist(),
            'rotation': rotation.astype(np.float64).tolist(),
            'u_min': float(u_min),
            'u_max': float(u_max),
            'v_min': float(v_min),
            'v_max': float(v_max),
            'clip_length_meters': float(clip_length_meters),
            'clip_height_meters': float(clip_height_meters),
            'start_distance_meters': float(start_distance),
            'end_distance_meters': float(end_distance),
            'center_distance_meters': float(center_distance),
            'tangent_direction_xy': tangent_direction.astype(np.float64).tolist(),
        })
    return windows, cumulative_distances


def build_clip_source_frames(map_data, cumulative_distances: np.ndarray, windows):
    total = int(map_data['total'])
    frame_stride = max(1, int(map_data['frame_stride']))
    sampled_pose_indices = list(range(0, total, frame_stride))
    selected_poses = map_data['selected_poses']
    traj = map_data['traj']

    traj_positions = np.column_stack([
        np.asarray([traj['x'][index] for index in sampled_pose_indices], dtype=np.float64),
        np.asarray([traj['y'][index] for index in sampled_pose_indices], dtype=np.float64),
    ])
    traj_headings = []
    frame_count = len(traj_positions)
    for index in range(frame_count):
        if frame_count < 2:
            traj_headings.append(0.0)
        elif index == 0:
            delta = traj_positions[1] - traj_positions[0]
            traj_headings.append(math.atan2(float(delta[1]), float(delta[0])))
        elif index == frame_count - 1:
            delta = traj_positions[-1] - traj_positions[-2]
            traj_headings.append(math.atan2(float(delta[1]), float(delta[0])))
        else:
            delta = traj_positions[index + 1] - traj_positions[index - 1]
            traj_headings.append(math.atan2(float(delta[1]), float(delta[0])))

    window_size = max(3, min(7, frame_count // 10))
    if window_size >= 3 and frame_count >= window_size:
        half_window = window_size // 2
        sin_values = np.sin(np.asarray(traj_headings, dtype=np.float64))
        cos_values = np.cos(np.asarray(traj_headings, dtype=np.float64))
        smoothed = list(traj_headings)
        for index in range(frame_count):
            lo = max(0, index - half_window)
            hi = min(frame_count, index + half_window + 1)
            smoothed[index] = math.atan2(float(np.mean(sin_values[lo:hi])), float(np.mean(cos_values[lo:hi])))
        traj_headings = smoothed

    frame_records = []
    for sampled_traj_index, pose_index in enumerate(sampled_pose_indices):
        pose = selected_poses[pose_index]
        world_rotation, world_translation = get_world_pose(traj, pose_index)
        world_rotation = _override_yaw(world_rotation, traj_headings[sampled_traj_index])
        frame_records.append({
            'sampled_traj_index': int(sampled_traj_index),
            'selected_pose_index': int(pose_index),
            'frame_file': pose.get('frame_file'),
            'camera_file': pose.get('camera_file'),
            'ts': pose.get('ts'),
            'world_rotation': np.asarray(world_rotation, dtype=np.float64).tolist(),
            'world_translation': np.asarray(world_translation, dtype=np.float64).tolist(),
        })

    for window in windows:
        start_distance = float(window['start_distance_meters'])
        end_distance = float(window['end_distance_meters'])
        mask = (cumulative_distances >= start_distance) & (cumulative_distances <= end_distance)
        frame_indices = np.nonzero(mask)[0]
        if len(frame_indices) == 0 and len(frame_records) > 0:
            start_index = int(np.searchsorted(cumulative_distances, start_distance, side='left'))
            start_index = min(max(start_index, 0), len(frame_records) - 1)
            end_index = int(np.searchsorted(cumulative_distances, end_distance, side='right')) - 1
            end_index = min(max(end_index, start_index), len(frame_records) - 1)
            frame_indices = np.arange(start_index, end_index + 1, dtype=np.int32)
        window['source_frames'] = [frame_records[int(frame_index)] for frame_index in frame_indices]
    return windows


def select_lane_points_in_window(points_xy: np.ndarray, window, margin: float = 0.0) -> np.ndarray:
    if len(points_xy) == 0:
        return np.empty((0, 2), dtype=np.float64)
    origin_xy = np.asarray(window['origin_xy'], dtype=np.float64)
    rotation = np.asarray(window['rotation'], dtype=np.float64)
    local_points = transform_points_to_clip_frame(points_xy, origin_xy, rotation)
    mask = (
        (local_points[:, 0] >= window['u_min'] - margin)
        & (local_points[:, 0] <= window['u_max'] + margin)
        & (local_points[:, 1] >= window['v_min'] - margin)
        & (local_points[:, 1] <= window['v_max'] + margin)
    )
    return local_points[mask]


def points_xy_to_image_pixels(points_xy: np.ndarray, x_min: float, y_max: float, meters_per_pixel: float):
    cols = (points_xy[:, 0] - x_min) / meters_per_pixel
    rows = (y_max - points_xy[:, 1]) / meters_per_pixel
    return np.column_stack([cols, rows])


def build_aligned_lane_lines(map_data):
    traj = map_data['traj']
    total = map_data['total']
    frame_stride = map_data['frame_stride']
    start_xy, rotation, aligned_traj_xy = build_bev_alignment(traj, total, frame_stride)
    aligned_lane_lines = []
    for lane_line in map_data['merged_lanelines']:
        lane_points = np.asarray(lane_line.get('points', []), dtype=np.float64)
        if len(lane_points) == 0:
            continue
        aligned_lane_lines.append({
            **lane_line,
            'points_aligned': align_world_xy(lane_points[:, :2], start_xy, rotation),
        })
    return start_xy, rotation, aligned_traj_xy, aligned_lane_lines


def save_clip_lane_json(clip_dir: Path, lane_lines, window, start_xy, rotation, meters_per_pixel: float, root_dir: Path | None = None):
    source_frames = window.get('source_frames', [])
    if root_dir is not None:
        source_frames = make_source_frames_relative(source_frames, root_dir)
    payload = {
        'clip_id': int(window['clip_id']),
        'clip_length_meters': window['clip_length_meters'],
        'clip_height_meters': window['clip_height_meters'],
        'meters_per_pixel': meters_per_pixel,
        'clip_to_aligned_map': {
            'origin_xy': window['origin_xy'],
            'rotation': window['rotation'],
            'u_min': window['u_min'],
            'u_max': window['u_max'],
            'v_min': window['v_min'],
            'v_max': window['v_max'],
            'meters_per_pixel': meters_per_pixel,
        },
        'aligned_map_to_world': {
            'start_xy': [float(start_xy[0]), float(start_xy[1])],
            'rotation': rotation.tolist(),
        },
        'source_frames': source_frames,
        'lane_instances': lane_lines,
    }
    (clip_dir / 'lanes.json').write_text(json.dumps(payload, ensure_ascii=False, indent=2))


def build_clip_lane_payload(aligned_lane_lines, window, meters_per_pixel: float):
    payload = []
    for lane_line in aligned_lane_lines:
        local_points_xy = select_lane_points_in_window(lane_line['points_aligned'], window)
        if len(local_points_xy) == 0:
            continue
        image_points = points_xy_to_image_pixels(local_points_xy, window['u_min'], window['v_max'], meters_per_pixel)
        payload.append({
            'instance_id': int(lane_line.get('instance_id', 0) or 0),
            'type': int(lane_line.get('type', 0) or 0),
            'color': int(lane_line.get('color', 0) or 0),
            'is_road_boundary': bool(lane_line.get('is_road_boundary', False)),
            'points_image': image_points.tolist(),
        })
    return payload


def render_clip_image(points_world_rgb, aligned_lane_lines, aligned_traj_xy, window, clip_path: Path, show_trajectory: bool):
    width = max(1, int(round((window['u_max'] - window['u_min']) / BEV_METERS_PER_PIXEL)))
    height = max(1, int(round((window['v_max'] - window['v_min']) / BEV_METERS_PER_PIXEL)))
    origin_xy = np.asarray(window['origin_xy'], dtype=np.float64)
    rotation = np.asarray(window['rotation'], dtype=np.float64)
    aligned_points_xy = points_world_rgb[:, :2]
    local_points_xy = transform_points_to_clip_frame(aligned_points_xy, origin_xy, rotation)
    image = rasterize_color_points(
        local_points_xy,
        points_world_rgb[:, 3:6],
        width=width,
        height=height,
        x_min=window['u_min'],
        y_max=window['v_max'],
        meters_per_pixel=BEV_METERS_PER_PIXEL,
    )
    if show_trajectory:
        local_traj_xy = transform_points_to_clip_frame(aligned_traj_xy, origin_xy, rotation)
        draw_trajectory_on_bev(
            image,
            local_traj_xy,
            x_min=window['u_min'],
            y_max=window['v_max'],
            meters_per_pixel=BEV_METERS_PER_PIXEL,
        )
    clip_path.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(clip_path), image)


def build_full_map_canvas(aligned_points_xy: np.ndarray, aligned_traj_xy: np.ndarray):
    all_x = aligned_points_xy[:, 0]
    if len(aligned_traj_xy) > 0:
        all_x = np.concatenate([all_x, aligned_traj_xy[:, 0]])
    x_max = max(float(np.max(all_x)), 1.0)
    left_margin = max(0.3, 0.005 * x_max)
    right_margin = max(3.0, 0.02 * x_max)

    all_y = aligned_points_xy[:, 1]
    if len(aligned_traj_xy) > 0:
        all_y = np.concatenate([all_y, aligned_traj_xy[:, 1]])
    y_half_span = max(float(np.max(np.abs(all_y))), 1.0)
    vertical_margin = max(2.0, 0.05 * y_half_span)

    x_min = -left_margin
    x_max_bound = x_max + right_margin
    y_min = -(y_half_span + vertical_margin)
    y_max = y_half_span + vertical_margin
    width = max(1, int(math.ceil((x_max_bound - x_min) / BEV_METERS_PER_PIXEL)) + 1)
    height = max(1, int(math.ceil((y_max - y_min) / BEV_METERS_PER_PIXEL)) + 1)
    return {
        'x_min': x_min,
        'x_max': x_max_bound,
        'y_min': y_min,
        'y_max': y_max,
        'width': width,
        'height': height,
        'meters_per_pixel': BEV_METERS_PER_PIXEL,
    }


def render_full_map_image(points_world_rgb, aligned_traj_xy, image_path: Path, show_trajectory: bool):
    aligned_points_xy = points_world_rgb[:, :2]
    canvas = build_full_map_canvas(aligned_points_xy, aligned_traj_xy)
    image = rasterize_color_points(
        aligned_points_xy,
        points_world_rgb[:, 3:6],
        width=canvas['width'],
        height=canvas['height'],
        x_min=canvas['x_min'],
        y_max=canvas['y_max'],
        meters_per_pixel=BEV_METERS_PER_PIXEL,
    )
    if show_trajectory:
        draw_trajectory_on_bev(
            image,
            aligned_traj_xy,
            x_min=canvas['x_min'],
            y_max=canvas['y_max'],
            meters_per_pixel=BEV_METERS_PER_PIXEL,
        )
    nonblack = np.any(image != 0, axis=2)
    rows, cols = np.nonzero(nonblack)
    row_offset = int(rows.min()) if len(rows) > 0 else 0
    col_offset = int(cols.min()) if len(cols) > 0 else 0
    image = crop_nonempty_bev(image, padding_pixels=12)
    row_offset = max(0, row_offset - 12)
    col_offset = max(0, col_offset - 12)
    cropped_canvas = {
        **canvas,
        'crop_row_offset': row_offset,
        'crop_col_offset': col_offset,
        'cropped_width': int(image.shape[1]),
        'cropped_height': int(image.shape[0]),
        'cropped_x_min': canvas['x_min'] + col_offset * BEV_METERS_PER_PIXEL,
        'cropped_y_max': canvas['y_max'] - row_offset * BEV_METERS_PER_PIXEL,
    }
    image_path.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(image_path), image)
    return cropped_canvas


def main():
    ap = argparse.ArgumentParser(description='Generate overlapping 200m x 100m clips from a complete BEV map result.')
    ap.add_argument('--root', required=True, help='dataset root dir')
    ap.add_argument('--outdir', required=True, help='output directory for clips')
    ap.add_argument('--localization-subdir', default='', help='optional localization refinement subdirectory')
    ap.add_argument('--lidar-subdir', default='', help='optional alternate lidar subdirectory')
    ap.add_argument('--pose-source', choices=('auto', 'gps', 'ins', 'localization'), default='auto', help='pose source for stitching; use localization for local ego pose fusion')
    ap.add_argument('--pose-time-offset-ms', type=float, default=0.0, help='lookup localization pose at sensor timestamp plus this offset, while keeping output poses on the sensor time axis')
    ap.add_argument('--lidar-deskew', action='store_true', help='use per-point lidar timestamps and interpolated localization pose for motion compensation')
    ap.add_argument('--max-frames', type=int, default=0, help='limit frames used for mapping; 0 means all')
    ap.add_argument('--frame-stride', type=int, default=1, help='use every Nth frame during mapping')
    ap.add_argument('--max-points-per-frame', type=int, default=30000)
    ap.add_argument('--front-only', action='store_true')
    ap.add_argument('--min-z', type=float, default=-5.0)
    ap.add_argument('--max-z', type=float, default=3.5)
    ap.add_argument('--vehicle-min-z', type=float, default=-0.2)
    ap.add_argument('--vehicle-max-z', type=float, default=2.8)
    ap.add_argument('--bev-voxel-size', type=float, default=0.12)
    ap.add_argument('--bev-density-cell-size', type=float, default=0.20)
    ap.add_argument('--bev-min-points-per-cell', type=int, default=2)
    ap.add_argument('--workers', type=int, default=0)
    trajectory_group = ap.add_mutually_exclusive_group()
    trajectory_group.add_argument('--show-bev-trajectory', dest='show_bev_trajectory', action='store_true', help='draw the ego trajectory overlay in generated BEV images')
    trajectory_group.add_argument('--hide-bev-trajectory', dest='show_bev_trajectory', action='store_false', help='do not draw the ego trajectory overlay in generated BEV images')
    ap.add_argument('--clip-length-meters', type=float, default=CLIP_LENGTH_METERS)
    ap.add_argument('--clip-height-meters', type=float, default=CLIP_HEIGHT_METERS)
    ap.add_argument('--clip-overlap-meters', type=float, default=CLIP_OVERLAP_METERS)
    ap.set_defaults(show_bev_trajectory=False)
    args = ap.parse_args()

    root = Path(args.root)
    outdir = Path(args.outdir)
    map_data = build_complete_map_data(
        root=root,
        localization_subdir=args.localization_subdir or None,
        lidar_subdir=args.lidar_subdir or None,
        pose_source=args.pose_source,
        pose_time_offset_ms=args.pose_time_offset_ms,
        max_frames=args.max_frames,
        frame_stride=args.frame_stride,
        max_points_per_frame=args.max_points_per_frame,
        front_only=args.front_only,
        min_z=args.min_z,
        max_z=args.max_z,
        vehicle_min_z=args.vehicle_min_z,
        vehicle_max_z=args.vehicle_max_z,
        bev_voxel_size=args.bev_voxel_size,
        bev_density_cell_size=args.bev_density_cell_size,
        bev_min_points_per_cell=args.bev_min_points_per_cell,
        workers=args.workers,
        lidar_deskew=args.lidar_deskew,
    )

    start_xy, rotation, aligned_traj_xy, aligned_lane_lines = build_aligned_lane_lines(map_data)
    windows, cumulative_distances = build_clip_windows(
        aligned_traj_xy,
        args.clip_length_meters,
        args.clip_height_meters,
        args.clip_overlap_meters,
    )
    windows = build_clip_source_frames(map_data, cumulative_distances, windows)
    manifest = {
        'root': make_path_relative(root, outdir),
        'clip_length_meters': args.clip_length_meters,
        'clip_height_meters': args.clip_height_meters,
        'clip_overlap_meters': args.clip_overlap_meters,
        'meters_per_pixel': BEV_METERS_PER_PIXEL,
        'clip_count': len(windows),
        'clips': [],
        'full_map_views': {},
    }

    for target in map_data['render_targets']:
        merged_points = map_data['merged_point_sets'].get(target['stem'])
        if merged_points is None or len(merged_points) == 0:
            continue
        aligned_points_xy = align_world_xy(merged_points[:, :2], start_xy, rotation)
        aligned_points = np.concatenate([aligned_points_xy, merged_points[:, 2:6]], axis=1)
        full_image_path = outdir / f'full_{target["stem"]}.png'
        full_map_view = render_full_map_image(aligned_points, aligned_traj_xy, full_image_path, args.show_bev_trajectory)
        manifest['full_map_views'][target['stem']] = {
            **full_map_view,
            'image_path': f'full_{target["stem"]}.png',
        }
        for window in windows:
            clip_dir = outdir / f'clip_{window["clip_id"]:04d}'
            clip_path = clip_dir / f'{target["stem"]}.png'
            render_clip_image(aligned_points, aligned_lane_lines, aligned_traj_xy, window, clip_path, args.show_bev_trajectory)
            lane_payload = build_clip_lane_payload(aligned_lane_lines, window, BEV_METERS_PER_PIXEL)
            save_clip_lane_json(clip_dir, lane_payload, window, start_xy, rotation, BEV_METERS_PER_PIXEL, root_dir=root)
            if target['stem'] == map_data['render_targets'][0]['stem']:
                relative_source_frames = make_source_frames_relative(window.get('source_frames', []), root)
                manifest['clips'].append({
                    'clip_id': int(window['clip_id']),
                    'directory': f'clip_{window["clip_id"]:04d}',
                    'origin_xy': window['origin_xy'],
                    'rotation': window['rotation'],
                    'u_min': window['u_min'],
                    'u_max': window['u_max'],
                    'v_min': window['v_min'],
                    'v_max': window['v_max'],
                    'start_distance_meters': window['start_distance_meters'],
                    'end_distance_meters': window['end_distance_meters'],
                    'center_distance_meters': window['center_distance_meters'],
                    'source_frame_count': len(window.get('source_frames', [])),
                    'source_frames': relative_source_frames,
                })

    outdir.mkdir(parents=True, exist_ok=True)
    (outdir / 'clips_manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2))
    print(f'Saved {len(windows)} clips to: {outdir}')


if __name__ == '__main__':
    main()
