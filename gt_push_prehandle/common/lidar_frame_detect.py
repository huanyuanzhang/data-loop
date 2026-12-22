"""点云坐标系检测 — meta-lidar-frame 与 nn-video 共用唯一实现。

迁移自 gt_web_8769/script/dw_data_tools/lidar_frame_detect.py
约定 (Deepway OD-GT / UDF):
- 同一 clip 内所有 lidar 共享坐标系
- 固态雷达无效填充点在 translation → 已在 ego
- 无效点在原点 → 仍在 lidar 系
- 机械雷达通常无填充点特征, 单路判不明时跟序列共识
"""

from __future__ import annotations

from typing import Dict, Optional

import numpy as np

# 与历史行为保持一致的分阈值
FILL_AT_TRANS_RATIO = 0.05
FILL_AT_ZERO_RATIO = 0.05
FILL_TOLERANCE = 0.01
MIN_POINTS_META = 500
MIN_POINTS_SEQUENCE = 1000


def infer_lidar_in_vehicle_spatial(points: np.ndarray) -> Optional[bool]:
    """无填充点特征时 (常见于 pcd→npy 后) 用空间分布推断是否已在车身系。

    :return: True=车身系 (ego); False=lidar 系; None=无法判断
    """
    if points is None or len(points) < MIN_POINTS_META:
        return None
    pts = np.asarray(points, dtype=np.float32)
    z = pts[:, 2]
    z_med = float(np.median(z))
    xy = pts[:, :2]
    span = float(
        max(xy[:, 0].max() - xy[:, 0].min(), xy[:, 1].max() - xy[:, 1].min())
    )
    if span < 15.0:
        return None
    ground = (z > -1.5) & (z < 4.0)
    ground_ratio = float(np.mean(ground))
    if -2.0 <= z_med <= 6.0 and ground_ratio > 0.12:
        return True
    if z_med > 12.0 or z_med < -4.0:
        return False
    return None


def detect_lidar_in_vehicle_frame(
    points: np.ndarray,
    translation,
    *,
    min_points: int = MIN_POINTS_META,
) -> Optional[bool]:
    """单路 lidar 坐标系检测。

    :return: True=车身 (ego); False=lidar 系; None=无法判断
    """
    if points is None or len(points) < min_points:
        return None
    trans = np.asarray(translation, dtype=np.float32).reshape(1, 3)
    at_trans = int(np.sum(np.all(np.abs(points - trans) < FILL_TOLERANCE, axis=1)))
    at_zero = int(np.sum(np.all(np.abs(points) < FILL_TOLERANCE, axis=1)))
    n = len(points)
    if at_trans / n > FILL_AT_TRANS_RATIO:
        return True
    if at_zero / n > FILL_AT_ZERO_RATIO:
        return False
    return infer_lidar_in_vehicle_spatial(points)


def resolve_sequence_lidar_in_vehicle(detections: Dict[str, Optional[bool]]) -> bool:
    """序列级共识: 同一 clip 共享坐标系。

    保守策略: 任一路判 lidar 系 → 整段 lidar 系
    避免机械/补盲雷达误判把整段标成车身系。
    """
    if any(v is False for v in detections.values()):
        return False
    if any(v is True for v in detections.values()):
        return True
    return False  # 兜底: 无法判断时默认 lidar 系 (保守)


def detect_sequence_is_ego_from_samples(
    samples,
    *,
    min_points: int = MIN_POINTS_SEQUENCE,
) -> bool:
    """汇总各路 lidar 判定后做序列共识 (不随 sensors 遍历顺序提前返回)。

    :param samples: iterable of (sensor_name, points ndarray, translation)
    :return: True=整段 ego; False=lidar 系 (保守)
    """
    detections: Dict[str, Optional[bool]] = {}
    for sensor_name, pts, translation in samples:
        if pts is None or len(pts) < min_points:
            detections[sensor_name] = None
            continue
        detections[sensor_name] = detect_lidar_in_vehicle_frame(
            pts, translation, min_points=min_points
        )
    return resolve_sequence_lidar_in_vehicle(detections)
