"""全景模式回放数据组装。

clip 模式回放需要 merge_lanes 合并相邻 clip 重叠区的重复线；全景标注天然连续
无重叠，直接像素转 aligned map 坐标即可。frame_global2ego 构造与帧渲染逻辑
复用 merge_clip_2 / visualize_gt_hdmap_v3，下游 render_viewer_frames 无需感知
全景/clip 差异（策略模式：两种来源产出同构 merged payload）。

降级策略：全景目录无 {父目录名}.json（尚无标注）时，从 full_meta 读 source_frames
构造空标注 payload，回放仅播原始相机流，与 clip 模式的无标注行为一致。
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from merge_clip_2 import (
    build_frame_global2ego_records,
    pixel_points_to_aligned,
    resample_polyline,
)

#: 重采样间距（米），与 clip 模式 build_merged_payload 保持一致
OUTPUT_SPACING_METERS = 0.3


def find_fullmap_meta(path: str | Path) -> Path | None:
    """目录下存在 full_*.json 且同名 full_*.png 时视为全景数据集目录，返回 meta json 路径。

    与 app.py 同名函数同判定逻辑；在此独立实现以避免 app <-> viewer 循环依赖。
    """
    root = Path(path).expanduser().resolve()
    if not root.is_dir():
        return None
    for meta_path in sorted(root.glob('full_*.json')):
        if (meta_path.parent / f'{meta_path.stem}.png').exists():
            return meta_path
    return None


def is_fullmap_root(path: str | Path) -> bool:
    return find_fullmap_meta(path) is not None


def _convert_instances(instances: list[dict] | None, transform: dict) -> list[dict]:
    """像素点转 aligned map 坐标并重采样，输出字段与 clip merged payload 同构。"""
    out: list[dict] = []
    for inst in instances or []:
        pixels = np.asarray(inst.get('points_image') or [], dtype=np.float64)
        if pixels.ndim != 2 or pixels.shape[0] < 2:
            continue
        points_xy = pixel_points_to_aligned(pixels[:, :2], transform)
        points = resample_polyline(
            np.column_stack([points_xy, np.zeros(len(points_xy))]),
            OUTPUT_SPACING_METERS,
        )
        out.append({
            'instance_id': int(inst.get('instance_id', 0) or 0),
            'type': int(inst.get('type', 0) or 0),
            'class': inst.get('class'),
            'subclass': inst.get('subclass'),
            'color': inst.get('color'),
            'orientation': inst.get('orientation') or 'forward',
            'legacy_color': int(inst.get('legacy_color', 0) or 0),
            'is_road_boundary': bool(inst.get('is_road_boundary', False)),
            'point_count': len(points),
            'points_aligned': points[:, :2].tolist(),
        })
    return out


def build_fullmap_payload(fullmap_root: str | Path) -> dict:
    """构造全景回放 payload，字段结构与 clip merged payload 兼容。

    正常路径：读全景 {父目录名}.json（标注 + source_frames + 两级坐标变换）。
    降级路径：{父目录名}.json 不存在时读 full_meta，标注为空，仅播原始相机流。
    source_frames / aligned_map_to_world 缺失时从 full_meta 补齐（兼容旧标注文件）。
    """
    root = Path(fullmap_root).expanduser().resolve()
    meta_path = find_fullmap_meta(root)
    if meta_path is None:
        raise FileNotFoundError(f'未找到全景元数据（full_*.json）: {root}')

    payload: dict = {}
    lanes_path = root / f'{root.parent.name}.json'
    if lanes_path.exists():
        try:
            payload = json.loads(lanes_path.read_text(encoding='utf-8'))
        except (OSError, json.JSONDecodeError) as exc:
            raise ValueError(f'全景标注文件损坏: {lanes_path}') from exc

    source_frames: list = payload.get('source_frames') or []
    aligned_map_to_world = payload.get('aligned_map_to_world')
    transform = payload.get('clip_to_aligned_map')
    if not source_frames or aligned_map_to_world is None:
        meta = json.loads(meta_path.read_text(encoding='utf-8'))
        if not source_frames:
            source_frames = meta.get('source_frames') or []
        if aligned_map_to_world is None:
            aligned_map_to_world = meta.get('aligned_map_to_world')

    if transform is not None:
        lanelines = _convert_instances(payload.get('lane_instances'), transform)
        curblines = _convert_instances(payload.get('curb_instances'), transform)
    else:
        lanelines = []
        curblines = []

    return {
        'clip_count': 1,
        'input_lane_instance_count': len(payload.get('lane_instances') or []),
        'input_curb_instance_count': len(payload.get('curb_instances') or []),
        'lane_instance_count': len(lanelines),
        'curb_instance_count': len(curblines),
        'annotation_schema_version': 2,
        'coordinate_system': 'aligned_map',
        'merge_parameters': None,  # 全景无合并步骤
        'lanelines': lanelines,
        'curblines': curblines,
        'lane_instances': lanelines,
        'curb_instances': curblines,
        'lane_group': payload.get('lane_group') or [],
        'curb_group': payload.get('curb_group') or [],
        'aligned_map_to_world': aligned_map_to_world,
        'global2ego_convention': 'column_vector: ego_xyz_h = global2ego @ aligned_map_xyz_h',
        'frame_global2ego': build_frame_global2ego_records(source_frames, aligned_map_to_world),
    }
