#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
from pathlib import Path

import cv2
import numpy as np

from bev_mapping import build_instance_color_bgr


def load_json(path: Path):
    return json.loads(path.read_text())


def lane_label(lane: dict) -> str:
    """Return a compact label describing the lane semantic type (class/subclass/color/orientation)."""
    cls = lane.get('class') or ''
    subclass = lane.get('subclass') or ''
    color = lane.get('color') or ''
    orientation = lane.get('orientation') or ''
    parts = [p for p in (cls, subclass, color, orientation) if p]
    return '-'.join(parts)


def draw_lane_polylines(image: np.ndarray, lane_items, points_key: str):
    for lane in lane_items:
        points = np.asarray(lane.get(points_key, []), dtype=np.float64)
        if points.ndim != 2 or len(points) == 0 or points.shape[1] < 2:
            continue
        color = build_instance_color_bgr(int(lane.get('instance_id', 0) or 0))
        pixels = np.round(points[:, :2]).astype(np.int32).reshape(-1, 1, 2)
        if len(pixels) >= 2:
            cv2.polylines(image, [pixels], isClosed=False, color=color, thickness=2, lineType=cv2.LINE_AA)
        else:
            col, row = pixels[0, 0]
            cv2.circle(image, (int(col), int(row)), 2, color, thickness=-1, lineType=cv2.LINE_AA)


def draw_lanes_with_labels(image: np.ndarray, lane_items, points_key: str):
    """Draw merged lane polylines with per-instance colors and a semantic text label near each line."""
    font = cv2.FONT_HERSHEY_SIMPLEX
    font_scale = 1.0
    thickness = 2
    label_height = 28
    for lane in lane_items:
        points = np.asarray(lane.get(points_key, []), dtype=np.float64)
        if points.ndim != 2 or len(points) == 0 or points.shape[1] < 2:
            continue
        color = build_instance_color_bgr(int(lane.get('instance_id', 0) or 0))
        pixels = np.round(points[:, :2]).astype(np.int32).reshape(-1, 1, 2)
        if len(pixels) >= 2:
            cv2.polylines(image, [pixels], isClosed=False, color=color, thickness=2, lineType=cv2.LINE_AA)
        else:
            col, row = pixels[0, 0]
            cv2.circle(image, (int(col), int(row)), 2, color, thickness=-1, lineType=cv2.LINE_AA)

        label = lane_label(lane)
        if not label:
            continue
        # Place label at the middle point of the polyline, clamped to image bounds.
        mid_index = len(pixels) // 2
        col, row = int(pixels[mid_index, 0, 0]), int(pixels[mid_index, 0, 1])
        (text_width, text_height), _ = cv2.getTextSize(label, font, font_scale, thickness)
        h, w = image.shape[:2]
        text_x = max(4, min(col - text_width // 2, w - text_width - 4))
        text_y = max(text_height + 4, min(row, h - 4))
        cv2.rectangle(
            image,
            (text_x - 3, text_y - text_height - 6),
            (text_x + text_width + 3, text_y + 3),
            (255, 255, 255),
            thickness=-1,
        )
        cv2.putText(image, label, (text_x, text_y - 2), font, font_scale, color, thickness, lineType=cv2.LINE_AA)


def draw_groups_with_labels(image: np.ndarray, group_items, points_key: str):
    """Draw merged lane polylines grouped by merge group_id with a shared color/label."""
    font = cv2.FONT_HERSHEY_SIMPLEX
    font_scale = 1.0
    thickness = 2
    for item in group_items:
        points = np.asarray(item.get(points_key, []), dtype=np.float64)
        if points.ndim != 2 or len(points) == 0 or points.shape[1] < 2:
            continue
        color = build_instance_color_bgr(int(item.get('group_id', 0) or 0))
        pixels = np.round(points[:, :2]).astype(np.int32).reshape(-1, 1, 2)
        if len(pixels) >= 2:
            cv2.polylines(image, [pixels], isClosed=False, color=color, thickness=2, lineType=cv2.LINE_AA)
        else:
            col, row = pixels[0, 0]
            cv2.circle(image, (int(col), int(row)), 2, color, thickness=-1, lineType=cv2.LINE_AA)

        label = f"G{item.get('group_id', 0)}:{item.get('group_type', '')}"
        if not label or label == 'G0:':
            continue
        mid_index = len(pixels) // 2
        col, row = int(pixels[mid_index, 0, 0]), int(pixels[mid_index, 0, 1])
        (text_width, text_height), _ = cv2.getTextSize(label, font, font_scale, thickness)
        h, w = image.shape[:2]
        text_x = max(4, min(col - text_width // 2, w - text_width - 4))
        text_y = max(text_height + 4, min(row, h - 4))
        cv2.rectangle(
            image,
            (text_x - 3, text_y - text_height - 6),
            (text_x + text_width + 3, text_y + 3),
            (255, 255, 255),
            thickness=-1,
        )
        cv2.putText(image, label, (text_x, text_y - 2), font, font_scale, color, thickness, lineType=cv2.LINE_AA)


def aligned_points_to_pixels(points_aligned: np.ndarray, full_map_view: dict):
    meters_per_pixel = float(full_map_view['meters_per_pixel'])
    cols = (points_aligned[:, 0] - float(full_map_view.get('cropped_x_min', full_map_view.get('x_min', 0.0)))) / meters_per_pixel
    rows = (float(full_map_view.get('cropped_y_max', full_map_view.get('y_max', 0.0))) - points_aligned[:, 1]) / meters_per_pixel
    return np.column_stack([cols, rows])


def visualize_clip(clip_dir: Path, image_name: str, out_path: Path | None):
    image_path = clip_dir / image_name
    lane_json_path = clip_dir / 'lanes.json'
    if not image_path.exists():
        raise FileNotFoundError(f'Clip image not found: {image_path}')
    if not lane_json_path.exists():
        raise FileNotFoundError(f'Clip lane json not found: {lane_json_path}')

    image = cv2.imread(str(image_path), cv2.IMREAD_COLOR)
    if image is None:
        raise RuntimeError(f'Failed to read image: {image_path}')
    payload = load_json(lane_json_path)
    draw_lane_polylines(image, payload.get('lane_instances', []), points_key='points_image')

    output_path = out_path or clip_dir / f'{Path(image_name).stem}_lanes_overlay.png'
    output_path.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(output_path), image)
    print(f'Saved clip lane overlay to: {output_path}')


def visualize_merged(clips_dir: Path, merged_json_path: Path, view_stem: str, out_path: Path | None, target: str = 'lanes'):
    manifest_path = clips_dir / 'clips_manifest.json'
    if not manifest_path.exists():
        raise FileNotFoundError(f'Clip manifest not found: {manifest_path}')
    if not merged_json_path.exists():
        raise FileNotFoundError(f'Merged lane json not found: {merged_json_path}')

    manifest = load_json(manifest_path)
    full_map_views = manifest.get('full_map_views', {})
    full_map_view = full_map_views.get(view_stem)
    if full_map_view is None:
        raise KeyError(f'Full map view "{view_stem}" not found in manifest')

    image_path = Path(full_map_view['image_path'])
    if not image_path.is_absolute():
        image_path = clips_dir / image_path
    image = cv2.imread(str(image_path), cv2.IMREAD_COLOR)
    if image is None:
        raise RuntimeError(f'Failed to read image: {image_path}')

    merged_payload = load_json(merged_json_path)
    if target == 'groups':
        lane_groups = merged_payload.get('lane_group', [])
        if not lane_groups:
            print('No lane groups to visualize')
            return
        instance_to_group: dict[int, tuple[int, str]] = {}
        for group in lane_groups:
            group_id = int(group.get('group_id', 0) or 0)
            group_type = str(group.get('type', ''))
            for line_id in group.get('line_ids', []):
                instance_to_group[int(line_id)] = (group_id, group_type)
        overlay_items = []
        for lane in merged_payload.get('lanelines', []):
            instance_id = int(lane.get('instance_id', 0) or 0)
            if instance_id not in instance_to_group:
                continue
            group_id, group_type = instance_to_group[instance_id]
            points_pre_slice = np.asarray(lane.get('points_pre_slice', lane.get('points_aligned', [])), dtype=np.float64)
            if points_pre_slice.ndim != 2 or len(points_pre_slice) == 0 or points_pre_slice.shape[1] < 2:
                continue
            overlay_items.append({
                'group_id': group_id,
                'group_type': group_type,
                'points_pixels': aligned_points_to_pixels(points_pre_slice[:, :2], full_map_view).tolist(),
            })
        draw_groups_with_labels(image, overlay_items, points_key='points_pixels')
        output_path = out_path or clips_dir / f'merged_{view_stem}_groups_overlay.png'
        output_path.parent.mkdir(parents=True, exist_ok=True)
        cv2.imwrite(str(output_path), image)
        print(f'Saved merged groups overlay to: {output_path}')
        return

    target_key = 'lanelines' if target == 'lanes' else 'curblines'
    overlay_items = []
    for lane in merged_payload.get(target_key, []):
        points_pre_slice = np.asarray(lane.get('points_pre_slice', lane.get('points_aligned', [])), dtype=np.float64)
        if points_pre_slice.ndim != 2 or len(points_pre_slice) == 0 or points_pre_slice.shape[1] < 2:
            continue
        overlay_items.append({
            'instance_id': int(lane.get('instance_id', 0) or 0),
            'class': lane.get('class'),
            'subclass': lane.get('subclass'),
            'color': lane.get('color'),
            'orientation': lane.get('orientation'),
            'points_pixels': aligned_points_to_pixels(points_pre_slice[:, :2], full_map_view).tolist(),
        })
    draw_lanes_with_labels(image, overlay_items, points_key='points_pixels')

    output_path = out_path or clips_dir / f'merged_{view_stem}_{target}_overlay.png'
    output_path.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(output_path), image)
    print(f'Saved merged {target} overlay to: {output_path}')


def main():
    ap = argparse.ArgumentParser(description='Visualize lane annotations on clip images or merged full-map images.')
    subparsers = ap.add_subparsers(dest='mode', required=True)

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

    args = ap.parse_args()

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
