#!/usr/bin/env python3
"""单帧标注回放模块 — 逐帧读取 GT_HDMAP_V4 的 ego 坐标标注并投影渲染。

与 viewer.py（合并车道线回放）的区别：
- 数据源：dataset_root/GT_HDMAP_V4/*.json（每帧一份标注，坐标已是 ego 车体系）
- 无需合并、无需 transform_aligned_to_ego：直接对 ego 点做相机投影
- 帧序列 = GT_HDMAP_V4 下的标注 json（按文件名排序），相机图用 frame.camera_file 定位
- 缓存到 dataset_root/cache/（GT_HDMAP_V4 同级目录）

复用 visualize_gt_hdmap_v3.py 的投影/绘制函数（project_ego_points、
split_continuous_segments、draw_endpoint_marker、lane_color）与 viewer.py 的
帧解码/落盘工具函数，保持与合并回放一致的渲染效果（含飞线切段、端点标记）。
"""
from __future__ import annotations

import json
import os
import shutil
import threading
import traceback
import uuid
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import asdict, dataclass, field
from pathlib import Path

import cv2
import numpy as np

from bev_mapping import resolve_camera_projection
from visualize_gt_hdmap_v3 import (
    DEBUG_PROJECTION,
    FOV_EDGE_MARGIN_RATIO,
    MIN_DEPTH_METERS,
    _debug_write,
    draw_endpoint_marker,
    lane_color,
    project_ego_points,
    reset_projection_log,
    split_continuous_segments,
)
from lane_label_tool.viewer import (
    FRAME_JPEG_QUALITY,
    FRAME_MAX_WIDTH,
    VIEWER_INDEX_FILE,
    _decode_profile,
    _encode_frame_jpeg,
    _load_frame_image,
    _to_frame_width,
    _utc_now_iso,
)

#: 单帧标注目录名（与 clips_200x100 同级）
GT_DIR_NAME = 'GT_HDMAP_V4'
#: 单帧回放缓存目录名（与 GT_HDMAP_V4 同级）
CACHE_DIR_NAME = 'cache'
#: index.json 结构版本（独立于合并回放）；v3：单帧模式恢复剔除+切段（回退 raw 投影）
EGO_INDEX_VERSION = 3
#: 渲染投影线线宽（像素）
RENDER_THICKNESS = 4


def _log_ego_projection(
    key: str,
    lane: dict,
    points_ego: np.ndarray,
    calibration: dict,
    orig_idx: np.ndarray,
    camera_name: str = '',
) -> None:
    """调试日志：输出单条线的深度/FOV 过滤归因，定位「端点被删」根因。

    与 project_ego_points 使用相同过滤公式复算，统计 depth<=MIN_DEPTH_METERS 与
    FOV 边缘收紧各删了多少点，并打印线首尾点的深度，便于判断近端被谁截断。
    """
    instance_id = int(lane.get('source_instance_id', lane.get('instance_id', 0)) or 0)
    points = np.asarray(points_ego, dtype=np.float64).copy()
    if points.shape[1] < 3:
        points = np.column_stack([points, np.zeros(len(points), dtype=np.float64)])
    points[:, 2] = 0.0

    homogeneous = np.column_stack([points, np.ones(len(points), dtype=np.float64)])
    camera_points = (calibration['vehicle_to_camera'] @ homogeneous.T).T[:, :3]
    depth = camera_points[:, 2]
    depth_valid = depth > MIN_DEPTH_METERS

    fx = float(calibration['K'][0, 0])
    fy = float(calibration['K'][1, 1])
    cx = float(calibration['K'][0, 2])
    cy = float(calibration['K'][1, 2])
    width = int(calibration['width'])
    height = int(calibration['height'])
    safe_depth = np.where(depth > 0.0, depth, np.nan)
    u_ideal = fx * (camera_points[:, 0] / safe_depth) + cx
    v_ideal = fy * (camera_points[:, 1] / safe_depth) + cy
    margin_x = width * FOV_EDGE_MARGIN_RATIO
    margin_y = height * FOV_EDGE_MARGIN_RATIO
    fov_valid = (
        (u_ideal >= margin_x) & (u_ideal <= width - margin_x)
        & (v_ideal >= margin_y) & (v_ideal <= height - margin_y)
    )

    depth_dropped = int((~depth_valid).sum())
    fov_dropped = int((depth_valid & ~fov_valid).sum())

    def rng(arr: np.ndarray) -> tuple[float, float]:
        return (
            (round(float(arr.min()), 2), round(float(arr.max()), 2))
            if arr.size else (0.0, 0.0)
        )

    ex, ey = rng(points[:, 0]), rng(points[:, 1])
    dmin, dmax = rng(depth)
    head_depth = round(float(depth[0]), 2) if len(depth) else 0.0
    tail_depth = round(float(depth[-1]), 2) if len(depth) else 0.0
    _debug_write(
        f'[ego-proj] id={instance_id} kind={key} cam={camera_name} n={len(points)} '
        f'ego_x={ex} ego_y={ey} depth={dmin}..{dmax} '
        f'head_depth={head_depth} tail_depth={tail_depth} '
        f'depth_dropped={depth_dropped} fov_dropped={fov_dropped} kept={len(orig_idx)}'
    )


def render_ego_frame_overlay(
    frame_data: dict,
    image: np.ndarray,
    calibration: dict,
    thickness: int = RENDER_THICKNESS,
    coord_scale: float = 1.0,
) -> tuple[np.ndarray, int]:
    """把一帧 ego 坐标标注投影叠加到相机图上（内存内，不落盘）。

    frame_data: GT_HDMAP_V4 单个 json 的解析结果；lanelines/curblines 的 points
                已是 ego 坐标 [x, y, z]，直接用 project_ego_points 投影。
    image: 预解码 BGR 底图（可已降采样）。
    coord_scale: 底图非标定原生分辨率时的投影像素缩放系数。
    返回 (overlay 图像, 投影线数)。
    """
    overlay = image.copy()
    projected_lane_count = 0

    max_gap_pixels = max(40.0, 0.05 * calibration['width'] * coord_scale)

    for key in ('lanelines', 'curblines'):
        for lane in frame_data.get(key, []) or []:
            points_ego = np.asarray(lane.get('points', []), dtype=np.float64)
            if points_ego.ndim != 2 or len(points_ego) < 2 or points_ego.shape[1] < 2:
                continue
            # 缺少 z 列时补 0（项目里 lane 点通常为三维，兜底二维输入）
            if points_ego.shape[1] < 3:
                points_ego = np.column_stack(
                    [points_ego, np.zeros(len(points_ego), dtype=np.float64)]
                )

            orig_idx, pixels = project_ego_points(points_ego, calibration)
            if DEBUG_PROJECTION:
                cam_file = (frame_data.get('frame') or {}).get('camera_file') or ''
                _log_ego_projection(key, lane, points_ego, calibration, orig_idx, Path(cam_file).name)
            if len(pixels) < 2:
                continue
            if coord_scale != 1.0:
                pixels = np.rint(pixels * coord_scale).astype(np.int32)

            instance_id = int(lane.get('source_instance_id', lane.get('instance_id', 0)) or 0)
            color = lane_color(instance_id)
            for seg in split_continuous_segments(orig_idx, pixels, max_gap_pixels=max_gap_pixels):
                cv2.polylines(
                    overlay, [seg.reshape(-1, 1, 2)], isClosed=False,
                    color=color, thickness=thickness, lineType=cv2.LINE_AA,
                )
                draw_endpoint_marker(overlay, seg[0], color)
                draw_endpoint_marker(overlay, seg[-1], color)
            projected_lane_count += 1

    return overlay, projected_lane_count


def _list_gt_files(gt_dir: Path) -> list[Path]:
    """列出 GT_HDMAP_V4 下的单帧标注 json（排除 manifest.json），按文件名排序。"""
    if not gt_dir.is_dir():
        raise FileNotFoundError(f'单帧标注目录不存在: {gt_dir}')
    files = sorted(
        (p for p in gt_dir.iterdir()
         if p.is_file() and p.suffix.lower() == '.json' and p.name != 'manifest.json'),
        key=lambda p: p.name,
    )
    if not files:
        raise FileNotFoundError(f'单帧标注目录为空: {gt_dir}')
    return files


def _resolve_camera_path(dataset_root: Path, frame_data: dict) -> Path | None:
    """定位单帧标注对应的 front_wide_camera 图片，找不到返回 None。

    与 visualize_gt_hdmap_v3.resolve_paths 的相机图定位逻辑保持一致：
    1. frame.camera_file 直接给出图片路径时优先使用（相对路径拼 dataset_root）
    2. 否则回退 frame.frame_file -> frame json 的 sensors.front_wide_camera ->
       dataset_root/front_wide_camera/<sensor_file>
    """
    frame = frame_data.get('frame') or {}
    camera_file = frame.get('camera_file')
    if camera_file:
        camera_path = Path(camera_file)
        if not camera_path.is_absolute():
            camera_path = dataset_root / camera_path
        return camera_path

    frame_file = frame.get('frame_file')
    if not frame_file:
        return None
    frame_path = dataset_root / frame_file
    if not frame_path.exists():
        return None
    try:
        frame_json = json.loads(frame_path.read_text(encoding='utf-8'))
    except (OSError, json.JSONDecodeError):
        return None
    sensor_file = (frame_json.get('sensors') or {}).get('front_wide_camera')
    if not sensor_file:
        return None
    return dataset_root / 'front_wide_camera' / sensor_file


def render_ego_frames(
    dataset_root: Path,
    gt_dir: Path,
    frames_dir: Path,
    progress_cb=None,
    cancel_check=None,
    max_workers: int = 4,
) -> tuple[list[dict], int]:
    """并行渲染单帧标注回放帧序列，返回 (index 帧列表, 有投影线的帧数)。

    帧序列 = GT_HDMAP_V4 下的标注 json；每个 json 用 frame.camera_file 定位相机图，
    叠加该帧自己的 ego 标注后落盘。每帧流水线与 viewer.py 一致：
    DCT 降采样解码 → 缩到 FRAME_MAX_WIDTH → 产物分辨率画线 → JPEG 落盘。
    """
    calibration = resolve_camera_projection(dataset_root, camera_name='front_wide_camera')
    if calibration is None:
        raise FileNotFoundError(
            '未找到相机标定（calibration/hardware_config.json 或 meta.json）'
        )
    if DEBUG_PROJECTION:
        reset_projection_log()

    gt_files = _list_gt_files(gt_dir)
    frames_dir.mkdir(parents=True, exist_ok=True)

    # 首帧探测源分辨率（相机流分辨率统一），决定降采样解码档位
    first_frame = json.loads(gt_files[0].read_text(encoding='utf-8'))
    first_camera_path = _resolve_camera_path(dataset_root, first_frame)
    if first_camera_path is None:
        raise FileNotFoundError('无法从首帧定位 front_wide_camera 图片（frame.camera_file / frame.frame_file 均缺失）')
    decode_flag, divisor, src_width = _decode_profile(first_camera_path)

    def _render_one(i: int, gt_file: Path) -> dict | None:
        if cancel_check is not None and cancel_check():
            raise RuntimeError('任务已取消')
        out_path = frames_dir / f'frame_{i:05d}.jpg'
        frame_data = json.loads(gt_file.read_text(encoding='utf-8'))
        camera_path = _resolve_camera_path(dataset_root, frame_data)
        if camera_path is None:
            return None

        image, native_width = _load_frame_image(camera_path, decode_flag, divisor)
        if image is None:
            return None
        canvas = _to_frame_width(image)
        coord_scale = canvas.shape[1] / native_width if native_width else 1.0
        overlay, lane_count = render_ego_frame_overlay(
            frame_data, canvas, calibration,
            thickness=RENDER_THICKNESS,
            coord_scale=coord_scale,
        )
        _encode_frame_jpeg(overlay, out_path)
        return {
            'index': i,
            'camera_file': camera_path.name,
            'has_projection': lane_count > 0,
            'lane_count': lane_count,
        }

    total = len(gt_files)
    slots: list[dict | None] = [None] * total
    done = 0
    lock = threading.Lock()

    def _bump_progress() -> None:
        nonlocal done
        with lock:
            done += 1
            if progress_cb is not None:
                progress_cb(done, total)

    workers = max(1, min(int(max_workers), total))
    with ThreadPoolExecutor(max_workers=workers, thread_name_prefix='viewer-ego-frame') as pool:
        futures = [pool.submit(_render_one, i, path) for i, path in enumerate(gt_files)]
        try:
            for future in as_completed(futures):
                entry = future.result()
                if entry is not None:
                    slots[entry['index']] = entry
                _bump_progress()
        except BaseException:
            for pending in futures:
                pending.cancel()
            raise

    index = [entry for entry in slots if entry is not None]
    projected_frame_count = sum(1 for entry in index if entry['has_projection'])
    return index, projected_frame_count


@dataclass
class EgoViewerTask:
    """单个单帧标注回放任务。"""

    task_id: str = ''
    dataset_root: str = ''
    status: str = 'pending'  # pending / rendering / done / error / cancelled
    progress: float = 0.0
    message: str = ''
    error: str | None = None
    frame_count: int = 0
    projected_frame_count: int = 0
    created_at: str = ''
    finished_at: str | None = None
    cached: bool = False
    _cancelled: bool = field(default=False, repr=False)

    def to_dict(self) -> dict:
        d = asdict(self)
        d.pop('_cancelled', None)
        return d

    def cancel(self):
        self._cancelled = True

    def is_cancelled(self) -> bool:
        return self._cancelled


class EgoViewerManager:
    """管理单帧标注回放任务（后台线程池执行，单任务串行 + 帧级并行）。"""

    def __init__(self, frame_workers: int | None = None):
        self._tasks: dict[str, EgoViewerTask] = {}
        self._lock = threading.Lock()
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix='viewer-ego')
        if frame_workers is not None and frame_workers > 0:
            self._frame_workers = frame_workers
        else:
            self._frame_workers = min(8, os.cpu_count() or 4)

    # ------------------------------------------------------------------
    # 路径
    # ------------------------------------------------------------------
    @staticmethod
    def gt_dir_for(dataset_root: str | Path) -> Path:
        return Path(dataset_root).expanduser().resolve() / GT_DIR_NAME

    @staticmethod
    def frames_dir_for(dataset_root: str | Path) -> Path:
        return Path(dataset_root).expanduser().resolve() / CACHE_DIR_NAME

    # ------------------------------------------------------------------
    # 缓存
    # ------------------------------------------------------------------
    def load_cached_index(self, dataset_root: str | Path) -> dict | None:
        """读取有效缓存（index 存在且帧文件完整）；无效返回 None。"""
        frames_dir = self.frames_dir_for(dataset_root)
        index_path = frames_dir / VIEWER_INDEX_FILE
        if not index_path.exists():
            return None
        try:
            payload = json.loads(index_path.read_text(encoding='utf-8'))
        except (OSError, json.JSONDecodeError):
            return None
        if payload.get('version') != EGO_INDEX_VERSION:
            return None
        frames = payload.get('frames') or []
        if not frames:
            return None
        for frame in frames:
            frame_path = frames_dir / f"frame_{int(frame.get('index', -1)):05d}.jpg"
            if not frame_path.exists():
                return None
        return payload

    # ------------------------------------------------------------------
    # 任务生命周期
    # ------------------------------------------------------------------
    def submit(self, dataset_root: str, force: bool = False) -> dict:
        resolved_root = Path(dataset_root).expanduser().resolve()
        if not resolved_root.is_dir():
            raise FileNotFoundError(f'数据集目录不存在: {resolved_root}')
        if not self.gt_dir_for(resolved_root).is_dir():
            raise FileNotFoundError(f'未找到单帧标注目录: {resolved_root / GT_DIR_NAME}')

        with self._lock:
            for task in self._tasks.values():
                if task.dataset_root == str(resolved_root) and task.status in ('pending', 'rendering'):
                    return task.to_dict()
            if not force:
                cached = self.load_cached_index(resolved_root)
                if cached is not None:
                    frames = cached.get('frames') or []
                    task = EgoViewerTask(
                        task_id=uuid.uuid4().hex[:12],
                        dataset_root=str(resolved_root),
                        status='done',
                        progress=100.0,
                        message='命中缓存，直接播放',
                        frame_count=len(frames),
                        projected_frame_count=sum(
                            1 for f in frames if f.get('has_projection')
                        ),
                        created_at=_utc_now_iso(),
                        finished_at=_utc_now_iso(),
                        cached=True,
                    )
                    self._tasks[task.task_id] = task
                    return task.to_dict()

            task = EgoViewerTask(
                task_id=uuid.uuid4().hex[:12],
                dataset_root=str(resolved_root),
                status='pending',
                message='排队中',
                created_at=_utc_now_iso(),
            )
            self._tasks[task.task_id] = task
            self._executor.submit(self._run_task, task)
            return task.to_dict()

    def _run_task(self, task: EgoViewerTask) -> None:
        try:
            frames_dir = self.frames_dir_for(task.dataset_root)
            if frames_dir.exists():
                shutil.rmtree(frames_dir, ignore_errors=True)

            task.status = 'rendering'
            task.progress = 5.0
            gt_dir = self.gt_dir_for(task.dataset_root)
            total_hint = len(_list_gt_files(gt_dir))
            task.message = f'渲染单帧标注（0/{total_hint}）…'

            def on_progress(done: int, total: int) -> None:
                task.progress = 5.0 + 90.0 * done / max(1, total)
                task.message = f'渲染单帧标注（{done}/{total}）…'

            index, projected_count = render_ego_frames(
                Path(task.dataset_root),
                gt_dir,
                frames_dir,
                progress_cb=on_progress,
                cancel_check=task.is_cancelled,
                max_workers=self._frame_workers,
            )
            if not index:
                raise RuntimeError('未生成任何帧（GT_HDMAP_V4 无可用标注或相机图缺失）')

            index_payload = {
                'version': EGO_INDEX_VERSION,
                'dataset_root': task.dataset_root,
                'generated_at': _utc_now_iso(),
                'frame_count': len(index),
                'projected_frame_count': projected_count,
                'ego_stats': {
                    'frame_count': len(index),
                    'projected_frame_count': projected_count,
                },
                'frames': index,
            }
            (frames_dir / VIEWER_INDEX_FILE).write_text(
                json.dumps(index_payload, ensure_ascii=False, indent=2),
                encoding='utf-8',
            )

            task.frame_count = len(index)
            task.projected_frame_count = projected_count
            task.status = 'done'
            task.progress = 100.0
            task.message = '渲染完成，可以播放'
            task.finished_at = _utc_now_iso()
        except Exception as exc:  # noqa: BLE001
            if task.is_cancelled():
                task.status = 'cancelled'
                task.message = '已取消'
            else:
                task.status = 'error'
                task.error = f'{exc}'
                task.message = f'任务失败: {exc}'
                traceback.print_exc()
            task.finished_at = _utc_now_iso()

    def get_status(self, task_id: str) -> dict | None:
        with self._lock:
            task = self._tasks.get(task_id)
            return task.to_dict() if task else None

    def cancel_task(self, task_id: str) -> bool:
        with self._lock:
            task = self._tasks.get(task_id)
            if task is None or task.status not in ('pending', 'rendering'):
                return False
            task.cancel()
            return True

    # ------------------------------------------------------------------
    # 帧读取
    # ------------------------------------------------------------------
    def get_frame_path(self, dataset_root: str, frame_index: int) -> Path:
        frames_dir = self.frames_dir_for(dataset_root)
        frame_path = frames_dir / f'frame_{int(frame_index):05d}.jpg'
        if not frame_path.exists():
            raise FileNotFoundError(f'帧不存在（请先生成）: {frame_path}')
        return frame_path