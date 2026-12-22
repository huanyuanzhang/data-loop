"""全图标注 → GT_HDMAP_V4 每帧标注

职责单一: 将全图标注 JSON (车道线/路沿在像素坐标) 分配到每一帧，输出 ego 坐标系下
的 GT_HDMAP_V4 格式标注 (每个帧一个 JSON + manifest.json)。

坐标变换链:
    全图像素 (points_image) -> aligned_map (米制 XY, 复用 clip_splitter.pixel_to_aligned_map)
                             -> ego (列向量 global2ego 矩阵)
                             -> 裁剪车辆前方 [forward_min, forward_max] 米

几何变换、裁剪、输出格式对齐 check_lane_is_ok/generate_map_gt.py 的 GT_HDMAP_V4。
"""

from __future__ import annotations

import json
import logging
import math
from pathlib import Path

import numpy as np

from gt_push_prehandle.lane_bev_2d.clip_splitter import pixel_to_aligned_map
from gt_push_prehandle.lane_bev_2d.config import LaneBev2dConfig
from gt_push_prehandle.lane_bev_2d.pose import build_frame_global2ego_records

logger = logging.getLogger(__name__)

EPSILON = 1e-9

# 等距加密参数 (与 util/densify_points.py 保持一致)
DENSIFY_STEP_METERS = 1.0
DENSIFY_THRESHOLD_METERS = 1.6


# ---------------------------------------------------------------
# 几何变换 (纯函数, 与 generate_map_gt.py 对齐)
# ---------------------------------------------------------------

def transform_points(points_aligned: np.ndarray, global2ego: np.ndarray) -> np.ndarray:
    """aligned_map XYZ 点经列向量 4x4 矩阵变换到 ego 坐标。"""
    homogeneous = np.column_stack([points_aligned[:, :3], np.ones(len(points_aligned))])
    return (global2ego @ homogeneous.T).T[:, :3]


def clip_segment_to_axis_range(point_a: np.ndarray, point_b: np.ndarray, axis: int, min_val: float, max_val: float):
    """将单个 3D 线段沿指定轴裁剪到闭区间 [min_val, max_val]。

    axis=0 表示 ego-x (前方), axis=1 表示 ego-y (左右)。
    """
    delta = float(point_b[axis] - point_a[axis])
    if abs(delta) < EPSILON:
        if min_val <= point_a[axis] <= max_val:
            return point_a, point_b
        return None

    t0 = (min_val - point_a[axis]) / delta
    t1 = (max_val - point_a[axis]) / delta
    enter, exit = max(0.0, min(t0, t1)), min(1.0, max(t0, t1))
    if enter > exit:
        return None
    return point_a + enter * (point_b - point_a), point_a + exit * (point_b - point_a)


def append_point(points: list[np.ndarray], point: np.ndarray) -> None:
    """追加点，除非与上一个点重复。"""
    if not points or np.linalg.norm(point - points[-1]) > EPSILON:
        points.append(point)


def clip_polyline_to_axis_range(points_ego: np.ndarray, axis: int, min_val: float, max_val: float) -> list[np.ndarray]:
    """沿指定轴裁剪折线，返回落在 [min_val, max_val] 内的连续片段。"""
    pieces: list[np.ndarray] = []
    current: list[np.ndarray] = []
    for point_a, point_b in zip(points_ego[:-1], points_ego[1:]):
        clipped = clip_segment_to_axis_range(point_a, point_b, axis, min_val, max_val)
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


def make_line_item(lane: dict, piece: np.ndarray, piece_index: int, output_instance_id: int) -> dict:
    """创建一条裁剪后的线元素，保留全部语义属性。"""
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
    lateral_max: float,
) -> tuple[list[dict], dict[int, list[int]]]:
    """将一类元素 (车道线或路沿) 变换到 ego 坐标系并裁剪。

    裁剪范围: 前方 [x_min, x_max], 左右 [-lateral_max, lateral_max]。
    :return: (线元素列表, source_instance_id -> 每帧 instance_ids 的映射)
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
        piece_index = 0
        for piece in clip_polyline_to_axis_range(points_ego, 0, x_min, x_max):
            for sub_piece in clip_polyline_to_axis_range(piece, 1, -lateral_max, lateral_max):
                output.append(make_line_item(lane, sub_piece, piece_index, output_instance_id))
                source_to_instance_ids.setdefault(source_instance_id, []).append(output_instance_id)
                output_instance_id += 1
                piece_index += 1
    return output, source_to_instance_ids


def build_frame_groups(
    merged_groups: list[dict],
    source_to_instance_ids: dict[int, list[int]],
) -> list[dict]:
    """将 group 的 source_instance_id 映射为每帧 instance_id。"""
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


# ---------------------------------------------------------------
# 等距加密 (移植 util/densify_points.py 核心算法, 作用于内存中的 points_image)
# ---------------------------------------------------------------

def _densify_segment(a: list, b: list, meters_per_pixel: float) -> list:
    """对单条像素线段 a->b 等距插点，返回含两端点的点列表。"""
    if meters_per_pixel * math.hypot(b[0] - a[0], b[1] - a[1]) <= DENSIFY_THRESHOLD_METERS:
        return [a, b]

    out = [a]
    cursor = a
    while True:
        cur_m = meters_per_pixel * math.hypot(b[0] - cursor[0], b[1] - cursor[1])
        if cur_m <= DENSIFY_THRESHOLD_METERS:
            out.append(b)
            break
        t = DENSIFY_STEP_METERS / cur_m
        nxt = [cursor[0] + (b[0] - cursor[0]) * t,
               cursor[1] + (b[1] - cursor[1]) * t]
        out.append(nxt)
        cursor = nxt
    return out


def _densify_polyline(points: list, meters_per_pixel: float) -> list:
    """对整条像素折线等距插点。"""
    if len(points) < 2:
        return points
    out = [points[0][:]]
    for i in range(len(points) - 1):
        seg = _densify_segment(points[i], points[i + 1], meters_per_pixel)
        out.extend(seg[1:])
    return out


def densify_points_image(instances: list[dict], meters_per_pixel: float) -> list[dict]:
    """对 instances 的 points_image 按 DENSIFY_STEP_METERS 等距加密 (像素坐标)。

    返回新列表，不改动入参；点数不足 2 或格式非法则原样保留。
    """
    result: list[dict] = []
    for instance in instances:
        points_px = instance.get('points_image')
        if not isinstance(points_px, list) or len(points_px) < 2 or not isinstance(points_px[0], list):
            result.append(instance)
            continue
        record = dict(instance)
        record['points_image'] = _densify_polyline(points_px, meters_per_pixel)
        result.append(record)
    return result


# ---------------------------------------------------------------
# 像素 -> aligned_map 坐标 (复用 clip_splitter.pixel_to_aligned_map)
# ---------------------------------------------------------------

def pixel_instances_to_aligned(
    instances: list[dict],
    cropped_x_min: float,
    cropped_y_max: float,
    meters_per_pixel: float,
) -> list[dict]:
    """将 instances 的 points_image (像素) 转为 aligned_map 米制 XY (附 points_aligned)。

    保留原始字段，仅新增 points_aligned 并补齐 orientation 默认值。
    点链不足 2 个点或形状非法时丢弃。
    """
    records: list[dict] = []
    for instance in instances:
        points_px = np.asarray(instance.get('points_image', []), dtype=np.float64)
        if points_px.ndim != 2 or len(points_px) < 2 or points_px.shape[1] < 2:
            continue
        points_aligned = np.array([
            pixel_to_aligned_map(px, py, cropped_x_min, cropped_y_max, meters_per_pixel)
            for px, py in points_px[:, :2]
        ], dtype=np.float64)
        record = dict(instance)
        record['points_aligned'] = points_aligned.tolist()
        record.setdefault('orientation', 'forward')
        records.append(record)
    return records


# ---------------------------------------------------------------
# 每帧 payload / 文件命名 (对齐 generate_map_gt.py)
# ---------------------------------------------------------------

def make_frame_payload(
    frame: dict,
    lanes: list[dict],
    curbs: list[dict],
    lane_groups: list[dict],
    curb_groups: list[dict],
    x_min: float,
    x_max: float,
    lateral_max: float,
) -> dict:
    """生成一帧的 GT_HDMAP_V4 payload (ego 坐标系)。"""
    global2ego = np.asarray(frame['global2ego'], dtype=np.float64)
    lanelines, lane_source_to_ids = process_lines(lanes, global2ego, x_min, x_max, lateral_max)
    curblines, curb_source_to_ids = process_lines(curbs, global2ego, x_min, x_max, lateral_max)
    frame_lane_groups = build_frame_groups(lane_groups, lane_source_to_ids)
    frame_curb_groups = build_frame_groups(curb_groups, curb_source_to_ids)

    return {
        'coordinate_system': 'ego',
        'global_coordinate_system': 'aligned_map',
        'forward_range_meters': [float(x_min), float(x_max)],
        'lateral_range_meters': [float(-lateral_max), float(lateral_max)],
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
            'source': 'full_map_per_frame',
            'is_in_tunnel': False,
        },
    }


def output_filename(frame: dict) -> str:
    """根据 frame_file 或 selected_pose_index 推导每帧文件名。"""
    frame_file = frame.get('frame_file')
    if frame_file:
        return Path(frame_file).name
    pose_index = frame.get('selected_pose_index')
    if pose_index is None:
        raise ValueError('frame record 既无 frame_file 也无 selected_pose_index')
    return f'{int(pose_index):06d}.json'


# ---------------------------------------------------------------
# 主入口
# ---------------------------------------------------------------

def split_full_map_to_frames(
    full_map_data: dict,
    output_dir: str,
    config: LaneBev2dConfig | None = None,
) -> dict:
    """从全图标注 JSON 生成 GT_HDMAP_V4 格式的每帧标注目录。

    :param full_map_data: 全图标注 JSON 数据 (已加载)
    :param output_dir: 输出目录 (GT_HDMAP_V4)
    :param config: lane_bev_2d 配置；为 None 时使用默认配置
    :return: manifest 字典 (含统计信息)
    """
    config = config or LaneBev2dConfig()
    x_min = float(config.forward_min_meters)
    x_max = float(config.forward_max_meters)
    lateral_max = float(config.lateral_max_meters)
    if x_max <= x_min:
        raise ValueError(f'forward_max_meters({x_max}) 必须大于 forward_min_meters({x_min})')
    if lateral_max < 0:
        raise ValueError(f'lateral_max_meters({lateral_max}) 不能为负')
    target = config.per_frame_target

    canvas = full_map_data.get('canvas', {})
    meters_per_pixel = float(
        full_map_data.get('meters_per_pixel', canvas.get('meters_per_pixel', 0.1)))
    cropped_x_min = float(canvas.get('cropped_x_min', canvas.get('x_min', 0.0)))
    cropped_y_max = float(canvas.get('cropped_y_max', canvas.get('y_max', 0.0)))
    aligned_map_to_world = full_map_data.get('aligned_map_to_world')

    # 先对全图标点按 1m 等距加密，再转 aligned_map 坐标
    lane_instances = full_map_data.get('lane_instances', [])
    curb_instances = full_map_data.get('curb_instances', [])

    if target in ('lanes', 'both'):
        lanes = pixel_instances_to_aligned(
            densify_points_image(lane_instances, meters_per_pixel),
            cropped_x_min, cropped_y_max, meters_per_pixel)
    else:
        lanes = []

    if target in ('curbs', 'both'):
        curbs = pixel_instances_to_aligned(
            densify_points_image(curb_instances, meters_per_pixel),
            cropped_x_min, cropped_y_max, meters_per_pixel)
    else:
        curbs = []

    lane_groups = full_map_data.get('lane_group', []) if target in ('lanes', 'both') else []
    curb_groups = full_map_data.get('curb_group', []) if target in ('curbs', 'both') else []

    frames = build_frame_global2ego_records(
        full_map_data.get('source_frames', []), aligned_map_to_world)
    if not frames:
        raise ValueError('全图标注无可用 source_frames 位姿记录')

    out_path = Path(output_dir)
    out_path.mkdir(parents=True, exist_ok=True)

    written = 0
    total_lanes = 0
    total_curbs = 0
    total_lane_groups = 0
    total_curb_groups = 0
    for frame in frames:
        output_path = out_path / output_filename(frame)
        payload = make_frame_payload(
            frame, lanes, curbs, lane_groups, curb_groups, x_min, x_max, lateral_max)
        output_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2))
        written += 1
        total_lanes += len(payload['lanelines'])
        total_curbs += len(payload['curblines'])
        total_lane_groups += len(payload['lane_group'])
        total_curb_groups += len(payload['curb_group'])

    manifest = {
        'format': 'GT_HDMAP_V4',
        'coordinate_system': 'ego',
        'global_coordinate_system': 'aligned_map',
        'forward_range_meters': [float(x_min), float(x_max)],
        'lateral_range_meters': [float(-lateral_max), float(lateral_max)],
        'target': target,
        'frame_count': written,
        'total_frame_lanelines': total_lanes,
        'total_frame_curblines': total_curbs,
        'total_frame_lane_groups': total_lane_groups,
        'total_frame_curb_groups': total_curb_groups,
    }
    (out_path / 'manifest.json').write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2))
    logger.info(
        '生成 GT_HDMAP_V4: %d 帧, %d 车道线段, %d 路沿段, %d 车道线组, %d 路沿组 -> %s',
        written, total_lanes, total_curbs, total_lane_groups, total_curb_groups, out_path)
    return manifest