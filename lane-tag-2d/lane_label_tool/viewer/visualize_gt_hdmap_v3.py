#!/usr/bin/env python3
"""Project one GT_HDMAP_V4 ego-frame label onto its front_wide_camera image.

The stored lane z values are intentionally ignored: every point is projected on
z=0 in the ego frame.
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import cv2
import numpy as np


def load_json(path: Path) -> dict:
    return json.loads(path.read_text())


def rotation_matrix_from_ypr(yaw: float, pitch: float, roll: float) -> np.ndarray:
    """Return the camera-to-vehicle rotation used by the dataset calibration."""
    cy, sy = math.cos(yaw), math.sin(yaw)
    cp, sp = math.cos(pitch), math.sin(pitch)
    cr, sr = math.cos(roll), math.sin(roll)
    rotation_z = np.array([[cy, -sy, 0.0], [sy, cy, 0.0], [0.0, 0.0, 1.0]])
    rotation_y = np.array([[cp, 0.0, sp], [0.0, 1.0, 0.0], [-sp, 0.0, cp]])
    rotation_x = np.array([[1.0, 0.0, 0.0], [0.0, cr, -sr], [0.0, sr, cr]])
    return rotation_z @ rotation_y @ rotation_x


def camera_projection(dataset_root: Path) -> dict:
    """Load front_wide_camera intrinsics and vehicle-to-camera extrinsics."""
    meta = load_json(dataset_root / 'meta.json')
    camera = meta['calibration']['multi_cameras']['front_wide_camera']
    intrinsic = camera['intrinsic_param']
    extrinsic = camera['extrinsic_param']
    fx, fy, cx, cy = intrinsic['camera_intrinsics']
    rotation = extrinsic.get('rotation', [0.0, 0.0, 0.0])
    translation = extrinsic.get('translation', [0.0, 0.0, 0.0])

    camera_to_vehicle = np.eye(4, dtype=np.float64)
    camera_to_vehicle[:3, :3] = rotation_matrix_from_ypr(*rotation)
    camera_to_vehicle[:3, 3] = translation
    return {
        'vehicle_to_camera': np.linalg.inv(camera_to_vehicle),
        'K': np.array([[fx, 0.0, cx], [0.0, fy, cy], [0.0, 0.0, 1.0]], dtype=np.float64),
        'D': np.asarray(intrinsic.get('distortion_coeffcients', []), dtype=np.float64),
        'model': str(intrinsic.get('camera_model', 'PINHOLE')).upper(),
        'width': int(intrinsic['width']),
        'height': int(intrinsic['height']),
    }


def project_ego_points(points_ego: np.ndarray, calibration: dict) -> tuple[np.ndarray, np.ndarray]:
    """Project ego points after forcing z=0; return original indices and UV pixels."""
    points = np.asarray(points_ego, dtype=np.float64).copy()
    points[:, 2] = 0.0
    homogeneous = np.column_stack([points, np.ones(len(points), dtype=np.float64)])
    camera_points = (calibration['vehicle_to_camera'] @ homogeneous.T).T[:, :3]
    positive_depth = camera_points[:, 2] > 0.1
    if not np.any(positive_depth):
        return np.empty(0, dtype=np.int32), np.empty((0, 2), dtype=np.int32)

    object_points = camera_points[positive_depth].reshape(-1, 1, 3)
    zeros = np.zeros((3, 1), dtype=np.float64)
    if calibration['model'] == 'EQUIDISTANT':
        projected, _ = cv2.fisheye.projectPoints(object_points, zeros, zeros, calibration['K'], calibration['D'][:4])
    else:
        projected, _ = cv2.projectPoints(object_points, zeros, zeros, calibration['K'], calibration['D'][:5])
    pixels = np.rint(projected.reshape(-1, 2)).astype(np.int32)
    inside = (
        (pixels[:, 0] >= 0) & (pixels[:, 0] < calibration['width'])
        & (pixels[:, 1] >= 0) & (pixels[:, 1] < calibration['height'])
    )
    indices = np.flatnonzero(positive_depth)[inside]
    return indices, pixels[inside]


def lane_color(instance_id: int) -> tuple[int, int, int]:
    """Return a deterministic BGR color for one lane instance."""
    hue = (instance_id * 47) % 180
    hsv = np.uint8([[[hue, 220, 255]]])
    return tuple(int(value) for value in cv2.cvtColor(hsv, cv2.COLOR_HSV2BGR)[0, 0])


def lane_label(lane: dict, group_ids: list[int] | None = None) -> str:
    """Return a compact label describing the lane semantic type and group IDs."""
    cls = lane.get('class') or ''
    subclass = lane.get('subclass') or ''
    color = lane.get('color') or ''
    orientation = lane.get('orientation') or ''
    parts = [p for p in (cls, subclass, color, orientation) if p]
    label = '-'.join(parts)
    if group_ids:
        group_part = ','.join(str(group_id) for group_id in group_ids)
        return f'{label} [G:{group_part}]'
    return label


def lane_color_for_lane(lane: dict, *, is_curb: bool = False) -> tuple[int, int, int]:
    """Return a BGR color for a lane/curb based on semantic rules.

    curb -> red, solid -> blue, dash -> green, diversion -> yellow.
    """
    if is_curb:
        return (0, 0, 255)  # red
    subclass = (lane.get('subclass') or '').lower()
    if subclass == 'diversion':
        return (0, 255, 255)  # yellow
    lane_class = (lane.get('class') or '').lower()
    if lane_class == 'solid':
        return (255, 0, 0)  # blue
    if lane_class == 'dash':
        return (0, 255, 0)  # green
    return (128, 128, 128)  # gray


def lane_text_label(lane: dict, group_ids: list[int] | None = None) -> str:
    """Return a text label showing subclass and group IDs for the lane."""
    subclass = lane.get('subclass') or ''
    parts = [p for p in (subclass,) if p]
    if group_ids:
        group_part = ','.join(str(group_id) for group_id in group_ids)
        parts.append(group_part)
    return ' '.join(parts) if parts else ''


def build_instance_group_map(groups: list[dict]) -> dict[int, list[int]]:
    """Map each line instance_id to the list of group_ids it belongs to."""
    mapping: dict[int, list[int]] = {}
    for group in groups:
        group_id = int(group.get('group_id', 0) or 0)
        for line_id in group.get('line_ids', []):
            mapping.setdefault(int(line_id), []).append(group_id)
    return mapping


def select_frame_record(
    frame_global2ego: list[dict],
    *,
    selected_pose_index: int | None = None,
    camera_file: str | None = None,
    frame_file: str | None = None,
) -> dict:
    """Select one frame record from the merged lanes frame_global2ego list."""
    if selected_pose_index is not None:
        for frame in frame_global2ego:
            if frame.get('selected_pose_index') == selected_pose_index:
                return frame
        raise ValueError(f'frame_global2ego has no selected_pose_index={selected_pose_index}')
    if camera_file is not None:
        target = Path(camera_file).name
        for frame in frame_global2ego:
            if Path(frame.get('camera_file', '')).name == target:
                return frame
        raise ValueError(f'frame_global2ego has no camera_file matching {camera_file!r}')
    if frame_file is not None:
        target = Path(frame_file).name
        for frame in frame_global2ego:
            if Path(frame.get('frame_file', '')).name == target:
                return frame
        raise ValueError(f'frame_global2ego has no frame_file matching {frame_file!r}')
    raise ValueError('specify one of --selected-pose-index, --camera-file, or --frame-file')


def transform_aligned_to_ego(points_aligned: np.ndarray, global2ego: np.ndarray) -> np.ndarray:
    """Transform aligned-map XY points to ego frame using the column-vector global2ego matrix."""
    points = np.asarray(points_aligned, dtype=np.float64)
    if points.ndim != 2 or points.shape[1] < 2:
        return np.empty((0, 3), dtype=np.float64)
    xyz = np.column_stack([points[:, :2], np.zeros(len(points), dtype=np.float64)])
    homogeneous = np.column_stack([xyz, np.ones(len(points), dtype=np.float64)])
    return (global2ego @ homogeneous.T).T[:, :3]


def render_merged_gt_on_frame(
    dataset_root: Path,
    merged_payload: dict,
    frame_record: dict,
    output_path: Path,
    thickness: int,
    calibration: dict,
    target: str = 'lanes',
) -> int:
    """Render merged aligned-map lanes onto one front_wide_camera frame."""
    camera_file = frame_record.get('camera_file')
    if not camera_file:
        raise ValueError('frame record has no camera_file')
    camera_path = Path(camera_file)
    if not camera_path.is_absolute():
        camera_path = dataset_root / camera_path

    image = cv2.imread(str(camera_path), cv2.IMREAD_COLOR)
    if image is None:
        raise RuntimeError(f'failed to read front_wide_camera image: {camera_path}')

    overlay = image.copy()
    projected_lane_count = 0
    font = cv2.FONT_HERSHEY_SIMPLEX
    font_scale = 1.0
    text_thickness = 2
    label_height = 18

    target_keys = []
    target_group_keys = []
    if target in ('lanes', 'both'):
        target_keys.append('lanelines')
        target_group_keys.append('lane_group')
    if target in ('curbs', 'both'):
        target_keys.append('curblines')
        target_group_keys.append('curb_group')

    group_maps = {}
    for key in target_group_keys:
        group_maps[key] = build_instance_group_map(merged_payload.get(key, []))

    for key in target_keys:
        group_map = group_maps.get(key, {})
        is_curb = key == 'curblines'
        for lane in merged_payload.get(key, []):
            points_aligned = np.asarray(lane.get('points_aligned', []), dtype=np.float64)
            if points_aligned.ndim != 2 or len(points_aligned) < 2 or points_aligned.shape[1] < 2:
                continue
            points_ego = transform_aligned_to_ego(points_aligned, np.asarray(frame_record['global2ego'], dtype=np.float64))
            _, pixels = project_ego_points(points_ego, calibration)
            if len(pixels) < 2:
                continue
            instance_id = int(lane.get('instance_id', 0) or 0)
            color = lane_color_for_lane(lane, is_curb=is_curb)
            cv2.polylines(overlay, [pixels.reshape(-1, 1, 2)], isClosed=False, color=color, thickness=thickness, lineType=cv2.LINE_AA)
            cv2.circle(overlay, tuple(pixels[0]), thickness + 2, color, thickness=-1, lineType=cv2.LINE_AA)

            label = lane_text_label(lane, group_map.get(instance_id))
            if label:
                mid_index = len(pixels) // 2
                col, row = int(pixels[mid_index, 0]), int(pixels[mid_index, 1])
                (text_width, text_height), _ = cv2.getTextSize(label, font, font_scale, text_thickness)
                h, w = overlay.shape[:2]
                text_x = max(4, min(col - text_width // 2, w - text_width - 4))
                text_y = max(text_height + 4, min(row, h - 4))
                cv2.rectangle(
                    overlay,
                    (text_x - 3, text_y - text_height - 4),
                    (text_x + text_width + 3, text_y + 3),
                    (255, 255, 255),
                    thickness=-1,
                )
                cv2.putText(overlay, label, (text_x, text_y), font, font_scale, color, text_thickness, lineType=cv2.LINE_AA)
            projected_lane_count += 1

    output_path.parent.mkdir(parents=True, exist_ok=True)
    if not cv2.imwrite(str(output_path), overlay):
        raise RuntimeError(f'failed to write overlay: {output_path}')
    return projected_lane_count


def resolve_paths(dataset_root: Path, gt_path: Path) -> tuple[Path, Path]:
    """Resolve the GT JSON and its paired front_wide_camera image."""
    gt_path = gt_path if gt_path.is_absolute() else dataset_root / 'GT_HDMAP_V4' / gt_path
    payload = load_json(gt_path)
    camera_file = payload.get('frame', {}).get('camera_file')
    if camera_file:
        camera_path = Path(camera_file)
        if not camera_path.is_absolute():
            camera_path = dataset_root / camera_path
    else:
        frame_file = payload.get('frame', {}).get('frame_file')
        if not frame_file:
            raise RuntimeError(f'GT JSON {gt_path} has no camera_file or frame_file')
        frame_path = dataset_root / frame_file
        if not frame_path.exists():
            raise RuntimeError(f'frame file not found: {frame_path}')
        frame = load_json(frame_path)
        sensors = frame.get('sensors', {})
        if 'front_wide_camera' not in sensors:
            raise RuntimeError(f'frame {frame_path} has no front_wide_camera sensor')
        camera_path = dataset_root / 'front_wide_camera' / sensors['front_wide_camera']

    return gt_path, camera_path


def _render_line_set(
    overlay: np.ndarray,
    lines: list[dict],
    is_curb: bool,
    group_map: dict[int, list[int]],
    calibration: dict,
    thickness: int,
    font: int,
    font_scale: float,
    text_thickness: int,
) -> int:
    """Draw one line set (lanelines or curblines) onto the overlay image."""
    count = 0
    for lane in lines:
        points = np.asarray(lane.get('points', []), dtype=np.float64)
        if points.ndim != 2 or len(points) < 2 or points.shape[1] < 2:
            continue
        if points.shape[1] == 2:
            points = np.column_stack([points, np.zeros(len(points), dtype=np.float64)])
        _, pixels = project_ego_points(points, calibration)
        if len(pixels) < 2:
            continue
        instance_id = int(lane.get('source_instance_id', lane.get('instance_id', 0)) or 0)
        color = lane_color_for_lane(lane, is_curb=is_curb)
        cv2.polylines(overlay, [pixels.reshape(-1, 1, 2)], isClosed=False, color=color, thickness=thickness, lineType=cv2.LINE_AA)
        cv2.circle(overlay, tuple(pixels[0]), thickness + 2, color, thickness=-1, lineType=cv2.LINE_AA)

        label = lane_text_label(lane, group_map.get(instance_id))
        if label:
            label_index = min(1, len(pixels) - 1)
            col, row = int(pixels[label_index, 0]), int(pixels[label_index, 1])
            (text_width, text_height), _ = cv2.getTextSize(label, font, font_scale, text_thickness)
            h, w = overlay.shape[:2]
            text_x = max(4, min(col - text_width // 2, w - text_width - 4))
            text_y = max(text_height + 4, min(row, h - 4))
            cv2.rectangle(
                overlay,
                (text_x - 3, text_y - text_height - 4),
                (text_x + text_width + 3, text_y + 3),
                (255, 255, 255),
                thickness=-1,
            )
            cv2.putText(overlay, label, (text_x, text_y), font, font_scale, color, text_thickness, lineType=cv2.LINE_AA)
        count += 1
    return count


def render_overlay(
    dataset_root: Path,
    gt_path: Path,
    output_path: Path,
    thickness: int,
    calibration: dict,
) -> int:
    """Render one GT label on its paired front-wide image and return lane count."""
    gt_path, camera_path = resolve_paths(dataset_root, gt_path)
    image = cv2.imread(str(camera_path), cv2.IMREAD_COLOR)
    if image is None:
        raise RuntimeError(f'failed to read front_wide_camera image: {camera_path}')

    payload = load_json(gt_path)
    overlay = image.copy()
    font = cv2.FONT_HERSHEY_SIMPLEX
    font_scale = 0.6
    text_thickness = 1
    lane_group_map = build_instance_group_map(payload.get('lane_group', []))
    curb_group_map = build_instance_group_map(payload.get('curb_group', []))

    projected_lane_count = _render_line_set(
        overlay,
        payload.get('lanelines', []),
        is_curb=False,
        group_map=lane_group_map,
        calibration=calibration,
        thickness=thickness,
        font=font,
        font_scale=font_scale,
        text_thickness=text_thickness,
    )
    projected_lane_count += _render_line_set(
        overlay,
        payload.get('curblines', []),
        is_curb=True,
        group_map=curb_group_map,
        calibration=calibration,
        thickness=thickness,
        font=font,
        font_scale=font_scale,
        text_thickness=text_thickness,
    )

    output_path.parent.mkdir(parents=True, exist_ok=True)
    if not cv2.imwrite(str(output_path), overlay):
        raise RuntimeError(f'failed to write overlay: {output_path}')
    return projected_lane_count


def main() -> None:
    parser = argparse.ArgumentParser(description='Visualize lane annotations on clip images, merged full-map images, or merged lanes projected onto a single front_wide_camera frame.')
    subparsers = parser.add_subparsers(dest='mode', required=True)

    clip_parser = subparsers.add_parser('clip', help='visualize one clip lane json on top of a clip image')
    clip_parser.add_argument('--clip-dir', required=True, help='clip directory containing lanes.json and clip images')
    clip_parser.add_argument('--image-name', default='mapillary_bev.png', help='clip image name inside the clip directory')
    clip_parser.add_argument('--out', default='', help='optional output image path')

    merged_parser = subparsers.add_parser('merged', help='visualize merged lane json on top of the saved full-map image')
    merged_parser.add_argument('--clips-dir', required=True, help='clip output directory containing clips_manifest.json')
    merged_parser.add_argument('--merged-json', default='', help='merged lane json path; defaults to <clips-dir>/merged_lanes.json')
    merged_parser.add_argument('--view-stem', default='mapillary_bev', help='full-map view stem to render, e.g. mapillary_bev or rgb_bev')
    merged_parser.add_argument('--target', default='lanes', choices=['lanes', 'curbs', 'groups'], help='which merged line set to render: lanes, curbs, or groups')
    merged_parser.add_argument('--out', default='', help='optional output image path')

    gt_hdmap_parser = subparsers.add_parser('gt_hdmap', help='project merged lane json onto one front_wide_camera frame')
    gt_hdmap_parser.add_argument('--clips-dir', required=True, help='clips_200x100 directory containing merged_lanes.json')
    gt_hdmap_parser.add_argument('--merged-json', default='', help='merged lane json path; defaults to <clips-dir>/merged_lanes.json')
    gt_hdmap_parser.add_argument('--selected-pose-index', type=int, default=None, help='target frame by selected_pose_index')
    gt_hdmap_parser.add_argument('--camera-file', default='', help='target frame by front_wide_camera filename')
    gt_hdmap_parser.add_argument('--frame-file', default='', help='target frame by frame json filename')
    gt_hdmap_parser.add_argument('--target', default='both', choices=['lanes', 'curbs', 'both'], help='render lanes, curbs, or both')
    gt_hdmap_parser.add_argument('--out', default='', help='output overlay PNG path')
    gt_hdmap_parser.add_argument('--thickness', type=int, default=3, help='polyline thickness in pixels')

    single_gt_parser = subparsers.add_parser('single_gt', help='visualize one GT_hdmap_v3 json on its paired front_wide_camera image')
    single_gt_parser.add_argument('--dataset-root', required=True, help='dataset root directory containing meta.json and front_wide_camera')
    single_gt_parser.add_argument('--gt-json', required=True, help='path to one GT_hdmap_v3 JSON file')
    single_gt_parser.add_argument('--out', default='', help='output overlay PNG path')
    single_gt_parser.add_argument('--thickness', type=int, default=3, help='polyline thickness in pixels')

    args = parser.parse_args()

    if args.mode == 'gt_hdmap':
        if bool(args.selected_pose_index is not None) + bool(args.camera_file) + bool(args.frame_file) != 1:
            parser.error('specify exactly one of --selected-pose-index, --camera-file, or --frame-file')
        clips_dir = Path(args.clips_dir)
        dataset_root = clips_dir.parent
        calibration = camera_projection(dataset_root)
        merged_path = Path(args.merged_json) if args.merged_json else clips_dir / 'merged_lanes.json'
        merged_payload = load_json(merged_path)
        frame_global2ego = merged_payload.get('frame_global2ego', [])
        if not frame_global2ego:
            raise ValueError('merged JSON has no frame_global2ego records')
        frame_record = select_frame_record(
            frame_global2ego,
            selected_pose_index=args.selected_pose_index,
            camera_file=args.camera_file or None,
            frame_file=args.frame_file or None,
        )
        output_name = args.out
        if not output_name:
            frame_part = (
                f'pose_{args.selected_pose_index}'
                if args.selected_pose_index is not None
                else (Path(args.camera_file).stem if args.camera_file else Path(args.frame_file).stem)
            )
            output_path = clips_dir / f'gt_hdmap_v3_{frame_part}_overlay.png'
        else:
            output_path = Path(output_name)
        projected_count = render_merged_gt_on_frame(
            dataset_root,
            merged_payload,
            frame_record,
            output_path,
            args.thickness,
            calibration,
            target=args.target,
        )
        print(f'Saved {projected_count} projected lane pieces to: {output_path}')
        return

    if args.mode == 'single_gt':
        dataset_root = Path(args.dataset_root)
        gt_path = Path(args.gt_json)
        calibration = camera_projection(dataset_root)
        if args.out:
            output_path = Path(args.out)
        else:
            output_path = dataset_root / 'gt_hdmap_v3_vis' / gt_path.with_suffix('.png').name
        projected_count = render_overlay(
            dataset_root,
            gt_path,
            output_path,
            args.thickness,
            calibration,
        )
        print(f'Saved {projected_count} projected lane pieces to: {output_path}')
        return

    if args.mode == 'clip':
        visualize_clip(
            clip_dir=Path(args.clip_dir),
            image_name=args.image_name,
            out_path=Path(args.out) if args.out else None,
        )
        return

    visualize_merged(
        clips_dir=Path(args.clips_dir),
        merged_json_path=Path(args.merged_json) if args.merged_json else Path(args.clips_dir) / 'merged_lanes.json',
        view_stem=args.view_stem,
        out_path=Path(args.out) if args.out else None,
        target=args.target,
    )


if __name__ == '__main__':
    main()
