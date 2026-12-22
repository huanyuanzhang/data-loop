#!/usr/bin/env python3
from __future__ import annotations

"""
db3 → NN-Map-Local 适配脚本

从 .db3 文件中提取定位数据和传感器数据，生成 NN-Map-Local 期望的目录结构：
    output/
      <dataset>/
        ├── frames/
        │   ├── <anchor_ns>.json     # 统一帧 JSON（引用定位+所有传感器）
        │   └── ...
        ├── localization/
        │   ├── <ts>.json
        │   └── ...
        ├── front_short_lidar/       # 每个 lidar topic 一个目录
        │   ├── <header_ns>.pcd
        │   └── ...
        ├── front_short_camera/      # 每个 camera topic 一个目录
        │   ├── <header_ns>.jpg
        │   └── ...
        └── extract_summary.json     # 提取汇总

用法:
    # 单个 db3 文件（定位 + 传感器）
    python3 prepare_data.py --input bag.db3 --output ./prepared

    # 只提取定位，跳过传感器
    python3 prepare_data.py --input bag.db3 --output ./prepared --skip-sensors

    # 批量处理目录
    python3 prepare_data.py --input /path/to/bags/ --output ./prepared
"""

import argparse
import json
import logging
import os
import re
import shutil
import sqlite3
import struct
import subprocess
import sys
import time
import traceback
from bisect import bisect_left
from datetime import datetime, timedelta, timezone
from pathlib import Path

from rosbags.typesys import Stores, get_types_from_msg, get_typestore

logger = logging.getLogger(__name__)


# ============================================================
# typestore 初始化 — 手动构建，避免 nn_bag_checker 硬编码的
# 2-header LocalizeOutput 与 db3 实际 1-header 数据冲突
# ============================================================


def _register_dashing_overrides(tstore):
    """注册 Dashing 版本的基础类型覆盖"""
    try:
        import nn_bag_checker.ros2_dashing as d
        tstore.register(d.FIELDDEFS)
        return
    except Exception:
        pass
    try:
        from rosbags.typesys.stores import ros2_dashing as d
        tstore.register(d.FIELDDEFS)
    except Exception as e:
        logger.warning("无法加载 dashing 基础类型: %s", e)


def _register_common_deps(tstore):
    """注册 common_msgs 基础类型（与 nn_bag_checker 硬编码一致）"""
    _DEPS = [
        ("uint64 error_code 0\nstring msg", 'common_msgs/msg/StatusPb'),
        ("float64 qx\nfloat64 qy\nfloat64 qz\nfloat64 qw", 'common_msgs/msg/Quaternion'),
        ("float64 x\nfloat64 y\nfloat64 z", 'common_msgs/msg/Vector3D'),
        ("""
int8 platoon_pos_order -1
uint8[20] vehicle_id
float64 timestamp_sec
string module_name
uint64 sequence_num
uint64 lidar_timestamp
uint64 camera_timestamp
uint64 radar_timestamp
string version
common_msgs/msg/StatusPb status
string common_frame_id
        """, 'common_msgs/msg/Header'),
    ]
    for msg_def, msg_type in _DEPS:
        try:
            tstore.register(get_types_from_msg(msg_def, msg_type))
        except Exception as e:
            logger.debug("注册 %s 跳过: %s", msg_type, e)


def _register_localization_deps(tstore):
    """注册 localization_msgs 依赖类型"""
    _DEPS = [
        ("""
float64 longitude 0
float64 latitude 0
float64 altitude 0
float64 roll 0
float64 pitch 0
float64 yaw 0
float64 vel_x 0
float64 vel_y 0
float64 vel_z 0
float64 mercator_x 0
float64 mercator_y 0
float64 mercator_z 0
        """, 'localization_msgs/msg/GlobalLocInfo'),
        ("""
float64 left_intercept 0
float64 left_angle 0
float64 right_intercept 0
float64 right_angle 0
bool valid_left false
bool valid_right false
        """, 'localization_msgs/msg/LaneInLocInfo'),
        ("""
uint8 LAT_NORMAL=0
uint8 LAT_ENTRY=1
uint8 LAT_EXIT=2
uint8 LAT_EMERGENCY=3
uint8 LAT_ON_RAMP=4
uint8 LAT_OFF_RAMP=5
uint8 LAT_CONNECT_RAMP=6
uint8 LAT_ACCELERATE=7
uint8 LAT_DECELERATE=8
uint8 LAT_DIVERSION=9
int32 left_sequence 0
int32 right_sequence 0
int64 lane_id 0
uint8 lane_type 0
int32 lane_change_status 0
int32 quality 0
bool is_virtual_line false
        """, 'localization_msgs/msg/LaneLevelLocInfo'),
        ("""
uint8 LT_NO_SPECIAL=0
uint8 LT_RAMP=1
int64 link_id 0
uint8 link_type 0
        """, 'localization_msgs/msg/RoadLocInfo'),
        ("""
uint64 sequence
int64 sys_time_us
float64 utc_time_sec
localization_msgs/msg/GlobalLocInfo global_level
localization_msgs/msg/RoadLocInfo road_level
localization_msgs/msg/LaneLevelLocInfo lane_level
localization_msgs/msg/LaneInLocInfo lane_in_level
        """, 'localization_msgs/msg/GlobalLocalizeResult'),
        ("""
uint64 sequence
uint64 sys_time_us
string[] localize_error_info
common_msgs/msg/Quaternion rotation
common_msgs/msg/Vector3D euler_ypr
common_msgs/msg/Vector3D position
common_msgs/msg/Vector3D velocity
common_msgs/msg/Vector3D velocity_in_vehicle
common_msgs/msg/Vector3D angular_velocity_in_vehicle
common_msgs/msg/Vector3D linear_acceleration_in_vehicle
uint64 veh_fuse_vel_scale
        """, 'localization_msgs/msg/LocalLocalizeResult'),
        ("""
common_msgs/msg/Quaternion rotation
common_msgs/msg/Vector3D translation
        """, 'localization_msgs/msg/Transformd'),
    ]
    for msg_def, msg_type in _DEPS:
        try:
            tstore.register(get_types_from_msg(msg_def, msg_type))
        except Exception as e:
            logger.debug("注册 %s 跳过: %s", msg_type, e)


def _register_localize_output_hardcoded(tstore):
    """注册 2-header LocalizeOutput（与 nn_bag_checker 硬编码一致）"""
    try:
        tstore.register(get_types_from_msg("""
uint8 AHRS_NOT_READY_FOR_INIT=0
uint8 AHRS_INITIALIZING=1
uint8 AHRS_WAIT_IMU=2
uint8 AHRS_WAIT_VEHICLE_SPEED=3
uint8 AHRS_WAIT_GPS=4
uint8 AHRS_WAIT_GPS_FIX=5
uint8 AHRS_SENSOR_READY=6
uint8 AHRS_FUSE_GPS_POS_CONVERGED=7
uint8 AHRS_FUSE_MATCH_POS_CONVERGED=8
uint8 AHRS_FUSE_MATCH_HEADING_CONVERGED=9
uint8 AHRS_FUSE_ALL_GOOD=10
uint8 UNKNOWN_L=0
uint8 WAIT_L=1
uint8 INITIALIZING_L=2
uint8 TRACKING_L=3
uint8 ERROR_L=4
std_msgs/msg/Header header
common_msgs/msg/Header common_header
uint64 sequence
uint64 sys_time_us
float64 utc_time_sec
uint8 global_localize_state
localization_msgs/msg/GlobalLocalizeResult global_localize_result
uint8 local_localize_state
localization_msgs/msg/LocalLocalizeResult local_localize_result
localization_msgs/msg/Transformd global_to_local
        """, 'localization_msgs/msg/LocalizeOutput'))
        logger.info("使用硬编码 2-header LocalizeOutput")
        return True
    except Exception as e:
        logger.warning("注册硬编码 LocalizeOutput 失败: %s", e)
        return False


def _find_install_x86() -> Path | None:
    """查找 install_x86 消息定义目录"""
    project_root = Path(__file__).parent.parent  # 4dlabel_data_tools_v4.1/
    for candidate in [
        project_root / "install_x86",
        project_root.parent / "db3_reader" / "install_x86",
        Path("/data2/yyl_data/4dlabel_data_tools_v4.1/install_x86"),
        Path("/data2/yyl_data/db3_reader/install_x86"),
    ]:
        if candidate.exists():
            return candidate
    return None


def setup_typestore():
    """构建 localization typestore。

    优先使用 nn_bag_checker + install_x86 消息定义（已验证可用），
    回退到手动构建的 2-header LocalizeOutput。
    """
    install_dir = _find_install_x86()

    # 优先方案: nn_bag_checker
    try:
        from nn_bag_checker.db3.msg_types import get_custom_typestore
        tstore = get_custom_typestore(
            msg_type_choice="dashing",
            load_custom_msgs=False,
        )
        logger.info("使用 nn_bag_checker typestore (dashing)")
        if install_dir:
            _load_msg_defs_from_dir(tstore, install_dir)
        return tstore
    except ImportError:
        logger.info("nn_bag_checker 未安装，使用手动 typestore")
    except Exception as e:
        logger.warning("nn_bag_checker typestore 初始化失败: %s，回退到手动构建", e)

    # 回退方案: 手动构建 + install_x86 消息定义
    tstore = get_typestore(Stores.EMPTY)
    _register_dashing_overrides(tstore)

    if install_dir:
        # 使用真实 .msg 文件定义（比手动硬编码更可靠）
        _load_msg_defs_from_dir(tstore, install_dir)
    else:
        # 最终回退: 手动定义
        logger.warning("install_x86 未找到，使用手动消息定义")
        _register_common_deps(tstore)
        _register_localization_deps(tstore)
        _register_localize_output_hardcoded(tstore)

    return tstore


def _load_msg_defs_from_dir(tstore, msg_def_dir):
    """从目录加载 .msg 文件到 typestore

    支持 install_x86 的目录结构: <pkg>/share/<pkg>/msg/<name>.msg
    """
    msg_def_dir = Path(msg_def_dir)
    if not msg_def_dir.exists():
        return
    count = 0
    for msg_file in sorted(msg_def_dir.rglob("*.msg")):
        try:
            # 从路径推断消息类型
            # 例如: .../common_msgs/share/common_msgs/msg/Header.msg -> common_msgs/msg/Header
            rel = msg_file.relative_to(msg_def_dir)
            parts = rel.parts
            # 查找 share/<pkg>/msg/<name>.msg 模式
            if "share" in parts and "msg" in parts:
                share_idx = parts.index("share")
                msg_idx = parts.index("msg", share_idx)
                pkg = parts[msg_idx + 1] if msg_idx + 1 < len(parts) else parts[share_idx + 1]
                msg_type = f"{pkg}/msg/{msg_file.stem}"
            else:
                # 简单结构: <pkg>/msg/<name>.msg
                pkg = parts[0]
                msg_type = f"{pkg}/msg/{msg_file.stem}"

            msg_def = msg_file.read_text()
            tstore.register(get_types_from_msg(msg_def, msg_type))
            count += 1
        except Exception:
            pass
    logger.info("从 %s 加载了 %d 个消息定义", msg_def_dir, count)


# ============================================================
# sensor typestore + 工具函数
# ============================================================

_SENSOR_CUSTOM_HEADER = """builtin_interfaces/Time stamp
string frame_id
string source_type
uint64 timestamp_p
uint64 timestamp_s
uint64 seq"""

_SENSOR_MSG_DEFS = {
    "sensor_msgs/msg/PointField": """uint8 INT8=1
uint8 UINT8=2
uint8 INT16=3
uint8 UINT16=4
uint8 INT32=5
uint8 UINT32=6
uint8 FLOAT32=7
uint8 FLOAT64=8
string name
uint32 offset
uint8 datatype
uint32 count""",
    "sensor_msgs/msg/PointCloud2": """std_msgs/Header header
uint32 height
uint32 width
sensor_msgs/PointField[] fields
bool is_bigendian
uint32 point_step
uint32 row_step
uint8[] data
bool is_dense""",
    "sensor_msgs/msg/Image": """std_msgs/Header header
uint32 height
uint32 width
string encoding
uint8 is_bigendian
uint32 step
uint8[] data""",
    # calibration_msgs - /sensorparam topic
    "calibration_msgs/msg/TransForm": """string frame_id
float64 x
float64 y
float64 z
float64 yaw
float64 pitch
float64 roll""",
    "calibration_msgs/msg/CameraIntrinsic": """string frame_id
float64 fx
float64 fy
float64 cx
float64 cy
float64 xi
float64[] distortion
int32 image_width
int32 image_height
string image_format
string camera_model""",
    "calibration_msgs/msg/TransForms": """std_msgs/Header header
string car_id
calibration_msgs/TransForm[] transforms
calibration_msgs/CameraIntrinsic[] camera_intrinsics""",
}


def setup_sensor_typestore():
    """构建 sensor typestore（独立于 localization，Header 定义不同）"""
    tstore = get_typestore(Stores.EMPTY)
    # builtin_interfaces/Time
    try:
        tstore.register(get_types_from_msg(
            "uint32 sec\nuint32 nanosec", "builtin_interfaces/msg/Time"))
    except Exception:
        pass
    # 自定义 std_msgs/Header（含额外字段）
    try:
        tstore.register(get_types_from_msg(
            _SENSOR_CUSTOM_HEADER, "std_msgs/msg/Header"))
    except Exception:
        pass
    # sensor_msgs
    for msg_type, msg_def in _SENSOR_MSG_DEFS.items():
        try:
            tstore.register(get_types_from_msg(msg_def, msg_type))
        except Exception:
            pass
    return tstore


def topic_to_dirname(topic_name: str) -> str:
    """将 topic 名转为目录名
    /data_interface/sensor/front_long_lidar/pointcloud -> front_long_lidar
    """
    parts = topic_name.strip("/").split("/")
    try:
        idx = parts.index("sensor")
        return "_".join(parts[idx + 1:-1]) if len(parts) > idx + 2 else parts[-1]
    except ValueError:
        return parts[-1]


def topic_to_sensor_key(topic_name: str) -> str:
    """将 topic 名转为 JSON 中的 sensor key
    /data_interface/sensor/front_short_lidar/pointcloud -> lidar_front_short
    """
    parts = topic_name.strip("/").split("/")
    try:
        idx = parts.index("sensor")
        sensor_name = parts[idx + 1]
        msg_suffix = parts[-1]
    except (ValueError, IndexError):
        return topic_name
    if "pointcloud" in msg_suffix:
        base = sensor_name.replace("_lidar", "")
        return f"lidar_{base}"
    elif "image" in msg_suffix:
        base = sensor_name.replace("_camera", "")
        img_type = msg_suffix.replace("image_", "")
        return f"camera_{base}_{img_type}"
    return f"{sensor_name}_{msg_suffix}"


# ============================================================
# db3 30s 切片
# ============================================================

BEIJING_TZ = timezone(timedelta(hours=8))
INTERVAL_SEC = 30


def extract_time_from_bag_name(bag_name: str) -> str:
    """从 bag 名提取中心时间字符串。

    bag 名末尾两个 14 位时间戳: ..._20260516112711_20260516112911
    返回中心时间: "2026-05-16 11:28:11"
    """
    match = re.search(r'(\d{14})_(\d{14})\s*$', bag_name)
    if not match:
        raise ValueError(f"无法从 bag 名称提取时间戳: {bag_name}")
    start_dt = datetime.strptime(match.group(1), "%Y%m%d%H%M%S").replace(tzinfo=BEIJING_TZ)
    end_dt = datetime.strptime(match.group(2), "%Y%m%d%H%M%S").replace(tzinfo=BEIJING_TZ)
    center_dt = start_dt + (end_dt - start_dt) / 2
    return center_dt.strftime("%Y-%m-%d %H:%M:%S")


def _parse_center_time(time_str: str) -> int:
    """将时间字符串转为纳秒时间戳（北京时间）"""
    fmt = "%Y-%m-%d %H:%M:%S.%f" if "." in time_str else "%Y-%m-%d %H:%M:%S"
    dt = datetime.strptime(time_str.strip(), fmt).replace(tzinfo=BEIJING_TZ)
    return int(dt.timestamp() * 1_000_000_000)


def _table_exists(cur, table_name: str) -> bool:
    row = cur.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
        (table_name,),
    ).fetchone()
    return row is not None


def slice_db3(src_db3_path: str, output_dir: str, start_ns: int, end_ns: int,
              out_db3_name: str = None) -> tuple:
    """从 src_db3 切出 [start_ns, end_ns] 范围的消息到新 db3。

    :return: (out_db3_path, actual_start_ns, actual_end_ns) 或 ("", 0, 0)
    """
    os.makedirs(output_dir, exist_ok=True)
    src_conn = sqlite3.connect(src_db3_path)
    src_conn.execute("PRAGMA journal_mode=OFF")
    src_cur = src_conn.cursor()

    schema_rows = src_cur.execute("SELECT version FROM schema_version").fetchall() \
        if _table_exists(src_cur, "schema_version") else []
    schema_version = schema_rows[0][0] if schema_rows else 3

    if not _table_exists(src_cur, "topics"):
        src_conn.close()
        raise RuntimeError(
            f"源 db3 不是有效的 ROS2 文件（缺少 topics 表）: {src_db3_path}\n"
            f"请确认输入文件是标准 rosbag2 db3 格式。"
        )

    topic_rows = src_cur.execute(
        "SELECT id, name, type, serialization_format, offered_qos_profiles FROM topics"
    ).fetchall()
    if not topic_rows:
        src_conn.close()
        raise RuntimeError("源 db3 中 topics 表为空")

    out_db3_name = out_db3_name or Path(src_db3_path).name
    out_db3_path = os.path.join(output_dir, out_db3_name)
    if os.path.exists(out_db3_path):
        os.remove(out_db3_path)

    dst_conn = sqlite3.connect(out_db3_path)
    dst_conn.execute("PRAGMA journal_mode=WAL")
    dst_conn.execute("PRAGMA synchronous=OFF")
    dst_conn.execute("PRAGMA cache_size=100000")
    dst_cur = dst_conn.cursor()

    dst_cur.execute("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY)")
    dst_cur.execute("INSERT INTO schema_version (version) VALUES (?)", (schema_version,))
    dst_cur.execute("""CREATE TABLE IF NOT EXISTS topics (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL,
        serialization_format TEXT NOT NULL, offered_qos_profiles TEXT NOT NULL DEFAULT '')""")
    dst_cur.execute("""CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY, topic_id INTEGER NOT NULL,
        timestamp INTEGER NOT NULL, data BLOB NOT NULL,
        FOREIGN KEY (topic_id) REFERENCES topics(id))""")
    dst_cur.execute("CREATE INDEX IF NOT EXISTS idx_messages_timestamp ON messages(timestamp)")
    dst_conn.commit()
    dst_cur.executemany("INSERT INTO topics VALUES (?, ?, ?, ?, ?)", topic_rows)
    dst_conn.commit()

    total_in_range = src_cur.execute(
        "SELECT COUNT(*) FROM messages WHERE timestamp >= ? AND timestamp <= ?",
        (start_ns, end_ns),
    ).fetchone()[0]
    if total_in_range == 0:
        logger.warning("时间范围内无消息: [%d, %d]", start_ns, end_ns)
        src_conn.close()
        dst_conn.close()
        if os.path.exists(out_db3_path):
            os.remove(out_db3_path)
        return "", 0, 0

    BATCH = 5000
    written = 0
    msg_rows = src_cur.execute(
        "SELECT topic_id, timestamp, data FROM messages "
        "WHERE timestamp >= ? AND timestamp <= ? ORDER BY timestamp ASC",
        (start_ns, end_ns),
    )
    batch = []
    for row in msg_rows:
        batch.append(row)
        if len(batch) >= BATCH:
            dst_cur.executemany(
                "INSERT INTO messages(topic_id, timestamp, data) VALUES (?, ?, ?)", batch)
            dst_conn.commit()
            written += len(batch)
            batch = []
    if batch:
        dst_cur.executemany(
            "INSERT INTO messages(topic_id, timestamp, data) VALUES (?, ?, ?)", batch)
        dst_conn.commit()
        written += len(batch)

    out_start = dst_cur.execute("SELECT MIN(timestamp) FROM messages").fetchone()[0]
    out_end = dst_cur.execute("SELECT MAX(timestamp) FROM messages").fetchone()[0]

    dst_conn.commit()
    dst_conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    dst_conn.close()
    src_conn.close()

    # 清理 -wal/-shm
    for suffix in ("-wal", "-shm"):
        tmp = out_db3_path + suffix
        if os.path.exists(tmp):
            os.remove(tmp)

    out_size_mb = os.path.getsize(out_db3_path) / (1024 * 1024)
    logger.info("切片完成: %s (%.1f MB), %d 条消息 [%d, %d]",
                out_db3_path, out_size_mb, written, start_ns, end_ns)
    return out_db3_path, out_start, out_end


def slice_db3_30s(db3_path: str, interval_sec: int = 30) -> tuple:
    """对 db3 执行切片，返回 (切片文件路径, start_ns, end_ns)。

    如果已是切片文件（文件名含 _slice_data_）则直接返回原路径。
    start_ns/end_ns 为切片窗口的纳秒时间戳，未切片时均为 0。
    """
    db3_path = Path(db3_path)
    stem = db3_path.stem

    # 已是切片文件，从文件名推断时间窗口并返回
    if "_slice_data_" in stem:
        logger.info("已是切片文件，跳过切片: %s", db3_path.name)
        # 尝试从原始文件名提取时间窗口
        try:
            center_time_str = extract_time_from_bag_name(stem.replace("_slice_data_" + str(interval_sec) + "s", ""))
            center_ns = _parse_center_time(center_time_str)
            half_ns = int(interval_sec / 2 * 1_000_000_000)
            return str(db3_path), center_ns - half_ns, center_ns + half_ns
        except Exception:
            return str(db3_path), 0, 0

    # 从 bag 名提取中心时间
    try:
        center_time_str = extract_time_from_bag_name(stem)
    except ValueError as e:
        logger.warning("无法从文件名提取中心时间，跳过切片: %s", e)
        return str(db3_path), 0, 0

    center_ns = _parse_center_time(center_time_str)
    half_ns = int(interval_sec / 2 * 1_000_000_000)
    start_ns = center_ns - half_ns
    end_ns = center_ns + half_ns

    slice_name = f"{stem}_slice_data_{interval_sec}s.db3"
    slice_path = db3_path.parent / slice_name

    # 切片已存在，直接返回
    if slice_path.exists():
        size_mb = slice_path.stat().st_size / (1024 * 1024)
        logger.info("切片文件已存在，跳过: %s (%.1f MB)", slice_name, size_mb)
        return str(slice_path), start_ns, end_ns

    logger.info("开始切片: 中心=%s, 窗口=%ds", center_time_str, interval_sec)
    result_path, actual_start, actual_end = slice_db3(
        str(db3_path), str(db3_path.parent),
        start_ns, end_ns, out_db3_name=slice_name,
    )

    if not result_path or not os.path.exists(result_path):
        logger.warning("切片失败: 时间范围内无消息，使用原始文件")
        return str(db3_path), 0, 0

    # 使用实际切片时间范围
    if actual_start and actual_end:
        start_ns, end_ns = int(actual_start), int(actual_end)

    return result_path, start_ns, end_ns


# ============================================================
# db3 解析
# ============================================================

def list_topics(db3_path: str):
    """列出 db3 中所有 topic"""
    conn = sqlite3.connect(db3_path)
    cur = conn.cursor()
    rows = cur.execute(
        "SELECT t.id, t.name, t.type, COUNT(m.id) "
        "FROM topics t LEFT JOIN messages m ON m.topic_id = t.id "
        "GROUP BY t.id ORDER BY t.name"
    ).fetchall()
    conn.close()

    print(f"\n{db3_path} 中的所有 topic:")
    print(f"{'ID':<5} {'Topic Name':<60} {'Type':<50} {'Count':>8}")
    print("-" * 130)
    for tid, name, msg_type, count in rows:
        print(f"{tid:<5} {name:<60} {msg_type:<50} {count:>8}")
    print(f"\n共 {len(rows)} 个 topic")


def find_localization_topic(db3_path: str, topic_hint: str = "") -> tuple:
    """在 db3 中查找定位 topic。

    :param topic_hint: 用户指定的 topic 名称 (精确匹配优先)
    :return: (topic_id, topic_name, msg_type) 或 None
    """
    conn = sqlite3.connect(db3_path)
    cur = conn.cursor()
    if not _table_exists(cur, "topics"):
        conn.close()
        raise RuntimeError(
            f"db3 不是有效的 ROS2 文件（缺少 topics 表）: {db3_path}"
        )
    rows = cur.execute(
        "SELECT id, name, type, serialization_format FROM topics"
    ).fetchall()
    conn.close()

    # 优先级 1: 用户指定的 topic (精确匹配)
    if topic_hint:
        for tid, name, msg_type, _ in rows:
            if name == topic_hint:
                return tid, name, msg_type

    # 优先级 2: 已知的标准 topic 名称
    _KNOWN_NAMES = ["/localization/output"]
    for known in _KNOWN_NAMES:
        for tid, name, msg_type, _ in rows:
            if name == known:
                return tid, name, msg_type

    # 优先级 3: msg type 包含 LocalizeOutput
    for tid, name, msg_type, _ in rows:
        if "LocalizeOutput" in msg_type:
            return tid, name, msg_type

    # 优先级 4: topic 名称同时包含 localization 和 output
    for tid, name, msg_type, _ in rows:
        name_lower = name.lower()
        if "localization" in name_lower and "output" in name_lower:
            return tid, name, msg_type

    # 优先级 5: 任何包含 localization 的 topic
    for tid, name, msg_type, _ in rows:
        if "localization" in name.lower():
            return tid, name, msg_type

    return None


def extract_localization(db3_path: str, output_dir: str,
                         max_frames: int = 0,
                         topic_hint: str = "") -> dict:
    """从 db3 提取定位数据，生成 NN-Map-Local 期望的目录结构。

    :param db3_path: .db3 文件路径
    :param output_dir: 单个 dataset 的输出目录
    :param max_frames: 最大帧数 (0=不限)
    :param topic_hint: 用户指定的 topic 名称
    :return: {"frame_count": int, "localization_count": int, "error": str|None}
    """
    db3_path = Path(db3_path)
    output_dir = Path(output_dir)

    frames_dir = output_dir / "frames"
    loc_dir = output_dir / "localization"
    frames_dir.mkdir(parents=True, exist_ok=True)
    loc_dir.mkdir(parents=True, exist_ok=True)

    # 查找定位 topic
    topic_info = find_localization_topic(str(db3_path), topic_hint)
    if topic_info is None:
        # 诊断: 显示 db3 中实际有哪些 topics
        conn = sqlite3.connect(str(db3_path))
        all_topics = conn.execute("SELECT name, type FROM topics").fetchall()
        conn.close()
        topic_list = '\n'.join(f"  - {name} ({typ})" for name, typ in all_topics[:30])
        if len(all_topics) > 30:
            topic_list += f"\n  ... 共 {len(all_topics)} 个 topic"
        logger.error("db3 中未找到定位 topic，现有 topics:\n%s", topic_list)
        return {"frame_count": 0, "localization_count": 0,
                "error": f"db3 中未找到定位 topic。共 {len(all_topics)} 个 topic，请检查日志。"}

    tid, topic_name, msg_type = topic_info
    logger.info("定位 topic: %s (%s)", topic_name, msg_type)

    # 初始化 typestore (始终使用 2-header LocalizeOutput)
    typestore = setup_typestore()

    conn = sqlite3.connect(str(db3_path))
    cur = conn.cursor()

    messages = cur.execute(
        "SELECT timestamp, data FROM messages WHERE topic_id = ? ORDER BY timestamp ASC",
        (tid,),
    ).fetchall()
    conn.close()

    if not messages:
        return {"frame_count": 0, "localization_count": 0,
                "error": f"topic {topic_name} 无消息"}

    logger.info("共 %d 条定位消息，开始提取...", len(messages))

    loc_count = 0
    frame_count = 0

    error_count = 0
    first_error = None
    first_tb = None

    for ts, data in messages:
        try:
            msg = typestore.deserialize_cdr(data, msg_type)

            # 提取定位信息 — 始终使用 2-header LocalizeOutput
            gl = msg.global_localize_result.global_level
            ts_sec = msg.common_header.timestamp_sec

            # 用纳秒时间戳作为文件名 (与项目其他工具保持一致)
            header_ns = int(ts_sec * 1e9) if ts_sec > 0 else ts
            filename = f"{header_ns}.json"

            # 提取 local_localize_result（bev_mapping 必需）
            ll = msg.local_localize_result
            pos = ll.position
            rot = ll.rotation
            euler = ll.euler_ypr

            # 写 localization JSON（包含 bev_mapping 需要的所有字段）
            loc_data = {
                "global_localize_result": {
                    "global_level": {
                        "longitude": gl.longitude,
                        "latitude": gl.latitude,
                        "altitude": gl.altitude,
                        "roll": gl.roll,
                        "pitch": gl.pitch,
                        "yaw": gl.yaw,
                    }
                },
                "local_localize_result": {
                    "position": {
                        "x": pos.x,
                        "y": pos.y,
                        "z": pos.z,
                    },
                    "rotation": {
                        "qx": rot.qx,
                        "qy": rot.qy,
                        "qz": rot.qz,
                        "qw": rot.qw,
                    },
                    "euler_ypr": {
                        "x": euler.x,
                        "y": euler.y,
                        "z": euler.z,
                    },
                },
                "common_header": {
                    "timestamp_sec": ts_sec,
                },
            }
            with open(loc_dir / filename, "w") as f:
                json.dump(loc_data, f, indent=2)
            loc_count += 1

            # 写 frame JSON (引用 localization 文件，仅文件名，不含目录前缀)
            frame_data = {
                "sensors": {
                    "localization": filename,
                }
            }
            with open(frames_dir / filename, "w") as f:
                json.dump(frame_data, f, indent=2)
            frame_count += 1

            if max_frames > 0 and frame_count >= max_frames:
                break

        except Exception as e:
            error_count += 1
            if first_error is None:
                first_error = str(e)
                first_tb = traceback.format_exc()
            if error_count <= 3:
                logger.warning("反序列化失败 (ts=%d): %s", ts, e)
                logger.debug(traceback.format_exc())

    if error_count > 3:
        logger.warning("共 %d 条消息反序列化失败，首个错误: %s", error_count, first_error)
        logger.debug("首个错误 traceback:\n%s", first_tb if first_error else 'N/A')

    logger.info("提取完成: %d 帧定位数据 (%d 失败) -> %s", frame_count, error_count, output_dir)

    # 如果全部消息反序列化失败，返回错误
    if frame_count == 0 and error_count > 0:
        return {
            "frame_count": 0,
            "localization_count": 0,
            "error": f"全部 {error_count} 条定位消息反序列化失败。首个错误: {first_error}",
        }

    return {
        "frame_count": frame_count,
        "localization_count": loc_count,
        "error": None,
    }


# ============================================================
# 标定数据提取 (db3 /sensorparam 优先，calib 目录回退)
# ============================================================


def _extract_vehicle_id(db3_name: str) -> str:
    """从 db3 文件名提取车辆 ID。

    例如: alg_E2521_2290_bag_2026_... -> E2521_2290
    """
    parts = db3_name.split("_bag_")
    if not parts:
        return ""
    prefix = parts[0]  # e.g. alg_E2521_2290
    tokens = prefix.split("_")
    # 找 E开头的车辆 ID
    for i, t in enumerate(tokens):
        if t.startswith("E") and len(t) >= 4 and t[1:].isdigit():
            # 返回 vehicle_id + 子编号 (如 E2521_2290)
            if i + 1 < len(tokens) and tokens[i + 1].isdigit():
                return f"{t}_{tokens[i + 1]}"
            return t
    return prefix


def _sensorparam_to_hardware_config(msg) -> dict | None:
    """将 /sensorparam (TransForms) 消息转换为 hardware_config.json 格式"""
    def _val(obj, name, default=None):
        return obj.get(name, default) if isinstance(obj, dict) else getattr(obj, name, default)

    def _seq(obj, name):
        v = _val(obj, name, [])
        return list(v) if v is not None else []

    transforms = {}
    for t in _seq(msg, "transforms"):
        name = str(_val(t, "frame_id", "") or "")
        if not name:
            continue
        transforms[name] = {
            "name": name,
            "translation": {
                "x": float(_val(t, "x", 0.0) or 0.0),
                "y": float(_val(t, "y", 0.0) or 0.0),
                "z": float(_val(t, "z", 0.0) or 0.0),
            },
            "rotation": {
                "yaw": float(_val(t, "yaw", 0.0) or 0.0),
                "pitch": float(_val(t, "pitch", 0.0) or 0.0),
                "roll": float(_val(t, "roll", 0.0) or 0.0),
            },
        }

    intrinsics = {}
    for intr in _seq(msg, "camera_intrinsics"):
        name = str(_val(intr, "frame_id", "") or "")
        if not name:
            continue
        intrinsics[name] = {
            "name": name,
            "fx": float(_val(intr, "fx", 0.0) or 0.0),
            "fy": float(_val(intr, "fy", 0.0) or 0.0),
            "cx": float(_val(intr, "cx", 0.0) or 0.0),
            "cy": float(_val(intr, "cy", 0.0) or 0.0),
            "xi": float(_val(intr, "xi", 0.0) or 0.0),
            "distortion": [float(v) for v in _seq(intr, "distortion")],
            "imageWidth": int(_val(intr, "image_width", 0) or 0),
            "imageHeight": int(_val(intr, "image_height", 0) or 0),
            "imageFormat": str(_val(intr, "image_format", "") or ""),
            "cameraModel": str(_val(intr, "camera_model", "") or ""),
        }

    if not transforms and not intrinsics:
        return None

    config = {"carId": str(_val(msg, "car_id", "") or "")}
    cam_params, lidar_params = [], []

    for name, entry in sorted(transforms.items()):
        e = dict(entry)
        if "camera" in name.lower():
            e.update(intrinsics.get(name, {}))
            cam_params.append(e)
        elif "lidar" in name.lower():
            lidar_params.append(e)

    for name, intr in sorted(intrinsics.items()):
        if name not in transforms and "camera" in name.lower():
            cam_params.append(intr)

    if cam_params:
        config["camParam"] = cam_params
    if lidar_params:
        config["lidarParam"] = lidar_params

    if not any(k in config for k in ("camParam", "lidarParam")):
        return None
    return config


def hardware_config_to_meta(config: dict) -> dict:
    """将 hardware_config.json 格式转换为 meta.json 格式。

    hardware_config.json 格式:
        camParam: [{name, fx, fy, cx, cy, distortion, rotation: {yaw, pitch, roll}, translation: {x, y, z}}]
        lidarParam: [{name, rotation: {yaw, pitch, roll}, translation: {x, y, z}}]

    meta.json 格式:
        calibration:
            lidars: {name_real: {extrinsic_param: {rotation: [yaw, pitch, roll], translation: [x, y, z]}}}
            multi_cameras: {name: {intrinsic_param: {...}, extrinsic_param: {...}}}
    """
    meta = {"calibration": {}}

    # 点云已为自车坐标系（由 perception 发布时完成 lidar→vehicle 变换），
    # BEV 模块无需再做外参旋转/平移
    meta["lidar_in_vehicle_frame"] = True

    # 转换 lidarParam
    lidar_params = config.get("lidarParam", [])
    if lidar_params:
        lidars = {}
        for item in lidar_params:
            name = item.get("name", "")
            # 添加 _real 后缀以匹配帧 JSON 中的 sensor key
            meta_name = name if name.endswith("_real") else f"{name}_real"
            rot = item.get("rotation", {})
            trans = item.get("translation", {})
            lidars[meta_name] = {
                "extrinsic_param": {
                    "rotation": [
                        rot.get("yaw", 0.0),
                        rot.get("pitch", 0.0),
                        rot.get("roll", 0.0)
                    ],
                    "translation": [
                        trans.get("x", 0.0),
                        trans.get("y", 0.0),
                        trans.get("z", 0.0)
                    ]
                }
            }
        meta["calibration"]["lidars"] = lidars

    # 转换 camParam
    cam_params = config.get("camParam", [])
    if cam_params:
        cameras = {}
        for item in cam_params:
            name = item.get("name", "")
            rot = item.get("rotation", {})
            trans = item.get("translation", {})

            camera_entry = {
                "intrinsic_param": {
                    "camera_intrinsics": [
                        item.get("fx", 0.0),
                        item.get("fy", 0.0),
                        item.get("cx", 0.0),
                        item.get("cy", 0.0)
                    ],
                    "distortion_coeffcients": item.get("distortion", []),
                    "width": item.get("imageWidth", 0),
                    "height": item.get("imageHeight", 0),
                    "camera_model": item.get("cameraModel", "PINHOLE")
                },
                "extrinsic_param": {
                    "rotation": [
                        rot.get("yaw", 0.0),
                        rot.get("pitch", 0.0),
                        rot.get("roll", 0.0)
                    ],
                    "translation": [
                        trans.get("x", 0.0),
                        trans.get("y", 0.0),
                        trans.get("z", 0.0)
                    ]
                }
            }
            cameras[name] = camera_entry
        meta["calibration"]["multi_cameras"] = cameras

    return meta


def extract_calibration(db3_path: str, output_dir: str,
                        calib_dir: str = "",
                        vehicle_id: str = "") -> dict:
    """从 db3 或 calib 目录提取标定数据，保存到 output_dir/calibration/。

    优先级:
      1. db3 /sensorparam topic
      2. calib/car_configs/{vehicle_id}/hardware_config.json

    :param db3_path: db3 文件路径
    :param output_dir: 输出目录 (prepared root)
    :param calib_dir: 标定根目录 (含 car_configs/ 子目录)
    :param vehicle_id: 车辆 ID，不指定则从 db3 文件名推断
    :return: {"success": bool, "source": str, "error": str|None}
    """
    db3_path = Path(db3_path)
    output_dir = Path(output_dir)
    cal_dir = output_dir / "calibration"
    cal_dir.mkdir(parents=True, exist_ok=True)

    if not vehicle_id:
        vehicle_id = _extract_vehicle_id(db3_path.stem)

    config = None
    source = "none"

    # ---- Step 1: 从 db3 读取 /sensorparam ----
    logger.info("[标定] Step 1: 尝试从 db3 读取 /sensorparam")
    try:
        conn = sqlite3.connect(str(db3_path))
        row = conn.execute(
            "SELECT id, type FROM topics WHERE name = '/sensorparam'"
        ).fetchone()
        if row:
            topic_id, msg_type = row
            data_row = conn.execute(
                "SELECT data FROM messages WHERE topic_id = ? ORDER BY timestamp LIMIT 1",
                (topic_id,),
            ).fetchone()
            conn.close()
            if data_row:
                # 构建 sensor typestore (含 calibration_msgs)
                tstore = setup_sensor_typestore()
                raw_data = data_row[0]
                msg = tstore.deserialize_cdr(raw_data, "calibration_msgs/msg/TransForms")
                config = _sensorparam_to_hardware_config(msg)
                if config:
                    cam_count = len(config.get("camParam", []))
                    lidar_count = len(config.get("lidarParam", []))
                    if cam_count > 0 or lidar_count > 0:
                        source = "db3"
                        logger.info("[标定] db3 读取成功: carId=%s, cameras=%d, lidars=%d",
                                    config.get("carId"), cam_count, lidar_count)
                    else:
                        config = None
                        logger.info("[标定] db3 /sensorparam 数据不完整 (无 cam/lidar 参数)")
            else:
                conn.close()
                logger.info("[标定] /sensorparam topic 无数据")
        else:
            conn.close()
            logger.info("[标定] db3 中未找到 /sensorparam topic")
    except Exception as e:
        logger.warning("[标定] db3 读取失败: %s", e)

    # ---- Step 2: 回退到 calib 目录 ----
    if config is None and calib_dir:
        logger.info("[标定] Step 2: 回退到 calib 目录")
        calib_path = Path(calib_dir)
        config_src = calib_path / "car_configs" / vehicle_id / "hardware_config.json"
        if config_src.exists():
            try:
                with open(config_src, "r", encoding="utf-8") as f:
                    config = json.load(f)
                source = f"calib:{vehicle_id}"
                logger.info("[标定] 从 calib 目录读取: %s", vehicle_id)
            except Exception as e:
                logger.warning("[标定] calib 读取失败: %s", e)
        else:
            logger.info("[标定] 未找到: car_configs/%s/hardware_config.json", vehicle_id)

    # ---- 保存 ----
    if config:
        config_path = cal_dir / "hardware_config.json"
        with open(config_path, "w", encoding="utf-8") as f:
            json.dump(config, f, ensure_ascii=False, indent=2)
        logger.info("[标定] 已保存: %s (来源: %s)", config_path, source)

        # 同时生成 meta.json 格式
        meta = hardware_config_to_meta(config)
        meta_path = output_dir / "meta.json"
        with open(meta_path, "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False, indent=2)
        logger.info("[标定] 已生成: %s", meta_path)

        return {"success": True, "source": source, "error": None}

    logger.warning("[标定] 未获取到有效标定数据")
    return {"success": False, "source": "none",
            "error": f"未找到标定数据 (vehicle={vehicle_id})"}


# ============================================================
# 传感器数据提取
# ============================================================

def discover_sensor_topics(db3_path: str) -> tuple:
    """从 db3 自动发现所有 lidar 和 image topic。

    :return: (lidar_topics, image_topics)  各自为 [(tid, name, type), ...]
    """
    conn = sqlite3.connect(db3_path)
    cur = conn.cursor()
    db_topics = cur.execute(
        "SELECT id, name, type, serialization_format FROM topics"
    ).fetchall()
    conn.close()

    lidar_topics = []
    image_topics = []
    for tid, name, msg_type, _ in db_topics:
        name_lower = name.lower()
        if "pointcloud" in name_lower:
            lidar_topics.append((tid, name, msg_type))
        elif "image_h265compressed" in name_lower or "image_compressed" in name_lower:
            image_topics.append((tid, name, msg_type))

    lidar_topics.sort(key=lambda x: x[1])
    image_topics.sort(key=lambda x: x[1])
    return lidar_topics, image_topics


_PCD_DTYPE_MAP = {
    1: ("I", 1), 2: ("B", 1), 3: ("h", 2), 4: ("H", 2),
    5: ("i", 4), 6: ("I", 4), 7: ("f", 4), 8: ("d", 8),
}


def _pointcloud2_to_pcd(msg, filepath: str):
    """将 ROS2 PointCloud2 消息写为 .pcd 二进制文件。"""
    import numpy as np
    fields, sizes, types, counts, fmt_chars = [], [], [], [], []
    for field in msg.fields:
        fields.append(field.name)
        fmt_char, byte_size = _PCD_DTYPE_MAP.get(field.datatype, ("f", 4))
        sizes.append(byte_size)
        types.append("I" if field.datatype in (1, 2, 3, 4, 5, 6) else "F")
        counts.append(field.count)
        for _ in range(field.count):
            fmt_chars.append(fmt_char)

    width, height = msg.width, msg.height
    num_points = width * height
    endian = ">" if msg.is_bigendian else "<"
    point_fmt = endian + "".join(fmt_chars)
    expected_size = struct.calcsize(point_fmt)

    with open(filepath, "wb") as f:
        header = (
            "# .PCD v.7 - Point Cloud Data file format\n"
            f"VERSION .7\nFIELDS {' '.join(fields)}\n"
            f"SIZE {' '.join(str(s) for s in sizes)}\n"
            f"TYPE {' '.join(types)}\nCOUNT {' '.join(str(c) for c in counts)}\n"
            f"WIDTH {width}\nHEIGHT {height}\nVIEWPOINT 0 0 0 1 0 0 0\n"
            f"POINTS {num_points}\nDATA binary\n"
        )
        f.write(header.encode())
        data = np.frombuffer(msg.data, dtype=np.uint8)
        if msg.point_step == expected_size:
            f.write(msg.data)
        else:
            for i in range(num_points):
                offset = i * msg.point_step
                f.write(data[offset:offset + expected_size].tobytes())


def extract_sensor_data(db3_path: str, output_dir: str,
                        lidar_topics: list = None,
                        image_topics: list = None,
                        max_count: int = 0) -> dict:
    """从 .db3 提取全部传感器消息，写入各自目录。

    文件名格式: {header_ns}.pcd / {header_ns}.h265 (纯纳秒时间戳)

    :param db3_path: .db3 文件路径
    :param output_dir: 输出目录
    :param lidar_topics: [(tid, name, type), ...]，None 则自动发现
    :param image_topics: [(tid, name, type), ...]，None 则自动发现
    :param max_count: 最大消息数 (0=不限)
    :return: {"lidar_topics": [...], "image_topics": [...],
              "main_lidar": str, "counts": {topic: int}} 或 None
    """
    output_dir = Path(output_dir)

    # 自动发现
    if lidar_topics is None or image_topics is None:
        auto_lidar, auto_image = discover_sensor_topics(db3_path)
        if lidar_topics is None:
            lidar_topics = auto_lidar
        if image_topics is None:
            image_topics = auto_image

    if not lidar_topics and not image_topics:
        logger.warning("db3 中未找到任何传感器 topic")
        return None

    typestore = setup_sensor_typestore()
    conn = sqlite3.connect(db3_path)
    cur = conn.cursor()

    # 构建 topic 映射
    db_topics = cur.execute(
        "SELECT id, name, type, serialization_format FROM topics"
    ).fetchall()
    name_to_info = {name: (tid, ttype) for tid, name, ttype, _ in db_topics}

    all_topics = lidar_topics + image_topics
    all_target_names = [name for _, name, _ in all_topics]
    topic_id_to_name = {}
    topic_ids = []
    for tname in all_target_names:
        if tname in name_to_info:
            tid, ttype = name_to_info[tname]
            topic_id_to_name[tid] = tname
            topic_ids.append(tid)

    if not topic_ids:
        conn.close()
        return None

    # 主 lidar (按名称排序取第一个)
    main_lidar = lidar_topics[0][1] if lidar_topics else ""
    logger.info("主 lidar: %s", main_lidar)
    logger.info("发现 %d 个 lidar topic: %s",
                len(lidar_topics), [t[1] for t in lidar_topics])
    logger.info("发现 %d 个 image topic: %s",
                len(image_topics), [t[1] for t in image_topics])

    # 创建输出目录
    lidar_name_set = {name for _, name, _ in lidar_topics}
    image_name_set = {name for _, name, _ in image_topics}
    sensor_dirs = {}
    for tid, name, msg_type in all_topics:
        dirname = topic_to_dirname(name)
        d = output_dir / dirname
        d.mkdir(parents=True, exist_ok=True)
        sensor_dirs[name] = d

    # 查询所有消息
    placeholders = ",".join("?" * len(topic_ids))
    query = (
        f"SELECT topic_id, timestamp, data FROM messages "
        f"WHERE topic_id IN ({placeholders}) ORDER BY timestamp ASC"
    )
    if max_count > 0:
        query += f" LIMIT {max_count}"

    messages = cur.execute(query, topic_ids).fetchall()
    logger.info("开始处理 %d 条传感器消息 ...", len(messages))

    counts = {name: 0 for name in all_target_names}
    error_count = 0

    for tid, ts, data in messages:
        tname = topic_id_to_name.get(tid)
        if tname is None:
            continue
        try:
            msg_type = name_to_info[tname][1]
            msg = typestore.deserialize_cdr(data, msg_type)
            counts[tname] += 1

            ts_sec = msg.header.stamp.sec
            ts_nsec = msg.header.stamp.nanosec
            header_ns = ts_sec * 1_000_000_000 + ts_nsec

            if tname in lidar_name_set:
                filename = f"{header_ns}.pcd"
                _pointcloud2_to_pcd(msg, str(sensor_dirs[tname] / filename))
            elif tname in image_name_set:
                filename = f"{header_ns}.h265"
                with open(sensor_dirs[tname] / filename, "wb") as f:
                    f.write(bytes(msg.data))
        except Exception as e:
            error_count += 1
            if error_count <= 3:
                logger.debug("处理传感器消息失败 (topic=%s, ts=%d): %s", tname, ts, e)

    conn.close()

    for name, count in counts.items():
        if count > 0:
            logger.info("  %s: %d 条消息", topic_to_dirname(name), count)
    if error_count > 0:
        logger.warning("传感器提取: %d 条消息处理失败", error_count)

    return {
        "lidar_topics": [t[1] for t in lidar_topics],
        "image_topics": [t[1] for t in image_topics],
        "main_lidar": main_lidar,
        "counts": counts,
    }


# ============================================================
# H265 解码
# ============================================================

def check_ffmpeg() -> bool:
    """检查 ffmpeg 是否可用"""
    return shutil.which("ffmpeg") is not None


def decode_h265_dir(h265_dir: Path, keep_h265: bool = False) -> int:
    """拼接目录下所有 .h265 为连续码流, ffmpeg 一次性解码为 JPG。

    :param h265_dir: 包含 .h265 文件的目录
    :param keep_h265: 是否保留原始 .h265 文件
    :return: 生成的 JPG 数量
    """
    h265_dir = Path(h265_dir)
    h265_files = sorted(f for f in h265_dir.glob("*.h265") if not f.name.startswith("_"))
    if not h265_files:
        return 0

    if not check_ffmpeg():
        logger.error("ffmpeg 未安装，无法解码 H265")
        return 0

    merged = h265_dir / "_merged.h265"
    logger.info("拼接 %d 个 H265 帧 ...", len(h265_files))
    with open(merged, "wb") as out:
        for f in h265_files:
            out.write(f.read_bytes())

    pattern = str(h265_dir / "_frame_%06d.jpg")
    cmd = ["ffmpeg", "-f", "hevc", "-i", str(merged),
           "-v", "error", "-q:v", "10", "-f", "image2", pattern]

    logger.info("ffmpeg 解码中 ...")
    result = subprocess.run(cmd, capture_output=True, timeout=600)
    merged.unlink(missing_ok=True)

    if result.returncode != 0:
        logger.error("ffmpeg 失败: %s", result.stderr.decode()[:500])
        return 0

    out_files = sorted(h265_dir.glob("_frame_*.jpg"))
    count = 0
    for out_file, h265 in zip(out_files, h265_files):
        out_file.rename(h265_dir / (h265.stem + ".jpg"))
        count += 1

    if not keep_h265:
        for f in h265_files:
            f.unlink()

    logger.info("解码完成: %d 张 JPG -> %s", count, h265_dir)
    return count


# ============================================================
# 帧对齐匹配
# ============================================================

_FILENAME_RE = re.compile(r'^(\d+)\.')
DEFAULT_MATCH_WINDOW_MS = {"camera": 100, "lidar": 100}


def _extract_ts_ns(filename: str) -> int:
    """从文件名提取纳秒时间戳。"""
    m = _FILENAME_RE.match(filename)
    return int(m.group(1)) if m else 0


def _find_nearest(sorted_ts: list, target_ns: int, last_idx: int):
    """二分查找最近邻，保证消费单调递增。"""
    if not sorted_ts:
        return None, None
    idx = bisect_left(sorted_ts, target_ns)
    candidates = []
    for ci in (idx - 1, idx):
        if ci <= last_idx:
            continue
        if 0 <= ci < len(sorted_ts):
            candidates.append((sorted_ts[ci], ci))
    if not candidates:
        return None, None
    return min(candidates, key=lambda x: abs(x[0] - target_ns))


def match_sensor_frames(task_dir: str,
                        main_lidar_topic: str,
                        lidar_topics: list,
                        image_topics: list,
                        loc_dir: str = "",
                        match_window_ms: dict = None) -> tuple:
    """以主 lidar PCD 时间戳为锚点，匹配各传感器 + 定位最近邻文件。

    :param task_dir: 数据目录 (含各传感器子目录)
    :param main_lidar_topic: 主 lidar topic 名称
    :param lidar_topics: lidar topic 名称列表
    :param image_topics: image topic 名称列表
    :param loc_dir: localization 目录路径 (可选)
    :param match_window_ms: {"camera": ms, "lidar": ms} 匹配窗口
    :return: (frame_count, frames_list)
    """
    task_dir = Path(task_dir)
    if match_window_ms is None:
        match_window_ms = DEFAULT_MATCH_WINDOW_MS

    main_dirname = topic_to_dirname(main_lidar_topic)
    main_lidar_dir = task_dir / main_dirname
    if not main_lidar_dir.is_dir():
        logger.error("主 lidar 目录不存在: %s", main_lidar_dir)
        return 0, []

    all_topics = lidar_topics + image_topics

    # 加载各传感器文件列表 + 时间戳
    sensor_data = {}
    for topic in all_topics:
        dirname = topic_to_dirname(topic)
        sensor_dir = task_dir / dirname
        if not sensor_dir.is_dir():
            continue
        if topic in lidar_topics:
            files = sorted(sensor_dir.glob("*.pcd"))
        else:
            files = sorted(sensor_dir.glob("*.jpg"))
        if not files:
            logger.warning("传感器 %s: 无文件", dirname)
            continue
        ts_file_pairs = [(f.name, _extract_ts_ns(f.name)) for f in files]
        ts_file_pairs.sort(key=lambda x: x[1])
        sensor_data[topic] = ts_file_pairs

    if main_lidar_topic not in sensor_data:
        logger.error("主 lidar 无 PCD 文件")
        return 0, []

    # 加载 localization 文件时间戳
    loc_ts_files = []
    if loc_dir:
        loc_path = Path(loc_dir)
        if loc_path.is_dir():
            for f in sorted(loc_path.glob("*.json")):
                ts = _extract_ts_ns(f.name)
                if ts > 0:
                    loc_ts_files.append((ts, f.name))
            loc_ts_files.sort(key=lambda x: x[0])
    loc_ts_list = [ts for ts, _ in loc_ts_files]
    loc_last_idx = -1

    main_ts_list = [ts for _, ts in sensor_data[main_lidar_topic]]
    main_files = [fn for fn, _ in sensor_data[main_lidar_topic]]
    other_topics = [t for t in all_topics if t != main_lidar_topic]
    other_sensors = {t: [ts for _, ts in sensor_data[t]] for t in other_topics
                     if t in sensor_data}

    # 匹配半径 (纳秒)
    radius_ns = {}
    for topic in other_topics:
        stype = "lidar" if topic in lidar_topics else "camera"
        width = match_window_ms.get(stype, 100)
        radius_ns[topic] = int(width * 1_000_000 / 2)
    loc_radius_ns = int(match_window_ms.get("localization", 100) * 1_000_000 / 2)

    last_used_idx = {t: -1 for t in other_topics}
    match_count = {t: 0 for t in other_topics}
    miss_count = {t: 0 for t in other_topics}

    frames_dir = task_dir / "frames"
    frames_dir.mkdir(parents=True, exist_ok=True)

    expected_sensors = len(all_topics) + (1 if loc_ts_list else 0)
    complete_count = 0
    frame_count = 0
    frames_list = []

    for anchor_idx, anchor_ns in enumerate(main_ts_list):
        frame_sensors = {}
        main_key = topic_to_sensor_key(main_lidar_topic)
        frame_sensors[main_key] = f"{main_dirname}/{main_files[anchor_idx]}"

        # 匹配 localization
        if loc_ts_list:
            loc_nearest_ts, loc_nearest_idx = _find_nearest(
                loc_ts_list, anchor_ns, loc_last_idx)
            if loc_nearest_ts is not None and abs(loc_nearest_ts - anchor_ns) <= loc_radius_ns:
                loc_last_idx = loc_nearest_idx
                frame_sensors["localization"] = loc_ts_files[loc_nearest_idx][1]

        # 匹配其他传感器
        for topic in other_topics:
            if topic not in other_sensors:
                continue
            ts_list = other_sensors[topic]
            nearest_ts, nearest_idx = _find_nearest(
                ts_list, anchor_ns, last_used_idx[topic])

            if nearest_ts is None or abs(nearest_ts - anchor_ns) > radius_ns[topic]:
                miss_count[topic] += 1
                continue

            last_used_idx[topic] = nearest_idx
            match_count[topic] += 1
            sensor_key = topic_to_sensor_key(topic)
            dirname = topic_to_dirname(topic)
            matched_file = sensor_data[topic][nearest_idx][0]
            frame_sensors[sensor_key] = f"{dirname}/{matched_file}"

        frame_count += 1
        is_complete = len(frame_sensors) >= expected_sensors
        if is_complete:
            complete_count += 1

        # 写单帧 JSON
        frame_json = {
            "main_sensor": main_key,
            "sensors": frame_sensors,
            "complete": is_complete,
        }
        with open(frames_dir / f"{anchor_ns}.json", "w") as f:
            json.dump(frame_json, f, indent=4)

        anchor_sec = anchor_ns // 1_000_000_000
        anchor_nsec = anchor_ns % 1_000_000_000
        frame_entry = {
            "frame_index": frame_count,
            "timestamp": {"sec": anchor_sec, "nanosec": anchor_nsec},
            "frame_json": f"frames/{anchor_ns}.json",
            "sensors": frame_sensors,
            "complete": is_complete,
        }
        frames_list.append(frame_entry)

        if frame_count % 100 == 0:
            logger.info("  已匹配 %d 帧 ...", frame_count)

    # 传感器覆盖率
    sensor_coverage = {}
    for topic in all_topics:
        dirname = topic_to_dirname(topic)
        if topic == main_lidar_topic:
            sensor_coverage[dirname] = {"matched": frame_count, "missed": 0, "rate": 1.0}
        elif topic in match_count:
            m = match_count[topic]
            mi = miss_count[topic]
            rate = round(m / frame_count, 4) if frame_count > 0 else 0
            sensor_coverage[dirname] = {"matched": m, "missed": mi, "rate": rate}

    # 汇总 JSON
    summary = {
        "total_anchors": len(main_ts_list),
        "total_frames": frame_count,
        "complete_frames": complete_count,
        "incomplete_frames": frame_count - complete_count,
        "match_rate": round(frame_count / len(main_ts_list), 4) if main_ts_list else 0,
        "complete_rate": round(complete_count / frame_count, 4) if frame_count > 0 else 0,
        "lidar_topics": lidar_topics,
        "image_topics": image_topics,
        "main_lidar": main_lidar_topic,
        "match_window_ms": match_window_ms,
        "sensor_coverage": sensor_coverage,
    }
    with open(task_dir / "match_summary.json", "w") as f:
        json.dump(summary, f, indent=2, ensure_ascii=False)

    logger.info("帧匹配完成: %d 帧 (锚点 %d), 完整: %d",
                frame_count, len(main_ts_list), complete_count)

    return frame_count, frames_list


# ============================================================
# 批量处理
# ============================================================

def collect_db3_files(input_path: Path) -> list:
    """收集输入路径下的所有 db3 文件（排除切片文件）"""
    if input_path.is_file():
        return [input_path] if input_path.suffix == ".db3" else []
    # 排除 _slice_data_ 切片文件，只取原始 db3
    return sorted(f for f in input_path.rglob("*.db3")
                  if "_slice_data_" not in f.stem)


def process_single(db3_path: Path, output_root: Path,
                    topic_hint: str = "",
                    max_frames: int = 0,
                    skip_sensors: bool = False,
                    skip_decode: bool = False,
                    main_lidar_hint: str = "",
                    slice_sec: int = 30,
                    dataset_name: str = "") -> dict:
    """处理单个 db3 文件：切片 → 提取定位 + 传感器 + 帧匹配

    :param dataset_name: 指定输出目录名，不指定则用 db3 文件名
    """
    original_db3 = db3_path
    slice_start_ns = 0
    slice_end_ns = 0

    process_start = time.time()

    # Step 0: 切片（默认开启）
    if slice_sec > 0:
        logger.info("[Step 0] 开始切片 (%ds)...", slice_sec)
        t0 = time.time()
        sliced_path, slice_start_ns, slice_end_ns = slice_db3_30s(str(db3_path), interval_sec=slice_sec)
        db3_path = Path(sliced_path)
        if db3_path != original_db3:
            logger.info("[Step 0] 切片完成: %s (%.1fs)", db3_path.name, time.time() - t0)

    if not dataset_name:
        dataset_name = db3_path.stem
    dataset_dir = output_root / dataset_name

    logger.info("=" * 60)
    logger.info("处理: %s", db3_path.name)
    logger.info("输出: %s", dataset_dir)
    logger.info("=" * 60)

    result = {"db3_path": str(db3_path), "output_dir": str(dataset_dir),
              "slice_start_ns": slice_start_ns, "slice_end_ns": slice_end_ns}

    # Step 1: 提取定位数据
    logger.info("[Step 1] 开始提取定位数据...")
    t0 = time.time()
    loc_result = extract_localization(str(db3_path), str(dataset_dir),
                                      max_frames=max_frames,
                                      topic_hint=topic_hint)
    result.update(loc_result)
    if loc_result["error"]:
        logger.error("定位提取失败: %s", loc_result["error"])
        return result

    logger.info("[Step 1] 定位提取完成: %d 帧 (%.1fs)", loc_result["frame_count"], time.time() - t0)

    # Step 2: 传感器数据提取
    if skip_sensors:
        logger.info("跳过传感器提取 (--skip-sensors)")
        return result

    logger.info("[Step 2] 开始提取传感器数据...")
    t0 = time.time()
    lidar_topics, image_topics = discover_sensor_topics(str(db3_path))
    if not lidar_topics and not image_topics:
        logger.warning("未发现传感器 topic，跳过")
        return result

    sensor_max = max_frames * 20 if max_frames > 0 else 0  # 传感器频率更高，给更多余量
    sensor_result = extract_sensor_data(
        str(db3_path), str(dataset_dir),
        lidar_topics=lidar_topics, image_topics=image_topics,
        max_count=sensor_max,
    )
    if sensor_result is None:
        logger.warning("传感器提取无结果")
        return result

    result["sensor_counts"] = sensor_result["counts"]
    result["lidar_topics"] = sensor_result["lidar_topics"]
    result["image_topics"] = sensor_result["image_topics"]

    main_lidar = main_lidar_hint or sensor_result["main_lidar"]
    if main_lidar not in sensor_result["lidar_topics"]:
        logger.warning("指定的主 lidar %s 不在发现列表中，使用默认: %s",
                       main_lidar_hint, sensor_result["main_lidar"])
        main_lidar = sensor_result["main_lidar"]

    logger.info("[Step 2] 传感器提取完成 (%.1fs)", time.time() - t0)

    # Step 3: H265 -> JPG 解码
    image_topic_names = sensor_result["image_topics"]
    if not skip_decode and image_topic_names:
        logger.info("[Step 3] 开始 H265 解码...")
        t0 = time.time()
        if not check_ffmpeg():
            logger.error("ffmpeg 未安装，跳过 H265 解码（原始 .h265 文件已保留）")
        else:
            for topic_name in image_topic_names:
                dirname = topic_to_dirname(topic_name)
                cam_dir = dataset_dir / dirname
                if cam_dir.is_dir():
                    decode_h265_dir(cam_dir)
            logger.info("[Step 3] H265 解码完成 (%.1fs)", time.time() - t0)
    elif skip_decode:
        logger.info("跳过 H265 解码 (--skip-decode)")

    # Step 4: 帧匹配（覆盖 localization-only 的 frames/）
    logger.info("[Step 4] 开始帧匹配...")
    t0 = time.time()
    loc_dir = str(dataset_dir / "localization")
    match_count, _ = match_sensor_frames(
        str(dataset_dir), main_lidar,
        sensor_result["lidar_topics"], sensor_result["image_topics"],
        loc_dir=loc_dir,
    )
    result["sensor_frame_count"] = match_count
    logger.info("[Step 4] 帧匹配完成: %d 帧 (%.1fs)", match_count, time.time() - t0)

    # 清理 localization-only 的旧 frames（已被传感器匹配版本覆盖）
    frames_dir = dataset_dir / "frames"
    for old_frame in frames_dir.glob("*.json"):
        try:
            with open(old_frame) as f:
                data = json.load(f)
            if "main_sensor" not in data:
                old_frame.unlink()
        except Exception:
            pass

    # 写汇总 JSON
    summary_path = dataset_dir / "extract_summary.json"
    with open(summary_path, "w") as f:
        json.dump(result, f, indent=2, ensure_ascii=False, default=str)

    total_elapsed = time.time() - process_start
    logger.info("=" * 60)
    logger.info("处理完成: %d 帧 (含传感器匹配 %d 帧), 总耗时 %.1fs",
                result.get("frame_count", 0), match_count, total_elapsed)
    logger.info("=" * 60)
    return result


def run_prepare(args):
    """数据准备阶段"""
    input_path = Path(args.input)
    output_root = Path(args.output)
    output_root.mkdir(parents=True, exist_ok=True)

    db3_files = collect_db3_files(input_path)
    if not db3_files:
        logger.error("未找到 .db3 文件: %s", input_path)
        sys.exit(1)

    logger.info("找到 %d 个 .db3 文件", len(db3_files))

    results = []
    for db3_path in db3_files:
        result = process_single(
            db3_path, output_root,
            topic_hint=args.topic,
            max_frames=args.max_frames,
            skip_sensors=args.skip_sensors,
            skip_decode=args.skip_decode,
            main_lidar_hint=args.main_lidar,
            slice_sec=0 if args.no_slice else args.slice_sec,
        )
        results.append(result)

    # 统计
    success = sum(1 for r in results if not r.get("error"))
    failed = sum(1 for r in results if r.get("error"))
    total_frames = sum(r.get("frame_count", 0) for r in results)
    total_sensor = sum(r.get("sensor_frame_count", 0) for r in results)

    logger.info("")
    logger.info("=" * 60)
    logger.info("数据准备完成!")
    logger.info("  总计: %d 个 db3", len(results))
    logger.info("  成功: %d, 失败: %d", success, failed)
    logger.info("  定位帧数: %d", total_frames)
    if not args.skip_sensors:
        logger.info("  传感器匹配帧数: %d", total_sensor)
    logger.info("  输出目录: %s", output_root)

    return results, output_root


# ============================================================
# CLI
# ============================================================

def parse_args():
    parser = argparse.ArgumentParser(
        description="从 db3 提取定位 + 传感器数据，生成 NN-Map-Local 期望的目录结构",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
示例:
  # 提取定位 + 传感器数据
  python3 prepare_data.py --input bag.db3 --output ./prepared

  # 只提取定位，跳过传感器
  python3 prepare_data.py --input bag.db3 --output ./prepared --skip-sensors

  # 提取但不解码 H265（保留原始 .h265 文件）
  python3 prepare_data.py --input bag.db3 --output ./prepared --skip-decode

  # 批量处理
  python3 prepare_data.py --input /path/to/bags/ --output ./prepared
        """,
    )
    parser.add_argument("--input", required=True,
                        help=".db3 文件路径或包含 db3 的目录")
    parser.add_argument("--output", required=True,
                        help="输出根目录")
    parser.add_argument("--topic", default="/localization/output",
                        help="定位 topic 名称 (默认: /localization/output)")
    parser.add_argument("--max-frames", type=int, default=0,
                        help="每个 db3 最大提取帧数 (0=不限)")
    parser.add_argument("--skip-sensors", action="store_true",
                        help="只提取定位，跳过传感器数据")
    parser.add_argument("--skip-decode", action="store_true",
                        help="跳过 H265 解码（保留 .h265 原始文件）")
    parser.add_argument("--main-lidar", default="",
                        help="指定主 lidar topic（用于帧匹配锚点，默认自动选择）")
    parser.add_argument("--no-slice", action="store_true",
                        help="跳过 30s 切片，直接解析原始 db3")
    parser.add_argument("--slice-sec", type=int, default=30,
                        help="切片时间窗口（秒，默认 30）")
    parser.add_argument("--num-work", type=int, default=0,
                        help="并行处理线程数")
    parser.add_argument("--msg-def-dir", nargs="*",
                        help="[已废弃] 不再需要，类型定义从 db3 内嵌加载")
    parser.add_argument("--list-topics", action="store_true",
                        help="列出 db3 中所有 topic (用于排查)")
    parser.add_argument("--log-level", default="INFO",
                        choices=["DEBUG", "INFO", "WARNING", "ERROR"])
    return parser.parse_args()


def main():
    args = parse_args()
    logging.basicConfig(
        level=getattr(logging, args.log_level),
        format="%(asctime)s [%(levelname)s] %(message)s",
        datefmt="%H:%M:%S",
    )

    # --list-topics 模式: 只列出 topic（含传感器标记）
    if args.list_topics:
        input_path = Path(args.input)
        db3_files = collect_db3_files(input_path)
        for db3_path in db3_files[:3]:  # 最多列前 3 个
            list_topics(str(db3_path))
            # 额外显示发现的传感器 topic
            lidar_topics, image_topics = discover_sensor_topics(str(db3_path))
            if lidar_topics or image_topics:
                print(f"\n发现的传感器 topic:")
                for tid, name, msg_type in lidar_topics:
                    print(f"  [LIDAR]  {name} ({msg_type})")
                for tid, name, msg_type in image_topics:
                    print(f"  [CAMERA] {name} ({msg_type})")
            else:
                print(f"\n未发现传感器 topic")
        return

    # Step 1: 数据准备
    results, output_root = run_prepare(args)


if __name__ == "__main__":
    main()
