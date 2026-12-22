"""从全图 JSON 切分出 clips_200x100 目录

当 lane_bev_2d 的 gt_path 下没有 clips_200x100 目录，而是有全图标注 JSON 时，
从该 JSON + BEV 全图切分出 200m×100m 的 clip 目录。

切分逻辑参考 lane-tag-2d/gen_clip.py:
- 沿轨迹累积距离，按 200m 步长（10m 重叠）切出 N 个 clip
- 每个 clip 以中心+切线方向建立局部坐标系
- 从全图 PNG 用 cv2.warpAffine warp 到 clip 局部坐标系
  (与 gen_clip.py rasterize_color_points 等价，确保道路与车道线对齐)
- 过滤车道线/路沿的 points_image，保留在窗口内的点
- 输出 clip_xxxx/{bev.png, lanes.json} + clips_manifest.json
"""

import json
import logging
import math
from pathlib import Path

import cv2
import numpy as np

logger = logging.getLogger(__name__)

# 与 lane-tag-2d/gen_clip.py 保持一致
CLIP_LENGTH_METERS = 200.0
CLIP_HEIGHT_METERS = 100.0
CLIP_OVERLAP_METERS = 10.0


def derive_clip_image_stem(image_path: str) -> str:
    """从全图文件名推导 clip 图的 stem，与 lane-tag-2d 保持一致。

    全图: full_<stem>.png 或 full_<stem>_bev.png
    clip: <stem>.png (例如 localization_v2.png)

    若无法按约定解析，则退化为 "bev"。
    """
    stem = Path(image_path).stem
    if stem.startswith("full_"):
        stem = stem[len("full_"):]
    if stem.endswith("_bev"):
        stem = stem[: -len("_bev")]
    return stem or "bev"


def derive_clip_naming(lane_source: str, image_path: str) -> dict:
    """根据 lane_source 推导 clip 输出命名 (统一简化规则, 2026-08-19 更新)。

    图片 / lanes 统一命名为 localization 系列 (简化设计, 与产线实际产物对齐):
      - bev_stem  固定为 localization_bev
      - lanes_stem 固定为 localization

    pose_source 仍按 lane_source 派生, 保留数据源语义 (localization / ins_data):
      - localization_v2_bev -> localization (丢 _bev 丢 _v2)
      - localization_bev    -> localization (丢 _bev)
      - ins_data_bev        -> ins_data     (丢 _bev)
      - localization        -> localization (补 _bev 后丢, 仍为 localization)
      - 缺省 / 推导失败    -> localization (兜底)

    返回:
        bev_stem: localization_bev
        image_filename: localization_bev.png
        lanes_stem: localization
        lanes_filename: localization_lanes.json
        pose_source: localization / ins_data
        legacy_lanes_filename: lanes.json (兼容老数据)
    """
    # 图片 / lanes 统一命名
    bev_stem = "localization_bev"
    image_filename = f"{bev_stem}.png"
    lanes_stem = "localization"
    lanes_filename = f"{lanes_stem}_lanes.json"
    legacy_lanes_filename = "lanes.json"

    # pose_source 派生: lane_source 去 _bev 去 _v2
    src = lane_source or derive_clip_image_stem(image_path)
    if src.endswith("_bev"):
        src = src[: -len("_bev")]
    if src.endswith("_v2"):
        src = src[: -len("_v2")]
    pose_source = src or "localization"
    if pose_source not in ("localization", "ins_data"):
        pose_source = "localization"

    return {
        "bev_stem": bev_stem,
        "image_filename": image_filename,
        "lanes_stem": lanes_stem,
        "lanes_filename": lanes_filename,
        "pose_source": pose_source,
        "legacy_lanes_filename": legacy_lanes_filename,
    }


def build_clip_rotation(tangent_direction: np.ndarray) -> np.ndarray:
    """从切线方向构建 clip 局部坐标系旋转矩阵 (world→local)。

    R @ tangent_world ≈ [1, 0] (切线对齐到 u 轴)
    """
    dx, dy = float(tangent_direction[0]), float(tangent_direction[1])
    yaw = math.atan2(dy, dx)
    cos_yaw = math.cos(-yaw)
    sin_yaw = math.sin(-yaw)
    return np.array([
        [cos_yaw, -sin_yaw],
        [sin_yaw, cos_yaw],
    ], dtype=np.float64)


def transform_points_to_clip_frame(
    points_xy: np.ndarray, origin_xy: np.ndarray, rotation: np.ndarray,
) -> np.ndarray:
    """aligned_map → clip 局部坐标 (world→local)。"""
    if len(points_xy) == 0:
        return np.empty((0, 2), dtype=np.float64)
    return (points_xy - origin_xy) @ rotation.T


def pixel_to_aligned_map(
    px: float, py: float,
    cropped_x_min: float, cropped_y_max: float,
    meters_per_pixel: float,
) -> tuple:
    """全图像素 → aligned_map 米制坐标。"""
    x = cropped_x_min + px * meters_per_pixel
    y = cropped_y_max - py * meters_per_pixel
    return (x, y)


def clip_local_to_image_pixels(
    local_pts: np.ndarray, u_min: float, v_max: float, meters_per_pixel: float,
) -> np.ndarray:
    """clip 局部 (u, v) → clip 图像像素 (col, row)。"""
    cols = (local_pts[:, 0] - u_min) / meters_per_pixel
    rows = (v_max - local_pts[:, 1]) / meters_per_pixel
    return np.column_stack([cols, rows]).round().astype(np.int32)


def build_clip_warp_matrix(
    origin_xy: np.ndarray,
    rotation: np.ndarray,
    u_min: float,
    v_max: float,
    cropped_x_min: float,
    cropped_y_max: float,
    meters_per_pixel: float,
) -> np.ndarray:
    """计算从 clip 局部图像 (u, v) → 全图像素 (col, row) 的 2x3 affine 矩阵。

    逻辑:
      1) (col_l, row_l) → (u, v):     u = col_l*mpp + u_min,  v = v_max - row_l*mpp
      2) (u, v) → (x, y) world:      world = R.T @ (u, v) + origin_xy
         rotation 是 world→local (R @ tangent_world = [1,0])
         local→world 需要用 R.T
      3) (x, y) world → (col_w, row_w) full image
    """
    # rotation 是 world→local，warp 需要 local→world，所以用转置
    R = np.asarray(rotation, dtype=np.float64).T
    ox, oy = float(origin_xy[0]), float(origin_xy[1])
    offset_x = R[0, 0] * u_min + R[0, 1] * v_max + ox - cropped_x_min
    offset_y = cropped_y_max - R[1, 0] * u_min - R[1, 1] * v_max - oy
    M = np.array([
        [R[0, 0], -R[0, 1], offset_x / meters_per_pixel],
        [-R[1, 0], R[1, 1], offset_y / meters_per_pixel],
    ], dtype=np.float64)
    return M


def warp_full_bev_to_clip(
    full_bev: np.ndarray,
    window: dict,
    cropped_x_min: float,
    cropped_y_max: float,
    meters_per_pixel: float,
) -> np.ndarray:
    """用 affine warp 将全图 BEV 变换到 clip 局部图像。"""
    u_min, u_max = window['u_min'], window['u_max']
    v_min, v_max = window['v_min'], window['v_max']
    origin_xy = np.asarray(window['origin_xy'], dtype=np.float64)
    rotation = np.asarray(window['rotation'], dtype=np.float64)
    width = max(1, int(round((u_max - u_min) / meters_per_pixel)))
    height = max(1, int(round((v_max - v_min) / meters_per_pixel)))
    M = build_clip_warp_matrix(
        origin_xy, rotation, u_min, v_max,
        cropped_x_min, cropped_y_max, meters_per_pixel,
    )
    return cv2.warpAffine(
        full_bev, M, (width, height),
        flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP,
        borderMode=cv2.BORDER_REPLICATE,
    )


def interpolate_polyline_xy(
    points: np.ndarray, distances: np.ndarray, target_distance: float,
) -> np.ndarray:
    """在折线上按累积距离插值获取 (x, y)。"""
    if len(points) == 0:
        return np.array([0.0, 0.0])
    if target_distance <= distances[0]:
        return points[0].copy()
    if target_distance >= distances[-1]:
        return points[-1].copy()
    idx = int(np.searchsorted(distances, target_distance, side='right')) - 1
    idx = max(0, min(idx, len(points) - 2))
    seg_len = distances[idx + 1] - distances[idx]
    if seg_len < 1e-9:
        return points[idx].copy()
    t = (target_distance - distances[idx]) / seg_len
    return points[idx] + t * (points[idx + 1] - points[idx])


def estimate_tangent_direction(
    points: np.ndarray, distances: np.ndarray,
    center_distance: float, sample_radius: float = 10.0,
) -> np.ndarray:
    """在轨迹中心点处用 ±sample_radius 的弦方向估计切线。"""
    d_before = max(0.0, center_distance - sample_radius)
    d_after = min(distances[-1] if len(distances) > 0 else 0.0,
                  center_distance + sample_radius)
    p_before = interpolate_polyline_xy(points, distances, d_before)
    p_after = interpolate_polyline_xy(points, distances, d_after)
    direction = p_after - p_before
    norm = np.linalg.norm(direction)
    if norm < 1e-6:
        return np.array([1.0, 0.0])
    return direction / norm


def build_clip_windows(
    aligned_traj_xy: np.ndarray,
    cumulative_distances: np.ndarray,
    clip_length: float,
    clip_height: float,
    overlap: float,
) -> list:
    """构建 clip 窗口 (中心坐标系, u∈[-100,100], v∈[-50,50])。"""
    if len(aligned_traj_xy) == 0:
        return []

    total_distance = float(cumulative_distances[-1])
    step = max(clip_length - overlap, 1.0)
    half_h = clip_height * 0.5

    final_start = max(0.0, total_distance - clip_length)
    starts = [0.0]
    while starts[-1] + step < final_start - 1e-6:
        starts.append(starts[-1] + step)
    if abs(starts[-1] - final_start) > 1e-6:
        starts.append(final_start)

    windows = []
    for clip_index, start_distance in enumerate(starts):
        end_distance = min(start_distance + clip_length, total_distance)
        center_distance = 0.5 * (start_distance + end_distance)

        center_xy = interpolate_polyline_xy(
            aligned_traj_xy, cumulative_distances, center_distance)
        tangent = estimate_tangent_direction(
            aligned_traj_xy, cumulative_distances, center_distance)
        rotation = build_clip_rotation(tangent)

        # 轨迹段在 clip 局部坐标的 v 均值，用于动态调整 v 范围
        mask = ((cumulative_distances >= start_distance)
                & (cumulative_distances <= end_distance))
        segment = aligned_traj_xy[mask]
        local_seg = transform_points_to_clip_frame(segment, center_xy, rotation)
        local_center_v = float(np.mean(local_seg[:, 1])) if len(local_seg) > 0 else 0.0

        windows.append({
            'clip_id': clip_index,
            'origin_xy': center_xy.tolist(),
            'rotation': rotation.tolist(),
            'u_min': -clip_length * 0.5,
            'u_max': clip_length * 0.5,
            'v_min': local_center_v - half_h,
            'v_max': local_center_v + half_h,
            'start_distance_meters': float(start_distance),
            'end_distance_meters': float(end_distance),
            'center_distance_meters': float(center_distance),
        })

    return windows


def split_clips_from_full_map(data: dict, bev_png_path: str, out_dir: str) -> dict:
    """从全图 JSON 切分出 clips_200x100 目录 (warp 方式, 与 lane-tag-2d 对齐)。

    :param data: 全图标注 JSON 数据
    :param bev_png_path: 全图 BEV PNG 路径
    :param out_dir: 输出目录 (clips_200x100)
    :return: manifest 数据
    """
    trajectory = data.get('aligned_trajectory', [])
    canvas = data.get('canvas', {})
    lane_instances = data.get('lane_instances', [])
    curb_instances = data.get('curb_instances', [])
    lane_groups = data.get('lane_group', [])
    curb_groups = data.get('curb_group', [])
    lane_source = data.get('lane_source', '') or ''
    source_frames = data.get('source_frames', [])
    meters_per_pixel = float(data.get('meters_per_pixel', canvas.get('meters_per_pixel', 0.1)))

    naming = derive_clip_naming(lane_source, bev_png_path)
    bev_stem = naming['bev_stem']
    image_filename = naming['image_filename']
    lanes_filename = naming['lanes_filename']
    pose_source = naming['pose_source']
    legacy_lanes_filename = naming['legacy_lanes_filename']
    overlay_filename = f"{bev_stem}_overlay_verify.png"

    aligned_traj_xy = np.array(trajectory, dtype=np.float64) if trajectory else np.empty((0, 2))
    cumulative_distances = np.zeros(len(aligned_traj_xy), dtype=np.float64)
    if len(aligned_traj_xy) > 1:
        seg_lens = np.linalg.norm(np.diff(aligned_traj_xy, axis=0), axis=1)
        cumulative_distances = np.concatenate([[0.0], np.cumsum(seg_lens)])

    windows = build_clip_windows(
        aligned_traj_xy, cumulative_distances,
        CLIP_LENGTH_METERS, CLIP_HEIGHT_METERS, CLIP_OVERLAP_METERS,
    )
    if not windows:
        raise ValueError(f"无法构建 clip 窗口: trajectory 长度={len(trajectory)}")

    full_bev = cv2.imread(bev_png_path)
    if full_bev is None:
        raise ValueError(f"无法读取全图 BEV: {bev_png_path}")

    cropped_x_min = float(canvas.get('cropped_x_min', canvas.get('x_min', 0.0)))
    cropped_y_max = float(canvas.get('cropped_y_max', canvas.get('y_max', 0.0)))

    out_path = Path(out_dir)
    out_path.mkdir(parents=True, exist_ok=True)

    # full_map_views 复用 clip 输出名同源 (localization_v2_bev / ins_data_bev 等)
    full_map_views = [{
        "bev_path": str(Path(bev_png_path).resolve()),
        "meters_per_pixel": meters_per_pixel,
        "lane_source": lane_source or bev_stem,
        "image_filename": image_filename,
    }]

    manifest = {
        'root': str(out_path),
        'clip_count': len(windows),
        'clip_length_meters': CLIP_LENGTH_METERS,
        'clip_height_meters': CLIP_HEIGHT_METERS,
        'clip_overlap_meters': CLIP_OVERLAP_METERS,
        'meters_per_pixel': meters_per_pixel,
        'bev_sources': [bev_stem],
        'pose_sources': [pose_source],
        'full_map_views': full_map_views,
        'lane_source': lane_source or bev_stem,
        'clips': [],
    }

    for window in windows:
        clip_id = window['clip_id']
        clip_dir = out_path / f'clip_{clip_id:04d}'
        clip_dir.mkdir(parents=True, exist_ok=True)

        # warp 全图 → clip 局部图像
        clip_bev = warp_full_bev_to_clip(
            full_bev, window, cropped_x_min, cropped_y_max, meters_per_pixel)
        clip_bev_path = clip_dir / image_filename
        cv2.imwrite(str(clip_bev_path), clip_bev)

        # 过滤车道线/路沿: 全图像素 → aligned_map → clip 局部 → 窗口过滤 → clip 像素
        origin_xy = np.asarray(window['origin_xy'], dtype=np.float64)
        rotation = np.asarray(window['rotation'], dtype=np.float64)
        u_min, u_max = window['u_min'], window['u_max']
        v_min, v_max = window['v_min'], window['v_max']

        def _filter_instance(instance):
            pts_px = np.asarray(instance.get('points_image', []), dtype=np.float64)
            if pts_px.ndim == 1:
                pts_px = pts_px.reshape(-1, 2)
            if len(pts_px) == 0:
                return None
            # 全图像素 → aligned_map
            pts_am = np.array([
                pixel_to_aligned_map(px, py, cropped_x_min, cropped_y_max, meters_per_pixel)
                for px, py in pts_px
            ])
            # aligned_map → clip 局部
            local_pts = transform_points_to_clip_frame(pts_am, origin_xy, rotation)
            # 窗口过滤
            mask = ((local_pts[:, 0] >= u_min) & (local_pts[:, 0] <= u_max)
                    & (local_pts[:, 1] >= v_min) & (local_pts[:, 1] <= v_max))
            local_in = local_pts[mask]
            if len(local_in) == 0:
                return None
            # clip 局部 → clip 图像像素
            image_pts = clip_local_to_image_pixels(local_in, u_min, v_max, meters_per_pixel)
            return {**instance, 'points_image': image_pts.tolist()}

        clip_lanes = []
        for lane in lane_instances:
            result = _filter_instance(lane)
            if result is not None:
                clip_lanes.append(result)

        clip_curbs = []
        for curb in curb_instances:
            result = _filter_instance(curb)
            if result is not None:
                clip_curbs.append(result)

        # 过滤 lane_group / curb_group: 只保留该 clip 中包含 group 全部 line_ids 的 group
        clip_lane_ids = {lane['instance_id'] for lane in clip_lanes if 'instance_id' in lane}
        clip_curb_ids = {curb['instance_id'] for curb in clip_curbs if 'instance_id' in curb}

        clip_lane_groups = []
        for grp in lane_groups:
            line_ids = grp.get('line_ids', [])
            if line_ids and all(lid in clip_lane_ids for lid in line_ids):
                clip_lane_groups.append(grp)

        clip_curb_groups = []
        for grp in curb_groups:
            line_ids = grp.get('line_ids', [])
            if line_ids and all(lid in clip_curb_ids for lid in line_ids):
                clip_curb_groups.append(grp)

        # 提取该 clip 的 source_frames (按轨迹距离窗口过滤, 与 split_clips.py 保持一致)
        start_distance = window['start_distance_meters']
        end_distance = window['end_distance_meters']
        if source_frames and len(cumulative_distances) > 0:
            # 按 ts 时间映射到轨迹距离: source_frames 顺序与 trajectory 顺序一致
            n = min(len(source_frames), len(cumulative_distances))
            dists = cumulative_distances[:n]
            sf_mask = (dists >= start_distance) & (dists <= end_distance)
            clip_source_frames = []
            for idx in np.nonzero(sf_mask)[0]:
                sf = source_frames[int(idx)]
                clip_source_frames.append(sf)
        else:
            clip_source_frames = []

        lanes_data = {
            'clip_id': clip_id,
            'clip_length_meters': CLIP_LENGTH_METERS,
            'clip_height_meters': CLIP_HEIGHT_METERS,
            'meters_per_pixel': meters_per_pixel,
            'clip_to_aligned_map': {
                'origin_xy': window['origin_xy'],
                'rotation': window['rotation'],
                'u_min': u_min,
                'u_max': u_max,
                'v_min': v_min,
                'v_max': v_max,
                'meters_per_pixel': meters_per_pixel,
            },
            'aligned_map_to_world': data.get('aligned_map_to_world', {}),
            'source_frames': clip_source_frames,
            'lane_instances': clip_lanes,
            'curb_instances': clip_curbs,
            'lane_group': clip_lane_groups,
            'curb_group': clip_curb_groups,
        }

        lanes_json_path = clip_dir / lanes_filename
        with open(lanes_json_path, 'w', encoding='utf-8') as f:
            json.dump(lanes_data, f, ensure_ascii=False, indent=2)
        # 兼容老数据: 同时写一份通用 lanes.json (指向同一份数据)
        legacy_path = clip_dir / legacy_lanes_filename
        if legacy_path != lanes_json_path:
            with open(legacy_path, 'w', encoding='utf-8') as f:
                json.dump(lanes_data, f, ensure_ascii=False, indent=2)

        # 生成 overlay_verify (派生名 + 通用名两份)
        overlay = clip_bev.copy()
        for lane in clip_lanes:
            pts = np.asarray(lane.get('points_image', []), dtype=np.int32)
            if len(pts) > 1:
                cv2.polylines(overlay, [pts], False, (0, 255, 0), 2)
        for curb in clip_curbs:
            pts = np.asarray(curb.get('points_image', []), dtype=np.int32)
            if len(pts) > 1:
                cv2.polylines(overlay, [pts], False, (255, 0, 0), 2)
        cv2.imwrite(str(clip_dir / overlay_filename), overlay)

        manifest['clips'].append({
            'clip_id': clip_id,
            'directory': f'clip_{clip_id:04d}',
            'bev_path': str(clip_bev_path),
            'lanes_json': str(lanes_json_path),
            'image_filename': image_filename,
            'lanes_filename': lanes_filename,
            'pose_source': pose_source,
            'origin_xy': window['origin_xy'],
            'rotation': window['rotation'],
            'u_min': u_min,
            'u_max': u_max,
            'v_min': v_min,
            'v_max': v_max,
            'x_min': u_min,
            'x_max': u_max,
            'y_min': v_min,
            'y_max': v_max,
            'start_distance_meters': window['start_distance_meters'],
            'end_distance_meters': window['end_distance_meters'],
            'center_distance_meters': window['center_distance_meters'],
        })

    manifest_path = out_path / 'clips_manifest.json'
    with open(manifest_path, 'w', encoding='utf-8') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    logger.info("切分完成: %d 个 clip -> %s", len(windows), out_dir)
    return manifest
