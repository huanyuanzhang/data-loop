"""每帧位姿计算 - 从全图标注 source_frames 计算 global2ego 矩阵

职责单一: 只负责从全图标注 JSON 的 source_frames + aligned_map_to_world
计算每一帧的 global2ego (列向量 4x4 齐次变换矩阵)，不涉及几何裁剪或文件输出。

坐标系约定 (与全图标注 JSON 的元数据一致):
    world_xy = aligned_xy @ aligned_map_to_world.rotation + start_xy   (行向量)
    ego_xyz  = (world_xyz - world_translation) @ world_rotation        (行向量)

返回矩阵采用列向量约定:
    ego_h = global2ego @ aligned_h
"""

from __future__ import annotations

import numpy as np


def build_global2ego_matrix(aligned_map_to_world: dict, source_frame: dict) -> np.ndarray:
    """构造 aligned_map -> ego 的列向量 4x4 齐次变换矩阵。

    :param aligned_map_to_world: 全局地图对齐到世界坐标的元数据，含
        start_xy (2 维) 与 rotation (2x2)
    :param source_frame: 单帧位姿，含 world_rotation (3x3) 与
        world_translation (3 维)
    :return: 4x4 列向量变换矩阵
    """
    start_xy = np.asarray(aligned_map_to_world['start_xy'], dtype=np.float64)
    aligned_to_world_rotation = np.asarray(aligned_map_to_world['rotation'], dtype=np.float64)
    world_rotation = np.asarray(source_frame['world_rotation'], dtype=np.float64)
    world_translation = np.asarray(source_frame['world_translation'], dtype=np.float64)

    world_from_aligned = np.eye(4, dtype=np.float64)
    world_from_aligned[:2, :2] = aligned_to_world_rotation.T
    world_from_aligned[:3, 3] = [start_xy[0], start_xy[1], 0.0]

    ego_from_world = np.eye(4, dtype=np.float64)
    ego_from_world[:3, :3] = world_rotation.T
    ego_from_world[:3, 3] = -world_rotation.T @ world_translation

    return ego_from_world @ world_from_aligned


def source_frame_key(source_frame: dict) -> tuple:
    """生成 source_frame 的稳定去重键 (同一帧可能重复出现)。"""
    if source_frame.get('selected_pose_index') is not None:
        return 'pose', int(source_frame['selected_pose_index'])
    if source_frame.get('frame_file'):
        return 'frame_file', str(source_frame['frame_file'])
    return 'timestamp', float(source_frame.get('ts', 0.0))


def build_frame_global2ego_records(
    source_frames: list[dict],
    aligned_map_to_world: dict | None,
) -> list[dict]:
    """去重 source_frames，为每一帧计算 global2ego，输出规整后的 frame 列表。

    :param source_frames: 全图标注 JSON 的 source_frames 数组
    :param aligned_map_to_world: 全局地图 -> 世界坐标元数据；为 None 时返回空列表
    :return: [{'selected_pose_index', 'sampled_traj_index', 'frame_file',
               'camera_file', 'ts', 'global2ego'}, ...]
    """
    if aligned_map_to_world is None:
        return []

    records: list[dict] = []
    seen: set = set()
    for source_frame in source_frames:
        key = source_frame_key(source_frame)
        if key in seen:
            continue
        if 'world_rotation' not in source_frame or 'world_translation' not in source_frame:
            continue
        seen.add(key)
        records.append({
            'selected_pose_index': source_frame.get('selected_pose_index'),
            'sampled_traj_index': source_frame.get('sampled_traj_index'),
            'frame_file': source_frame.get('frame_file'),
            'camera_file': source_frame.get('camera_file'),
            'ts': source_frame.get('ts'),
            'global2ego': build_global2ego_matrix(aligned_map_to_world, source_frame).tolist(),
        })

    records.sort(key=lambda item: (
        item['selected_pose_index'] is None,
        item['selected_pose_index'] if item['selected_pose_index'] is not None else item['ts'],
    ))
    return records