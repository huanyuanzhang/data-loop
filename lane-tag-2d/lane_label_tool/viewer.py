#!/usr/bin/env python3
"""可视化回放模块 — 合并 clip 车道线并逐帧渲染相机投影动画。

数据链路（复用 merge_clip_2.py 与 visualize_gt_hdmap_v3.py 的核心函数）：
1. merging: 读 clips_200x100 下所有 clip 的 lanes.json，像素转 aligned map 坐标，
   按 merge_clip_2 的合并参数去重合并，得到 merged payload（含 frame_global2ego）
2. rendering: 扫描 dataset_root/front_wide_camera 的完整相机帧序列，
   有标注的帧（camera_file 匹配 frame_global2ego 记录）叠加投影线，
   无标注的帧仅复用原图 — 无标注数据集也能直接播放原始相机图
3. 帧序列缓存到 clips_200x100/viewer_frames/，二次进入直接播放，
   前端「重新生成」按钮 force 重跑

渲染管线（性能关键路径，见 _decode_profile / render_viewer_frames）：
- DCT 域降采样解码（IMREAD_REDUCED_*，解码阶段直接输出缩小图，免全量解码）
- 投影线在产物分辨率（FRAME_MAX_WIDTH）上绘制，线宽/字号不随源图分辨率缩水
- 无投影帧在源图可直接复用时硬链接零转码
- 帧级并行渲染（--viewer-workers，默认 min(8, CPU 核数)）

任务在后台线程池执行（同一时间仅一个渲染任务，避免 CPU 争抢）。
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
from datetime import datetime, timezone
from pathlib import Path

import cv2
import numpy as np

from bev_mapping import resolve_camera_projection
from merge_clip_2 import (
    build_frame_global2ego_records,
    load_lanes,
    merge_lanes,
    merge_output_groups,
    resample_polyline,
)
from visualize_gt_hdmap_v3 import DEBUG_PROJECTION, render_merged_gt_overlay, reset_projection_log

from viewer_fullmap import build_fullmap_payload, is_fullmap_root

#: 合并参数与 merge_clip_2.main() 的默认值保持一致
MERGE_DEFAULTS = {
    'min_overlap_meters': 4.0,
    'point_distance_meters': 0.5,
    'direction_cosine_threshold': 0.95,
    'endpoint_direction_meters': 10.0,
    'dedup_distance_meters': 0.2,
    'comparison_spacing_meters': 0.2,
    'output_spacing_meters': 0.3,
}

#: 渲染投影线使用的线宽（像素）
RENDER_THICKNESS = 4
#: 相机图片支持的扩展名
CAMERA_IMAGE_SUFFIXES = {'.jpg', '.jpeg', '.png'}
#: 帧缓存目录名（位于 clips_200x100 下）
VIEWER_FRAMES_DIR_NAME = 'viewer_frames'
#: 帧索引文件名
VIEWER_INDEX_FILE = 'index.json'
#: index.json 结构版本（v3：DCT 降采样解码 + 产物分辨率画线，旧缓存自动失效重渲染）
VIEWER_INDEX_VERSION = 3
#: 帧产物最大宽度（4K PNG 单张 1.5~4.8MB 且解码极慢，浏览器端高倍速播放
#: 解码吞吐跟不上播放速率导致画面冻结；降采样 JPEG 单张约 250KB，解码快 5~10 倍）
FRAME_MAX_WIDTH = 1600
#: 帧产物 JPEG 质量
FRAME_JPEG_QUALITY = 85


def _decode_profile(first_image: Path) -> tuple[int, int, int]:
    """探测数据集源分辨率，返回 (解码标志, 降采样分母, 源图宽度)。

    IMREAD_REDUCED_* 让 libjpeg 在 DCT 解码阶段直接输出缩小图（少算
    IDCT 与色度上采样），比全量解码再 resize 快 2~3 倍；选 ≥FRAME_MAX_WIDTH
    的最小档，产物分辨率不受损。探不出（首帧不可读）时退回全量解码。
    """
    probe = cv2.imread(str(first_image), cv2.IMREAD_COLOR)
    if probe is None:
        return cv2.IMREAD_COLOR, 1, 0
    src_width = probe.shape[1]
    for denom, flag in (
        (8, cv2.IMREAD_REDUCED_COLOR_8),
        (4, cv2.IMREAD_REDUCED_COLOR_4),
        (2, cv2.IMREAD_REDUCED_COLOR_2),
    ):
        if src_width // denom >= FRAME_MAX_WIDTH:
            return flag, denom, src_width
    return cv2.IMREAD_COLOR, 1, src_width


def _load_frame_image(camera_path: Path, decode_flag: int, divisor: int) -> tuple[np.ndarray | None, int]:
    """解码单帧相机图，返回 (图像, 原生宽度)；读不出返回 (None, 0)。

    原生宽度按实际解码结果计算（降采样解码成功 = 图宽 × 分母，
    回退全量解码 = 图宽本身），供投影坐标缩放使用。
    """
    image = None
    if decode_flag != cv2.IMREAD_COLOR:
        image = cv2.imread(str(camera_path), decode_flag)
    if image is not None:
        return image, image.shape[1] * divisor
    image = cv2.imread(str(camera_path), cv2.IMREAD_COLOR)
    if image is None:
        return None, 0
    return image, image.shape[1]


def _to_frame_width(image: np.ndarray) -> np.ndarray:
    """超过 FRAME_MAX_WIDTH 的图降采样到目标宽度（INTER_AREA 高质量缩小）。"""
    width = image.shape[1]
    if width <= FRAME_MAX_WIDTH:
        return image
    scale = FRAME_MAX_WIDTH / width
    new_size = (FRAME_MAX_WIDTH, int(round(image.shape[0] * scale)))
    return cv2.resize(image, new_size, interpolation=cv2.INTER_AREA)


def _encode_frame_jpeg(image: np.ndarray, out_path: Path) -> None:
    """帧产物直接编码 JPEG（无 PNG 中间产物）。"""
    if not cv2.imwrite(str(out_path), image, [int(cv2.IMWRITE_JPEG_QUALITY), FRAME_JPEG_QUALITY]):
        raise RuntimeError(f'写入帧失败: {out_path}')


def _link_or_copy(src: Path, dst: Path) -> None:
    """硬链接复用源图（零解码零编码）；文件系统不支持时回退为内容拷贝。"""
    try:
        if dst.exists() or dst.is_symlink():
            dst.unlink()
        os.link(src, dst)
    except OSError:
        shutil.copyfile(src, dst)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec='seconds')


@dataclass
class ViewerTask:
    """单个可视化回放任务。"""

    task_id: str = ''
    dataset_root: str = ''
    status: str = 'pending'  # pending / merging / rendering / done / error / cancelled
    progress: float = 0.0
    message: str = ''
    error: str | None = None
    frame_count: int = 0
    projected_frame_count: int = 0
    clip_count: int = 0
    lane_instance_count: int = 0
    curb_instance_count: int = 0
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


def build_merged_payload(clips_dir: Path, params: dict | None = None) -> dict:
    """程序化执行 merge_clip_2.main() 的合并逻辑（不落盘 merged JSON）。

    返回 payload 与 merge_clip_2 输出的 merged JSON 字段兼容；投影渲染
    不需要 full_map_view/points_pixels，故省略以加快速度。
    """
    p = dict(MERGE_DEFAULTS)
    if params:
        p.update(params)

    (
        lanes,
        curbs,
        lane_input_groups,
        curb_input_groups,
        _manifest,
        aligned_map_to_world,
        source_frames,
        clip_count,
    ) = load_lanes(clips_dir, p['comparison_spacing_meters'])

    merge_args = (
        p['min_overlap_meters'],
        p['point_distance_meters'],
        p['direction_cosine_threshold'],
        p['endpoint_direction_meters'],
        p['dedup_distance_meters'],
        p['comparison_spacing_meters'],
    )
    merged_lanes = merge_lanes(lanes, *merge_args)
    merged_curbs = merge_lanes(curbs, *merge_args)

    output_lanes = []
    output_curbs = []
    lane_source_to_instance_id = {}
    curb_source_to_instance_id = {}
    for lane in merged_lanes:
        points = resample_polyline(lane['points'], p['output_spacing_meters'])
        for source_key in lane['source_keys']:
            lane_source_to_instance_id[source_key] = lane['instance_id']
        output_lanes.append({
            'instance_id': lane['instance_id'],
            'type': lane['type'],
            'class': lane.get('class'),
            'subclass': lane.get('subclass'),
            'color': lane['color'],
            'orientation': lane.get('orientation', 'forward'),
            'legacy_color': lane.get('legacy_color', 0),
            'is_road_boundary': lane['is_road_boundary'],
            'point_count': len(points),
            'points_aligned': points[:, :2].tolist(),
        })
    for lane in merged_curbs:
        points = resample_polyline(lane['points'], p['output_spacing_meters'])
        for source_key in lane['source_keys']:
            curb_source_to_instance_id[source_key] = lane['instance_id']
        output_curbs.append({
            'instance_id': lane['instance_id'],
            'type': lane['type'],
            'class': lane.get('class'),
            'subclass': lane.get('subclass'),
            'color': lane['color'],
            'orientation': lane.get('orientation', 'forward'),
            'legacy_color': lane.get('legacy_color', 0),
            'is_road_boundary': lane['is_road_boundary'],
            'point_count': len(points),
            'points_aligned': points[:, :2].tolist(),
        })

    output = {
        'clip_count': clip_count,
        'input_lane_instance_count': len(lanes),
        'input_curb_instance_count': len(curbs),
        'lane_instance_count': len(output_lanes),
        'curb_instance_count': len(output_curbs),
        'annotation_schema_version': 2,
        'coordinate_system': 'aligned_map',
        'merge_parameters': {
            'min_overlap_meters': p['min_overlap_meters'],
            'point_distance_meters': p['point_distance_meters'],
            'direction_cosine_threshold': p['direction_cosine_threshold'],
            'endpoint_direction_meters': p['endpoint_direction_meters'],
            'dedup_distance_meters': p['dedup_distance_meters'],
            'comparison_spacing_meters': p['comparison_spacing_meters'],
        },
        'lanelines': output_lanes,
        'curblines': output_curbs,
        'lane_instances': output_lanes,
        'curb_instances': output_curbs,
        'lane_group': merge_output_groups(lane_input_groups, lane_source_to_instance_id),
        'curb_group': merge_output_groups(curb_input_groups, curb_source_to_instance_id),
    }
    if aligned_map_to_world is not None:
        output['aligned_map_to_world'] = aligned_map_to_world
    output['global2ego_convention'] = 'column_vector: ego_xyz_h = global2ego @ aligned_map_xyz_h'
    output['frame_global2ego'] = build_frame_global2ego_records(source_frames, aligned_map_to_world)
    return output


def list_camera_images(dataset_root: Path) -> list[Path]:
    """扫描 front_wide_camera 目录得到完整有序帧序列（无标注数据集的回放来源）。"""
    camera_dir = dataset_root / 'front_wide_camera'
    if not camera_dir.is_dir():
        raise FileNotFoundError(f'相机图目录不存在: {camera_dir}')
    images = sorted(
        (item for item in camera_dir.iterdir()
         if item.is_file() and item.suffix.lower() in CAMERA_IMAGE_SUFFIXES),
        key=lambda item: item.name,
    )
    if not images:
        raise FileNotFoundError(f'相机图目录为空: {camera_dir}')
    return images


def render_viewer_frames(
    dataset_root: Path,
    merged_payload: dict,
    frames_dir: Path,
    progress_cb=None,
    cancel_check=None,
    max_workers: int = 4,
) -> tuple[list[dict], int]:
    """并行渲染相机投影动画帧序列。

    帧序列 = front_wide_camera 全量图片（按文件名排序）；
    frame_global2ego 中能匹配 camera_file 的帧叠加投影线，其余帧仅复用原图。
    每帧流水线：DCT 降采样解码 → 缩到 FRAME_MAX_WIDTH → 产物分辨率画线 →
    JPEG 落盘（无 PNG 中间产物）；无投影帧在源图可直连时硬链接零转码。
    返回 (index 帧列表, 有投影线的帧数)。
    """
    if DEBUG_PROJECTION:
        reset_projection_log()
    calibration = resolve_camera_projection(dataset_root, camera_name='front_wide_camera')
    if calibration is None:
        raise FileNotFoundError(
            '未找到相机标定（calibration/hardware_config.json 或 meta.json）'
        )

    record_by_camera_name = {}
    for record in merged_payload.get('frame_global2ego', []) or []:
        camera_file = record.get('camera_file')
        if camera_file:
            record_by_camera_name[Path(camera_file).name] = record

    images = list_camera_images(dataset_root)
    frames_dir.mkdir(parents=True, exist_ok=True)
    # 首帧探测源分辨率（相机流分辨率统一），决定后续帧的降采样解码档位
    decode_flag, divisor, src_width = _decode_profile(images[0])
    # 源图不超过产物宽度且为 JPEG 时，无投影帧可硬链接直连（零转码）
    allow_direct_copy = 0 < src_width <= FRAME_MAX_WIDTH

    def _render_one(i: int, camera_path: Path) -> dict | None:
        if cancel_check is not None and cancel_check():
            raise RuntimeError('任务已取消')
        out_path = frames_dir / f'frame_{i:05d}.jpg'
        record = record_by_camera_name.get(camera_path.name)
        # 快速路径：无投影记录 + 源图可直接复用 → 硬链接，不解码不编码
        if record is None and allow_direct_copy and camera_path.suffix.lower() in ('.jpg', '.jpeg'):
            _link_or_copy(camera_path, out_path)
            return {'index': i, 'camera_file': camera_path.name, 'has_projection': False, 'lane_count': 0}
        image, native_width = _load_frame_image(camera_path, decode_flag, divisor)
        if image is None:
            return None  # 读不出的帧跳过
        canvas = _to_frame_width(image)
        lane_count = 0
        if record is not None:
            try:
                overlay, lane_count = render_merged_gt_overlay(
                    dataset_root,
                    merged_payload,
                    record,
                    thickness=RENDER_THICKNESS,
                    calibration=calibration,
                    target='both',
                    image=canvas,
                    coord_scale=canvas.shape[1] / native_width,
                )
                canvas = overlay
            except Exception:
                # 单帧渲染失败（投影异常）降级为原图，不中断整体任务
                lane_count = 0
        _encode_frame_jpeg(canvas, out_path)
        return {
            'index': i,
            'camera_file': camera_path.name,
            'has_projection': lane_count > 0,
            'lane_count': lane_count,
        }

    total = len(images)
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
    with ThreadPoolExecutor(max_workers=workers, thread_name_prefix='viewer-frame') as pool:
        futures = [pool.submit(_render_one, i, path) for i, path in enumerate(images)]
        try:
            for future in as_completed(futures):
                entry = future.result()  # 取消/写盘失败在此传播，与串行版语义一致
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


class ViewerManager:
    """管理可视化回放任务（后台线程池执行，单任务串行）。"""

    def __init__(self, frame_workers: int | None = None):
        self._tasks: dict[str, ViewerTask] = {}
        self._lock = threading.Lock()
        # 任务级单线程（同一时间仅一个渲染任务）；任务内部再帧级并行
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix='viewer')
        if frame_workers is not None and frame_workers > 0:
            self._frame_workers = frame_workers
        else:
            self._frame_workers = min(8, os.cpu_count() or 4)

    # ------------------------------------------------------------------
    # 缓存
    # ------------------------------------------------------------------
    @staticmethod
    def frames_dir_for(dataset_root: str | Path) -> Path:
        root = Path(dataset_root).expanduser().resolve()
        # 全景数据集：缓存与全景 lanes.json 同目录（自包含，删目录时缓存一同清理）；
        # clip 数据集：缓存仍在 clips_200x100/ 下
        if is_fullmap_root(root):
            return root / VIEWER_FRAMES_DIR_NAME
        return root / 'clips_200x100' / VIEWER_FRAMES_DIR_NAME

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
        # 版本不匹配（如 v1 的 4K PNG 产物）视为无缓存，触发重渲染
        if payload.get('version') != VIEWER_INDEX_VERSION:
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
        # clip 数据集要求 clips_200x100；全景数据集要求 full_*.json 元数据
        if not (resolved_root / 'clips_200x100').is_dir() and not is_fullmap_root(resolved_root):
            raise FileNotFoundError(f'未找到 clip 目录或全景元数据: {resolved_root}')

        with self._lock:
            # 同数据集已有运行中任务 -> 直接复用
            for task in self._tasks.values():
                if task.dataset_root == str(resolved_root) and task.status in ('pending', 'merging', 'rendering'):
                    return task.to_dict()
            # 缓存命中且未强制刷新 -> 返回 done 任务
            if not force:
                cached = self.load_cached_index(resolved_root)
                if cached is not None:
                    task = ViewerTask(
                        task_id=uuid.uuid4().hex[:12],
                        dataset_root=str(resolved_root),
                        status='done',
                        progress=100.0,
                        message='命中缓存，直接播放',
                        frame_count=len(cached.get('frames') or []),
                        projected_frame_count=sum(
                            1 for f in cached.get('frames') or [] if f.get('has_projection')
                        ),
                        clip_count=int(cached.get('merged_stats', {}).get('clip_count', 0)),
                        lane_instance_count=int(cached.get('merged_stats', {}).get('lane_instance_count', 0)),
                        curb_instance_count=int(cached.get('merged_stats', {}).get('curb_instance_count', 0)),
                        created_at=_utc_now_iso(),
                        finished_at=_utc_now_iso(),
                        cached=True,
                    )
                    self._tasks[task.task_id] = task
                    return task.to_dict()

            task = ViewerTask(
                task_id=uuid.uuid4().hex[:12],
                dataset_root=str(resolved_root),
                status='pending',
                message='排队中',
                created_at=_utc_now_iso(),
            )
            self._tasks[task.task_id] = task
            self._executor.submit(self._run_task, task, force)
            return task.to_dict()

    def _run_task(self, task: ViewerTask, force: bool) -> None:
        try:
            # 走到渲染即说明缓存无效（force 或缓存缺失/损坏），清空旧帧目录防错位
            frames_dir = self.frames_dir_for(task.dataset_root)
            if frames_dir.exists():
                shutil.rmtree(frames_dir, ignore_errors=True)

            task.status = 'merging'
            task.progress = 2.0
            # 策略分发：全景数据集直接组装标注（无合并步骤），渲染根为父 collect 根
            # （相机图/标定/camera_file 相对路径解析都在父根）；clip 数据集走合并流程
            dataset_root_path = Path(task.dataset_root)
            render_root = dataset_root_path
            if is_fullmap_root(dataset_root_path):
                task.message = '组装全景标注…'
                merged_payload = build_fullmap_payload(dataset_root_path)
                render_root = dataset_root_path.parent
            else:
                task.message = '合并 clip 车道线…'
                merged_payload = build_merged_payload(dataset_root_path / 'clips_200x100')
            task.clip_count = int(merged_payload.get('clip_count', 0))
            task.lane_instance_count = int(merged_payload.get('lane_instance_count', 0))
            task.curb_instance_count = int(merged_payload.get('curb_instance_count', 0))
            if task.is_cancelled():
                task.status = 'cancelled'
                task.message = '已取消'
                task.finished_at = _utc_now_iso()
                return

            task.status = 'rendering'
            task.progress = 10.0
            total_hint = len(list_camera_images(render_root))
            task.message = f'渲染帧序列（0/{total_hint}）…'

            def on_progress(done: int, total: int) -> None:
                task.progress = 10.0 + 85.0 * done / max(1, total)
                task.message = f'渲染帧序列（{done}/{total}）…'

            index, projected_count = render_viewer_frames(
                render_root,
                merged_payload,
                frames_dir,
                progress_cb=on_progress,
                cancel_check=task.is_cancelled,
                max_workers=self._frame_workers,
            )
            if not index:
                raise RuntimeError('未生成任何帧（front_wide_camera 目录无可用图片）')

            index_payload = {
                'version': VIEWER_INDEX_VERSION,
                'dataset_root': task.dataset_root,
                'generated_at': _utc_now_iso(),
                'frame_count': len(index),
                'projected_frame_count': projected_count,
                'merged_stats': {
                    'clip_count': task.clip_count,
                    'lane_instance_count': task.lane_instance_count,
                    'curb_instance_count': task.curb_instance_count,
                },
                'frames': index,
            }
            index_path = frames_dir / VIEWER_INDEX_FILE
            index_path.write_text(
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
            if task is None or task.status not in ('pending', 'merging', 'rendering'):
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
