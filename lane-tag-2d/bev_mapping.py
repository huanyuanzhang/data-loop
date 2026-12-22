#!/usr/bin/env python3
"""
遍历 frames 目录，按每个 json 的 sensors 映射读取位姿、前视图像和激光雷达，
可选输出轨迹图，或融合生成两张 BEV 图：
1. rgb_bev.png
2. mapillary_bev.png

用法:
    python3 visualize_trajectory.py --root /path/to/dataset --outdir /path/to/output
"""
from pathlib import Path
import bisect
import json
import math
import argparse
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache

import cv2
import numpy as np

from dataset_gt_lane_aggregator import merge_overlapping_lane_instances


def make_path_relative(abs_path: str | Path, base_dir: Path) -> str:
    try:
        return os.path.relpath(str(abs_path), str(base_dir.resolve()))
    except ValueError:
        return str(abs_path)


def make_source_frames_relative(source_frames: list, root_dir: Path) -> list:
    path_keys = ('frame_file', 'camera_file', 'mapillary_class_id_file', 'lidar_file', 'dataset_gt_file')
    relative_frames = []
    for frame in source_frames:
        relative_frame = dict(frame)
        for key in path_keys:
            value = frame.get(key)
            if value is not None and os.path.isabs(str(value)):
                relative_frame[key] = make_path_relative(value, root_dir)
        relative_frames.append(relative_frame)
    return relative_frames


BEV_METERS_PER_PIXEL = 0.10
BEV_CROP_PADDING_PIXELS = 12
LANELINE_MIN_DISTANCE_METERS = 0.5
LIDAR_FORWARD_MAX_DISTANCE_METERS = 30.0
IMAGE_BEV_X_MIN_METERS = 2.0
IMAGE_BEV_X_MAX_METERS = 60.0
IMAGE_BEV_SIDE_RANGE_METERS = 12.0
IMAGE_BEV_GRID_SIZE_METERS = 0.25
DENSE_LIDAR_FORWARD_RANGE_METERS = 80.0
DENSE_LIDAR_BACKWARD_RANGE_METERS = 20.0
DENSE_LIDAR_SIDE_RANGE_METERS = 20.0
DENSE_LIDAR_WORLD_PREFILTER_RADIUS_METERS = math.hypot(DENSE_LIDAR_FORWARD_RANGE_METERS, DENSE_LIDAR_SIDE_RANGE_METERS)
LOCALIZATION_NEAREST_MAX_DELTA_NS = 500_000_000
LOCALIZATION_INTERPOLATION_MAX_GAP_NS = 1_000_000_000
LOCALIZATION_GLOBAL_YAW_TO_ENU_OFFSET_RAD = -1.5 * math.pi
MAPILLARY_CLASS_ID_TO_LABEL_COLOR_PATH = Path(__file__).with_name('mapillary_class_id_to_label_color.json')
DYNAMIC_MAPILLARY_CLASS_NAMES = {
    'Bird',
    'Ground Animal',
    'Person',
    'Bicyclist',
    'Motorcyclist',
    'Other Rider',
    'Bicycle',
    'Boat',
    'Bus',
    'Car',
    'Caravan',
    'Motorcycle',
    'On Rails',
    'Other Vehicle',
    'Trailer',
    'Truck',
    'Wheeled Slow',
    'Car Mount',
    'Ego Vehicle',
}
DENSE_LIDAR_DTYPE = np.dtype([
    ('x', np.float32),
    ('y', np.float32),
    ('z', np.float32),
    ('mapillary_r', np.uint8),
    ('mapillary_g', np.uint8),
    ('mapillary_b', np.uint8),
    ('mapillary_class_id', np.uint32),
])


@lru_cache(maxsize=1)
def load_mapillary_class_metadata():
    payload = load_json_safe(MAPILLARY_CLASS_ID_TO_LABEL_COLOR_PATH)
    if not isinstance(payload, dict):
        raise RuntimeError(f'Failed to load Mapillary class metadata: {MAPILLARY_CLASS_ID_TO_LABEL_COLOR_PATH}')

    max_class_id = max(int(class_id) for class_id in payload.keys())
    color_lut = np.zeros((max_class_id + 1, 3), dtype=np.uint8)
    dynamic_lut = np.zeros(max_class_id + 1, dtype=bool)
    class_name_by_id = {}
    for class_id_text, item in payload.items():
        class_id = int(class_id_text)
        class_name = str(item.get('class_name', '') or '')
        color_rgb = item.get('color_rgb', [0, 0, 0])
        color_lut[class_id] = np.asarray(color_rgb[:3], dtype=np.uint8)
        dynamic_lut[class_id] = class_name in DYNAMIC_MAPILLARY_CLASS_NAMES
        class_name_by_id[class_id] = class_name
    return {
        'color_lut': color_lut,
        'dynamic_lut': dynamic_lut,
        'class_name_by_id': class_name_by_id,
    }

def load_meta(root_dir: Path):
    meta_path = root_dir / 'meta.json'
    if not meta_path.exists():
        return None
    return load_json_safe(meta_path)


def load_hardware_config(root_dir: Path):
    config_path = root_dir / 'calibration' / 'hardware_config.json'
    if not config_path.exists():
        return None
    return load_json_safe(config_path)


def rotation_matrix_xyz(roll, pitch, yaw):
    cr = math.cos(roll)
    sr = math.sin(roll)
    cp = math.cos(pitch)
    sp = math.sin(pitch)
    cy = math.cos(yaw)
    sy = math.sin(yaw)

    rx = np.array([[1, 0, 0], [0, cr, -sr], [0, sr, cr]], dtype=np.float64)
    ry = np.array([[cp, 0, sp], [0, 1, 0], [-sp, 0, cp]], dtype=np.float64)
    rz = np.array([[cy, -sy, 0], [sy, cy, 0], [0, 0, 1]], dtype=np.float64)
    return rz @ ry @ rx


def transform_matrix_from_ypr(rotation, translation, inverse=False):
    yaw, pitch, roll = rotation
    matrix = np.eye(4, dtype=np.float64)
    matrix[:3, :3] = rotation_matrix_xyz(roll, pitch, yaw)
    matrix[:3, 3] = np.asarray(translation, dtype=np.float64)
    if inverse:
        matrix = np.linalg.inv(matrix)
    return matrix


def quaternion_to_rotation_matrix(qx, qy, qz, qw):
    norm = math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw)
    if norm < 1e-12:
        return np.eye(3, dtype=np.float64)
    qx /= norm
    qy /= norm
    qz /= norm
    qw /= norm
    return np.array([
        [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw)],
        [2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw)],
        [2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy)],
    ], dtype=np.float64)


def latlon_to_local(lat, lon, lat0, lon0):
    """简单的 equirectangular 投影，近似将经纬度差转为米（适合小范围）。"""
    R = 6378137.0
    dlat = math.radians(lat - lat0)
    dlon = math.radians(lon - lon0)
    x = dlon * R * math.cos(math.radians((lat + lat0) / 2.0))
    y = dlat * R
    return x, y


def load_json_safe(p: Path):
    try:
        return json.loads(p.read_text())
    except Exception:
        return None


def read_timestamp(record):
    if not record:
        return None

    common_header = record.get('common_header', {})
    if common_header.get('timestamp_sec') is not None:
        return common_header.get('timestamp_sec')

    header = record.get('header', {})
    stamp = header.get('stamp', {})
    if stamp:
        return stamp.get('sec') + stamp.get('nanosec', 0) * 1e-9
    return None


def first_existing_sensor_file(root_dir: Path, sensors, candidates):
    for sensor_key, subdir in candidates:
        filename = sensors.get(sensor_key)
        if not filename:
            continue
        # 兼容两种格式:
        #   1. 纯文件名 "xxx.pcd" → 拼 subdir
        #   2. 含子目录 "front_long_lidar/xxx.pcd" → 直接用 root_dir 相对路径
        if '/' in filename:
            file_path = root_dir / filename
        else:
            file_path = root_dir / subdir / filename
        if file_path.exists():
            return str(file_path), subdir
    return None, None


def build_sensor_record(frame_file: Path, root_dir: Path, sensors, pose_data, lidar_subdir: str | None = None):
    camera_file, _ = first_existing_sensor_file(root_dir, sensors, [
        ('front_wide_camera', 'front_wide_camera'),
        ('camera_front_wide_h265compressed', 'front_wide_camera'),
    ])
    mapillary_class_id_file, _ = first_existing_sensor_file(root_dir, sensors, [
        ('front_wide_camera_mapillary_class_id', 'front_wide_camera_mapillary_class_id'),
    ])
    lidar_file = None
    lidar_src = None
    for lidar_key, default_lidar_subdir in [
        ('front_long_lidar_real', 'front_long_lidar_real'),
        ('front_long_lidar', 'front_long_lidar'),
        ('lidar_front_long', 'front_long_lidar'),
    ]:
        lidar_fn = sensors.get(lidar_key)
        if not lidar_fn:
            continue
        lidar_candidates = []
        # 兼容两种格式: 含子目录前缀时直接用 root_dir 相对路径
        if '/' in lidar_fn:
            lidar_candidates.append((root_dir / lidar_fn, default_lidar_subdir))
        else:
            if lidar_subdir:
                lidar_candidates.append((root_dir / lidar_subdir / lidar_fn, lidar_subdir))
            lidar_candidates.append((root_dir / default_lidar_subdir / lidar_fn, default_lidar_subdir))
        for lidar_path, source_name in lidar_candidates:
            if lidar_path.exists():
                lidar_file = str(lidar_path)
                lidar_src = source_name
                break
        if lidar_file:
            break
    dataset_gt_file = root_dir / 'GT_HDMAP_V2' / frame_file.name
    return {
        **pose_data,
        'frame_file': str(frame_file),
        'camera_file': camera_file,
        'mapillary_class_id_file': mapillary_class_id_file,
        'lidar_file': lidar_file,
        'lidar_src': lidar_src if lidar_file else None,
        'dataset_gt_file': str(dataset_gt_file) if dataset_gt_file.exists() else None,
    }


def load_localization_pose(path: Path):
    record = load_json_safe(path)
    if not record:
        return None

    local_result = record.get('local_localize_result', {})
    global_level = record.get('global_localize_result', {}).get('global_level', {})
    position = local_result.get('position', {})
    euler_ypr = local_result.get('euler_ypr', {})
    rotation = local_result.get('rotation', {})
    pos_x = position.get('x')
    pos_y = position.get('y')
    pos_z = position.get('z')
    global_lat = global_level.get('latitude')
    global_lon = global_level.get('longitude')
    global_altitude = global_level.get('altitude')
    if None in (pos_x, pos_y, pos_z):
        return None

    qx = rotation.get('qx')
    qy = rotation.get('qy')
    qz = rotation.get('qz')
    qw = rotation.get('qw')
    return {
        'ts': read_timestamp(record),
        'lat': global_lat,
        'lon': global_lon,
        'height': global_altitude if global_altitude is not None else pos_z,
        'heading': euler_ypr.get('x'),
        'pitch': euler_ypr.get('y', 0.0),
        'roll': euler_ypr.get('z', 0.0),
        'rotation_matrix': quaternion_to_rotation_matrix(qx, qy, qz, qw) if None not in (qx, qy, qz, qw) else None,
        'quaternion': (qx, qy, qz, qw) if None not in (qx, qy, qz, qw) else None,
        'position_x': pos_x,
        'position_y': pos_y,
        'position_z': pos_z,
        'src': 'localization',
    }


def load_localization_global_pose(path: Path):
    record = load_json_safe(path)
    if not record:
        return None

    global_level = record.get('global_localize_result', {}).get('global_level', {})
    lat = global_level.get('latitude')
    lon = global_level.get('longitude')
    height = global_level.get('altitude')
    yaw = global_level.get('yaw')
    pitch = global_level.get('pitch', 0.0)
    roll = global_level.get('roll', 0.0)
    if None in (lat, lon):
        return None

    rotation_matrix = None
    yaw_enu = None
    if yaw is not None:
        yaw_enu = float(yaw) + LOCALIZATION_GLOBAL_YAW_TO_ENU_OFFSET_RAD
    if None not in (roll, pitch, yaw):
        rotation_matrix = rotation_matrix_xyz(float(roll), float(pitch), yaw_enu)
    return {
        'ts': read_timestamp(record),
        'lat': lat,
        'lon': lon,
        'height': height,
        'heading': math.degrees(yaw_enu) if yaw_enu is not None else None,
        'pitch': math.degrees(float(pitch or 0.0)),
        'roll': math.degrees(float(roll or 0.0)),
        'rotation_matrix': rotation_matrix,
        'src': 'gps:localization_global',
    }


def load_ins_pose(path: Path):
    record = load_json_safe(path)
    if not record:
        return None

    return {
        'ts': read_timestamp(record),
        'lat': record.get('lat'),
        'lon': record.get('lon'),
        'height': record.get('height') if record.get('height') is not None else record.get('altitude'),
        'heading': record.get('heading'),
        'pitch': record.get('pitch', 0.0),
        'roll': record.get('roll', 0.0),
        'src': 'ins',
    }


def load_gps_pose(path: Path):
    record = load_json_safe(path)
    if not record:
        return None

    return {
        'ts': read_timestamp(record),
        'lat': record.get('lattitude') or record.get('lat'),
        'lon': record.get('longitude') or record.get('lon'),
        'height': record.get('height'),
        'heading': record.get('heading') or record.get('track_angle'),
        'pitch': 0.0,
        'roll': 0.0,
        'src': 'gps',
    }


def lerp_optional(a, b, alpha: float):
    if a is None and b is None:
        return None
    if a is None:
        return b
    if b is None:
        return a
    return float(a) * (1.0 - alpha) + float(b) * alpha


def lerp_angle_degrees(a, b, alpha: float):
    if a is None and b is None:
        return None
    if a is None:
        return b
    if b is None:
        return a
    delta = (float(b) - float(a) + 180.0) % 360.0 - 180.0
    return float(a) + delta * alpha


def slerp_quaternion(q0, q1, alpha: float):
    if q0 is None:
        return q1
    if q1 is None:
        return q0
    q0 = np.asarray(q0, dtype=np.float64)
    q1 = np.asarray(q1, dtype=np.float64)
    norm0 = np.linalg.norm(q0)
    norm1 = np.linalg.norm(q1)
    if norm0 < 1e-12:
        return tuple(q1)
    if norm1 < 1e-12:
        return tuple(q0)
    q0 /= norm0
    q1 /= norm1
    dot = float(np.dot(q0, q1))
    if dot < 0.0:
        q1 = -q1
        dot = -dot
    if dot > 0.9995:
        result = q0 + alpha * (q1 - q0)
        result /= np.linalg.norm(result)
        return tuple(result)
    theta_0 = math.acos(np.clip(dot, -1.0, 1.0))
    sin_theta_0 = math.sin(theta_0)
    theta = theta_0 * alpha
    scale0 = math.sin(theta_0 - theta) / sin_theta_0
    scale1 = math.sin(theta) / sin_theta_0
    return tuple(scale0 * q0 + scale1 * q1)


def interpolate_localization_pose(a, b, alpha: float):
    if a is None:
        return b
    if b is None:
        return a
    quaternion = slerp_quaternion(a.get('quaternion'), b.get('quaternion'), alpha)
    rotation_matrix = None
    if quaternion is not None:
        rotation_matrix = quaternion_to_rotation_matrix(*quaternion)
    return {
        'ts': lerp_optional(a.get('ts'), b.get('ts'), alpha),
        'lat': lerp_optional(a.get('lat'), b.get('lat'), alpha),
        'lon': lerp_optional(a.get('lon'), b.get('lon'), alpha),
        'height': lerp_optional(a.get('height'), b.get('height'), alpha),
        'heading': lerp_optional(a.get('heading'), b.get('heading'), alpha),
        'pitch': lerp_optional(a.get('pitch'), b.get('pitch'), alpha),
        'roll': lerp_optional(a.get('roll'), b.get('roll'), alpha),
        'rotation_matrix': rotation_matrix,
        'quaternion': quaternion,
        'position_x': lerp_optional(a.get('position_x'), b.get('position_x'), alpha),
        'position_y': lerp_optional(a.get('position_y'), b.get('position_y'), alpha),
        'position_z': lerp_optional(a.get('position_z'), b.get('position_z'), alpha),
        'src': 'localization:interpolated',
    }


def interpolate_global_pose(a, b, alpha: float):
    if a is None:
        return b
    if b is None:
        return a
    heading = lerp_angle_degrees(a.get('heading'), b.get('heading'), alpha)
    pitch = lerp_optional(a.get('pitch'), b.get('pitch'), alpha)
    roll = lerp_optional(a.get('roll'), b.get('roll'), alpha)
    rotation_matrix = None
    if heading is not None:
        rotation_matrix = rotation_matrix_xyz(
            math.radians(float(roll or 0.0)),
            math.radians(float(pitch or 0.0)),
            math.radians(float(heading)),
        )
    return {
        'ts': lerp_optional(a.get('ts'), b.get('ts'), alpha),
        'lat': lerp_optional(a.get('lat'), b.get('lat'), alpha),
        'lon': lerp_optional(a.get('lon'), b.get('lon'), alpha),
        'height': lerp_optional(a.get('height'), b.get('height'), alpha),
        'heading': heading,
        'pitch': pitch,
        'roll': roll,
        'rotation_matrix': rotation_matrix,
        'src': 'gps:localization_global:interpolated',
    }


def has_valid_pose(record):
    return bool(
        record and (
            (record.get('position_x') is not None and record.get('position_y') is not None)
            or (record.get('lat') is not None and record.get('lon') is not None)
        )
    )


def has_complete_latlon(poses):
    return bool(poses) and all(p.get('lat') is not None and p.get('lon') is not None for p in poses)


def merge_pose_geo(base_record, geo_record):
    if base_record is None:
        return geo_record
    if geo_record is None:
        return base_record

    merged = dict(base_record)
    for key in ('lat', 'lon', 'height'):
        if merged.get(key) is None and geo_record.get(key) is not None:
            merged[key] = geo_record[key]
    return merged


def pcd_numpy_dtype(type_code: str, size: int):
    type_code = type_code.upper()
    if type_code == 'F' and size == 4:
        return np.float32
    if type_code == 'F' and size == 8:
        return np.float64
    if type_code == 'U' and size == 1:
        return np.uint8
    if type_code == 'U' and size == 2:
        return np.uint16
    if type_code == 'U' and size == 4:
        return np.uint32
    if type_code == 'U' and size == 8:
        return np.uint64
    if type_code == 'I' and size == 1:
        return np.int8
    if type_code == 'I' and size == 2:
        return np.int16
    if type_code == 'I' and size == 4:
        return np.int32
    if type_code == 'I' and size == 8:
        return np.int64
    return None


def normalize_point_time_values_to_seconds(values, frame_ts: float | None = None):
    if values is None:
        return None
    times = np.asarray(values, dtype=np.float64)
    if len(times) == 0:
        return None
    finite = np.isfinite(times)
    if not np.any(finite):
        return None

    magnitude = float(np.nanmedian(np.abs(times[finite])))
    if magnitude > 1.0e17:
        return times * 1.0e-9
    if magnitude > 1.0e14:
        return times * 1.0e-6
    if magnitude > 1.0e11:
        return times * 1.0e-3
    if magnitude > 1.0e8:
        return times
    if frame_ts is not None:
        return float(frame_ts) + times
    return None


def extract_point_times_from_named_fields(field_names, field_values, frame_ts: float | None = None):
    lower_to_name = {str(name).lower(): name for name in field_names}

    def values(name):
        return np.asarray(field_values(lower_to_name[name]), dtype=np.float64)

    for sec_name, nsec_name in (
        ('sec_time', 'nsec_time'),
        ('timestamp_sec', 'timestamp_nsec'),
        ('stamp_sec', 'stamp_nsec'),
        ('sec', 'nanosec'),
        ('sec', 'nsec'),
    ):
        if sec_name in lower_to_name and nsec_name in lower_to_name:
            return values(sec_name) + values(nsec_name) * 1.0e-9

    for name, scale in (
        ('timestamp_ns', 1.0e-9),
        ('time_ns', 1.0e-9),
        ('point_time_ns', 1.0e-9),
        ('timestamp_us', 1.0e-6),
        ('time_us', 1.0e-6),
        ('timestamp_ms', 1.0e-3),
        ('time_ms', 1.0e-3),
    ):
        if name in lower_to_name:
            return values(name) * scale

    for name in ('timestamp', 'time', 't'):
        if name in lower_to_name:
            return normalize_point_time_values_to_seconds(values(name), frame_ts=frame_ts)

    return None


def load_pcd_points_with_timestamps(path: Path, frame_ts: float | None = None):
    try:
        with path.open('rb') as file_obj:
            header = {}
            while True:
                line = file_obj.readline()
                if not line:
                    return None, None
                text = line.decode('ascii', errors='ignore').strip()
                if not text or text.startswith('#'):
                    continue
                parts = text.split()
                header[parts[0].upper()] = parts[1:]
                if parts[0].upper() == 'DATA':
                    break

            fields = header.get('FIELDS', [])
            sizes = [int(value) for value in header.get('SIZE', [])]
            types = header.get('TYPE', [])
            counts = [int(value) for value in header.get('COUNT', ['1'] * len(fields))]
            point_count = int(header.get('POINTS', [0])[0])
            data_format = header.get('DATA', [''])[0].lower()
            if not fields or not point_count or data_format not in ('binary', 'ascii'):
                return None, None

            if data_format == 'ascii':
                points = np.loadtxt(file_obj, dtype=np.float64)
                if points.ndim == 1:
                    points = points.reshape(1, -1)
                field_index = {field: index for index, field in enumerate(fields)}
                if not all(axis in field_index for axis in ('x', 'y', 'z')):
                    return None, None
                columns = [points[:, field_index[axis]] for axis in ('x', 'y', 'z')]
                if 'intensity' in field_index:
                    columns.append(points[:, field_index['intensity']])
                point_times = extract_point_times_from_named_fields(
                    fields,
                    lambda field_name: points[:, field_index[field_name]],
                    frame_ts=frame_ts,
                )
                return np.column_stack(columns), point_times

            dtype_fields = []
            for field, size, type_code, count in zip(fields, sizes, types, counts):
                dtype = pcd_numpy_dtype(type_code, size)
                if dtype is None:
                    return None, None
                if count == 1:
                    dtype_fields.append((field, dtype))
                else:
                    dtype_fields.append((field, dtype, (count,)))
            dtype = np.dtype(dtype_fields)
            raw = file_obj.read(dtype.itemsize * point_count)
            data = np.frombuffer(raw, dtype=dtype, count=point_count)
    except Exception:
        return None, None

    if not all(axis in data.dtype.names for axis in ('x', 'y', 'z')):
        return None, None
    columns = [data['x'], data['y'], data['z']]
    if 'intensity' in data.dtype.names:
        columns.append(data['intensity'])
    point_times = extract_point_times_from_named_fields(
        data.dtype.names,
        lambda field_name: data[field_name],
        frame_ts=frame_ts,
    )
    return np.column_stack(columns), point_times


def load_pcd_points(path: Path):
    points, _ = load_pcd_points_with_timestamps(path)
    return points


def load_lidar_points_with_timestamps(path: Path, frame_ts: float | None = None):
    if path.suffix.lower() == '.pcd':
        return load_pcd_points_with_timestamps(path, frame_ts=frame_ts)

    try:
        data = np.load(path, allow_pickle=True)
    except Exception:
        return None, None

    if isinstance(data, np.ndarray):
        if data.dtype.names:
            names = data.dtype.names
            if all(axis in names for axis in ('x', 'y', 'z')):
                point_times = extract_point_times_from_named_fields(
                    names,
                    lambda field_name: data[field_name],
                    frame_ts=frame_ts,
                )
                intensity_name = None
                for candidate in ('intensity', 'reflectivity', 'i'):
                    if candidate in names:
                        intensity_name = candidate
                        break
                if intensity_name is not None:
                    return np.column_stack([data['x'], data['y'], data['z'], data[intensity_name]]), point_times
                return np.column_stack([data['x'], data['y'], data['z']]), point_times
            return None, None
        if data.ndim == 2 and data.shape[1] >= 4:
            return data[:, :4], None
        if data.ndim == 2 and data.shape[1] >= 3:
            return data[:, :3], None
        if data.ndim == 1 and data.size % 3 == 0:
            return data.reshape(-1, 3), None
    return None, None


def load_lidar_points(path: Path):
    points, _ = load_lidar_points_with_timestamps(path)
    return points


def thin_polyline(points_xyz, min_distance_meters: float):
    if points_xyz is None or len(points_xyz) <= 2:
        return points_xyz

    kept_points = [points_xyz[0]]
    last_point = points_xyz[0]
    for point in points_xyz[1:-1]:
        if np.linalg.norm(point[:2] - last_point[:2]) >= min_distance_meters:
            kept_points.append(point)
            last_point = point
    kept_points.append(points_xyz[-1])
    return np.asarray(kept_points, dtype=np.float64)


def load_dataset_gt_lanelines(path: Path, min_distance_meters: float):
    record = load_json_safe(path)
    if not record:
        return []

    lane_lines = []
    for lane in record.get('lanelines', []):
        points = np.asarray(lane.get('points', []), dtype=np.float64)
        if points.ndim != 2 or points.shape[1] < 2 or len(points) == 0:
            continue
        if points.shape[1] == 2:
            points = np.column_stack([points, np.zeros(len(points), dtype=np.float64)])
        lane_lines.append({
            'points': thin_polyline(points[:, :3], min_distance_meters=min_distance_meters),
            'type': lane.get('type', 1),
            'color': lane.get('color', 1),
            'is_road_boundary': bool(lane.get('is_road_boundary', False)),
            'source': 'dataset_gt',
            'render_mode': 'polyline',
        })
    return lane_lines


def timestamp_ns_from_path(path: Path):
    try:
        return int(path.stem)
    except ValueError:
        return None


def build_timestamped_file_index(directory: Path):
    if not directory.exists():
        return []
    indexed = []
    for path in directory.glob('*.json'):
        timestamp_ns = timestamp_ns_from_path(path)
        if timestamp_ns is not None:
            indexed.append((timestamp_ns, path))
    indexed.sort(key=lambda item: item[0])
    return indexed


def nearest_timestamped_file(index, target_ns: int, max_delta_ns: int):
    if not index:
        return None
    timestamps = [item[0] for item in index]
    insert_at = bisect.bisect_left(timestamps, target_ns)
    candidates = []
    if insert_at > 0:
        candidates.append(index[insert_at - 1])
    if insert_at < len(index):
        candidates.append(index[insert_at])
    if not candidates:
        return None
    timestamp_ns, path = min(candidates, key=lambda item: abs(item[0] - target_ns))
    if abs(timestamp_ns - target_ns) > max_delta_ns:
        return None
    return path


def bracketing_timestamped_files(index, target_ns: int, max_gap_ns: int):
    if not index:
        return None
    timestamps = [item[0] for item in index]
    insert_at = bisect.bisect_left(timestamps, target_ns)
    if insert_at < len(index) and index[insert_at][0] == target_ns:
        return index[insert_at][1], index[insert_at][1], 0.0
    if insert_at <= 0 or insert_at >= len(index):
        return None
    before_ts, before_path = index[insert_at - 1]
    after_ts, after_path = index[insert_at]
    gap = after_ts - before_ts
    if gap <= 0 or gap > max_gap_ns:
        return None
    alpha = (target_ns - before_ts) / gap
    return before_path, after_path, alpha


def build_localization_search_context(root_dir: Path, localization_subdir: str | None,
                                      localization_dir_name: str = 'localization'):
    localization_dirs = []
    if localization_subdir:
        localization_dirs.append(root_dir / localization_dir_name / localization_subdir)
    localization_dirs.append(root_dir / localization_dir_name)
    seen_dirs = []
    for directory in localization_dirs:
        if directory not in seen_dirs:
            seen_dirs.append(directory)
    return [(directory, build_timestamped_file_index(directory)) for directory in seen_dirs if directory.exists()]


def resolve_localization_path(frame_file: Path, sensors, localization_context,
                              sensors_key: str = 'localization'):
    localization_fn = sensors.get(sensors_key)
    if localization_fn:
        for localization_dir, _ in localization_context:
            localization_path = localization_dir / localization_fn
            if localization_path.exists():
                return localization_path

    for localization_dir, _ in localization_context:
        exact_path = localization_dir / frame_file.name
        if exact_path.exists():
            return exact_path

    target_ns = timestamp_ns_from_path(frame_file)
    if target_ns is None:
        return None
    best_path = None
    best_delta = None
    for _, index in localization_context:
        candidate_path = nearest_timestamped_file(index, target_ns, LOCALIZATION_NEAREST_MAX_DELTA_NS)
        if candidate_path is None:
            continue
        candidate_delta = abs(timestamp_ns_from_path(candidate_path) - target_ns)
        if best_delta is None or candidate_delta < best_delta:
            best_path = candidate_path
            best_delta = candidate_delta
    return best_path


def with_sync_timestamp(pose_record, target_ns: int | None):
    if pose_record is None or target_ns is None:
        return pose_record
    synced_record = dict(pose_record)
    synced_record['source_ts'] = pose_record.get('ts')
    synced_record['ts'] = target_ns * 1.0e-9
    return synced_record


def load_synced_localization_pose(
    frame_file: Path,
    sensors,
    localization_context,
    loader,
    interpolator,
    pose_time_offset_ns: int = 0,
    sensors_key: str = 'localization',
):
    target_ns = timestamp_ns_from_path(frame_file)
    localization_fn = sensors.get(sensors_key)
    if localization_fn:
        for localization_dir, _ in localization_context:
            localization_path = localization_dir / localization_fn
            if localization_path.exists():
                return with_sync_timestamp(loader(localization_path), target_ns or timestamp_ns_from_path(localization_path))

    if target_ns is None:
        localization_path = resolve_localization_path(frame_file, sensors, localization_context,
                                                      sensors_key=sensors_key)
        return with_sync_timestamp(
            loader(localization_path),
            timestamp_ns_from_path(localization_path) if localization_path is not None else None,
        ) if localization_path is not None else None

    lookup_ns = target_ns + int(pose_time_offset_ns)
    best_bracket = None
    best_gap = None
    for _, index in localization_context:
        bracket = bracketing_timestamped_files(index, lookup_ns, LOCALIZATION_INTERPOLATION_MAX_GAP_NS)
        if bracket is None:
            continue
        before_path, after_path, alpha = bracket
        gap = abs(timestamp_ns_from_path(after_path) - timestamp_ns_from_path(before_path))
        if best_gap is None or gap < best_gap:
            best_bracket = (before_path, after_path, alpha)
            best_gap = gap

    if best_bracket is not None:
        before_path, after_path, alpha = best_bracket
        before_pose = loader(before_path)
        if before_path == after_path or alpha <= 0.0:
            rec = with_sync_timestamp(before_pose, target_ns)
            rec['pose_lookup_ts'] = lookup_ns * 1.0e-9
            return rec
        after_pose = loader(after_path)
        if alpha >= 1.0:
            rec = with_sync_timestamp(after_pose, target_ns)
            rec['pose_lookup_ts'] = lookup_ns * 1.0e-9
            return rec
        rec = with_sync_timestamp(interpolator(before_pose, after_pose, alpha), target_ns)
        rec['pose_lookup_ts'] = lookup_ns * 1.0e-9
        return rec

    localization_path = resolve_localization_path(frame_file, sensors, localization_context)
    if localization_path is None:
        return None
    rec = with_sync_timestamp(loader(localization_path), target_ns)
    rec['pose_lookup_ts'] = lookup_ns * 1.0e-9
    return rec


def load_interpolated_pose_at_timestamp(
    target_ns: int,
    localization_context,
    loader,
    interpolator,
    pose_time_offset_ns: int = 0,
):
    lookup_ns = target_ns + int(pose_time_offset_ns)
    best_bracket = None
    best_gap = None
    for _, index in localization_context:
        bracket = bracketing_timestamped_files(index, lookup_ns, LOCALIZATION_INTERPOLATION_MAX_GAP_NS)
        if bracket is None:
            continue
        before_path, after_path, alpha = bracket
        gap = abs(timestamp_ns_from_path(after_path) - timestamp_ns_from_path(before_path))
        if best_gap is None or gap < best_gap:
            best_bracket = (before_path, after_path, alpha)
            best_gap = gap

    if best_bracket is not None:
        before_path, after_path, alpha = best_bracket
        before_pose = loader(before_path)
        if before_path == after_path or alpha <= 0.0:
            rec = with_sync_timestamp(before_pose, target_ns)
            rec['pose_lookup_ts'] = lookup_ns * 1.0e-9
            return rec
        after_pose = loader(after_path)
        if alpha >= 1.0:
            rec = with_sync_timestamp(after_pose, target_ns)
            rec['pose_lookup_ts'] = lookup_ns * 1.0e-9
            return rec
        rec = with_sync_timestamp(interpolator(before_pose, after_pose, alpha), target_ns)
        rec['pose_lookup_ts'] = lookup_ns * 1.0e-9
        return rec

    best_path = None
    best_delta = None
    for _, index in localization_context:
        candidate_path = nearest_timestamped_file(index, lookup_ns, LOCALIZATION_NEAREST_MAX_DELTA_NS)
        if candidate_path is None:
            continue
        candidate_delta = abs(timestamp_ns_from_path(candidate_path) - lookup_ns)
        if best_delta is None or candidate_delta < best_delta:
            best_path = candidate_path
            best_delta = candidate_delta
    if best_path is None:
        return None
    rec = with_sync_timestamp(loader(best_path), target_ns)
    rec['pose_lookup_ts'] = lookup_ns * 1.0e-9
    return rec


def select_pose_loader_for_source(pose_source: str):
    if pose_source == 'gps':
        return load_localization_global_pose, interpolate_global_pose
    if pose_source in ('localization', 'localization_v2'):
        return load_localization_pose, interpolate_localization_pose
    return None, None


def build_camera_synced_poses(
    root_dir: Path,
    poses,
    localization_subdir: str | None,
    pose_source: str,
    pose_time_offset_ms: float = 0.0,
):
    loader, interpolator = select_pose_loader_for_source(pose_source)
    if loader is None or interpolator is None:
        return poses

    loc_dir_name = 'localization_v2' if pose_source == 'localization_v2' else 'localization'
    localization_context = build_localization_search_context(root_dir, localization_subdir,
                                                             localization_dir_name=loc_dir_name)
    pose_time_offset_ns = int(round(float(pose_time_offset_ms) * 1.0e6))
    synced_poses = []
    for pose in poses:
        camera_file = pose.get('camera_file')
        target_ns = timestamp_ns_from_path(Path(camera_file)) if camera_file else None
        if target_ns is None:
            synced_poses.append(pose)
            continue
        synced_pose_data = load_interpolated_pose_at_timestamp(
            target_ns,
            localization_context,
            loader,
            interpolator,
            pose_time_offset_ns=pose_time_offset_ns,
        )
        if not has_valid_pose(synced_pose_data):
            synced_poses.append(pose)
            continue
        synced_pose = dict(pose)
        synced_pose.update(synced_pose_data)
        synced_pose['pose_sync'] = 'camera_timestamp'
        synced_pose['pose_timestamp_ns'] = target_ns
        synced_poses.append(synced_pose)
    return synced_poses


def collect_poses(
    frames_dir: Path,
    root_dir: Path,
    localization_subdir: str | None = None,
    lidar_subdir: str | None = None,
    pose_source: str = 'auto',
    pose_time_offset_ms: float = 0.0,
    localization_dir_name: str | None = None,
):
    frames = sorted(frames_dir.glob('*.json'))
    poses = []
    # localization_dir_name 可显式覆盖位姿目录（如新数据布局 localization_output
    # 位姿存放在 localization/），缺省按 pose_source 推导
    loc_dir_name = localization_dir_name or (
        'localization_v2' if pose_source == 'localization_v2' else 'localization')
    localization_context = build_localization_search_context(root_dir, localization_subdir,
                                                             localization_dir_name=loc_dir_name)
    pose_time_offset_ns = int(round(float(pose_time_offset_ms) * 1.0e6))

    for frame_file in frames:
        frame_record = load_json_safe(frame_file)
        if not frame_record:
            continue
        sensors = frame_record.get('sensors', {})

        rec = None
        if pose_source == 'gps':
            gps_fn = sensors.get('gps')
            if gps_fn:
                gps_path = root_dir / 'gps' / gps_fn
                if gps_path.exists():
                    rec = load_gps_pose(gps_path)
            if rec is None:
                rec = load_synced_localization_pose(
                    frame_file,
                    sensors,
                    localization_context,
                    loader=load_localization_global_pose,
                    interpolator=interpolate_global_pose,
                    pose_time_offset_ns=pose_time_offset_ns,
                )
            if has_valid_pose(rec):
                poses.append(build_sensor_record(frame_file, root_dir, sensors, rec, lidar_subdir=lidar_subdir))
            continue

        if pose_source == 'ins':
            ins_fn = sensors.get('ins')
            if ins_fn:
                ins_path = root_dir / 'ins' / ins_fn
                if ins_path.exists():
                    rec = load_ins_pose(ins_path)
            if has_valid_pose(rec):
                poses.append(build_sensor_record(frame_file, root_dir, sensors, rec, lidar_subdir=lidar_subdir))
            continue

        rec = None
        rec = load_synced_localization_pose(
            frame_file,
            sensors,
            localization_context,
            loader=load_localization_pose,
            interpolator=interpolate_localization_pose,
            pose_time_offset_ns=pose_time_offset_ns,
            sensors_key=loc_dir_name,
        )
        if rec is not None and localization_subdir:
            rec['src'] = f'localization:{localization_subdir}' if rec.get('src') == 'localization' else rec.get('src')

        if pose_source in ('localization', 'localization_v2'):
            if has_valid_pose(rec):
                poses.append(build_sensor_record(frame_file, root_dir, sensors, rec, lidar_subdir=lidar_subdir))
            continue

        geo_rec = None
        ins_fn = sensors.get('ins')
        if ins_fn:
            ins_path = root_dir / 'ins' / ins_fn
            if ins_path.exists():
                geo_rec = load_ins_pose(ins_path)

        if rec is None and geo_rec is not None:
            rec = geo_rec

        if rec is None or rec.get('lat') is None or rec.get('lon') is None:
            gps_fn = sensors.get('gps')
            if gps_fn:
                gps_path = root_dir / 'gps' / gps_fn
                if gps_path.exists():
                    gps_rec = load_gps_pose(gps_path)
                    if geo_rec is None:
                        geo_rec = gps_rec
                    elif rec is None:
                        rec = gps_rec

        rec = merge_pose_geo(rec, geo_rec)

        if has_valid_pose(rec):
            poses.append(build_sensor_record(frame_file, root_dir, sensors, rec, lidar_subdir=lidar_subdir))

    return poses


def summarize_pose_sources(poses):
    counts = {}
    for pose in poses:
        src = pose.get('src', 'unknown')
        counts[src] = counts.get(src, 0) + 1
    return ', '.join(f'{key}:{value}' for key, value in sorted(counts.items()))


def sampled_indices(total: int, stride: int):
    return range(0, total, max(1, stride))


def build_trajectory(poses, prefer_latlon: bool = False):
    if not poses:
        return None

    use_latlon = has_complete_latlon(poses) and (
        prefer_latlon
        or poses[0].get('position_x') is None
        or poses[0].get('position_y') is None
    )
    if not use_latlon and poses[0].get('position_x') is not None and poses[0].get('position_y') is not None:
        x0 = poses[0]['position_x']
        y0 = poses[0]['position_y']
        z0 = poses[0].get('position_z', 0.0)
        xs = []
        ys = []
        zs = []
        headings = []
        pitches = []
        rolls = []
        times = []
        rotations = []
        quaternions = []
        for p in poses:
            xs.append(p['position_x'] - x0)
            ys.append(p['position_y'] - y0)
            zs.append((p.get('position_z', 0.0) or 0.0) - z0)
            headings.append(p.get('heading'))
            pitches.append(p.get('pitch', 0.0))
            rolls.append(p.get('roll', 0.0))
            times.append(p.get('ts'))
            rotations.append(p.get('rotation_matrix'))
            quaternions.append(p.get('quaternion'))
        return {
            'x': xs,
            'y': ys,
            'z': zs,
            'heading': headings,
            'pitch': pitches,
            'roll': rolls,
            't': times,
            'rotation_matrix': rotations,
            'quaternion': quaternions,
        }

    lat0 = poses[0]['lat']
    lon0 = poses[0]['lon']
    xs = []
    ys = []
    headings = []
    pitches = []
    rolls = []
    heights = []
    times = []
    rotations = []
    quaternions = []
    for p in poses:
        x, y = latlon_to_local(p['lat'], p['lon'], lat0, lon0)
        xs.append(x)
        ys.append(y)
        headings.append(p.get('heading'))
        pitches.append(p.get('pitch', 0.0))
        rolls.append(p.get('roll', 0.0))
        heights.append(p.get('height', 0.0))
        times.append(p.get('ts'))
        rotations.append(p.get('rotation_matrix'))
        quaternions.append(p.get('quaternion'))
    z0 = heights[0] if heights else 0.0
    zs = [(height - z0) if height is not None else 0.0 for height in heights]
    return {
        'x': xs,
        'y': ys,
        'z': zs,
        'heading': headings,
        'pitch': pitches,
        'roll': rolls,
        't': times,
        'rotation_matrix': rotations,
        'quaternion': quaternions,
    }


def slice_trajectory(traj, total: int):
    return {key: values[:total] for key, values in traj.items()}


def ypr_translation_from_hardware_item(item):
    rotation = item.get('rotation', {})
    translation = item.get('translation', {})
    return [
        rotation.get('yaw', 0.0),
        rotation.get('pitch', 0.0),
        rotation.get('roll', 0.0),
    ], [
        translation.get('x', 0.0),
        translation.get('y', 0.0),
        translation.get('z', 0.0),
    ]


def get_lidar_extrinsic(root_dir: Path, lidar_name: str | None = None):
    meta = load_meta(root_dir)
    if meta:
        lidars = meta.get('calibration', {}).get('lidars', {})
        selected_name = lidar_name or ('front_long_lidar_real' if 'front_long_lidar_real' in lidars else 'front_long_lidar')
        lidar_meta = lidars.get(selected_name, {})
        extrinsic = lidar_meta.get('extrinsic_param', {})
        rotation = extrinsic.get('rotation', [0.0, 0.0, 0.0])
        translation = extrinsic.get('translation', [0.0, 0.0, 0.0])
        if len(rotation) != 3 or len(translation) != 3:
            return np.eye(3), np.zeros(3), False
        lidar_to_vehicle = transform_matrix_from_ypr(rotation, translation, inverse=False)
        lidar_in_vehicle = False
        if 'lidar_in_vehicle_frame' in meta.keys():
            lidar_in_vehicle = True  # For backward compatibility
        return lidar_to_vehicle[:3, :3], lidar_to_vehicle[:3, 3], lidar_in_vehicle

    hardware_config = load_hardware_config(root_dir)
    if hardware_config:
        lidar_params = hardware_config.get('lidarParam', [])
        by_name = {item.get('name'): item for item in lidar_params}
        selected_name = lidar_name or ('front_long_lidar_real' if 'front_long_lidar_real' in by_name else 'front_long_lidar')
        lidar_item = by_name.get(selected_name)
        if lidar_item:
            rotation, translation = ypr_translation_from_hardware_item(lidar_item)
            lidar_to_vehicle = transform_matrix_from_ypr(rotation, translation, inverse=False)
            return lidar_to_vehicle[:3, :3], lidar_to_vehicle[:3, 3], False

    return np.eye(3), np.zeros(3), False


def get_camera_projection(root_dir: Path, camera_name='front_wide_camera'):
    meta = load_meta(root_dir)
    if not meta:
        return None
    camera_meta = meta.get('calibration', {}).get('multi_cameras', {}).get(camera_name)
    if not camera_meta:
        return None

    intrinsic = camera_meta.get('intrinsic_param', {})
    extrinsic = camera_meta.get('extrinsic_param', {})
    fx, fy, cx, cy = intrinsic.get('camera_intrinsics', [0.0, 0.0, 0.0, 0.0])
    distortion = np.asarray(intrinsic.get('distortion_coeffcients', [0.0, 0.0, 0.0, 0.0]), dtype=np.float64)
    width = int(intrinsic.get('width', 0))
    height = int(intrinsic.get('height', 0))
    model = intrinsic.get('camera_model', 'PINHOLE')

    camera_to_vehicle = transform_matrix_from_ypr(
        extrinsic.get('rotation', [0.0, 0.0, 0.0]),
        extrinsic.get('translation', [0.0, 0.0, 0.0]),
        inverse=False,
    )
    vehicle_to_camera = np.linalg.inv(camera_to_vehicle)
    K = np.array([[fx, 0.0, cx], [0.0, fy, cy], [0.0, 0.0, 1.0]], dtype=np.float64)
    return {
        'model': model,
        'K': K,
        'D': distortion,
        'width': width,
        'height': height,
        'vehicle_to_camera': vehicle_to_camera,
    }


def camera_projection_from_hardware_config(config, camera_name='front_wide_camera'):
    """从 hardware_config.json (calibration/ 目录) 构建相机投影参数。

    hardware_config 的 camParam 条目格式见 prepare_data._hardware_config_to_meta：
    fx/fy/cx/cy、distortion、imageWidth/imageHeight、cameraModel、
    rotation{yaw,pitch,roll}、translation{x,y,z}。
    """
    if not config:
        return None
    item = next(
        (entry for entry in config.get('camParam', []) if entry.get('name') == camera_name),
        None,
    )
    if item is None:
        return None

    fx = float(item.get('fx', 0.0) or 0.0)
    fy = float(item.get('fy', 0.0) or 0.0)
    cx = float(item.get('cx', 0.0) or 0.0)
    cy = float(item.get('cy', 0.0) or 0.0)
    distortion = np.asarray(item.get('distortion', [0.0, 0.0, 0.0, 0.0, 0.0]), dtype=np.float64)
    width = int(item.get('imageWidth', 0) or 0)
    height = int(item.get('imageHeight', 0) or 0)
    model = item.get('cameraModel', 'PINHOLE')

    rotation = item.get('rotation', {})
    translation = item.get('translation', {})
    camera_to_vehicle = transform_matrix_from_ypr(
        [rotation.get('yaw', 0.0), rotation.get('pitch', 0.0), rotation.get('roll', 0.0)],
        [translation.get('x', 0.0), translation.get('y', 0.0), translation.get('z', 0.0)],
        inverse=False,
    )
    vehicle_to_camera = np.linalg.inv(camera_to_vehicle)
    K = np.array([[fx, 0.0, cx], [0.0, fy, cy], [0.0, 0.0, 1.0]], dtype=np.float64)
    return {
        'model': model,
        'K': K,
        'D': distortion,
        'width': width,
        'height': height,
        'vehicle_to_camera': vehicle_to_camera,
    }


def resolve_camera_projection(root_dir: Path, camera_name='front_wide_camera'):
    """按优先级解析相机投影：calibration/hardware_config.json → meta.json。"""
    config = load_hardware_config(root_dir)
    if config is not None:
        projection = camera_projection_from_hardware_config(config, camera_name)
        if projection is not None:
            return projection
    return get_camera_projection(root_dir, camera_name)


def project_points_to_camera(points_vehicle, camera_projection):
    if camera_projection is None or len(points_vehicle) == 0:
        return None, None

    vehicle_to_camera = camera_projection['vehicle_to_camera']
    points_h = np.concatenate([points_vehicle[:, :3], np.ones((len(points_vehicle), 1), dtype=np.float64)], axis=1)
    points_camera = (vehicle_to_camera @ points_h.T).T[:, :3]
    positive_depth = points_camera[:, 2] > 0.1
    if not np.any(positive_depth):
        return None, None

    object_points = points_camera[positive_depth].reshape(-1, 1, 3).astype(np.float64)
    zeros = np.zeros((3, 1), dtype=np.float64)
    model = camera_projection['model'].upper()
    distortion = np.asarray(camera_projection['D'], dtype=np.float64)
    if model == 'EQUIDISTANT':
        image_points, _ = cv2.fisheye.projectPoints(object_points, zeros, zeros, camera_projection['K'], distortion[:4])
    else:
        # OpenCV projectPoints 支持 4/5/8/12/14 个畸变系数；
        # 8 系数为 rational 模型 (k1 k2 p1 p2 k3 k4 k5 k6)，
        # 截断为 5 会丢失 k4~k6，近场投影偏差可达数千像素。
        n_dist = len(distortion)
        if n_dist >= 8:
            distortion = distortion[:8]
        elif n_dist >= 5:
            distortion = distortion[:5]
        else:
            distortion = distortion[:4]
        image_points, _ = cv2.projectPoints(object_points, zeros, zeros, camera_projection['K'], distortion)

    image_points = image_points.reshape(-1, 2)
    u = np.round(image_points[:, 0]).astype(np.int32)
    v = np.round(image_points[:, 1]).astype(np.int32)
    inside = (
        (u >= 0)
        & (u < camera_projection['width'])
        & (v >= 0)
        & (v < camera_projection['height'])
    )
    if not np.any(inside):
        return None, None

    valid_indices = np.nonzero(positive_depth)[0][inside]
    return valid_indices, (u[inside], v[inside])


def sample_camera_rgb(points_vehicle, camera_image, camera_projection, bgr_input=True):
    if camera_image is None:
        return None, None

    valid_indices, pixels = project_points_to_camera(points_vehicle, camera_projection)
    if valid_indices is None or pixels is None:
        return None, None
    u, v = pixels
    colors = camera_image[v, u, :3].astype(np.float64)
    if bgr_input:
        colors = colors[:, ::-1]
    colors /= 255.0
    return valid_indices, colors


def sample_mapillary_class_ids(points_vehicle, class_id_image, camera_projection):
    if class_id_image is None:
        return None, None

    valid_indices, pixels = project_points_to_camera(points_vehicle, camera_projection)
    if valid_indices is None or pixels is None:
        return None, None
    u, v = pixels
    if class_id_image.ndim == 3:
        class_ids = class_id_image[v, u, 0]
    else:
        class_ids = class_id_image[v, u]
    return valid_indices, class_ids.astype(np.uint32, copy=False)


def transform_points_to_world(points_vehicle, traj, index: int):
    world_rotation = traj.get('rotation_matrix', [None] * len(traj['x']))[index]
    if world_rotation is None:
        roll = math.radians(float(traj['roll'][index] or 0.0))
        pitch = math.radians(float(traj['pitch'][index] or 0.0))
        yaw = math.radians(float(traj['heading'][index] or 0.0))
        world_rotation = rotation_matrix_xyz(roll, pitch, yaw)
    world_translation = np.array([traj['x'][index], traj['y'][index], traj['z'][index]], dtype=np.float64)
    return (world_rotation @ points_vehicle.T).T + world_translation


def slerp_quaternion_many(q0, q1, alphas: np.ndarray):
    q0 = np.asarray(q0, dtype=np.float64)
    q1 = np.asarray(q1, dtype=np.float64)
    norm0 = np.linalg.norm(q0)
    norm1 = np.linalg.norm(q1)
    if norm0 < 1e-12 or norm1 < 1e-12:
        return None
    q0 = q0 / norm0
    q1 = q1 / norm1
    dot = float(np.dot(q0, q1))
    if dot < 0.0:
        q1 = -q1
        dot = -dot
    alphas = np.asarray(alphas, dtype=np.float64)
    if dot > 0.9995:
        result = q0[None, :] + alphas[:, None] * (q1 - q0)[None, :]
        result /= np.linalg.norm(result, axis=1, keepdims=True)
        return result

    theta_0 = math.acos(np.clip(dot, -1.0, 1.0))
    sin_theta_0 = math.sin(theta_0)
    theta = theta_0 * alphas
    scale0 = np.sin(theta_0 - theta) / sin_theta_0
    scale1 = np.sin(theta) / sin_theta_0
    return scale0[:, None] * q0[None, :] + scale1[:, None] * q1[None, :]


def rotate_points_by_quaternions(points_xyz: np.ndarray, quaternions: np.ndarray):
    q_vec = quaternions[:, :3]
    q_w = quaternions[:, 3:4]
    cross_1 = np.cross(q_vec, points_xyz)
    cross_2 = np.cross(q_vec, cross_1)
    return points_xyz + 2.0 * (q_w * cross_1 + cross_2)


def transform_points_to_world_at_times(points_vehicle, point_times_sec, traj, fallback_index: int):
    if point_times_sec is None or len(point_times_sec) != len(points_vehicle):
        return transform_points_to_world(points_vehicle, traj, fallback_index)

    traj_times = np.asarray(traj.get('t', []), dtype=np.float64)
    if len(traj_times) < 2 or not np.all(np.isfinite(traj_times)):
        return transform_points_to_world(points_vehicle, traj, fallback_index)

    if np.any(np.diff(traj_times) < 0.0):
        return transform_points_to_world(points_vehicle, traj, fallback_index)

    point_times = np.asarray(point_times_sec, dtype=np.float64)
    output = transform_points_to_world(points_vehicle, traj, fallback_index)
    valid = np.isfinite(point_times)
    if not np.any(valid):
        return output

    query_times = np.clip(point_times[valid], traj_times[0], traj_times[-1])
    right_indices = np.searchsorted(traj_times, query_times, side='right')
    low_indices = np.maximum(right_indices - 1, 0)
    high_indices = np.minimum(right_indices, len(traj_times) - 1)
    same_pose = high_indices == low_indices
    interval = traj_times[high_indices] - traj_times[low_indices]
    alphas = np.zeros(len(query_times), dtype=np.float64)
    interp_mask = (~same_pose) & (interval > 1e-9)
    alphas[interp_mask] = (query_times[interp_mask] - traj_times[low_indices[interp_mask]]) / interval[interp_mask]

    translations = np.column_stack([
        np.asarray(traj['x'], dtype=np.float64),
        np.asarray(traj['y'], dtype=np.float64),
        np.asarray(traj['z'], dtype=np.float64),
    ])
    quaternions = traj.get('quaternion')
    valid_point_indices = np.nonzero(valid)[0]
    pairs = np.column_stack([low_indices, high_indices])
    unique_pairs, inverse_pairs = np.unique(pairs, axis=0, return_inverse=True)
    for pair_index, (low_index, high_index) in enumerate(unique_pairs):
        group_mask = inverse_pairs == pair_index
        point_indices = valid_point_indices[group_mask]
        alpha_group = alphas[group_mask]
        translation_group = (
            translations[low_index][None, :] * (1.0 - alpha_group[:, None])
            + translations[high_index][None, :] * alpha_group[:, None]
        )

        rotated_points = None
        if quaternions is not None:
            q0 = quaternions[int(low_index)]
            q1 = quaternions[int(high_index)]
            if q0 is not None and q1 is not None:
                quat_group = slerp_quaternion_many(q0, q1, alpha_group)
                if quat_group is not None:
                    rotated_points = rotate_points_by_quaternions(points_vehicle[point_indices], quat_group)

        if rotated_points is None:
            nearest_indices = np.where(alpha_group < 0.5, low_index, high_index)
            rotated_points = np.empty((len(point_indices), 3), dtype=np.float64)
            for nearest_index in np.unique(nearest_indices):
                nearest_mask = nearest_indices == nearest_index
                world_rotation, _ = get_world_pose(traj, int(nearest_index))
                rotated_points[nearest_mask] = (world_rotation @ points_vehicle[point_indices[nearest_mask]].T).T

        output[point_indices] = rotated_points + translation_group

    return output


def transform_lane_line_to_world(lane_line, traj, index: int):
    points_world = transform_points_to_world(np.asarray(lane_line['points'], dtype=np.float64)[:, :3], traj, index)
    return {
        'points': points_world,
        'type': lane_line.get('type', 1),
        'color': lane_line.get('color', 1),
        'is_road_boundary': bool(lane_line.get('is_road_boundary', False)),
        'source': lane_line.get('source', 'dataset_gt'),
        'render_mode': lane_line.get('render_mode', 'polyline'),
    }


def build_instance_color_bgr(instance_id: int):
    hue = (instance_id * 0.6180339887498949) % 1.0
    hsv = np.uint8([[[int(round(hue * 179.0)) % 180, 200, 255]]])
    bgr = cv2.cvtColor(hsv, cv2.COLOR_HSV2BGR)[0, 0]
    return int(bgr[0]), int(bgr[1]), int(bgr[2])


def get_world_pose(traj, index: int):
    world_rotation = traj.get('rotation_matrix', [None] * len(traj['x']))[index]
    if world_rotation is None:
        roll = math.radians(float(traj['roll'][index] or 0.0))
        pitch = math.radians(float(traj['pitch'][index] or 0.0))
        yaw = math.radians(float(traj['heading'][index] or 0.0))
        world_rotation = rotation_matrix_xyz(roll, pitch, yaw)
    world_translation = np.array([traj['x'][index], traj['y'][index], traj['z'][index]], dtype=np.float64)
    return world_rotation, world_translation


def transform_points_to_local(points_world, traj, index: int):
    world_rotation, world_translation = get_world_pose(traj, index)
    return (points_world - world_translation) @ world_rotation


def crop_local_dense_points(points_local):
    if points_local is None or len(points_local) == 0:
        return np.empty((0, 3), dtype=np.float64), np.zeros(0, dtype=bool)

    keep = (
        (points_local[:, 0] >= -DENSE_LIDAR_BACKWARD_RANGE_METERS)
        & (points_local[:, 0] <= DENSE_LIDAR_FORWARD_RANGE_METERS)
        & (np.abs(points_local[:, 1]) <= DENSE_LIDAR_SIDE_RANGE_METERS)
    )
    return points_local[keep], keep


def quantize_semantic_colors(colors_rgb):
    if colors_rgb is None or len(colors_rgb) == 0:
        return np.zeros((0, 3), dtype=np.uint8)
    return np.clip(np.round(colors_rgb * 255.0), 0, 255).astype(np.uint8)


def encode_mapillary_class_ids(colors_uint8):
    if colors_uint8 is None or len(colors_uint8) == 0:
        return np.zeros(0, dtype=np.uint32)
    return (
        (colors_uint8[:, 0].astype(np.uint32) << 16)
        | (colors_uint8[:, 1].astype(np.uint32) << 8)
        | colors_uint8[:, 2].astype(np.uint32)
    )


def build_dense_lidar_struct(local_points_xyz, semantic_colors_rgb, semantic_class_ids=None):
    dense_points = np.empty(len(local_points_xyz), dtype=DENSE_LIDAR_DTYPE)
    dense_points['x'] = local_points_xyz[:, 0].astype(np.float32, copy=False)
    dense_points['y'] = local_points_xyz[:, 1].astype(np.float32, copy=False)
    dense_points['z'] = local_points_xyz[:, 2].astype(np.float32, copy=False)
    dense_points['mapillary_r'] = semantic_colors_rgb[:, 0]
    dense_points['mapillary_g'] = semantic_colors_rgb[:, 1]
    dense_points['mapillary_b'] = semantic_colors_rgb[:, 2]
    if semantic_class_ids is None:
        dense_points['mapillary_class_id'] = encode_mapillary_class_ids(semantic_colors_rgb)
    else:
        dense_points['mapillary_class_id'] = semantic_class_ids.astype(np.uint32, copy=False)
    return dense_points


def update_frame_dense_lidar_sensor(frame_path: Path, dense_lidar_filename: str):
    frame_record = load_json_safe(frame_path)
    if not frame_record:
        raise RuntimeError(f'Failed to load frame json for dense lidar export: {frame_path}')

    sensors = frame_record.get('sensors')
    if not isinstance(sensors, dict):
        sensors = {}
        frame_record['sensors'] = sensors
    sensors['dense_lidar'] = dense_lidar_filename
    frame_path.write_text(json.dumps(frame_record, ensure_ascii=False, indent=4))


def export_dense_lidar_per_frame(points_world_semantic, poses, traj, total: int, root_dir: Path):
    if points_world_semantic is None or len(points_world_semantic) == 0:
        raise RuntimeError('No Mapillary-colored dense point cloud available for dense lidar export.')

    dense_lidar_dir = root_dir / 'dense_lidar'
    dense_lidar_dir.mkdir(parents=True, exist_ok=True)

    world_points_xyz = points_world_semantic[:, :3].astype(np.float64, copy=False)
    semantic_colors_uint8 = quantize_semantic_colors(points_world_semantic[:, 3:6])
    semantic_class_ids = None
    if points_world_semantic.shape[1] >= 7:
        semantic_class_ids = np.round(points_world_semantic[:, 6]).astype(np.uint32, copy=False)
    total_frames = min(total, len(poses))

    for index in range(total_frames):
        _, world_translation = get_world_pose(traj, index)
        xy_delta = np.abs(world_points_xyz[:, :2] - world_translation[:2])
        nearby = (
            (xy_delta[:, 0] <= DENSE_LIDAR_WORLD_PREFILTER_RADIUS_METERS)
            & (xy_delta[:, 1] <= DENSE_LIDAR_WORLD_PREFILTER_RADIUS_METERS)
        )

        candidate_world_points = world_points_xyz[nearby]
        candidate_semantic_colors = semantic_colors_uint8[nearby]
        candidate_semantic_class_ids = semantic_class_ids[nearby] if semantic_class_ids is not None else None
        local_points_xyz, keep = crop_local_dense_points(transform_points_to_local(candidate_world_points, traj, index))
        local_semantic_colors = candidate_semantic_colors[keep]
        local_semantic_class_ids = candidate_semantic_class_ids[keep] if candidate_semantic_class_ids is not None else None
        dense_points = build_dense_lidar_struct(local_points_xyz, local_semantic_colors, local_semantic_class_ids)

        frame_path = Path(poses[index]['frame_file'])
        dense_lidar_filename = frame_path.with_suffix('.npy').name
        dense_lidar_path = dense_lidar_dir / dense_lidar_filename
        np.save(dense_lidar_path, dense_points)
        update_frame_dense_lidar_sensor(frame_path, dense_lidar_filename)

        if (index + 1) % 20 == 0 or index + 1 == total_frames:
            print(f'Exported dense local lidar {index + 1}/{total_frames}')


def build_bev_display_coordinates(points_world_rgb, traj, total: int, stride: int):
    traj_indices = list(sampled_indices(total, stride))
    traj_xy = np.column_stack([
        np.asarray([traj['x'][index] for index in traj_indices], dtype=np.float64),
        np.asarray([traj['y'][index] for index in traj_indices], dtype=np.float64),
    ])

    start_xy = traj_xy[0]
    direction = traj_xy[-1] - start_xy
    if np.linalg.norm(direction) < 1e-6 and len(traj_xy) > 1:
        diffs = np.diff(traj_xy, axis=0)
        valid = np.linalg.norm(diffs, axis=1) > 1e-6
        if np.any(valid):
            direction = diffs[np.argmax(valid)]
    if np.linalg.norm(direction) < 1e-6:
        direction = np.array([1.0, 0.0], dtype=np.float64)

    yaw = math.atan2(direction[1], direction[0])
    cos_yaw = math.cos(-yaw)
    sin_yaw = math.sin(-yaw)
    rotation = np.array([
        [cos_yaw, -sin_yaw],
        [sin_yaw, cos_yaw],
    ], dtype=np.float64)

    aligned_points_xy = (points_world_rgb[:, :2] - start_xy) @ rotation.T
    aligned_traj_xy = (traj_xy - start_xy) @ rotation.T
    return aligned_points_xy, aligned_traj_xy


def build_bev_alignment(traj, total: int, stride: int):
    traj_indices = list(sampled_indices(total, stride))
    traj_xy = np.column_stack([
        np.asarray([traj['x'][index] for index in traj_indices], dtype=np.float64),
        np.asarray([traj['y'][index] for index in traj_indices], dtype=np.float64),
    ])

    start_xy = traj_xy[0]
    direction = traj_xy[-1] - start_xy
    if np.linalg.norm(direction) < 1e-6 and len(traj_xy) > 1:
        diffs = np.diff(traj_xy, axis=0)
        valid = np.linalg.norm(diffs, axis=1) > 1e-6
        if np.any(valid):
            direction = diffs[np.argmax(valid)]
    if np.linalg.norm(direction) < 1e-6:
        direction = np.array([1.0, 0.0], dtype=np.float64)

    yaw = math.atan2(direction[1], direction[0])
    cos_yaw = math.cos(-yaw)
    sin_yaw = math.sin(-yaw)
    rotation = np.array([
        [cos_yaw, -sin_yaw],
        [sin_yaw, cos_yaw],
    ], dtype=np.float64)
    aligned_traj_xy = (traj_xy - start_xy) @ rotation.T
    return start_xy, rotation, aligned_traj_xy


def align_world_xy(points_xy, start_xy, rotation):
    return (points_xy - start_xy) @ rotation.T


def world_to_bev_pixels(points_xy, x_min: float, y_max: float, meters_per_pixel: float):
    cols = np.floor((points_xy[:, 0] - x_min) / meters_per_pixel).astype(np.int32)
    rows = np.floor((y_max - points_xy[:, 1]) / meters_per_pixel).astype(np.int32)
    return rows, cols


def rasterize_color_points(points_xy, colors_rgb, width: int, height: int, x_min: float, y_max: float, meters_per_pixel: float):
    rows, cols = world_to_bev_pixels(points_xy, x_min, y_max, meters_per_pixel)
    inside = (rows >= 0) & (rows < height) & (cols >= 0) & (cols < width)
    if not np.any(inside):
        return np.zeros((height, width, 3), dtype=np.uint8)

    rows = rows[inside]
    cols = cols[inside]
    colors_rgb = np.clip(colors_rgb[inside], 0.0, 1.0)
    flat_indices = rows.astype(np.int64) * width + cols.astype(np.int64)
    unique_indices, inverse_indices = np.unique(flat_indices, return_inverse=True)

    red = np.bincount(inverse_indices, weights=colors_rgb[:, 0], minlength=len(unique_indices))
    green = np.bincount(inverse_indices, weights=colors_rgb[:, 1], minlength=len(unique_indices))
    blue = np.bincount(inverse_indices, weights=colors_rgb[:, 2], minlength=len(unique_indices))
    counts = np.bincount(inverse_indices, minlength=len(unique_indices))
    averaged_rgb = np.stack([red, green, blue], axis=1) / counts[:, None]

    image = np.zeros((height, width, 3), dtype=np.uint8)
    unique_rows = unique_indices // width
    unique_cols = unique_indices % width
    image[unique_rows, unique_cols] = np.round(averaged_rgb[:, ::-1] * 255.0).astype(np.uint8)
    return image


def draw_trajectory_on_bev(image, traj_xy, x_min: float, y_max: float, meters_per_pixel: float):
    if len(traj_xy) == 0:
        return

    rows, cols = world_to_bev_pixels(traj_xy, x_min, y_max, meters_per_pixel)
    polyline = np.column_stack([cols, rows]).astype(np.int32).reshape(-1, 1, 2)
    cv2.polylines(image, [polyline], isClosed=False, color=(0, 0, 255), thickness=1, lineType=cv2.LINE_AA)
    cv2.circle(image, (int(cols[0]), int(rows[0])), 4, (128, 255, 74), thickness=-1, lineType=cv2.LINE_AA)
    cv2.circle(image, (int(cols[-1]), int(rows[-1])), 5, (22, 115, 249), thickness=-1, lineType=cv2.LINE_AA)


def draw_lanelines_on_bev(image, lane_lines_xy, x_min: float, y_max: float, meters_per_pixel: float):
    for lane_line in lane_lines_xy:
        if lane_line is None:
            continue
        if isinstance(lane_line, dict):
            lane_xy = np.asarray(lane_line.get('points', []), dtype=np.float64)
            is_road_boundary = bool(lane_line.get('is_road_boundary', False))
            render_mode = lane_line.get('render_mode', 'polyline')
            source = lane_line.get('source', 'unknown')
            instance_id = int(lane_line.get('instance_id', 0) or 0)
        else:
            lane_xy = np.asarray(lane_line, dtype=np.float64)
            is_road_boundary = False
            render_mode = 'polyline'
            source = 'unknown'
            instance_id = 0
        if len(lane_xy) == 0:
            continue
        rows, cols = world_to_bev_pixels(lane_xy, x_min, y_max, meters_per_pixel)
        polyline = np.column_stack([cols, rows]).astype(np.int32).reshape(-1, 1, 2)
        if source == 'dataset_gt' and instance_id > 0:
            color = build_instance_color_bgr(instance_id)
        else:
            color = (0, 165, 255) if is_road_boundary else (0, 255, 0)
        if render_mode == 'points':
            for col, row in zip(cols, rows):
                cv2.circle(image, (int(col), int(row)), 1, color, thickness=-1, lineType=cv2.LINE_AA)
        elif len(polyline) >= 2:
            cv2.polylines(image, [polyline], isClosed=False, color=color, thickness=1, lineType=cv2.LINE_AA)
        else:
            cv2.circle(image, (int(cols[0]), int(rows[0])), 1, color, thickness=-1, lineType=cv2.LINE_AA)


def voxel_downsample_xyz(points_xyz: np.ndarray, voxel_size: float):
    if points_xyz is None or len(points_xyz) == 0 or voxel_size <= 0.0:
        return points_xyz

    voxel_indices = np.floor(points_xyz[:, :3] / voxel_size).astype(np.int64)
    _, unique_indices = np.unique(voxel_indices, axis=0, return_index=True)
    unique_indices.sort()
    return points_xyz[unique_indices]


def density_filter_xy(points_xyz: np.ndarray, cell_size: float, min_points_per_cell: int):
    if points_xyz is None or len(points_xyz) == 0 or cell_size <= 0.0 or min_points_per_cell <= 1:
        return points_xyz

    cell_indices = np.floor(points_xyz[:, :2] / cell_size).astype(np.int64)
    _, inverse_indices, counts = np.unique(cell_indices, axis=0, return_inverse=True, return_counts=True)
    keep = counts[inverse_indices] >= min_points_per_cell
    return points_xyz[keep]


def filter_lidar_points_for_bev(
    points_xyz: np.ndarray,
    point_times_sec,
    point_size_limit: int,
    front_only: bool,
    min_z: float | None,
    max_z: float | None,
    vehicle_min_z: float | None,
    vehicle_max_z: float | None,
    voxel_size: float,
    density_cell_size: float,
    min_points_per_cell: int,
    lidar_rotation: np.ndarray,
    lidar_translation: np.ndarray,
    lidar_in_vehicle: bool,
):
    if points_xyz is None or len(points_xyz) == 0:
        return np.empty((0, 3), dtype=np.float64), None

    filtered_times = None
    if point_times_sec is not None and len(point_times_sec) == len(points_xyz):
        filtered_times = np.asarray(point_times_sec, dtype=np.float64)

    def apply_point_mask(points, times, mask):
        points = points[mask]
        if times is not None:
            times = times[mask]
        return points, times

    filtered_points, filtered_times = apply_point_mask(
        points_xyz,
        filtered_times,
        points_xyz[:, 0] <= LIDAR_FORWARD_MAX_DISTANCE_METERS,
    )
    if front_only:
        filtered_points, filtered_times = apply_point_mask(filtered_points, filtered_times, filtered_points[:, 0] >= 0.0)
    if min_z is not None:
        filtered_points, filtered_times = apply_point_mask(filtered_points, filtered_times, filtered_points[:, 2] >= min_z)
    if max_z is not None:
        filtered_points, filtered_times = apply_point_mask(filtered_points, filtered_times, filtered_points[:, 2] <= max_z)
    if len(filtered_points) == 0:
        return np.empty((0, 3), dtype=np.float64), None

    if voxel_size > 0.0:
        voxel_indices = np.floor(filtered_points[:, :3] / voxel_size).astype(np.int64)
        _, unique_indices = np.unique(voxel_indices, axis=0, return_index=True)
        unique_indices.sort()
        filtered_points = filtered_points[unique_indices]
        if filtered_times is not None:
            filtered_times = filtered_times[unique_indices]
    if lidar_in_vehicle:
        points_vehicle = filtered_points[:, :3]
    else:
        points_vehicle = (lidar_rotation @ filtered_points[:, :3].T).T + lidar_translation
    if vehicle_min_z is not None:
        points_vehicle, filtered_times = apply_point_mask(points_vehicle, filtered_times, points_vehicle[:, 2] >= vehicle_min_z)
    if vehicle_max_z is not None:
        points_vehicle, filtered_times = apply_point_mask(points_vehicle, filtered_times, points_vehicle[:, 2] <= vehicle_max_z)
    if len(points_vehicle) == 0:
        return np.empty((0, 3), dtype=np.float64), None

    if density_cell_size > 0.0 and min_points_per_cell > 1:
        cell_indices = np.floor(points_vehicle[:, :2] / density_cell_size).astype(np.int64)
        _, inverse_indices, counts = np.unique(cell_indices, axis=0, return_inverse=True, return_counts=True)
        keep = counts[inverse_indices] >= min_points_per_cell
        points_vehicle, filtered_times = apply_point_mask(points_vehicle, filtered_times, keep)
    if len(points_vehicle) == 0:
        return np.empty((0, 3), dtype=np.float64), None

    if point_size_limit > 0 and len(points_vehicle) > point_size_limit:
        sample_step = max(1, len(points_vehicle) // point_size_limit)
        points_vehicle = points_vehicle[::sample_step]
        if filtered_times is not None:
            filtered_times = filtered_times[::sample_step]
    return points_vehicle.astype(np.float64, copy=False), filtered_times


def crop_nonempty_bev(image, padding_pixels: int):
    nonblack = np.any(image != 0, axis=2)
    if not np.any(nonblack):
        return image

    rows, cols = np.nonzero(nonblack)
    row_min = max(0, int(rows.min()) - padding_pixels)
    row_max = min(image.shape[0], int(rows.max()) + padding_pixels + 1)
    col_min = max(0, int(cols.min()) - padding_pixels)
    col_max = min(image.shape[1], int(cols.max()) + padding_pixels + 1)
    return image[row_min:row_max, col_min:col_max]


def get_render_targets(root_dir: Path):
    # resolve_camera_projection 优先 hardware_config.json，无 meta.json 的数据集也能解析
    front_wide_projection = resolve_camera_projection(root_dir, camera_name='front_wide_camera')
    return [
        {
            'stem': 'rgb_bev',
            'label': 'RGB',
            'camera_name': 'front_wide_camera',
            'camera_file_key': 'camera_file',
            'camera_projection': front_wide_projection,
        },
        {
            'stem': 'mapillary_bev',
            'label': 'Mapillary',
            'camera_name': 'front_wide_camera',
            'camera_file_key': 'mapillary_class_id_file',
            'camera_projection': front_wide_projection,
            'render_mode': 'mapillary_class_id',
        },
    ]


def resolve_worker_count(workers: int):
    if workers > 0:
        return workers
    cpu_count = os.cpu_count() or 1
    return max(1, min(8, cpu_count))


def process_bev_frame(
    index: int,
    pose,
    traj,
    lidar_rotation,
    lidar_translation,
    lidar_in_vehicle,
    point_size_limit: int,
    front_only: bool,
    min_z: float | None,
    max_z: float | None,
    vehicle_min_z: float | None,
    vehicle_max_z: float | None,
    voxel_size: float,
    density_cell_size: float,
    min_points_per_cell: int,
    render_targets,
    lidar_deskew: bool,
):
    lidar_file = pose.get('lidar_file')
    if not lidar_file or not Path(lidar_file).exists():
        return None

    points, point_times_sec = load_lidar_points_with_timestamps(Path(lidar_file), frame_ts=pose.get('ts'))
    if points is None or len(points) == 0:
        return None
    points_vehicle, point_times_sec = filter_lidar_points_for_bev(
        points_xyz=points.astype(np.float64),
        point_times_sec=point_times_sec,
        point_size_limit=point_size_limit,
        front_only=front_only,
        min_z=min_z,
        max_z=max_z,
        vehicle_min_z=vehicle_min_z,
        vehicle_max_z=vehicle_max_z,
        voxel_size=voxel_size,
        density_cell_size=density_cell_size,
        min_points_per_cell=min_points_per_cell,
        lidar_rotation=lidar_rotation,
        lidar_translation=lidar_translation,
        lidar_in_vehicle=lidar_in_vehicle,
    )
    if len(points_vehicle) == 0:
        return None
    # if lidar_in_vehicle:
    #     points_vehicle = points[:, :3]
    # else:
    #     points_vehicle = (lidar_rotation @ points[:, :3].T).T + lidar_translation
    if lidar_deskew:
        points_world = transform_points_to_world_at_times(points_vehicle, point_times_sec, traj, index)
    else:
        points_world = transform_points_to_world(points_vehicle, traj, index)

    frame_lanelines = []
    dataset_gt_file = pose.get('dataset_gt_file')
    if dataset_gt_file and Path(dataset_gt_file).exists():
        for lane_line_vehicle in load_dataset_gt_lanelines(Path(dataset_gt_file), min_distance_meters=LANELINE_MIN_DISTANCE_METERS):
            frame_lanelines.append(transform_lane_line_to_world(lane_line_vehicle, traj, index))

    mapillary_metadata = load_mapillary_class_metadata()
    mapillary_class_id_file = pose.get('mapillary_class_id_file')
    mapillary_projection = next((target['camera_projection'] for target in render_targets if target.get('stem') == 'mapillary_bev'), None)
    static_points_vehicle = points_vehicle
    static_points_world = points_world
    sampled_static_class_ids = None
    if mapillary_projection is not None and mapillary_class_id_file and Path(mapillary_class_id_file).exists():
        class_id_image = cv2.imread(mapillary_class_id_file, cv2.IMREAD_UNCHANGED)
        if class_id_image is not None:
            class_valid_indices, class_ids = sample_mapillary_class_ids(points_vehicle, class_id_image, mapillary_projection)
            if class_valid_indices is not None and class_ids is not None and len(class_valid_indices) > 0:
                in_range = class_ids < len(mapillary_metadata['dynamic_lut'])
                static_mask = np.zeros(len(points_vehicle), dtype=bool)
                if np.any(in_range):
                    static_mask[class_valid_indices[in_range]] = ~mapillary_metadata['dynamic_lut'][class_ids[in_range]]
                static_points_vehicle = points_vehicle[static_mask]
                static_points_world = points_world[static_mask]
                if len(static_points_vehicle) == 0:
                    return None, frame_lanelines

    frame_result = {}
    for target in render_targets:
        camera_file = pose.get(target['camera_file_key'])
        camera_projection = target['camera_projection']
        if not camera_file or not Path(camera_file).exists() or camera_projection is None:
            continue

        if target.get('render_mode') == 'mapillary_class_id':
            class_id_image = cv2.imread(camera_file, cv2.IMREAD_UNCHANGED)
            if class_id_image is None:
                continue
            valid_indices, class_ids = sample_mapillary_class_ids(static_points_vehicle, class_id_image, camera_projection)
            if valid_indices is None or class_ids is None or len(valid_indices) == 0:
                continue
            color_lut = mapillary_metadata['color_lut']
            in_range = class_ids < len(color_lut)
            if not np.any(in_range):
                continue
            class_ids = class_ids[in_range]
            semantic_colors = color_lut[class_ids].astype(np.float64) / 255.0
            frame_result[target['stem']] = np.concatenate([
                static_points_world[valid_indices[in_range]],
                semantic_colors,
                class_ids[:, None].astype(np.float64),
            ], axis=1)
            continue

        camera_image = cv2.imread(camera_file, cv2.IMREAD_COLOR)
        if camera_image is None:
            continue
        valid_indices, rgb_colors = sample_camera_rgb(static_points_vehicle, camera_image, camera_projection, bgr_input=True)
        if valid_indices is None or rgb_colors is None or len(valid_indices) == 0:
            continue

        frame_result[target['stem']] = np.concatenate([static_points_world[valid_indices], rgb_colors], axis=1)

    return (frame_result or None), frame_lanelines


def _detect_points_already_in_vehicle(poses, lidar_rotation, lidar_translation, render_targets):
    """无 meta.json 标记时，按相机投影判定首帧点云是否已在车体坐标系。

    判据: 地面点(-3 < z < 0 且 x > 5)在正确配置下应投影到图像下半区
    (路面区域)。分别按"不变换"与"应用 lidar 外参"投影，取下半区占比
    更高的配置；差距显著(>0.2)时才下结论。
    """
    projection = next(
        (t['camera_projection'] for t in render_targets if t.get('stem') == 'rgb_bev'),
        None,
    )
    if projection is None:
        return False
    half_v = projection['height'] * 0.5
    for pose in poses[:5]:
        lidar_file = pose.get('lidar_file')
        if not lidar_file or not Path(lidar_file).exists():
            continue
        points, _ = load_lidar_points_with_timestamps(Path(lidar_file), frame_ts=pose.get('ts'))
        if points is None or len(points) == 0:
            continue
        xyz = points[:, :3].astype(np.float64)
        ground = xyz[(xyz[:, 2] > -3.0) & (xyz[:, 2] < 0.0) & (xyz[:, 0] > 5.0)]
        if len(ground) < 200:
            continue

        def lower_half_ratio(points_vehicle):
            valid_indices, pixels = project_points_to_camera(points_vehicle, projection)
            if valid_indices is None or pixels is None or len(valid_indices) < 100:
                return None
            return float(np.mean(pixels[1] > half_v))

        raw_ratio = lower_half_ratio(ground)
        transformed_ratio = lower_half_ratio((lidar_rotation @ ground.T).T + lidar_translation)
        if raw_ratio is None or transformed_ratio is None:
            continue
        if raw_ratio > transformed_ratio + 0.2:
            print(f'Point cloud already in vehicle frame (ground lower-half ratio '
                  f'raw={raw_ratio:.2f} vs extrinsic={transformed_ratio:.2f}); '
                  f'skip lidar extrinsic transform')
            return True
        return False
    return False


def merge_lidar_pointclouds_with_rgb(
    poses,
    traj,
    root_dir: Path,
    max_frames: int,
    stride: int,
    point_size_limit: int,
    front_only: bool,
    min_z: float | None,
    max_z: float | None,
    vehicle_min_z: float | None,
    vehicle_max_z: float | None,
    voxel_size: float,
    density_cell_size: float,
    min_points_per_cell: int,
    render_targets,
    workers: int,
    lidar_deskew: bool = False,
):
    lidar_rotation, lidar_translation, lidar_in_vehicle = get_lidar_extrinsic(root_dir)
    if not lidar_in_vehicle and _detect_points_already_in_vehicle(
        poses, lidar_rotation, lidar_translation, render_targets,
    ):
        lidar_in_vehicle = True
    total = len(poses) if max_frames <= 0 else min(len(poses), max_frames)
    merged = {target['stem']: [] for target in render_targets}
    merged_lanelines = []
    indices = list(sampled_indices(total, stride))
    worker_count = resolve_worker_count(workers)

    def process_index(index: int):
        return process_bev_frame(
            index=index,
            pose=poses[index],
            traj=traj,
            lidar_rotation=lidar_rotation,
            lidar_translation=lidar_translation,
            lidar_in_vehicle=lidar_in_vehicle,
            point_size_limit=point_size_limit,
            front_only=front_only,
            min_z=min_z,
            max_z=max_z,
            vehicle_min_z=vehicle_min_z,
            vehicle_max_z=vehicle_max_z,
            voxel_size=voxel_size,
            density_cell_size=density_cell_size,
            min_points_per_cell=min_points_per_cell,
            render_targets=render_targets,
            lidar_deskew=lidar_deskew,
        )

    with ThreadPoolExecutor(max_workers=worker_count) as executor:
        for processed_count, frame_payload in enumerate(executor.map(process_index, indices), start=1):
            if frame_payload is None:
                frame_result, frame_lanelines = None, []
            else:
                frame_result, frame_lanelines = frame_payload

            if frame_result:
                for stem, points in frame_result.items():
                    merged[stem].append(points)
            if frame_lanelines:
                merged_lanelines.extend(frame_lanelines)
            if processed_count % 20 == 0 or processed_count == len(indices):
                print(f'Projected {processed_count}/{len(indices)} lidar frames with {worker_count} workers')

    return {
        stem: np.concatenate(point_sets, axis=0) if point_sets else None
        for stem, point_sets in merged.items()
    }, merged_lanelines


def build_ground_grid_vehicle(
    x_min: float,
    x_max: float,
    side_range: float,
    grid_size: float,
):
    if grid_size <= 0.0:
        raise RuntimeError('image BEV grid size must be positive.')
    xs = np.arange(x_min, x_max + grid_size * 0.5, grid_size, dtype=np.float64)
    ys = np.arange(-side_range, side_range + grid_size * 0.5, grid_size, dtype=np.float64)
    grid_x, grid_y = np.meshgrid(xs, ys, indexing='xy')
    return np.column_stack([
        grid_x.reshape(-1),
        grid_y.reshape(-1),
        np.zeros(grid_x.size, dtype=np.float64),
    ])


def sample_ground_grid_from_camera(
    ground_points_vehicle,
    camera_image,
    camera_projection,
    min_row_ratio: float,
):
    valid_indices, pixels = project_points_to_camera(ground_points_vehicle, camera_projection)
    if valid_indices is None or pixels is None or len(valid_indices) == 0:
        return None, None

    u, v = pixels
    if min_row_ratio > 0.0:
        keep = v >= int(round(camera_projection['height'] * min_row_ratio))
        if not np.any(keep):
            return None, None
        valid_indices = valid_indices[keep]
        u = u[keep]
        v = v[keep]

    colors_rgb = camera_image[v, u, :3].astype(np.float64)[:, ::-1] / 255.0
    return ground_points_vehicle[valid_indices], colors_rgb


def process_image_bev_frame(
    index: int,
    pose,
    traj,
    ground_points_vehicle,
    camera_projection,
    min_row_ratio: float,
):
    camera_file = pose.get('camera_file')
    if not camera_file or not Path(camera_file).exists() or camera_projection is None:
        return None

    camera_image = cv2.imread(camera_file, cv2.IMREAD_COLOR)
    if camera_image is None:
        return None

    sampled_points_vehicle, colors_rgb = sample_ground_grid_from_camera(
        ground_points_vehicle,
        camera_image,
        camera_projection,
        min_row_ratio=min_row_ratio,
    )
    if sampled_points_vehicle is None or colors_rgb is None or len(sampled_points_vehicle) == 0:
        return None

    points_world = transform_points_to_world(sampled_points_vehicle, traj, index)
    return np.concatenate([points_world, colors_rgb], axis=1)


def build_image_bev_mosaic_points(
    poses,
    traj,
    max_frames: int,
    stride: int,
    camera_projection,
    x_min: float,
    x_max: float,
    side_range: float,
    grid_size: float,
    min_row_ratio: float,
    workers: int,
):
    if camera_projection is None:
        raise RuntimeError('front_wide_camera projection is unavailable; cannot render image BEV mosaic.')
    total = len(poses) if max_frames <= 0 else min(len(poses), max_frames)
    indices = list(sampled_indices(total, stride))
    if not indices:
        return None

    ground_points_vehicle = build_ground_grid_vehicle(
        x_min=x_min,
        x_max=x_max,
        side_range=side_range,
        grid_size=grid_size,
    )
    worker_count = resolve_worker_count(workers)
    point_sets = []

    def process_index(index: int):
        return process_image_bev_frame(
            index=index,
            pose=poses[index],
            traj=traj,
            ground_points_vehicle=ground_points_vehicle,
            camera_projection=camera_projection,
            min_row_ratio=min_row_ratio,
        )

    with ThreadPoolExecutor(max_workers=worker_count) as executor:
        for processed_count, frame_points in enumerate(executor.map(process_index, indices), start=1):
            if frame_points is not None and len(frame_points) > 0:
                point_sets.append(frame_points)
            if processed_count % 20 == 0 or processed_count == len(indices):
                print(f'Projected {processed_count}/{len(indices)} camera frames onto ground grid with {worker_count} workers')

    return np.concatenate(point_sets, axis=0) if point_sets else None


def plot_colorized_bev(
    points_world_rgb,
    lane_lines_world,
    traj,
    total: int,
    stride: int,
    out_path: Path,
    show_trajectory: bool,
    label: str,
    meters_per_pixel: float = BEV_METERS_PER_PIXEL,
):
    if points_world_rgb is None or len(points_world_rgb) == 0:
        raise RuntimeError('No RGB-colored points available for BEV output.')

    start_xy, rotation, aligned_traj_xy = build_bev_alignment(traj, total, stride)
    lane_start_xy, lane_rotation, _ = build_bev_alignment(traj, total, stride)
    aligned_points_xy = align_world_xy(points_world_rgb[:, :2], start_xy, rotation)
    aligned_lane_lines_xy = []
    for lane_line in lane_lines_world:
        if lane_line is None:
            continue
        if isinstance(lane_line, dict):
            lane_points = np.asarray(lane_line.get('points', []), dtype=np.float64)
            if len(lane_points) == 0:
                continue
            aligned_lane_lines_xy.append({
                'points': align_world_xy(lane_points[:, :2], lane_start_xy, lane_rotation),
                'type': lane_line.get('type', 1),
                'color': lane_line.get('color', 1),
                'is_road_boundary': bool(lane_line.get('is_road_boundary', False)),
                'source': lane_line.get('source', 'unknown'),
                'render_mode': lane_line.get('render_mode', 'polyline'),
                'instance_id': int(lane_line.get('instance_id', 0) or 0),
            })
        else:
            lane_points = np.asarray(lane_line, dtype=np.float64)
            if len(lane_points) == 0:
                continue
            aligned_lane_lines_xy.append(align_world_xy(lane_points[:, :2], lane_start_xy, lane_rotation))
    all_x = aligned_points_xy[:, 0]
    if show_trajectory:
        all_x = np.concatenate([all_x, aligned_traj_xy[:, 0]])
    if aligned_lane_lines_xy:
        all_x = np.concatenate([
            all_x,
            *[
                (lane['points'][:, 0] if isinstance(lane, dict) else lane[:, 0])
                for lane in aligned_lane_lines_xy
                if len(lane['points'] if isinstance(lane, dict) else lane) > 0
            ],
        ])
    x_max = max(float(np.max(all_x)), 1.0)
    left_margin = max(0.3, 0.005 * x_max)
    right_margin = max(3.0, 0.02 * x_max)

    all_y = aligned_points_xy[:, 1]
    if show_trajectory:
        all_y = np.concatenate([all_y, aligned_traj_xy[:, 1]])
    if aligned_lane_lines_xy:
        all_y = np.concatenate([
            all_y,
            *[
                (lane['points'][:, 1] if isinstance(lane, dict) else lane[:, 1])
                for lane in aligned_lane_lines_xy
                if len(lane['points'] if isinstance(lane, dict) else lane) > 0
            ],
        ])
    y_half_span = max(float(np.max(np.abs(all_y))), 1.0)
    vertical_margin = max(2.0, 0.05 * y_half_span)

    x_min = -left_margin
    x_max_bound = x_max + right_margin
    y_min = -(y_half_span + vertical_margin)
    y_max = y_half_span + vertical_margin
    width = max(1, int(math.ceil((x_max_bound - x_min) / meters_per_pixel)) + 1)
    height = max(1, int(math.ceil((y_max - y_min) / meters_per_pixel)) + 1)

    image = rasterize_color_points(
        aligned_points_xy,
        points_world_rgb[:, 3:6],
        width=width,
        height=height,
        x_min=x_min,
        y_max=y_max,
        meters_per_pixel=meters_per_pixel,
    )
    if show_trajectory:
        draw_trajectory_on_bev(
            image,
            aligned_traj_xy,
            x_min=x_min,
            y_max=y_max,
            meters_per_pixel=meters_per_pixel,
        )
    if aligned_lane_lines_xy:
        draw_lanelines_on_bev(
            image,
            aligned_lane_lines_xy,
            x_min=x_min,
            y_max=y_max,
            meters_per_pixel=meters_per_pixel,
        )

    image = crop_nonempty_bev(image, padding_pixels=BEV_CROP_PADDING_PIXELS)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    if not cv2.imwrite(str(out_path), image):
        raise RuntimeError(f'Failed to save BEV image to: {out_path}')
    print(f'Saved {label} BEV image to: {out_path}')


def build_output_dir(outdir: str | None) -> Path:
    if outdir:
        return Path(outdir)
    return Path.cwd() / 'output'


def build_bev_output_path(output_dir: Path, stem: str) -> Path:
    return output_dir / f'{stem}.png'


def build_complete_map_data(
    root: Path,
    localization_subdir: str | None = None,
    lidar_subdir: str | None = None,
    max_frames: int = 600,
    frame_stride: int = 1,
    max_points_per_frame: int = 30000,
    front_only: bool = False,
    min_z: float | None = -5.0,
    max_z: float | None = 3.5,
    vehicle_min_z: float | None = -0.2,
    vehicle_max_z: float | None = 2.8,
    bev_voxel_size: float = 0.12,
    bev_density_cell_size: float = 0.20,
    bev_min_points_per_cell: int = 2,
    workers: int = 0,
    pose_source: str = 'auto',
    lidar_deskew: bool = False,
    pose_time_offset_ms: float = 0.0,
    localization_dir_name: str | None = None,
):
    frames_dir = root / 'frames'
    if not frames_dir.exists():
        raise RuntimeError(f'frames dir not found: {frames_dir}')

    print(f'Collecting poses from frames using pose source: {pose_source}')
    poses = collect_poses(
        frames_dir,
        root,
        localization_subdir=localization_subdir,
        lidar_subdir=lidar_subdir,
        pose_source=pose_source,
        pose_time_offset_ms=pose_time_offset_ms,
        localization_dir_name=localization_dir_name,
    )
    print(f'Found {len(poses)} poses ({summarize_pose_sources(poses)})')
    if not poses:
        raise RuntimeError('No poses found.')

    total = len(poses) if max_frames <= 0 else min(len(poses), max_frames)
    selected_poses = poses[:total]
    traj = build_trajectory(selected_poses)
    render_targets = get_render_targets(root)
    merged_point_sets, merged_lanelines = merge_lidar_pointclouds_with_rgb(
        poses,
        traj,
        root,
        max_frames=max_frames,
        stride=frame_stride,
        point_size_limit=max_points_per_frame,
        front_only=front_only,
        min_z=min_z,
        max_z=max_z,
        vehicle_min_z=vehicle_min_z,
        vehicle_max_z=vehicle_max_z,
        voxel_size=bev_voxel_size,
        density_cell_size=bev_density_cell_size,
        min_points_per_cell=bev_min_points_per_cell,
        render_targets=render_targets,
        workers=workers,
        lidar_deskew=lidar_deskew,
    )
    merged_lanelines = merge_overlapping_lane_instances(merged_lanelines)
    print(f'Aggregated dataset GT into {len(merged_lanelines)} lane instances')
    return {
        'root': root,
        'poses': poses,
        'selected_poses': selected_poses,
        'traj': traj,
        'total': total,
        'frame_stride': frame_stride,
        'render_targets': render_targets,
        'merged_point_sets': merged_point_sets,
        'merged_lanelines': merged_lanelines,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', type=str, default='/home/wangjingbo/code/data/1801_3_Master_2025_02_10-16_10_21_019_15', help='root dataset dir')
    ap.add_argument('--outdir', type=str, default='./output/1801_3_Master_2025_02_10-16_10_21_019_15', help='directory for BEV outputs; defaults to ./output')
    ap.add_argument('--localization-subdir', type=str, default='', help='optional subdirectory under localization/ to read refined poses before falling back to raw localization')
    ap.add_argument('--lidar-subdir', type=str, default='', help='optional subdirectory under the dataset root to read alternate lidar npy files before falling back to front_long_lidar')
    ap.add_argument('--pose-source', choices=('auto', 'gps', 'ins', 'localization', 'localization_v2'), default='auto', help='pose source for stitching; use gps to validate GPS/image alignment')
    ap.add_argument('--pose-time-offset-ms', type=float, default=0.0, help='lookup localization pose at sensor timestamp plus this offset, while keeping output poses on the sensor time axis')
    ap.add_argument('--max-frames', type=int, default=600, help='limit rendered frames for validation; 0 means all')
    ap.add_argument('--frame-stride', type=int, default=1, help='use every Nth lidar frame during point cloud merge')
    ap.add_argument('--max-points-per-frame', type=int, default=30000, help='downsample each lidar frame to at most this many points during merge')
    ap.add_argument('--front-only', action='store_true', help='keep only points in front of the lidar to reduce clutter')
    ap.add_argument('--min-z', type=float, default=-5.0, help='keep only lidar points with z >= min-z in lidar coordinates')
    ap.add_argument('--max-z', type=float, default=3.5, help='keep only lidar points with z <= max-z in lidar coordinates')
    ap.add_argument('--vehicle-min-z', type=float, default=-0.2, help='keep only transformed lidar points with z >= vehicle-min-z in vehicle coordinates')
    ap.add_argument('--vehicle-max-z', type=float, default=2.8, help='keep only transformed lidar points with z <= vehicle-max-z in vehicle coordinates')
    ap.add_argument('--bev-voxel-size', type=float, default=0.12, help='voxel size used to downsample lidar points before BEV projection; 0 disables voxel filtering')
    ap.add_argument('--bev-density-cell-size', type=float, default=0.20, help='XY grid size used for BEV density filtering in vehicle coordinates; 0 disables density filtering')
    ap.add_argument('--bev-min-points-per-cell', type=int, default=2, help='minimum number of points per XY grid cell to keep during BEV denoising')
    ap.add_argument('--render-image-bev', action='store_true', help='render a front_wide_camera ground-plane image BEV mosaic in addition to lidar-colored BEV outputs')
    ap.add_argument('--image-bev-x-min', type=float, default=IMAGE_BEV_X_MIN_METERS, help='minimum forward ground distance sampled for image BEV mosaic')
    ap.add_argument('--image-bev-x-max', type=float, default=IMAGE_BEV_X_MAX_METERS, help='maximum forward ground distance sampled for image BEV mosaic')
    ap.add_argument('--image-bev-side-range', type=float, default=IMAGE_BEV_SIDE_RANGE_METERS, help='left/right ground distance sampled for image BEV mosaic')
    ap.add_argument('--image-bev-grid-size', type=float, default=IMAGE_BEV_GRID_SIZE_METERS, help='ground sampling interval for image BEV mosaic')
    ap.add_argument('--image-bev-min-row-ratio', type=float, default=0.0, help='drop projected samples above this image row ratio; 0 keeps all projected ground samples')
    ap.add_argument('--lidar-deskew', action='store_true', help='use per-point lidar timestamps and interpolated localization pose for motion compensation')
    ap.add_argument('--export-dense-lidar', action='store_true', help='export the stitched Mapillary-colored dense point cloud into each frame local coordinates and write dense_lidar entries into frame json files')
    trajectory_group = ap.add_mutually_exclusive_group()
    trajectory_group.add_argument('--show-bev-trajectory', dest='show_bev_trajectory', action='store_true', help='draw the ego trajectory overlay in the merged BEV image')
    trajectory_group.add_argument('--hide-bev-trajectory', dest='show_bev_trajectory', action='store_false', help='do not draw the ego trajectory overlay in the merged BEV image')
    ap.add_argument('--workers', type=int, default=0, help='number of worker threads for per-frame BEV projection; 0 chooses automatically')
    ap.set_defaults(show_bev_trajectory=False)
    args = ap.parse_args()

    root = Path(args.root)
    output_dir = build_output_dir(args.outdir)
    try:
        map_data = build_complete_map_data(
            root=root,
            localization_subdir=args.localization_subdir or None,
            lidar_subdir=args.lidar_subdir or None,
            pose_source=args.pose_source,
            pose_time_offset_ms=args.pose_time_offset_ms,
            max_frames=args.max_frames,
            frame_stride=args.frame_stride,
            max_points_per_frame=args.max_points_per_frame,
            front_only=args.front_only,
            min_z=args.min_z,
            max_z=args.max_z,
            vehicle_min_z=args.vehicle_min_z,
            vehicle_max_z=args.vehicle_max_z,
            bev_voxel_size=args.bev_voxel_size,
            bev_density_cell_size=args.bev_density_cell_size,
            bev_min_points_per_cell=args.bev_min_points_per_cell,
            workers=args.workers,
            lidar_deskew=args.lidar_deskew,
        )
    except RuntimeError as exc:
        print(str(exc))
        sys.exit(1)

    traj = map_data['traj']
    total = map_data['total']
    render_targets = map_data['render_targets']
    merged_point_sets = map_data['merged_point_sets']
    merged_lanelines = map_data['merged_lanelines']
    saved_outputs = 0

    if args.export_dense_lidar:
        dense_source_points = merged_point_sets.get('mapillary_bev')
        if dense_source_points is None or len(dense_source_points) == 0:
            print('No Mapillary-colored dense point cloud generated; cannot export dense_lidar.')
            sys.exit(1)
        export_dense_lidar_per_frame(
            dense_source_points,
            poses=map_data['selected_poses'],
            traj=traj,
            total=total,
            root_dir=root,
        )

    if args.render_image_bev:
        camera_projection = next((target['camera_projection'] for target in render_targets if target.get('stem') == 'rgb_bev'), None)
        try:
            camera_synced_poses = build_camera_synced_poses(
                root_dir=root,
                poses=map_data['selected_poses'],
                localization_subdir=args.localization_subdir or None,
                pose_source=args.pose_source,
                pose_time_offset_ms=args.pose_time_offset_ms,
            )
            camera_traj = build_trajectory(camera_synced_poses, prefer_latlon=(args.pose_source == 'gps'))
            print(f'Using camera timestamp poses for image BEV ({summarize_pose_sources(camera_synced_poses)})')
            image_bev_points = build_image_bev_mosaic_points(
                poses=camera_synced_poses,
                traj=camera_traj,
                max_frames=total,
                stride=args.frame_stride,
                camera_projection=camera_projection,
                x_min=args.image_bev_x_min,
                x_max=args.image_bev_x_max,
                side_range=args.image_bev_side_range,
                grid_size=args.image_bev_grid_size,
                min_row_ratio=args.image_bev_min_row_ratio,
                workers=args.workers,
            )
            if image_bev_points is None or len(image_bev_points) == 0:
                print('No camera ground-plane samples generated for image BEV mosaic.')
            else:
                plot_colorized_bev(
                    image_bev_points,
                    merged_lanelines,
                    camera_traj,
                    total=total,
                    stride=args.frame_stride,
                    out_path=output_dir / 'image_bev_mosaic.png',
                    show_trajectory=args.show_bev_trajectory,
                    label='Image mosaic',
                    meters_per_pixel=args.image_bev_grid_size,
                )
                saved_outputs += 1
        except RuntimeError as exc:
            print(str(exc))

    for target in render_targets:
        merged_points = merged_point_sets.get(target['stem'])
        if merged_points is None or len(merged_points) == 0:
            print(f'No {target["label"]}-projected lidar points generated.')
            continue
        plot_colorized_bev(
            merged_points,
            merged_lanelines,
            traj,
            total=total,
            stride=args.frame_stride,
            out_path=build_bev_output_path(output_dir, target['stem']),
            show_trajectory=args.show_bev_trajectory,
            label=target['label'],
        )
        saved_outputs += 1

    if saved_outputs == 0:
        print('No BEV outputs were generated.')
        sys.exit(1)


if __name__ == '__main__':
    main()
