#!/usr/bin/env python3
"""数据下载 + BEV clip 生成适配层。

新流程（不再处理 db3）：
1. 探测 BOS 目录一级子目录，按两种情况下载：
   - 情况 1（子目录含 ins_data_bev / localization_bev / localization_v2_bev）：下载
     calibration / front_wide_camera / ins_data_bev / localization_bev /
     localization_v2_bev / ins_data / localization / localization_v2 / frames，
     直接对已有 BEV 全图切分 clip
   - 情况 2（不含 BEV 目录）：下载 front_long_lidar / frames / calibration /
     front_wide_camera / ins_data / localization / localization_v2，先生成两套
     BEV 全图，再切分 clip
2. 基于位姿轨迹按 200m 生成 clip 窗口
3. 按地理参考 (全图元数据 JSON / clips_manifest georef / 绿十字锚点回退)
   从 BEV 整图 PNG 裁剪出每个 clip 的 BEV 底图

数据布局（以 ins_data_bev 是否存在区分新旧）：
- 新数据（含 ins_data_bev）：ins 位姿在 ins_data/、localization 位姿在
  localization/，两套全图目录为 ins_data_bev / localization_bev
- 历史数据（无 ins_data_bev）：ins 位姿在 localization/、localization 位姿在
  localization_v2/，两套全图目录为 localization_bev / localization_v2_bev

bev_mapping/gen_clip 均为本地模块。
"""
from __future__ import annotations

import importlib
import json
import logging
import math
import os
import sys
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import cv2
import numpy as np

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# 常量
# ---------------------------------------------------------------------------

#: 情况 1：BOS 已含 BEV 全图目录时的下载清单（新旧布局子目录的并集，
#: 实际只下载存在的子目录）
SUBDIRS_WITH_BEV = (
    "calibration",
    "front_wide_camera",
    "ins_data_bev",
    "localization_bev",
    "localization_v2_bev",
    "ins_data",
    "localization",
    "localization_v2",
    "frames",
)

#: 情况 2：BOS 仅有原始数据时的下载清单（下载后本地生成 BEV 全图）
SUBDIRS_RAW = (
    "front_long_lidar",
    "frames",
    "calibration",
    "front_wide_camera",
    "ins_data",
    "localization",
    "localization_v2",
)

#: 兼容别名（默认下载清单 = 情况 1）
REQUIRED_SUBDIRS = SUBDIRS_WITH_BEV

#: BEV 全图目录（含任一则判定为情况 1）
BEV_SUBDIR_NAMES = ("ins_data_bev", "localization_bev", "localization_v2_bev")


def is_new_layout_subdirs(subdirs) -> bool:
    """按子目录集合判定数据布局：含 ins_data_bev / ins_data 即为新数据布局。"""
    return ("ins_data_bev" in subdirs) or ("ins_data" in subdirs)


def is_new_layout_root(prepared_root: Path) -> bool:
    """按本地数据集目录判定数据布局：含 ins_data_bev / ins_data 即为新数据布局。"""
    prepared_root = Path(prepared_root)
    return ((prepared_root / "ins_data_bev").is_dir()
            or (prepared_root / "ins_data").is_dir())

#: BEV PNG 默认分辨率（与上游 _render_bev_image 一致）
DEFAULT_BEV_METERS_PER_PIXEL = 0.10

#: 无 meta 时回退使用的 ego 绿十字颜色容差 (BGR)
_EGO_GREEN_BGR_LOW = np.array([0, 180, 0], dtype=np.uint8)
_EGO_GREEN_BGR_HIGH = np.array([90, 255, 90], dtype=np.uint8)

# ---------------------------------------------------------------------------
# 动态加载模块
# ---------------------------------------------------------------------------

_gen_clip_mod = None
_bev_mapping_mod = None


def ensure_4dlabel_on_path(project_root: str | Path) -> None:
    """将 4dlabel 项目根目录加入 sys.path（幂等）。"""
    root = str(Path(project_root).resolve())
    if root not in sys.path:
        sys.path.insert(0, root)


def get_gen_clip(project_root: str | Path):
    """动态 import 并返回 gen_clip 模块。"""
    global _gen_clip_mod
    if _gen_clip_mod is not None:
        return _gen_clip_mod
    ensure_4dlabel_on_path(project_root)
    _gen_clip_mod = importlib.import_module("gen_clip")
    return _gen_clip_mod


def get_bev_mapping(project_root: str | Path):
    """动态 import 并返回 bev_mapping 模块。"""
    global _bev_mapping_mod
    if _bev_mapping_mod is not None:
        return _bev_mapping_mod
    ensure_4dlabel_on_path(project_root)
    _bev_mapping_mod = importlib.import_module("bev_mapping")
    return _bev_mapping_mod


# ---------------------------------------------------------------------------
# BOS 目录下载
# ---------------------------------------------------------------------------


def _parse_bos_path(bos_path: str) -> tuple[str, str]:
    """解析 bos:/bucket/key 路径，返回 (bucket, prefix)。"""
    path = bos_path.strip()
    if path.startswith("bos:/"):
        path = path[5:]
    parts = path.strip("/").split("/", 1)
    if len(parts) < 2 or not parts[1]:
        raise ValueError(f"无效的 BOS 目录路径 (需要 bos:/bucket/prefix): {bos_path}")
    bucket = parts[0]
    prefix = parts[1]
    if not prefix.endswith("/"):
        prefix += "/"
    return bucket, prefix


def _create_bos_client():
    ak = os.environ.get("BOS_AK", "")
    sk = os.environ.get("BOS_SK", "")
    endpoint = os.environ.get("BOS_ENDPOINT", "bj.bcebos.com")
    if not ak or not sk:
        raise RuntimeError("BOS_AK 和 BOS_SK 环境变量未配置")

    from baidubce.bce_client_configuration import BceClientConfiguration
    from baidubce.auth.bce_credentials import BceCredentials
    from baidubce.services.bos.bos_client import BosClient

    config = BceClientConfiguration(BceCredentials(ak, sk), endpoint)
    return BosClient(config)


def _list_bos_objects(client, bucket: str, prefix: str, subdirs: tuple[str, ...]):
    """遍历 BOS 前缀下的对象，仅保留 subdirs 中子目录内的文件。

    返回 [(key, rel_path, size), ...]
    """
    objects = []
    subdir_prefixes = tuple(f"{prefix}{name}/" for name in subdirs)
    marker = ""
    while True:
        response = client.list_objects(bucket, prefix=prefix, marker=marker, max_keys=1000)
        for item in getattr(response, "contents", []) or []:
            key = item.key
            if key.endswith("/"):
                continue
            if not key.startswith(subdir_prefixes):
                continue
            rel_path = key[len(prefix):]
            objects.append((key, rel_path, int(getattr(item, "size", 0) or 0)))
        if not getattr(response, "is_truncated", False):
            break
        marker = getattr(response, "next_marker", "")
        if not marker:
            break
    return objects


def dataset_name_from_bos_path(bos_path: str) -> str:
    """取 BOS 目录前缀的最后一级作为数据集名称（消毒非法字符）。"""
    _, prefix = _parse_bos_path(bos_path)
    last = prefix.rstrip("/").rsplit("/", 1)[-1]
    name = "".join(ch if (ch.isalnum() or ch in "-_.") else "_" for ch in last)
    return name.strip("._") or ""


def _common_prefix_name(cp) -> str:
    """从 BOS common_prefixes 条目提取最后一级目录名。

    SDK 返回的条目可能是字符串，也可能是 {prefix: 'xxx/'} 形式的对象。
    """
    value = getattr(cp, "prefix", None)
    if value is None and isinstance(cp, dict):
        value = cp.get("prefix")
    if value is None:
        value = str(cp)
    return str(value).rstrip("/").rsplit("/", 1)[-1]


def list_bos_subdirs(bos_path: str) -> set[str]:
    """列举 BOS 目录前缀下的一级子目录名称集合（delimiter 分页遍历）。"""
    bucket, prefix = _parse_bos_path(bos_path)
    client = _create_bos_client()
    subdirs: set[str] = set()
    marker = ""
    while True:
        response = client.list_objects(
            bucket, prefix=prefix, marker=marker, delimiter="/", max_keys=1000,
        )
        for cp in getattr(response, "common_prefixes", []) or []:
            name = _common_prefix_name(cp)
            if name:
                subdirs.add(name)
        if not getattr(response, "is_truncated", False):
            break
        marker = getattr(response, "next_marker", "")
        if not marker:
            break
    return subdirs


def inspect_bos_dataset(bos_path: str) -> dict:
    """探测 BOS 目录并判定处理情况。

    返回 {"ok", "bucket", "prefix", "subdirs", "mode", "subdirs_to_download",
    "missing", "error"}：
      - mode=1: 子目录含 ins_data_bev / localization_bev / localization_v2_bev，
        直接下载 BEV 全图切 clip
      - mode=2: 仅有原始数据，下载后先生成全图再切 clip
    """
    result = {
        "ok": False, "bucket": "", "prefix": "", "subdirs": [],
        "mode": 1, "subdirs_to_download": SUBDIRS_WITH_BEV,
        "missing": [], "error": None,
    }
    try:
        bucket, prefix = _parse_bos_path(bos_path)
        result["bucket"], result["prefix"] = bucket, prefix
        subdirs = list_bos_subdirs(bos_path)
        if not subdirs:
            result["error"] = f"BOS 目录不存在或为空: bos:/{bucket}/{prefix}"
            return result
        result["subdirs"] = sorted(subdirs)

        has_bev = any(name in subdirs for name in BEV_SUBDIR_NAMES)
        if has_bev:
            result["mode"] = 1
            result["subdirs_to_download"] = SUBDIRS_WITH_BEV
        else:
            result["mode"] = 2
            result["subdirs_to_download"] = SUBDIRS_RAW

        result["missing"] = [name for name in result["subdirs_to_download"]
                             if name not in subdirs]
        # 只下载实际存在的子目录，避免空目录列举；暂不做必需子目录强校验，
        # 目录缺失由后续全图生成/切分步骤自行容错
        result["subdirs_to_download"] = tuple(
            name for name in result["subdirs_to_download"] if name in subdirs
        )
        result["ok"] = True
        return result
    except Exception as exc:  # noqa: BLE001
        result["error"] = str(exc)
        return result


def download_dataset_from_bos(
    bos_path: str,
    local_root: Path,
    subdirs: tuple[str, ...] = REQUIRED_SUBDIRS,
    progress_callback=None,
    max_workers: int = 8,
    cancel_check=None,
) -> dict:
    """从 BOS 目录前缀并行下载指定子目录，返回下载统计。

    :param bos_path: bos:/bucket/path/to/dataset 目录前缀
    :param local_root: 本地数据集根目录（子目录原样落到其下）
    :param progress_callback: callback(downloaded_bytes, total_bytes)
    :param cancel_check: 可选 callable，返回 True 时中止下载
    """
    bucket, prefix = _parse_bos_path(bos_path)
    local_root = Path(local_root)
    local_root.mkdir(parents=True, exist_ok=True)

    client = _create_bos_client()
    logger.info("列举 BOS 对象: bucket=%s prefix=%s", bucket, prefix)
    objects = _list_bos_objects(client, bucket, prefix, subdirs)
    if not objects:
        raise RuntimeError(
            f"BOS 前缀下未找到任何目标子目录文件: bos:/{bucket}/{prefix}\n"
            f"期望子目录: {', '.join(subdirs)}"
        )

    # 跳过已存在且大小一致的文件（断点续传友好）
    pending = []
    skipped = 0
    skipped_bytes = 0
    for key, rel_path, size in objects:
        local_file = local_root / rel_path
        if local_file.exists() and local_file.stat().st_size == size:
            skipped += 1
            skipped_bytes += size
            continue
        pending.append((key, rel_path, size))

    total_bytes = sum(size for _, _, size in objects)
    logger.info("BOS 对象: 共 %d 个 (%.1f MB)，待下载 %d 个，跳过已缓存 %d 个",
                len(objects), total_bytes / 1e6, len(pending), skipped)

    progress_lock = threading.Lock()
    # finished_bytes 以已缓存字节数为基线，保证进度条可到达 100%
    progress_state = {"finished_bytes": skipped_bytes, "partial": {}}  # partial: key -> 已下载字节

    def _report():
        if progress_callback is None or total_bytes <= 0:
            return
        with progress_lock:
            downloaded = progress_state["finished_bytes"] + sum(progress_state["partial"].values())
        progress_callback(downloaded, total_bytes)

    def _download_one(key: str, rel_path: str, size: int):
        local_file = local_root / rel_path
        local_file.parent.mkdir(parents=True, exist_ok=True)
        tmp_file = local_file.with_suffix(local_file.suffix + ".part")
        downloaded = 0
        try:
            response = client.get_object(bucket, key)
            body = getattr(response, "body", None)
            if body is None:
                client.get_object_to_file(bucket, key, str(local_file))
                downloaded = local_file.stat().st_size
            else:
                with open(tmp_file, "wb") as f:
                    for chunk in body:
                        if cancel_check is not None and cancel_check():
                            raise RuntimeError("任务已取消")
                        if chunk:
                            f.write(chunk)
                            downloaded += len(chunk)
                            with progress_lock:
                                progress_state["partial"][key] = downloaded
                os.replace(tmp_file, local_file)
            with progress_lock:
                progress_state["finished_bytes"] += downloaded
                progress_state["partial"].pop(key, None)
            _report()
        except Exception:
            tmp_file.unlink(missing_ok=True)
            raise
        return rel_path, size

    downloaded_count = 0
    errors = []
    if pending:
        with ThreadPoolExecutor(max_workers=max(1, int(max_workers)),
                                thread_name_prefix="bos-dl") as pool:
            futures = {pool.submit(_download_one, key, rel, size): rel
                       for key, rel, size in pending}
            for future in as_completed(futures):
                rel = futures[future]
                if cancel_check is not None and cancel_check():
                    raise RuntimeError("任务已取消")
                try:
                    future.result()
                    downloaded_count += 1
                except Exception as exc:
                    errors.append(f"{rel}: {exc}")
                    logger.error("下载失败: %s -> %s", rel, exc)

    if errors:
        raise RuntimeError(f"BOS 下载失败 {len(errors)} 个文件，例如: {errors[0]}")

    # 校验必需子目录均已就位（frames/ 必须存在，其余按需告警）
    missing = [name for name in subdirs if not (local_root / name).exists()]
    if "frames" in missing:
        raise RuntimeError(f"下载完成但缺少必需目录 frames/: {local_root}")
    for name in missing:
        logger.warning("子目录缺失（非致命）: %s", name)

    logger.info("下载完成: %d 个文件 (%.1f MB) -> %s",
                downloaded_count + skipped, total_bytes / 1e6, local_root)
    return {
        "total_objects": len(objects),
        "downloaded": downloaded_count,
        "skipped": skipped,
        "total_bytes": total_bytes,
        "missing_subdirs": missing,
    }


# ---------------------------------------------------------------------------
# 位姿加载
# ---------------------------------------------------------------------------


def _resolve_sensor_path(prepared_root: Path, sub_dir: Path, rel_value: str) -> Path | None:
    """按 frame JSON 中传感器字段的相对路径解析实际文件。"""
    if not rel_value:
        return None
    path = prepared_root / rel_value if "/" in rel_value else sub_dir / rel_value
    return path if path.exists() else None


def _camera_file_for_frame(prepared_root: Path, sensors: dict) -> str | None:
    camera_dir = prepared_root / "front_wide_camera"
    cam_rel = sensors.get("camera_front_wide_h265compressed") or sensors.get("front_wide_camera")
    cam_path = _resolve_sensor_path(prepared_root, camera_dir, cam_rel) if cam_rel else None
    return str(cam_path) if cam_path is not None else None


def load_localization_frame_poses(prepared_root: Path) -> list[dict]:
    """加载 localization_output 位姿（逐帧，与 frames/*.json 关联）。

    返回按帧序排列的记录：ts / x / y / z / roll / pitch / yaw /
    camera_file / frame_file。坐标系与 localization 输出一致 (x=north, y=east)。

    数据布局区分：
    - 新数据（含 ins_data/）：位姿在 localization/ 目录，frame sensors 键为 localization
    - 历史数据：位姿在 localization_v2/ 目录，frame sensors 键为 localization_v2
    """
    frames_dir = prepared_root / "frames"
    if not frames_dir.exists():
        return []
    new_layout = (prepared_root / "ins_data").is_dir()
    loc_dir_name = "localization" if new_layout else "localization_v2"
    loc_dir = prepared_root / loc_dir_name

    records = []
    for frame_file in sorted(frames_dir.glob("*.json")):
        try:
            frame = json.loads(frame_file.read_text())
        except (OSError, json.JSONDecodeError):
            continue
        sensors = frame.get("sensors", {})
        loc_path = _resolve_sensor_path(prepared_root, loc_dir, sensors.get(loc_dir_name, ""))
        if loc_path is None:
            continue
        try:
            loc = json.loads(loc_path.read_text())
            result = loc["local_localize_result"]
            pos = result["position"]
            euler = result["euler_ypr"]
        except (OSError, json.JSONDecodeError, KeyError, TypeError):
            continue
        records.append({
            "ts": int(frame_file.stem),
            "x": float(pos["x"]),
            "y": float(pos["y"]),
            "z": float(pos.get("z", 0.0) or 0.0),
            "roll": float(euler.get("z", 0.0)),
            "pitch": float(euler.get("y", 0.0)),
            "yaw": float(euler.get("x", 0.0)),
            "camera_file": _camera_file_for_frame(prepared_root, sensors),
            "frame_file": str(frame_file),
        })
    logger.info("%s 位姿: %d 帧", loc_dir_name, len(records))
    return records


def _iter_ins_pose_rows(ins_dir: Path):
    """逐条解析 ins 位姿记录，兼容两种 JSON 格式。

    - 新数据 ins_data/：扁平位姿 JSON（timestamp_ns/east/north/up/roll/pitch/yaw，
      ENU 坐标系，yaw=radians(heading) 罗盘航向约定）
    - 历史数据 localization/：转换位姿 JSON（timestamp_ns + local_localize_result，
      位置优先 map_position，yaw 为 euler_ypr.x）

    逐条产出 (ts, x, y, z, roll, pitch, yaw)，格式异常的文件跳过。
    """
    for jf in sorted(ins_dir.glob("*.json")):
        if jf.name == "origin.json":
            continue
        try:
            data = json.loads(jf.read_text())
            ts = int(data["timestamp_ns"])
            if "east" in data and "north" in data:
                yield (
                    ts,
                    float(data["east"]), float(data["north"]),
                    float(data.get("up", 0.0) or 0.0),
                    float(data.get("roll", 0.0) or 0.0),
                    float(data.get("pitch", 0.0) or 0.0),
                    float(data.get("yaw", 0.0) or 0.0),
                )
            else:
                euler = data["local_localize_result"]["euler_ypr"]
                pos = data.get("map_position") or data["local_localize_result"]["position"]
                yield (
                    ts,
                    float(pos["x"]), float(pos["y"]), float(pos.get("z", 0.0) or 0.0),
                    float(euler.get("z", 0.0)), float(euler.get("y", 0.0)), float(euler.get("x", 0.0)),
                )
        except (OSError, json.JSONDecodeError, KeyError, TypeError, ValueError):
            continue


def load_ins_pose_series(prepared_root: Path) -> dict | None:
    """加载 ins 位姿序列（与上游 _load_pose_json_dir/_prepare_pose_arrays 一致）。

    目录按数据布局选择：新数据优先 ins_data/，历史数据回退 localization/。
    yaw 按轨迹方向中位数校正偏移后解卷绕。
    返回 {"ts","x","y","z","roll","pitch","yaw"} numpy 数组字典。
    """
    ins_dir = prepared_root / "ins_data"
    if not ins_dir.is_dir():
        ins_dir = prepared_root / "localization"
    if not ins_dir.exists():
        return None

    rows = list(_iter_ins_pose_rows(ins_dir))
    if not rows:
        return None
    rows.sort(key=lambda r: r[0])

    ts = np.array([r[0] for r in rows], dtype=np.int64)
    x = np.array([r[1] for r in rows], dtype=np.float64)
    y = np.array([r[2] for r in rows], dtype=np.float64)
    z = np.array([r[3] for r in rows], dtype=np.float64)
    roll = np.array([r[4] for r in rows], dtype=np.float64)
    pitch = np.array([r[5] for r in rows], dtype=np.float64)
    yaw_ins = np.array([r[6] for r in rows], dtype=np.float64)

    # yaw 对齐: ins heading 与位置轨迹方向存在固定偏移，用中位数估计后校正
    yaw = yaw_ins.copy()
    if len(x) > 1:
        yaw_traj = np.arctan2(np.diff(y), np.diff(x))
        diff = np.arctan2(np.sin(yaw_traj - yaw_ins[1:]), np.cos(yaw_traj - yaw_ins[1:]))
        offset = float(np.median(diff))
        yaw = np.arctan2(np.sin(yaw_ins + offset), np.cos(yaw_ins + offset))

    # 解卷绕
    for arr in (roll, pitch, yaw):
        diffs = np.diff(arr)
        jumps = np.where(np.abs(diffs) > math.pi)[0]
        for j in jumps:
            arr[j + 1:] -= np.sign(diffs[j]) * 2 * math.pi

    logger.info("%s/ ins 位姿: %d 条", ins_dir.name, len(rows))
    return {"ts": ts, "x": x, "y": y, "z": z, "roll": roll, "pitch": pitch, "yaw": yaw}


def interpolate_ins_pose(series: dict, target_ns: int, max_delta_ns: int = 200_000_000) -> dict | None:
    """在 ins 位姿序列中按时间戳线性插值。"""
    ts = series["ts"]
    idx = int(np.searchsorted(ts, target_ns))
    if idx == 0:
        if len(ts) == 0 or abs(int(ts[0]) - int(target_ns)) > max_delta_ns:
            return None
        left = right = 0
        alpha = 0.0
    elif idx >= len(ts):
        if abs(int(ts[-1]) - int(target_ns)) > max_delta_ns:
            return None
        left = right = len(ts) - 1
        alpha = 0.0
    else:
        left = idx - 1
        right = idx
        dt = int(ts[right]) - int(ts[left])
        alpha = (int(target_ns) - int(ts[left])) / dt if dt > 0 else 0.0

    def lerp(key):
        arr = series[key]
        return float(arr[left] * (1.0 - alpha) + arr[right] * alpha)

    return {key: lerp(key) for key in ("x", "y", "z", "roll", "pitch", "yaw")}


def interpolate_ins_frame_poses(prepared_root: Path, series: dict) -> list[dict]:
    """将 ins 位姿序列插值到 frames/*.json 的每一帧。"""
    frames_dir = prepared_root / "frames"
    if not frames_dir.exists():
        return []
    records = []
    for frame_file in sorted(frames_dir.glob("*.json")):
        try:
            ts = int(frame_file.stem)
        except ValueError:
            continue
        pose = interpolate_ins_pose(series, ts)
        if pose is None:
            continue
        try:
            sensors = json.loads(frame_file.read_text()).get("sensors", {})
        except (OSError, json.JSONDecodeError):
            sensors = {}
        records.append({
            "ts": ts,
            **pose,
            "camera_file": _camera_file_for_frame(prepared_root, sensors),
            "frame_file": str(frame_file),
        })
    logger.info("ins 插值帧位姿: %d 帧", len(records))
    return records


# ---------------------------------------------------------------------------
# BEV 地理参考
# ---------------------------------------------------------------------------


def _find_bev_png(bev_dir: Path) -> Path | None:
    if not bev_dir.is_dir():
        return None
    # 新命名 full_{dir}.png 优先, 兼容旧版 bev_rgb.png
    preferred = bev_dir / f"full_{bev_dir.name}.png"
    if preferred.exists():
        return preferred
    preferred = bev_dir / "bev_rgb.png"
    if preferred.exists():
        return preferred
    for candidate in sorted(bev_dir.glob("*.png")):
        if not candidate.name.endswith(".meta.json"):
            return candidate
    return None


def load_bev_georef(png_path: Path, origin_xy: tuple[float, float] | None = None) -> dict | None:
    """读取 BEV 地理参考。

    优先级：
    1. PNG 旁的新格式全图元数据 <stem>.json（含 canvas + aligned_map_to_world，
       由上游全图生成流程产出；全图世界坐标相对首帧，需 origin_xy 还原绝对系）
    2. BEV 目录下的 clips_manifest.json (full_map_views.<source>.georef)
    3. PNG 旁的 <stem>.meta.json
    """
    meta_v2_path = png_path.with_name(png_path.stem + ".json")
    if meta_v2_path.exists() and origin_xy is not None:
        try:
            meta_v2 = json.loads(meta_v2_path.read_text())
            canvas = meta_v2["canvas"]
            am2w = meta_v2["aligned_map_to_world"]
            rotation = np.asarray(am2w["rotation"], dtype=np.float64)
            mpp = float(canvas["meters_per_pixel"])
            cropped_height = int(canvas["cropped_height"])
            yaw0 = -float(math.atan2(rotation[1, 0], rotation[0, 0]))
            return {
                "source": "full_map_meta",
                "origin_x": float(origin_xy[0]),
                "origin_y": float(origin_xy[1]),
                "yaw0": yaw0,
                "x_min": float(canvas["cropped_x_min"]),
                "y_min": float(canvas["cropped_y_max"]) - (cropped_height - 1) * mpp,
                "meters_per_pixel": mpp,
                "width": int(canvas["cropped_width"]),
                "height": cropped_height,
            }
        except (OSError, json.JSONDecodeError, KeyError, ValueError, TypeError, IndexError) as exc:
            logger.warning("全图元数据读取失败 (%s): %s", meta_v2_path, exc)

    manifest_path = png_path.parent / "clips_manifest.json"
    if manifest_path.exists():
        try:
            manifest = json.loads(manifest_path.read_text())
            views = manifest.get("full_map_views", {})
            georef_raw = None
            # 优先与目录同名的视图，其次取任意可用视图
            if png_path.parent.name in views:
                georef_raw = views[png_path.parent.name].get("georef")
            else:
                for view in views.values():
                    georef_raw = view.get("georef")
                    if georef_raw:
                        break
            if georef_raw:
                return {
                    "source": "clips_manifest",
                    "origin_x": float(georef_raw["origin_x"]),
                    "origin_y": float(georef_raw["origin_y"]),
                    "yaw0": float(georef_raw["yaw0"]),
                    "x_min": float(georef_raw["x_min"]),
                    "y_min": float(georef_raw["y_min"]),
                    "meters_per_pixel": float(georef_raw["meters_per_pixel"]),
                    "width": int(georef_raw["width"]),
                    "height": int(georef_raw["height"]),
                }
        except (OSError, json.JSONDecodeError, KeyError, ValueError, TypeError) as exc:
            logger.warning("BEV clips_manifest.json 读取失败 (%s): %s", manifest_path, exc)

    meta_path = png_path.with_name(png_path.stem + ".meta.json")
    if not meta_path.exists():
        return None
    try:
        meta = json.loads(meta_path.read_text())
        return {
            "source": "meta",
            "origin_x": float(meta["origin_x"]),
            "origin_y": float(meta["origin_y"]),
            "yaw0": float(meta["yaw0"]),
            "x_min": float(meta["x_min"]),
            "y_min": float(meta["y_min"]),
            "meters_per_pixel": float(meta["meters_per_pixel"]),
            "width": int(meta["width"]),
            "height": int(meta["height"]),
        }
    except (OSError, json.JSONDecodeError, KeyError, ValueError, TypeError) as exc:
        logger.warning("BEV meta 读取失败 (%s): %s", meta_path, exc)
        return None


def estimate_bev_georef_fallback(image: np.ndarray, origin_x: float, origin_y: float,
                                 yaw0: float) -> dict | None:
    """无 meta 时的回退方案：检测图上绿色 ego 十字作为 (0,0) 锚点。

    上游 _render_bev_image 在 aligned 坐标 (0,0) 处绘制绿色十字，
    配合默认分辨率 0.10 m/px 与轨迹首帧 yaw0/origin 可还原像素映射。
    """
    mask = cv2.inRange(image, _EGO_GREEN_BGR_LOW, _EGO_GREEN_BGR_HIGH)
    points = cv2.findNonZero(mask)
    if points is None or len(points) == 0:
        return None
    pts = points.reshape(-1, 2).astype(np.float64)
    # 绿十字是紧凑标记：过滤离群点（取距中位数 30px 内的点）
    median = np.median(pts, axis=0)
    keep = np.linalg.norm(pts - median, axis=1) <= 30.0
    pts = pts[keep]
    if len(pts) == 0:
        return None
    ego_col, ego_row = pts.mean(axis=0)
    mpp = DEFAULT_BEV_METERS_PER_PIXEL
    height, width = image.shape[:2]
    return {
        "source": "fallback",
        "origin_x": float(origin_x),
        "origin_y": float(origin_y),
        "yaw0": float(yaw0),
        "x_min": -float(ego_col) * mpp,
        "y_min": -(height - 1 - float(ego_row)) * mpp,
        "meters_per_pixel": mpp,
        "width": int(width),
        "height": int(height),
    }


def _world_to_png_matrix(georef: dict) -> np.ndarray:
    """世界坐标 (x,y) -> PNG 像素 (col,row) 的 3x3 齐次矩阵。"""
    yaw0 = georef["yaw0"]
    cos_y = math.cos(-yaw0)
    sin_y = math.sin(-yaw0)
    mpp = georef["meters_per_pixel"]
    height = georef["height"]

    align = np.array([
        [cos_y, -sin_y, -(cos_y * georef["origin_x"] - sin_y * georef["origin_y"])],
        [sin_y, cos_y, -(sin_y * georef["origin_x"] + cos_y * georef["origin_y"])],
        [0.0, 0.0, 1.0],
    ], dtype=np.float64)
    to_pixel = np.array([
        [1.0 / mpp, 0.0, -georef["x_min"] / mpp],
        [0.0, -1.0 / mpp, (height - 1) + georef["y_min"] / mpp],
        [0.0, 0.0, 1.0],
    ], dtype=np.float64)
    return to_pixel @ align


def crop_bev_clip(full_image: np.ndarray, world_to_png: np.ndarray, window: dict,
                  meters_per_pixel: float) -> np.ndarray:
    """从 BEV 整图裁剪单个 clip（旋转窗口），使用仿射重映射。"""
    width_px = max(1, int(round((window["u_max"] - window["u_min"]) / meters_per_pixel)))
    height_px = max(1, int(round((window["v_max"] - window["v_min"]) / meters_per_pixel)))

    rotation = np.asarray(window["rotation"], dtype=np.float64)
    origin_xy = np.asarray(window["origin_xy"], dtype=np.float64)

    # clip 像素 (c,r) -> 窗口局部米 (u,v): u = u_min + c*mpp, v = v_max - r*mpp
    px_to_local = np.array([
        [meters_per_pixel, 0.0, window["u_min"]],
        [0.0, -meters_per_pixel, window["v_max"]],
        [0.0, 0.0, 1.0],
    ], dtype=np.float64)
    # 局部 (u,v) -> 世界: world = origin + [u,v] @ rotation（行向量约定）
    local_to_world = np.eye(3, dtype=np.float64)
    local_to_world[:2, :2] = rotation.T
    local_to_world[:2, 2] = origin_xy

    clip_to_png = world_to_png @ local_to_world @ px_to_local
    # 用 remap 实现仿射重采样（warpAffine 在部分 OpenCV 版本对大平移量
    # 矩阵存在填充缺陷，会导致裁剪结果大面积黑块）
    cols, rows = np.meshgrid(
        np.arange(width_px, dtype=np.float32),
        np.arange(height_px, dtype=np.float32),
    )
    map_x = (clip_to_png[0, 0] * cols + clip_to_png[0, 1] * rows + clip_to_png[0, 2]).astype(np.float32)
    map_y = (clip_to_png[1, 0] * cols + clip_to_png[1, 1] * rows + clip_to_png[1, 2]).astype(np.float32)
    return cv2.remap(
        full_image,
        map_x,
        map_y,
        interpolation=cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=(0, 0, 0),
    )


# ---------------------------------------------------------------------------
# clip 生成主流程
# ---------------------------------------------------------------------------


def _build_source_frame_records(
    pose_records: list[dict],
    cumulative_distances: np.ndarray,
    windows: list,
    rotation_matrix_xyz,
) -> list:
    """为每个窗口填充 source_frames（使用真实位姿 yaw，不做差分覆盖）。"""
    frame_records = []
    for record in pose_records:
        world_rotation = rotation_matrix_xyz(record["roll"], record["pitch"], record["yaw"])
        frame_records.append({
            "ts": int(record["ts"]),
            "frame_file": record.get("frame_file"),
            "camera_file": record.get("camera_file"),
            "world_rotation": np.asarray(world_rotation, dtype=np.float64).tolist(),
            "world_translation": [float(record["x"]), float(record["y"]), float(record["z"])],
        })

    for window in windows:
        mask = ((cumulative_distances >= window["start_distance_meters"])
                & (cumulative_distances <= window["end_distance_meters"]))
        indices = np.nonzero(mask)[0]
        if len(indices) == 0 and frame_records:
            idx = int(np.searchsorted(cumulative_distances,
                                      window["center_distance_meters"]))
            idx = min(max(idx, 0), len(frame_records) - 1)
            indices = np.array([idx])
        window["source_frames"] = [frame_records[int(i)] for i in indices]
    return windows


POSE_SOURCES = ("localization", "ins_data")


def _build_ins_map_data(bev, prepared_root: Path) -> dict:
    """用 ins 位姿构造与 build_complete_map_data 同构的地图数据。

    bev_mapping.collect_poses 的 'ins' 分支读取 root/ins/ 目录（prepared
    数据中不存在，ins 位姿实际在 ins_data/（新数据）或 localization/（历史数据）），
    因此这里用 load_ins_pose_series + 逐帧插值构造位姿记录，并自带
    rotation_matrix（弧度欧角直接构造，避免 heading 度/弧度单位歧义）。
    """
    series = load_ins_pose_series(prepared_root)
    if series is None:
        raise RuntimeError("未找到 ins 位姿（ins_data/ 或 localization/）")
    frames_dir = prepared_root / "frames"
    if not frames_dir.exists():
        raise RuntimeError(f"frames 目录不存在: {frames_dir}")

    records = []
    for frame_file in sorted(frames_dir.glob("*.json")):
        try:
            ts = int(frame_file.stem)
        except ValueError:
            continue
        pose = interpolate_ins_pose(series, ts)
        if pose is None:
            continue
        try:
            sensors = json.loads(frame_file.read_text()).get("sensors", {})
        except (OSError, json.JSONDecodeError):
            sensors = {}
        pose_data = {
            "ts": ts,
            "lat": None,
            "lon": None,
            "height": pose["z"],
            "heading": math.degrees(pose["yaw"]),
            "pitch": pose["pitch"],
            "roll": pose["roll"],
            "rotation_matrix": bev.rotation_matrix_xyz(
                pose["roll"], pose["pitch"], pose["yaw"],
            ),
            "quaternion": None,
            "position_x": pose["x"],
            "position_y": pose["y"],
            "position_z": pose["z"],
        }
        records.append(bev.build_sensor_record(frame_file, prepared_root, sensors, pose_data))
    if not records:
        raise RuntimeError("无有效 ins 位姿帧")

    traj = bev.build_trajectory(records)
    render_targets = bev.get_render_targets(prepared_root)
    merged_point_sets, merged_lanelines = bev.merge_lidar_pointclouds_with_rgb(
        records, traj, prepared_root,
        max_frames=0, stride=1, point_size_limit=30000,
        front_only=False, min_z=-5.0, max_z=3.5,
        vehicle_min_z=-0.2, vehicle_max_z=2.8,
        voxel_size=0.12, density_cell_size=0.20,
        min_points_per_cell=2, render_targets=render_targets, workers=0,
    )
    logger.info("ins 位姿帧: %d", len(records))
    return {
        "root": prepared_root,
        "poses": records,
        "selected_poses": records,
        "traj": traj,
        "total": len(records),
        "frame_stride": 1,
        "render_targets": render_targets,
        "merged_point_sets": merged_point_sets,
        "merged_lanelines": merged_lanelines,
    }


def build_bev_full_maps(project_root: str | Path, prepared_root: Path) -> dict:
    """情况 2：从原始数据生成两套 BEV 全图（按数据布局决定目录命名）。

    ins 位姿叠帧 + localization_output 位姿叠帧，各自经
    gen_clip.render_full_map_image 输出到 {prepared_root}/{stem}/：
      full_{stem}.png + full_{stem}.json（全图元数据，
      含 canvas / aligned_map_to_world / aligned_trajectory / source_frames，
      供后续 run_gen_bev_clips 统一读取地理参考切分 clip）

    - 新数据（含 ins_data_bev / ins_data）：输出 ins_data_bev / localization_bev
    - 历史数据：输出 localization_bev / localization_v2_bev（与旧版一致）
    """
    bev = get_bev_mapping(project_root)
    gen = get_gen_clip(project_root)
    prepared_root = Path(prepared_root)

    new_layout = is_new_layout_root(prepared_root)
    # (输出目录, 位姿类型): ins=ins 位姿, loc_output=localization_output 位姿
    if new_layout:
        build_specs = (("ins_data_bev", "ins"), ("localization_bev", "loc_output"))
    else:
        build_specs = (("localization_bev", "ins"), ("localization_v2_bev", "loc_output"))

    built = {}
    for stem, pose_kind in build_specs:
        logger.info("[全图生成] %s ...", stem)
        try:
            if pose_kind == "loc_output":
                # 新数据 localization_output 位姿在 localization/ 目录，
                # 需覆盖 bev_mapping 默认的 localization_v2/ 目录
                map_data = bev.build_complete_map_data(
                    root=prepared_root, pose_source="localization_v2",
                    localization_dir_name="localization" if new_layout else None,
                    max_frames=0,
                )
            else:
                map_data = _build_ins_map_data(bev, prepared_root)
        except Exception as exc:  # noqa: BLE001
            logger.warning("[全图生成] %s 失败，跳过: %s", stem, exc)
            continue
        start_xy, rotation, aligned_traj_xy, _aligned_lanes = gen.build_aligned_lane_lines(map_data)
        merged = map_data["merged_point_sets"].get("rgb_bev")
        if merged is None or len(merged) == 0:
            logger.warning("[全图生成] %s 无有效叠帧点云，跳过", stem)
            continue

        out_dir = prepared_root / stem
        out_dir.mkdir(parents=True, exist_ok=True)
        aligned_points_xy = bev.align_world_xy(merged[:, :2], start_xy, rotation)
        aligned_points = np.concatenate([aligned_points_xy, merged[:, 2:6]], axis=1)
        full_png = out_dir / f"full_{stem}.png"
        full_map_view = gen.render_full_map_image(
            aligned_points, aligned_traj_xy, full_png, False,
        )

        traj = map_data["traj"]
        source_frames = []
        for index in range(map_data["total"]):
            pose = map_data["poses"][index]
            world_rotation, world_translation = bev.get_world_pose(traj, index)
            source_frames.append({
                "sampled_traj_index": int(index),
                "selected_pose_index": int(index),
                "frame_file": pose.get("frame_file"),
                "camera_file": pose.get("camera_file"),
                "ts": pose.get("ts"),
                "world_rotation": np.asarray(world_rotation, dtype=np.float64).tolist(),
                "world_translation": np.asarray(world_translation, dtype=np.float64).tolist(),
            })
        meta_payload = {
            "root": bev.make_path_relative(prepared_root, out_dir),
            "image_path": full_png.name,
            "meters_per_pixel": float(gen.BEV_METERS_PER_PIXEL),
            "canvas": full_map_view,
            "aligned_map_to_world": {
                "start_xy": [float(start_xy[0]), float(start_xy[1])],
                "rotation": np.asarray(rotation, dtype=np.float64).tolist(),
            },
            "aligned_trajectory": np.asarray(aligned_traj_xy, dtype=np.float64).tolist(),
            "source_frames": source_frames,
        }
        (out_dir / f"full_{stem}.json").write_text(
            json.dumps(meta_payload, ensure_ascii=False, indent=2),
        )
        built[stem] = str(full_png)
        logger.info("[全图生成] %s 完成: %s (%d 点, %d 帧)",
                    stem, full_png, len(merged), map_data["total"])

    if not built:
        raise RuntimeError("两套 BEV 全图生成均失败")
    return built


def _gen_clips_for_source(
    gen,
    bev,
    prepared_root: Path,
    clips_outdir: Path,
    source_name: str,
    pose_kind: str,
    clip_length_meters: float,
    clip_height_meters: float,
    clip_overlap_meters: float,
) -> dict | None:
    """为单个位姿来源切分 clip，返回切分结果字典；无可用全图返回 None。

    :param source_name: 来源名（对应 {source_name}_bev/ 全图目录与产物文件名前缀）
    :param pose_kind: 位姿类型，"ins"（ins 位姿）或 "loc_output"（localization_output 位姿），
        仅用于全图元数据缺 aligned_trajectory 时的本地位姿回退
    """
    png_path = _find_bev_png(prepared_root / f"{source_name}_bev")
    if png_path is None:
        return None
    image = cv2.imread(str(png_path), cv2.IMREAD_COLOR)
    if image is None:
        raise RuntimeError(f"BEV 全图读取失败: {png_path}")
    logger.info("切分位姿来源: %s (全图 %s)", source_name, png_path)

    meta_path = png_path.with_suffix(".json")
    if not meta_path.exists():
        raise RuntimeError(f"全图元数据缺失: {meta_path}（需与全图同名的 .json）")
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    am2w = meta.get("aligned_map_to_world", {})
    start_xy = list(am2w.get("start_xy", [0.0, 0.0]))
    am2w_rotation = am2w.get("rotation", [[1.0, 0.0], [0.0, 1.0]])
    canvas = meta.get("canvas") or {}
    aligned_trajectory = meta.get("aligned_trajectory") or []
    meta_frames = meta.get("source_frames") or []
    full_h, full_w = image.shape[:2]

    if len(aligned_trajectory) >= 2:
        traj_xy = np.asarray(aligned_trajectory, dtype=np.float64)[:, :2]
        frame_records = [
            {"sampled_traj_index": f.get("sampled_traj_index"),
             "selected_pose_index": f.get("selected_pose_index"),
             "frame_file": f.get("frame_file"),
             "ts": f.get("ts"), "lidar_file": f.get("lidar_file", ""),
             "camera_file": f.get("camera_file", ""),
             "world_translation": f.get("world_translation", [0.0, 0.0, 0.0]),
             "world_rotation": f.get("world_rotation", [])}
            for f in meta_frames
        ]
        logger.info("切分轨迹来源: 全图元数据 aligned_trajectory (%d 点)", len(traj_xy))
    else:
        # 回退：本地位姿自行对齐（与全图几何可能存在微小偏差）
        if pose_kind == "ins":
            series = load_ins_pose_series(prepared_root)
            if series is None:
                raise RuntimeError(f"{source_name} 未找到 ins 位姿，无法切分 clip")
            pose_records = interpolate_ins_frame_poses(prepared_root, series)
            if len(pose_records) < 2:
                raise RuntimeError(f"{source_name} ins 位姿不足，无法切分 clip")
        else:
            pose_records = load_localization_frame_poses(prepared_root)
            if len(pose_records) < 2:
                raise RuntimeError(f"{source_name} localization 位姿不足，无法切分 clip")
        logger.warning("全图元数据缺 aligned_trajectory，回退本地 %s 位姿切分", source_name)
        raw_xy = np.column_stack([
            np.array([r["x"] for r in pose_records], dtype=np.float64),
            np.array([r["y"] for r in pose_records], dtype=np.float64),
        ])
        start_xy = [float(raw_xy[0, 0]), float(raw_xy[0, 1])]
        direction = raw_xy[-1] - raw_xy[0]
        yaw = math.atan2(direction[1], direction[0]) if np.linalg.norm(direction) > 1e-6 else 0.0
        cy, sy = math.cos(-yaw), math.sin(-yaw)
        am2w_rotation = [[cy, -sy], [sy, cy]]
        rot = np.asarray(am2w_rotation, dtype=np.float64)
        traj_xy = (raw_xy - np.asarray(start_xy)) @ rot.T
        frame_records = [
            {"ts": r["ts"], "lidar_file": r.get("lidar_file", ""),
             "camera_file": r.get("camera_file", ""),
             "world_translation": [float(r["x"]) - start_xy[0],
                                   float(r["y"]) - start_xy[1],
                                   float(r.get("z", 0.0))],
             "world_rotation": bev.rotation_matrix_xyz(r["roll"], r["pitch"], r["yaw"]).tolist()}
            for r in pose_records
        ]

    meters_per_pixel = float(canvas.get("meters_per_pixel", 0.10))
    x_min_map = float(canvas.get("cropped_x_min", canvas.get("x_min", 0.0)))
    y_max_map = float(canvas.get("cropped_y_max", canvas.get("y_max", 0.0)))
    # 窗口在 aligned 系，georef 用恒等桥接即可复用 _world_to_png_matrix / crop_bev_clip
    georef = {
        "source": "full_map_meta",
        "origin_x": 0.0, "origin_y": 0.0, "yaw0": 0.0,
        "x_min": x_min_map,
        "y_min": y_max_map - (full_h - 1) * meters_per_pixel,
        "meters_per_pixel": meters_per_pixel,
        "width": int(full_w), "height": int(full_h),
    }
    world_to_png = _world_to_png_matrix(georef)

    windows, cumulative_distances = gen.build_clip_windows(
        traj_xy, clip_length_meters, clip_height_meters, clip_overlap_meters,
    )
    if not windows:
        raise RuntimeError(f"{source_name} 轨迹过短，无法生成 clip 窗口")
    # 窗口-帧关联：按累计里程掩码取帧（帧序与轨迹点一一对应）
    for window in windows:
        mask = ((cumulative_distances >= window["start_distance_meters"])
                & (cumulative_distances <= window["end_distance_meters"]))
        indices = np.nonzero(mask)[0]
        if len(indices) == 0 and frame_records:
            idx = int(np.searchsorted(cumulative_distances,
                                      window["center_distance_meters"]))
            idx = min(max(idx, 0), len(frame_records) - 1)
            indices = np.array([idx])
        window["source_frames"] = [
            frame_records[int(i)] for i in indices if int(i) < len(frame_records)
        ]
    logger.info("%s: %d 个 clip 窗口", source_name, len(windows))

    clip_entries = []
    for window in windows:
        clip_idx = int(window["clip_id"])
        clip_dir = clips_outdir / f"clip_{clip_idx:04d}"
        clip_dir.mkdir(parents=True, exist_ok=True)
        clip_image = crop_bev_clip(image, world_to_png, window, meters_per_pixel)
        cv2.imwrite(str(clip_dir / f"{source_name}_bev.png"), clip_image)

        payload = {
            "clip_id": clip_idx,
            "clip_length_meters": float(clip_length_meters),
            "clip_height_meters": float(clip_height_meters),
            "meters_per_pixel": meters_per_pixel,
            "pose_source": source_name,
            "clip_to_aligned_map": {
                "origin_xy": window["origin_xy"],
                "rotation": window["rotation"],
                "u_min": window["u_min"],
                "u_max": window["u_max"],
                "v_min": window["v_min"],
                "v_max": window["v_max"],
                "meters_per_pixel": meters_per_pixel,
            },
            "aligned_map_to_world": {
                "start_xy": start_xy,
                "rotation": am2w_rotation,
            },
            "source_frames": window["source_frames"],
            "lane_instances": [],
        }
        (clip_dir / f"{source_name}_lanes.json").write_text(
            json.dumps(payload, ensure_ascii=False, indent=2),
        )
        clip_entries.append({
            "clip_id": clip_idx,
            "directory": f"clip_{clip_idx:04d}",
            "pose_source": source_name,
            "origin_xy": window["origin_xy"],
            "rotation": window["rotation"],
            "u_min": window["u_min"],
            "u_max": window["u_max"],
            "v_min": window["v_min"],
            "v_max": window["v_max"],
            "start_distance_meters": window["start_distance_meters"],
            "end_distance_meters": window["end_distance_meters"],
            "center_distance_meters": window["center_distance_meters"],
            "source_frame_count": len(window["source_frames"]),
            "source_frames": window["source_frames"],
        })

    logger.info("%s 切分完成: %d 个 clip -> %s", source_name, len(clip_entries), clips_outdir)
    return {
        "source_name": source_name,
        "png_path": png_path,
        "georef": georef,
        "meters_per_pixel": meters_per_pixel,
        "clip_entries": clip_entries,
    }


def run_gen_bev_clips(
    project_root: str | Path,
    prepared_root: Path,
    clips_outdir: Path,
    clip_length_meters: float = 200.0,
    clip_height_meters: float = 100.0,
    clip_overlap_meters: float = 10.0,
) -> dict | None:
    """基于 BEV 全图切分 clip（与 test_lidar_merge 切分逻辑一致）。

    按数据布局支持两套位姿来源（行为一致）：
    - 新数据（含 ins_data_bev/）：ins_data / localization
    - 历史数据：localization / localization_v2
    两套全图都存在时分别切分，同一 clip 目录下同时产出
    {source}_bev.png / {source}_lanes.json：
      - 自动探测 prepared 下可用的全图目录，全图与同名元数据 json 配对；
      - 轨迹/逐帧位姿直接取全图元数据的 aligned_trajectory / source_frames，
        保证与全图几何严格一致；
      - 沿 aligned 轨迹切 200x100 窗口，底图从全图按窗口仿射裁剪；
      - lanes.json 的 world 为全图 aligned_map_to_world 定义的坐标系
        （首帧相对系），source_frames 位姿同系，投影链路自洽。
    全图保留在对应 bev 目录，clips 输出到 clips_outdir（不复制全图）。
    manifest 的 clips 按 clip_id 聚合（优先保留主来源条目）。
    """
    gen = get_gen_clip(project_root)
    bev = get_bev_mapping(project_root)

    prepared_root = Path(prepared_root)
    clips_outdir = Path(clips_outdir)
    clips_outdir.mkdir(parents=True, exist_ok=True)
    logger.info("开始生成 BEV clip: %s -> %s", prepared_root, clips_outdir)

    # 逐个位姿来源切分（按数据布局选择来源名与位姿类型）：
    # 新数据 ins_data(ins) / localization(loc_output)，
    # 历史数据 localization(ins) / localization_v2(loc_output)
    if is_new_layout_root(prepared_root):
        candidates = (("ins_data", "ins"), ("localization", "loc_output"))
    else:
        candidates = (("localization", "ins"), ("localization_v2", "loc_output"))
    results = []
    errors = []
    for candidate, pose_kind in candidates:
        try:
            result = _gen_clips_for_source(
                gen, bev, prepared_root, clips_outdir, candidate, pose_kind,
                clip_length_meters, clip_height_meters, clip_overlap_meters,
            )
        except Exception as exc:  # noqa: BLE001
            logger.warning("%s clip 切分失败，跳过: %s", candidate, exc)
            errors.append(f"{candidate}: {exc}")
            continue
        if result is not None:
            results.append(result)

    if not results:
        detail = f"（{'; '.join(errors)}）" if errors else ""
        logger.warning("BEV 全图目录下均无可用 BEV 全图%s，跳过 clip 切分", detail)
        return None

    # 主来源取首个成功的来源，manifest clips 按 clip_id 聚合
    primary = results[0]
    clips_by_id: dict[int, dict] = {}
    for result in results:
        for entry in result["clip_entries"]:
            clips_by_id.setdefault(int(entry["clip_id"]), entry)
    clip_entries = [clips_by_id[clip_id] for clip_id in sorted(clips_by_id)]

    manifest = {
        "root": bev.make_path_relative(prepared_root, clips_outdir),
        "pose_source": primary["source_name"],
        "pose_sources": [result["source_name"] for result in results],
        "bev_sources": [f"{result['source_name']}_bev" for result in results],
        "clip_length_meters": float(clip_length_meters),
        "clip_height_meters": float(clip_height_meters),
        "clip_overlap_meters": float(clip_overlap_meters),
        "meters_per_pixel": primary["meters_per_pixel"],
        "clip_count": len(clip_entries),
        "full_map_views": {
            f"{result['source_name']}_bev": {
                "image_path": bev.make_path_relative(result["png_path"], clips_outdir),
                "georef": result["georef"],
            }
            for result in results
        },
        "clips": clip_entries,
    }
    (clips_outdir / "clips_manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2),
    )

    logger.info("BEV clip 生成完成: %d 个 clip (来源: %s) -> %s",
                len(clip_entries),
                ", ".join(result["source_name"] for result in results),
                clips_outdir)
    return manifest
