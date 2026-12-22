#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import mimetypes
import os
import sys
import tempfile
import threading
from collections import OrderedDict
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

import cv2
import numpy as np

sys.path.append(str(Path(__file__).resolve().parent.parent))

from bev_mapping import (
    build_instance_color_bgr,
    project_points_to_camera,
    resolve_camera_projection,
)
from lane_label_tool.collaboration import (
    PRESENCE,
    ConflictError,
    assert_revision_from_payload,
    lane_path_lock,
    utc_now_iso,
)
from merge_clip import clip_pixels_to_aligned


MAX_DATASET_CACHE_SIZE = 10
MAX_JSON_BODY_BYTES = 16 * 1024 * 1024
FILE_STREAM_CHUNK_BYTES = 1024 * 1024


class DatasetLRUCache:
    def __init__(self, max_size: int = MAX_DATASET_CACHE_SIZE):
        self._max_size = max(1, int(max_size))
        self._items: OrderedDict[str, LaneDataset] = OrderedDict()
        self._lock = threading.RLock()

    def get(self, key: str) -> LaneDataset | None:
        with self._lock:
            dataset = self._items.get(key)
            if dataset is None:
                return None
            self._items.move_to_end(key)
            return dataset

    def put(self, key: str, dataset: LaneDataset) -> None:
        with self._lock:
            if key in self._items:
                self._items.move_to_end(key)
                self._items[key] = dataset
            else:
                self._items[key] = dataset
            while len(self._items) > self._max_size:
                _, evicted = self._items.popitem(last=False)
                evicted.camera_image_cache.clear()

    def clear(self) -> None:
        with self._lock:
            for dataset in self._items.values():
                dataset.camera_image_cache.clear()
            self._items.clear()


VALID_LAYERS = {
    'ins_data_bev': 'ins_data_bev.png',
    'localization_bev': 'localization_bev.png',
    # 兼容旧版数据集
    'localization_v2_bev': 'localization_v2_bev.png',
    'rgb_bev': 'rgb_bev.png',
    'mapillary_bev': 'mapillary_bev.png',
}
#: 两种数据布局下图层的图片解析链（新命名文件缺失时按序回退旧文件）：
#: - 新数据（数据集含 ins_data_bev）：ins_data_bev 展示 ins_data_bev.png，
#:   localization_bev 展示 localization_bev.png
#: - 历史数据（无 ins_data_bev）：展示行为与旧版一致，仅图层改名：
#:   ins_data_bev 展示 localization_bev.png，localization_bev 展示 localization_v2_bev.png
LAYER_FILES_BY_LAYOUT = {
    'new': {
        'ins_data_bev': ('ins_data_bev.png',),
        'localization_bev': ('localization_bev.png',),
    },
    'legacy': {
        'ins_data_bev': ('localization_bev.png', 'rgb_bev.png'),
        'localization_bev': ('localization_v2_bev.png', 'localization_bev.png'),
    },
}
DEFAULT_LAYER = 'ins_data_bev'
CLIPS_DIR_NAME = 'clips_200x100'
#: 底图图层 -> 切分位姿来源（决定读取哪个 *_lanes.json），随数据布局区分
POSE_SOURCE_BY_LAYOUT = {
    'new': {'ins_data_bev': 'ins_data', 'localization_bev': 'localization'},
    'legacy': {'ins_data_bev': 'localization', 'localization_bev': 'localization_v2'},
}
#: 历史数据 manifest 的 bev_sources 旧名 -> 新图层名
LEGACY_SOURCE_TO_LAYER = {
    'localization_bev': 'ins_data_bev',
    'localization_v2_bev': 'localization_bev',
}
STATIC_FILES = {
    '/': 'index.html',
    '/index.html': 'index.html',
    '/pipeline': 'pipeline.html',
    '/pipeline.html': 'pipeline.html',
    '/styles.css': 'styles.css',
    '/app.js': 'app.js',
    '/pipeline.js': 'pipeline.js',
}


def json_dumps(payload: object) -> bytes:
    return json.dumps(payload, ensure_ascii=False, indent=2).encode('utf-8')


def resolve_within(path: str | Path, root: str | Path, label: str) -> Path:
    resolved_root = Path(root).expanduser().resolve()
    candidate = Path(path).expanduser()
    if not candidate.is_absolute():
        candidate = resolved_root / candidate
    resolved_path = candidate.resolve()
    try:
        resolved_path.relative_to(resolved_root)
    except ValueError as exc:
        raise PermissionError(f'{label} is outside allowed root: {resolved_path}') from exc
    return resolved_path


def resolve_json_path(path_str: str, base_dir: Path) -> Path:
    path = Path(path_str)
    if path.is_absolute():
        return path.resolve()
    return (base_dir / path).resolve()


def atomic_write_bytes(path: Path, data: bytes) -> None:
    path = path.expanduser().resolve()
    tmp_name = None
    try:
        with tempfile.NamedTemporaryFile('wb', dir=path.parent, prefix=f'{path.name}.', suffix='.tmp', delete=False) as tmp:
            tmp_name = tmp.name
            tmp.write(data)
            tmp.flush()
            os.fsync(tmp.fileno())
        os.chmod(tmp_name, 0o666)
        os.replace(tmp_name, path)
    except PermissionError:
        # Some mounted data disks allow overwriting lanes.json but deny creating temp files.
        # Keep save usable there, falling back to the pre-atomic write behavior.
        if tmp_name:
            Path(tmp_name).unlink(missing_ok=True)
        path.write_bytes(data)
        os.chmod(path, 0o666)
    except Exception:
        if tmp_name:
            Path(tmp_name).unlink(missing_ok=True)
        raise


def is_lane_dataset_root(path: Path) -> bool:
    return path.is_dir() and (path / 'clips_manifest.json').exists()


def get_dataset_entry(path: Path) -> dict | None:
    resolved_path = path.expanduser().resolve()
    if is_lane_dataset_root(resolved_path) and resolved_path.name == CLIPS_DIR_NAME:
        source_root = resolved_path.parent.resolve()
        clips_root = resolved_path
    else:
        source_root = resolved_path
        clips_root = source_root / CLIPS_DIR_NAME
        if not is_lane_dataset_root(clips_root):
            return None

    return {
        'dataset_name': source_root.name,
        'source_root': str(source_root),
        'dataset_root': str(source_root),
        'clips_root': str(clips_root),
        'label': source_root.name,
    }


def discover_lane_datasets(root: Path) -> list[dict]:
    resolved_root = root.expanduser().resolve()
    discovered: dict[str, dict] = {}

    def register(path: Path):
        entry = get_dataset_entry(path)
        if entry is None:
            return
        key = entry['dataset_root']
        if key in discovered:
            return
        discovered[key] = entry

    register(resolved_root)

    for child in sorted(resolved_root.iterdir()):
        if not child.is_dir():
            continue
        register(child)

    return list(discovered.values())


def clip_pixels_to_world(points_image, clip_payload: dict) -> np.ndarray:
    points_image = np.asarray(points_image, dtype=np.float64)
    if points_image.ndim != 2 or len(points_image) == 0 or points_image.shape[1] < 2:
        return np.empty((0, 3), dtype=np.float64)

    clip_to_aligned = clip_payload.get('clip_to_aligned_map', {})
    aligned_to_world = clip_payload.get('aligned_map_to_world', {})

    points_aligned = clip_pixels_to_aligned(points_image[:, :2], clip_to_aligned)

    start_xy = np.asarray(aligned_to_world.get('start_xy', [0.0, 0.0]), dtype=np.float64)
    rotation = np.asarray(aligned_to_world.get('rotation', [[1.0, 0.0], [0.0, 1.0]]), dtype=np.float64)

    world_xy = points_aligned @ rotation + start_xy
    world_z = np.zeros((len(world_xy), 1), dtype=np.float64)
    return np.concatenate([world_xy, world_z], axis=1)


def transform_points_to_local_with_pose(points_world: np.ndarray, source_frame: dict) -> np.ndarray:
    if points_world is None or len(points_world) == 0:
        return np.empty((0, 3), dtype=np.float64)
    world_rotation = np.asarray(source_frame.get('world_rotation', np.eye(3)), dtype=np.float64)
    world_translation = np.asarray(source_frame.get('world_translation', [0.0, 0.0, 0.0]), dtype=np.float64)
    return (points_world - world_translation) @ world_rotation


def flatten_points_to_local_ground(points_local: np.ndarray) -> np.ndarray:
    if points_local is None or len(points_local) == 0:
        return np.empty((0, 3), dtype=np.float64)
    flattened = np.asarray(points_local, dtype=np.float64).copy()
    flattened[:, 2] = 0.0
    return flattened


def build_projection_preview_png(
    clip_payload: dict,
    camera_projection: dict | None,
    highlighted_refs: set[str] | None = None,
    camera_image: np.ndarray | None = None,
) -> bytes:
    source_frames = clip_payload.get('source_frames', [])
    if not source_frames:
        raise ValueError('clip does not contain source_frames metadata')

    first_frame = source_frames[0]
    camera_file = first_frame.get('camera_file')
    if not camera_file:
        raise ValueError('first source frame does not contain camera_file')

    if camera_image is not None:
        image = camera_image.copy()
    else:
        image = cv2.imread(str(camera_file), cv2.IMREAD_COLOR)
        if image is None:
            raise RuntimeError(f'failed to read camera image: {camera_file}')
    if camera_projection is None:
        raise RuntimeError('front_wide_camera projection is unavailable')

    overlay = np.zeros_like(image)
    highlight_overlay = np.zeros_like(image)
    highlighted_refs = highlighted_refs or set()

    # 按 kind 分别遍历，避免 lane#3 / curb#3 因 id 重复而互相串色
    for kind in ('lane', 'curb'):
        instances = clip_payload.get(f'{kind}_instances', []) or []
        for lane in instances:
            points_world = clip_pixels_to_world(lane.get('points_image', []), clip_payload)
            if len(points_world) == 0:
                continue
            points_vehicle = transform_points_to_local_with_pose(points_world, first_frame)
            points_vehicle = flatten_points_to_local_ground(points_vehicle)
            valid_indices, pixels = project_points_to_camera(points_vehicle, camera_projection)
            if valid_indices is None or pixels is None or len(valid_indices) == 0:
                continue
            u, v = pixels
            projected_points = np.column_stack([u, v]).astype(np.int32).reshape(-1, 1, 2)
            instance_id = int(lane.get('instance_id', 0) or 0)
            color = build_instance_color_bgr(instance_id)
            ref = f'{kind}:{instance_id}'
            is_highlighted = ref in highlighted_refs
            target = highlight_overlay if is_highlighted else overlay
            thickness = 5 if is_highlighted else 2
            start_radius = 7 if is_highlighted else 4
            if len(projected_points) >= 2:
                cv2.polylines(target, [projected_points], isClosed=False, color=color, thickness=thickness, lineType=cv2.LINE_AA)
            col, row = projected_points[0, 0]
            cv2.circle(target, (int(col), int(row)), start_radius + 2, (245, 248, 250), thickness=-1, lineType=cv2.LINE_AA)
            cv2.circle(target, (int(col), int(row)), start_radius, color, thickness=-1, lineType=cv2.LINE_AA)

    nonzero_mask = np.any(overlay != 0, axis=2)
    if np.any(nonzero_mask):
        image[nonzero_mask] = cv2.addWeighted(image, 0.68, overlay, 0.55, 0.0)[nonzero_mask]
    highlight_mask = np.any(highlight_overlay != 0, axis=2)
    if np.any(highlight_mask):
        image[highlight_mask] = cv2.addWeighted(image, 0.35, highlight_overlay, 1.0, 0.0)[highlight_mask]

    ok, encoded = cv2.imencode('.png', image)
    if not ok:
        raise RuntimeError('failed to encode projection preview image')
    return encoded.tobytes()


class LaneDataset:
    def __init__(self, root: Path):
        self.root = root.resolve()
        manifest_path = self.root / 'clips_manifest.json'
        if not manifest_path.exists():
            raise FileNotFoundError(f'manifest not found: {manifest_path}')
        self.manifest_path = manifest_path
        self.manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
        raw_root = self.manifest.get('root', str(self.root))
        self.source_root = resolve_json_path(raw_root, self.root).resolve()
        if not self.source_root.exists():
            # manifest root 失效（数据集目录改名/迁移）-> 回退到 clips 目录的父目录
            fallback_root = self.root.parent.resolve()
            if (fallback_root / 'frames').is_dir() or (fallback_root / 'calibration').is_dir():
                self.source_root = fallback_root
        self.dataset_root = self.source_root
        self.clips_root = self.root
        self.camera_projection = resolve_camera_projection(self.source_root, camera_name='front_wide_camera')
        self.clip_items = list(self.manifest.get('clips', []))
        self.clip_by_id = {int(item['clip_id']): item for item in self.clip_items}
        self.camera_image_cache: dict[str, np.ndarray] = {}
        self.layout = self._detect_layout()
        self.available_layers = self._detect_available_layers()

    def _detect_layout(self) -> str:
        """判定数据布局：含 ins_data_bev 为新数据（'new'），否则为历史数据（'legacy'）。"""
        if 'ins_data_bev' in (self.manifest.get('bev_sources') or []):
            return 'new'
        if 'ins_data' in (self.manifest.get('pose_sources') or []):
            return 'new'
        for item in self.clip_items:
            if (self.clips_root / item['directory'] / 'ins_data_bev.png').exists():
                return 'new'
        return 'legacy'

    def _layer_files(self, layer: str) -> tuple[str, ...]:
        """按当前布局返回图层的图片解析链（非布局图层回退到同名文件）。"""
        file_name = VALID_LAYERS.get(layer)
        if file_name is None:
            raise KeyError(f'unknown layer: {layer}')
        chain = LAYER_FILES_BY_LAYOUT[self.layout].get(layer)
        return chain if chain else (file_name,)

    def pose_source_for_layer(self, layer: str) -> str | None:
        """按当前布局返回图层对应的切分位姿来源（决定读取哪个 *_lanes.json）。"""
        return POSE_SOURCE_BY_LAYOUT[self.layout].get(layer)

    def _resolve_layer_image(self, clip_dir: Path, layer: str) -> Path | None:
        """按回退链解析 clip 目录下图层实际图片（兼容历史数据集），无文件返回 None。"""
        for candidate in self._layer_files(layer):
            path = clip_dir / candidate
            if path.exists():
                return path
        return None

    def _detect_available_layers(self) -> list[str]:
        """扫描首个存在的 clip 目录，确定数据集实际可用的底图图层。"""
        manifest_layers = self.manifest.get('bev_sources')
        if manifest_layers:
            # 历史数据 manifest 用旧名（localization_bev/localization_v2_bev），
            # 统一翻译为新图层名（ins_data_bev/localization_bev）
            translated = [
                LEGACY_SOURCE_TO_LAYER.get(layer, layer) if self.layout == 'legacy' else layer
                for layer in manifest_layers
            ]
            layers = [layer for layer in translated if layer in VALID_LAYERS]
            if layers:
                return layers
        for item in self.clip_items:
            clip_dir = self.clips_root / item['directory']
            if not clip_dir.is_dir():
                continue
            # 仅扫描两个主图层；历史数据经布局回退链解析到
            # localization_bev.png / localization_v2_bev.png
            layers = [
                layer for layer in ('ins_data_bev', 'localization_bev')
                if self._resolve_layer_image(clip_dir, layer) is not None
            ]
            if layers:
                return layers
        return list(VALID_LAYERS.keys())

    def load_camera_image(self, camera_file: str) -> np.ndarray:
        resolved = resolve_json_path(camera_file, self.source_root)
        cache_key = str(resolved)
        cached = self.camera_image_cache.get(cache_key)
        if cached is not None:
            return cached.copy()
        image = cv2.imread(cache_key, cv2.IMREAD_COLOR)
        if image is None:
            raise RuntimeError(f'failed to read camera image: {camera_file}')
        self.camera_image_cache[cache_key] = image
        return image.copy()

    def list_manifest(self) -> dict:
        return {
            'root': str(self.root),
            'dataset_root': str(self.dataset_root),
            'clips_root': str(self.clips_root),
            'clip_count': int(self.manifest.get('clip_count', len(self.clip_items))),
            'clip_length_meters': self.manifest.get('clip_length_meters'),
            'clip_height_meters': self.manifest.get('clip_height_meters'),
            'meters_per_pixel': self.manifest.get('meters_per_pixel'),
            'layers': list(self.available_layers),
            'default_layer': self.available_layers[0] if self.available_layers else DEFAULT_LAYER,
            'layout': self.layout,
            'pose_source_for_layer': dict(POSE_SOURCE_BY_LAYOUT[self.layout]),
            'clips': [
                {
                    'clip_id': int(item['clip_id']),
                    'directory': item['directory'],
                    'pose_source': item.get('pose_source'),
                    'start_distance_meters': item.get('start_distance_meters'),
                    'end_distance_meters': item.get('end_distance_meters'),
                    'x_min': item.get('x_min', item.get('u_min')),
                    'x_max': item.get('x_max', item.get('u_max')),
                    'y_min': item.get('y_min', item.get('v_min')),
                    'y_max': item.get('y_max', item.get('v_max')),
                    'origin_xy': item.get('origin_xy'),
                    'rotation': item.get('rotation'),
                    'u_min': item.get('u_min'),
                    'u_max': item.get('u_max'),
                    'v_min': item.get('v_min'),
                    'v_max': item.get('v_max'),
                }
                for item in self.clip_items
            ],
        }

    def get_clip_dir(self, clip_id: int) -> Path:
        item = self.clip_by_id.get(int(clip_id))
        if item is None:
            raise KeyError(f'unknown clip id: {clip_id}')
        clip_dir = resolve_json_path(item['directory'], self.clips_root)
        if clip_dir.exists():
            return clip_dir
        fallback = self.clips_root / Path(item['directory']).name
        return fallback if fallback.exists() else clip_dir

    def get_original_lane_path(self, clip_id: int, pose_source: str | None = None) -> Path:
        clip_dir = self.get_clip_dir(clip_id)
        if pose_source:
            variant_path = clip_dir / f'{pose_source}_lanes.json'
            if variant_path.exists():
                return variant_path
        return clip_dir / 'lanes.json'

    def get_lane_path(self, clip_id: int, pose_source: str | None = None) -> Path:
        return self.get_original_lane_path(clip_id, pose_source)

    def write_lane_json(self, clip_id: int, data: bytes, pose_source: str | None = None) -> Path:
        original_path = self.get_original_lane_path(clip_id, pose_source)
        try:
            atomic_write_bytes(original_path, data)
        except PermissionError as exc:
            raise PermissionError(
                f'cannot write real lane json: {original_path}. '
                'Grant write permission to the file and parent directory; overlay saving is disabled.'
            ) from exc
        else:
            return original_path

    def load_clip(self, clip_id: int, pose_source: str | None = None) -> dict:
        lane_path = self.get_lane_path(clip_id, pose_source)
        if not lane_path.exists():
            raise FileNotFoundError(f'lane json not found: {lane_path}')
        payload = json.loads(lane_path.read_text(encoding='utf-8'))
        payload['clip_meta'] = self.clip_by_id[int(clip_id)]
        clip_dir = self.get_clip_dir(clip_id)
        payload['available_layers'] = [
            layer for layer in self.available_layers
            if self._resolve_layer_image(clip_dir, layer) is not None
        ]
        return payload

    def get_image_path(self, clip_id: int, layer: str) -> Path:
        if layer not in VALID_LAYERS:
            raise KeyError(f'unknown layer: {layer}')
        clip_dir = self.get_clip_dir(clip_id)
        image_path = self._resolve_layer_image(clip_dir, layer)
        if image_path is None:
            raise FileNotFoundError(f'image not found: {clip_dir / VALID_LAYERS[layer]}')
        return image_path

    def build_projection_preview(
        self,
        clip_id: int,
        clip_payload: dict | None = None,
        highlighted_refs: set[str] | None = None,
    ) -> bytes:
        payload = clip_payload if clip_payload is not None else self.load_clip(clip_id)
        source_frames = payload.get('source_frames', [])
        if not source_frames:
            raise ValueError('clip does not contain source_frames metadata')
        camera_file = source_frames[0].get('camera_file')
        if not camera_file:
            raise ValueError('first source frame does not contain camera_file')
        image = self.load_camera_image(camera_file)
        return build_projection_preview_png(payload, self.camera_projection, highlighted_refs=highlighted_refs, camera_image=image)

    def save_clip(
        self,
        clip_id: int,
        payload: dict,
        *,
        current: dict | None = None,
        next_revision: int | None = None,
        pose_source: str | None = None,
    ) -> dict:
        if current is None:
            current = self.load_clip(clip_id, pose_source)
        normalized = self._normalize_payload(current=current, incoming=payload, clip_id=clip_id)
        if next_revision is not None:
            normalized['revision'] = int(next_revision)
            normalized['updated_at'] = utc_now_iso()

        # 判断当前是否在写入变体文件（pose_source 存在且变体文件已存在）
        # - 写变体时：先写变体文件（不加 lane_source），再整体覆盖到 lanes.json，
        #   并在 lanes.json 顶层加 lane_source=<pose_source>（不走乐观锁，直接覆盖）
        # - 写默认 lanes.json 时：在 payload 顶层加 lane_source=null
        target_path = self.get_original_lane_path(clip_id, pose_source)
        is_variant = bool(pose_source) and target_path.name == f'{pose_source}_lanes.json'

        if is_variant:
            # 第一步：写变体文件（保持原样，不加 lane_source）
            self.write_lane_json(clip_id, json_dumps(normalized), pose_source)
            # 第二步：同步覆盖到 lanes.json，顶层加 lane_source 字段
            mirror_payload = {'lane_source': pose_source}
            mirror_payload.update(normalized)
            lanes_json_path = self.get_clip_dir(clip_id) / 'lanes.json'
            atomic_write_bytes(lanes_json_path, json_dumps(mirror_payload))
        else:
            # 直接写 lanes.json，顶层加 lane_source=null
            normalized = {'lane_source': None, **normalized}
            self.write_lane_json(clip_id, json_dumps(normalized), pose_source)

        return normalized

    def _normalize_payload(self, current: dict, incoming: dict, clip_id: int) -> dict:
        required_top_keys = [
            'clip_id',
            'clip_length_meters',
            'clip_height_meters',
            'meters_per_pixel',
            'clip_to_aligned_map',
            'aligned_map_to_world',
            'source_frames',
            'lane_instances',
            'curb_instances',
            'lane_group',
            'curb_group',
        ]
        normalized = {}
        for key in required_top_keys:
            if key == 'lane_group':
                # Backward compatibility: previous schema used top-level
                # ``group`` / ``groups`` for lane groups.
                normalized[key] = incoming.get(
                    'lane_group',
                    incoming.get('group', incoming.get('groups', current.get('lane_group', current.get('group', current.get('groups', []))))),
                )
            elif key == 'curb_group':
                normalized[key] = incoming.get('curb_group', current.get('curb_group', []))
            elif key in incoming:
                normalized[key] = incoming[key]
            else:
                normalized[key] = current[key]

        normalized['clip_id'] = int(normalized['clip_id'])
        if normalized['clip_id'] != int(clip_id):
            raise ValueError(f'clip id mismatch: {normalized["clip_id"]} != {clip_id}')

        normalized['clip_length_meters'] = float(normalized['clip_length_meters'])
        normalized['clip_height_meters'] = float(normalized['clip_height_meters'])
        normalized['meters_per_pixel'] = float(normalized['meters_per_pixel'])

        clip_to_aligned_map = dict(normalized['clip_to_aligned_map'])
        for old_key, new_key in (('x_min', 'u_min'), ('x_max', 'u_max'), ('y_min', 'v_min'), ('y_max', 'v_max')):
            if old_key not in clip_to_aligned_map and new_key in clip_to_aligned_map:
                clip_to_aligned_map[old_key] = clip_to_aligned_map[new_key]
        for key in ('x_min', 'x_max', 'y_min', 'y_max', 'u_min', 'u_max', 'v_min', 'v_max', 'meters_per_pixel'):
            if key in clip_to_aligned_map:
                clip_to_aligned_map[key] = float(clip_to_aligned_map[key])
        if 'origin_xy' in clip_to_aligned_map:
            clip_to_aligned_map['origin_xy'] = [float(value) for value in clip_to_aligned_map['origin_xy']]
        if 'rotation' in clip_to_aligned_map:
            clip_to_aligned_map['rotation'] = [
                [float(value) for value in row]
                for row in clip_to_aligned_map['rotation']
            ]
        normalized['clip_to_aligned_map'] = clip_to_aligned_map

        aligned_map_to_world = dict(normalized['aligned_map_to_world'])
        aligned_map_to_world['start_xy'] = [float(value) for value in aligned_map_to_world.get('start_xy', [0.0, 0.0])]
        aligned_map_to_world['rotation'] = [
            [float(value) for value in row]
            for row in aligned_map_to_world.get('rotation', [])
        ]
        normalized['aligned_map_to_world'] = aligned_map_to_world
        normalized['source_frames'] = list(current.get('source_frames', []))

        def normalize_instances(instances: list[dict], object_label: str, extra_seen_ids: set[int] | None = None) -> tuple[list[dict], set[int]]:
            normalized_instances = []
            # collision_pool 用于查重（含其他 kind），own_ids 只含本 kind
            collision_pool: set[int] = set(extra_seen_ids or ())
            own_ids: set[int] = set()
            for lane in instances:
                instance_id = int(lane.get('instance_id', 0) or 0)
                if instance_id <= 0:
                    raise ValueError(f'{object_label} instance_id must be a positive integer')
                if instance_id in collision_pool:
                    # 区分是本 kind 内重复，还是与另一 kind 冲突
                    if instance_id in own_ids:
                        raise ValueError(f'duplicate {object_label} instance_id: {instance_id}')
                    raise ValueError(f'instance_id {instance_id} collides with another kind ({object_label})')
                collision_pool.add(instance_id)
                own_ids.add(instance_id)
                points = []
                for point in lane.get('points_image', []):
                    if not isinstance(point, list) or len(point) < 2:
                        raise ValueError(f'invalid point for {object_label} {instance_id}: {point!r}')
                    points.append([float(point[0]), float(point[1])])
                raw_color = lane.get('color', 'other')
                legacy_color = lane.get('legacy_color', raw_color if isinstance(raw_color, (int, float)) else 0)
                semantic_color = raw_color if isinstance(raw_color, str) else lane.get('marking_color', 'other')
                is_curb = object_label == 'curb'
                valid_classes = {'general', 'temporary'} if is_curb else {'dash', 'solid'}
                valid_subclasses = {'soft', 'hard'} if is_curb else {'deceleration', 'diversion', 'other'}
                default_class = 'general' if is_curb else 'solid'
                default_subclass = 'hard' if is_curb else 'other'
                lane_class = str(lane.get('class', default_class)).strip().lower()
                lane_subclass = str(lane.get('subclass', default_subclass)).strip().lower()
                semantic_color = str(semantic_color).strip().lower()
                lane_orientation = str(lane.get('orientation', 'forward')).strip().lower()
                if lane_class not in valid_classes:
                    raise ValueError(f'invalid class for {object_label} {instance_id}: {lane_class!r}')
                if lane_subclass not in valid_subclasses:
                    raise ValueError(f'invalid subclass for {object_label} {instance_id}: {lane_subclass!r}')
                if semantic_color not in {'white', 'yellow', 'other'}:
                    raise ValueError(f'invalid color for {object_label} {instance_id}: {semantic_color!r}')
                if lane_orientation not in {'forward', 'reverse'}:
                    raise ValueError(f'invalid orientation for {object_label} {instance_id}: {lane_orientation!r}')
                normalized_instances.append({
                    'instance_id': instance_id,
                    'type': int(lane.get('type', 0) or 0),
                    'class': lane_class,
                    'subclass': lane_subclass,
                    'color': semantic_color,
                    'orientation': lane_orientation,
                    'legacy_color': int(legacy_color or 0),
                    'is_road_boundary': bool(lane.get('is_road_boundary', False)),
                    'points_image': points,
                })
            return normalized_instances, own_ids

        def normalize_groups(groups_in: list[dict], valid_ids: set[int], object_label: str) -> list[dict]:
            groups = []
            seen_group_ids: set[int] = set()
            valid_group_types = {'double-line', 'split', 'merge'}
            for index, group in enumerate(groups_in or [], start=1):
                if not isinstance(group, dict):
                    raise ValueError(f'{object_label} group #{index} must be an object')
                group_id = int(group.get('group_id', index) or 0)
                if group_id <= 0 or group_id in seen_group_ids:
                    raise ValueError(f'invalid or duplicate {object_label} group_id: {group_id}')
                seen_group_ids.add(group_id)
                group_type = str(group.get('type', '')).strip().lower()
                if group_type not in valid_group_types:
                    raise ValueError(f'invalid group type for {object_label} group {group_id}: {group_type!r}')
                line_ids = [int(line_id) for line_id in group.get('line_ids', [])]
                if not line_ids:
                    raise ValueError(f'{object_label} group {group_id} ({group_type}) must contain at least one object')
                if len(set(line_ids)) != len(line_ids) or any(line_id not in valid_ids for line_id in line_ids):
                    raise ValueError(f'{object_label} group {group_id} contains duplicate or missing lane ids')
                groups.append({'group_id': group_id, 'type': group_type, 'line_ids': line_ids})
            return groups

        lane_instances, lane_ids = normalize_instances(normalized.get('lane_instances', []), 'lane')
        # curb 与 lane 共享同一 id 空间，传入 lane_ids 做跨 kind 冲突检测
        curb_instances, curb_ids = normalize_instances(normalized.get('curb_instances', []), 'curb', extra_seen_ids=lane_ids)
        normalized['lane_instances'] = lane_instances
        normalized['curb_instances'] = curb_instances
        normalized['lane_group'] = normalize_groups(normalized.get('lane_group', []), lane_ids, 'lane')
        normalized['curb_group'] = normalize_groups(normalized.get('curb_group', []), curb_ids, 'curb')

        # Keep old keys out of the persisted payload.
        normalized.pop('group', None)
        normalized.pop('groups', None)

        return normalized


class DatasetManager:
    def __init__(self, initial_root: Path | None = None):
        self._lock = threading.RLock()
        self._dataset: LaneDataset | None = None
        self._browse_root: str | None = None
        self._available_datasets: list[dict] = []
        self._dataset_lru = DatasetLRUCache(MAX_DATASET_CACHE_SIZE)
        if initial_root is not None:
            self.open(initial_root)

    def _dataset_cache_key(self, dataset_root: str | Path) -> str:
        return str(Path(dataset_root).expanduser().resolve())

    def get_lane_dataset(self, dataset_root: str | Path | None = None) -> LaneDataset:
        with self._lock:
            if dataset_root is None:
                if self._dataset is None:
                    raise ValueError('dataset root not set')
                active_key = self._dataset_cache_key(self._dataset.dataset_root)
                self._dataset_lru.put(active_key, self._dataset)
                return self._dataset
            key = self._dataset_cache_key(dataset_root)

        cached = self._dataset_lru.get(key)
        if cached is not None:
            return cached

        entry = get_dataset_entry(Path(dataset_root))
        if entry is None:
            with self._lock:
                entry = next(
                    (item for item in self._available_datasets if self._dataset_cache_key(item['dataset_root']) == key),
                    None,
                )
            if entry is None:
                raise FileNotFoundError(f'dataset not found: {dataset_root}')

        lane_dataset = LaneDataset(Path(entry['clips_root']))
        self._dataset_lru.put(key, lane_dataset)
        return lane_dataset

    @property
    def current_root(self) -> str | None:
        with self._lock:
            if self._dataset is None:
                return None
            return str(self._dataset.dataset_root)

    def _attach_presence(self, manifest: dict) -> dict:
        dataset_root = manifest.get('selected_dataset_root') or manifest.get('dataset_root')
        if dataset_root:
            manifest['presence'] = PRESENCE.dataset_presence(dataset_root)
        else:
            manifest['presence'] = {'editor_count': 0, 'editors': []}
        return manifest

    def get_manifest(self) -> dict:
        with self._lock:
            if self._dataset is None:
                manifest = {
                    'dataset_loaded': False,
                    'browse_root': self._browse_root,
                    'root': None,
                    'dataset_root': None,
                    'clips_root': None,
                    'selected_dataset_root': None,
                    'available_datasets': list(self._available_datasets),
                    'clip_count': 0,
                    'clip_length_meters': None,
                    'clip_height_meters': None,
                    'meters_per_pixel': None,
                    'layers': ['ins_data_bev', 'localization_bev'],
                    'clips': [],
                }
                return self._attach_presence(manifest)
            manifest = self._dataset.list_manifest()
            manifest['dataset_loaded'] = True
            manifest['browse_root'] = self._browse_root
            manifest['available_datasets'] = list(self._available_datasets)
            manifest['selected_dataset_root'] = str(self._dataset.dataset_root)
            return self._attach_presence(manifest)

    def load_clip_with_revision(
        self,
        clip_id: int,
        dataset_root: str | Path | None = None,
        pose_source: str | None = None,
    ) -> dict:
        dataset = self.get_lane_dataset(dataset_root)
        payload = dataset.load_clip(clip_id, pose_source)
        payload['revision'] = int(payload.get('revision', 0) or 0)
        return payload

    def save_clip_with_revision(
        self,
        clip_id: int,
        payload: dict,
        expected_revision: int | None,
        dataset_root: str | Path | None = None,
        pose_source: str | None = None,
    ) -> dict:
        dataset = self.get_lane_dataset(dataset_root)
        lane_path = dataset.get_lane_path(clip_id, pose_source)
        with lane_path_lock(lane_path):
            current = dataset.load_clip(clip_id, pose_source)
            current_revision = assert_revision_from_payload(current, expected_revision)
            saved = dataset.save_clip(
                clip_id,
                payload,
                current=current,
                next_revision=current_revision + 1,
                pose_source=pose_source,
            )
            saved['revision'] = current_revision + 1
        return saved

    def open(self, root: str | Path, selected_dataset_root: str | None = None) -> dict:
        browse_root = Path(root).expanduser().resolve()
        available_datasets = discover_lane_datasets(browse_root)
        if not available_datasets:
            raise FileNotFoundError(f'no clips dataset found under: {browse_root}')

        selected_entry = None
        if selected_dataset_root:
            selected_entry = next(
                (item for item in available_datasets if item['dataset_root'] == str(Path(selected_dataset_root).expanduser().resolve())),
                None,
            )
        if selected_entry is None:
            selected_entry = available_datasets[0]

        self._dataset_lru.clear()
        dataset = self.get_lane_dataset(selected_entry['dataset_root'])
        with self._lock:
            self._dataset = dataset
            self._browse_root = str(browse_root)
            self._available_datasets = available_datasets
            manifest = dataset.list_manifest()
            manifest['dataset_loaded'] = True
            manifest['browse_root'] = self._browse_root
            manifest['available_datasets'] = list(self._available_datasets)
            manifest['selected_dataset_root'] = selected_entry['dataset_root']
            return self._attach_presence(manifest)

    def select_dataset(self, dataset_root: str | Path) -> dict:
        selected_path = Path(dataset_root).expanduser().resolve()
        selected_entry = next(
            (item for item in self._available_datasets if item['dataset_root'] == str(selected_path)),
            None,
        )
        if selected_entry is None:
            selected_entry = get_dataset_entry(selected_path)
        if selected_entry is None:
            raise FileNotFoundError(f'dataset not found: {selected_path}')

        dataset = self.get_lane_dataset(selected_entry['dataset_root'])
        with self._lock:
            known_roots = {item['dataset_root'] for item in self._available_datasets}
            if selected_entry['dataset_root'] not in known_roots:
                self._available_datasets.append(selected_entry)
            self._dataset = dataset
            if self._browse_root is None:
                self._browse_root = str(Path(selected_entry['dataset_root']).parent.resolve())
            manifest = dataset.list_manifest()
            manifest['dataset_loaded'] = True
            manifest['browse_root'] = self._browse_root
            manifest['available_datasets'] = list(self._available_datasets)
            manifest['selected_dataset_root'] = selected_entry['dataset_root']
            return self._attach_presence(manifest)

    def require_dataset(self) -> LaneDataset:
        with self._lock:
            if self._dataset is None:
                raise ValueError('dataset root not set')
            return self._dataset


class LaneLabelHandler(BaseHTTPRequestHandler):
    dataset_manager: DatasetManager
    static_root: Path

    def _query_params(self, parsed) -> dict[str, list[str]]:
        return parse_qs(parsed.query or '')

    def _session_id(self, body: dict | None = None) -> str:
        if body and body.get('session_id'):
            return str(body['session_id']).strip()
        return ''

    def _dataset_root_from_query(self, parsed) -> str | None:
        values = self._query_params(parsed).get('dataset', [])
        if not values:
            return None
        return unquote(values[0]).strip()

    def _pose_source_from_query(self, parsed) -> str | None:
        values = self._query_params(parsed).get('pose_source', [])
        if not values:
            return None
        pose_source = unquote(values[0]).strip()
        return pose_source or None

    def _lane_dataset_for_request(self, parsed) -> LaneDataset:
        dataset_root = self._dataset_root_from_query(parsed)
        return self.dataset_manager.get_lane_dataset(dataset_root)

    def _read_json_body(self) -> dict:
        length = int(self.headers.get('Content-Length', '0'))
        if length > MAX_JSON_BODY_BYTES:
            raise ValueError(f'request body too large: {length} bytes > {MAX_JSON_BODY_BYTES} bytes')
        raw = self.rfile.read(length)
        if not raw:
            return {}
        payload = json.loads(raw.decode('utf-8'))
        return payload if isinstance(payload, dict) else {}

    def _handle_api_error(self, exc: Exception):
        if isinstance(exc, ConflictError):
            return self._send_json(
                HTTPStatus.CONFLICT,
                {
                    'error': str(exc),
                    'expected_revision': exc.expected_revision,
                    'current_revision': exc.current_revision,
                },
            )
        if isinstance(exc, PermissionError):
            return self._send_json(HTTPStatus.FORBIDDEN, {'error': str(exc)})
        if isinstance(exc, (ValueError, KeyError, FileNotFoundError)):
            return self._send_json(HTTPStatus.BAD_REQUEST, {'error': str(exc)})
        return self._send_json(HTTPStatus.BAD_REQUEST, {'error': str(exc)})

    def do_GET(self):
        try:
            parsed = urlparse(self.path)
            path = parsed.path
            if path in STATIC_FILES:
                return self._serve_static(STATIC_FILES[path])
            # --- pipeline API ---
            if path == '/api/pipeline/list':
                tasks = self.pipeline_manager.list_tasks()
                return self._send_json(HTTPStatus.OK, {'tasks': tasks})
            if path.startswith('/api/pipeline/status/'):
                task_id = path.split('/')[-1]
                status = self.pipeline_manager.get_status(task_id)
                if status is None:
                    return self._send_json(HTTPStatus.NOT_FOUND, {'error': 'task not found'})
                return self._send_json(HTTPStatus.OK, status)
            if path.startswith('/api/pipeline/log/'):
                task_id = path.split('/')[-1]
                log_text = self.pipeline_manager.get_log(task_id)
                self.send_response(HTTPStatus.OK)
                self.send_header('Content-Type', 'text/plain; charset=utf-8')
                encoded = log_text.encode('utf-8')
                self.send_header('Content-Length', str(len(encoded)))
                self.end_headers()
                self.wfile.write(encoded)
                return
            # --- existing API ---
            if path == '/api/dataset':
                return self._send_json(HTTPStatus.OK, {'root': self.dataset_manager.current_root})
            if path == '/api/manifest':
                return self._send_json(HTTPStatus.OK, self.dataset_manager.get_manifest())
            if path == '/api/presence':
                dataset_root = self._dataset_root_from_query(parsed) or self.dataset_manager.current_root
                if not dataset_root:
                    return self._send_json(HTTPStatus.OK, {'editor_count': 0, 'editors': []})
                return self._send_json(HTTPStatus.OK, PRESENCE.dataset_presence(dataset_root))
            if path.startswith('/api/clip/') and not path.endswith('/save'):
                clip_id = int(path.split('/')[3])
                dataset_root = self._dataset_root_from_query(parsed)
                pose_source = self._pose_source_from_query(parsed)
                payload = self.dataset_manager.load_clip_with_revision(
                    clip_id, dataset_root=dataset_root, pose_source=pose_source,
                )
                return self._send_json(HTTPStatus.OK, payload)
            if path.startswith('/api/projection/'):
                clip_id = int(path.split('/')[3])
                dataset = self._lane_dataset_for_request(parsed)
                preview = dataset.build_projection_preview(clip_id)
                return self._send_bytes(HTTPStatus.OK, preview, 'image/png')
            if path.startswith('/api/image/'):
                _, _, _, clip_id_raw, layer = path.split('/', 4)
                dataset = self._lane_dataset_for_request(parsed)
                return self._serve_file(dataset.get_image_path(int(clip_id_raw), layer))
            self.send_error(HTTPStatus.NOT_FOUND, 'route not found')
        except Exception as exc:  # noqa: BLE001
            self._handle_api_error(exc)

    def do_POST(self):
        try:
            parsed = urlparse(self.path)
            path = parsed.path
            # --- pipeline API ---
            if path == '/api/pipeline/submit':
                request_payload = self._read_json_body()
                bos_path = request_payload.get('bos_path', '').strip()
                if not bos_path:
                    return self._send_json(HTTPStatus.BAD_REQUEST, {'error': 'bos_path is required'})
                # 本地数据集已缓存 -> 跳过 BOS 探测直接提交（情况判定遍历本地目录）；
                # 未缓存时先探测 BOS 目录确认存在性
                try:
                    cached_mode = self.pipeline_manager.local_dataset_mode(bos_path)
                except ValueError as exc:
                    return self._send_json(HTTPStatus.BAD_REQUEST, {'error': str(exc)})
                if cached_mode is None:
                    from lane_label_tool.nnmap_adapter import inspect_bos_dataset
                    check = inspect_bos_dataset(bos_path)
                    if not check['ok']:
                        detail = check['error'] or '未知错误'
                        return self._send_json(HTTPStatus.BAD_REQUEST, {'error': f'BOS 目录校验失败: {detail}'})
                task = self.pipeline_manager.submit(bos_path)
                return self._send_json(HTTPStatus.OK, task.to_dict())
            if path.startswith('/api/pipeline/cancel/'):
                task_id = path.split('/')[-1]
                ok = self.pipeline_manager.cancel_task(task_id)
                return self._send_json(HTTPStatus.OK, {'ok': ok})
            # --- existing API ---
            if path == '/api/dataset/open':
                request_payload = self._read_json_body()
                root = request_payload.get('root', '')
                selected_dataset_root = request_payload.get('selected_dataset_root')
                manifest = self.dataset_manager.open(root, selected_dataset_root=selected_dataset_root)
                return self._send_json(HTTPStatus.OK, manifest)
            if path == '/api/dataset/select':
                request_payload = self._read_json_body()
                dataset_root = request_payload.get('dataset_root', '')
                manifest = self.dataset_manager.select_dataset(dataset_root)
                return self._send_json(HTTPStatus.OK, manifest)
            if path == '/api/presence/heartbeat':
                request_payload = self._read_json_body()
                dataset_root = request_payload.get('dataset_root', '') or self.dataset_manager.current_root
                session_id = self._session_id(request_payload)
                if not dataset_root:
                    raise ValueError('dataset_root is required')
                presence = PRESENCE.heartbeat(
                    dataset_root,
                    session_id,
                    str(request_payload.get('display_name', '') or ''),
                )
                return self._send_json(HTTPStatus.OK, presence)
            if path == '/api/presence/leave':
                request_payload = self._read_json_body()
                session_id = self._session_id(request_payload)
                PRESENCE.leave(session_id)
                return self._send_json(HTTPStatus.OK, {'ok': True})
            if path.startswith('/api/projection/'):
                clip_id = int(path.split('/')[3])
                request_payload = self._read_json_body()
                dataset = self._lane_dataset_for_request(parsed)
                clip_payload = request_payload.get('payload') or dataset.load_clip(clip_id)
                # 前端传 "kind:id" 字符串数组，按 ref 联合判断高亮，避免 lane/curb id 重复串色
                highlighted_refs = {
                    str(ref)
                    for ref in request_payload.get('highlighted_refs', [])
                    if isinstance(ref, str) and ':' in ref
                }
                preview = dataset.build_projection_preview(
                    clip_id,
                    clip_payload=clip_payload,
                    highlighted_refs=highlighted_refs,
                )
                return self._send_bytes(HTTPStatus.OK, preview, 'image/png')
            if path.startswith('/api/clip/') and path.endswith('/save'):
                clip_id = int(path.split('/')[3])
                request_payload = self._read_json_body()
                expected_revision = request_payload.get('expected_revision')
                if expected_revision is None:
                    raise ValueError('expected_revision is required')
                if expected_revision is not None:
                    expected_revision = int(expected_revision)
                dataset_root = self._dataset_root_from_query(parsed)
                pose_source = self._pose_source_from_query(parsed)
                saved = self.dataset_manager.save_clip_with_revision(
                    clip_id,
                    request_payload.get('payload', {}),
                    expected_revision,
                    dataset_root=dataset_root,
                    pose_source=pose_source,
                )
                return self._send_json(HTTPStatus.OK, {'ok': True, 'payload': saved})
            self.send_error(HTTPStatus.NOT_FOUND, 'route not found')
        except Exception as exc:  # noqa: BLE001
            self._handle_api_error(exc)

    def log_message(self, fmt: str, *args):
        print(f'[{self.log_date_time_string()}] {fmt % args}')

    def _serve_static(self, file_name: str):
        return self._serve_file(self.static_root / file_name)

    def _serve_file(self, file_path: Path):
        if not file_path.exists():
            self.send_error(HTTPStatus.NOT_FOUND, f'file not found: {file_path}')
            return
        mime_type, _ = mimetypes.guess_type(str(file_path))
        file_size = file_path.stat().st_size
        self.send_response(HTTPStatus.OK)
        self.send_header('Content-Type', mime_type or 'application/octet-stream')
        self.send_header('Content-Length', str(file_size))
        self.end_headers()
        with file_path.open('rb') as file_handle:
            while True:
                chunk = file_handle.read(FILE_STREAM_CHUNK_BYTES)
                if not chunk:
                    break
                self.wfile.write(chunk)

    def _send_json(self, status: HTTPStatus, payload: dict):
        data = json_dumps(payload)
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _send_bytes(self, status: HTTPStatus, data: bytes, mime_type: str):
        self.send_response(status)
        self.send_header('Content-Type', mime_type)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def build_handler(dataset_manager: DatasetManager, static_root: Path, pipeline_manager):
    class BoundHandler(LaneLabelHandler):
        pass

    BoundHandler.dataset_manager = dataset_manager
    BoundHandler.static_root = static_root
    BoundHandler.pipeline_manager = pipeline_manager
    return BoundHandler


def main():
    parser = argparse.ArgumentParser(description='Simple clip-based lane annotation tool')
    parser.add_argument('--dataset-root', help='directory containing clips_manifest.json and clip_xxxx folders')
    parser.add_argument('--host', default='127.0.0.1', help='listen host')
    parser.add_argument('--port', type=int, default=8765, help='listen port')
    parser.add_argument('--work-dir', default='', help='pipeline work directory (for downloads, prepared data, clips)')
    parser.add_argument('--calib-dir', default='', help='calibration root directory (car_configs/{vehicle}/hardware_config.json)')
    parser.add_argument('--workers', type=int, default=8, help='max parallel pipeline tasks (default: 8)')
    args = parser.parse_args()

    dataset_manager = DatasetManager(Path(args.dataset_root) if args.dataset_root else None)
    static_root = Path(__file__).resolve().parent / 'static'

    # Initialize pipeline manager
    from lane_label_tool.pipeline import PipelineManager
    work_dir = Path(args.work_dir) if args.work_dir else Path.cwd() / 'pipeline_workspace'
    project_root = str(Path(__file__).resolve().parent.parent)
    calib_dir = args.calib_dir if args.calib_dir else str(Path(project_root) / 'calib')
    pipeline_manager = PipelineManager(
        work_dir=work_dir,
        project_root=project_root,
        calib_dir=calib_dir,
        max_workers=args.workers,
    )

    server = ThreadingHTTPServer((args.host, args.port), build_handler(dataset_manager, static_root, pipeline_manager))
    print(f'Lane label tool: http://{args.host}:{args.port}')
    print(f'Dataset root: {dataset_manager.current_root or "<unset>"}')
    print(f'Pipeline work dir: {work_dir}')
    print(f'Calib dir: {calib_dir}')
    print(f'Max workers: {args.workers}')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
