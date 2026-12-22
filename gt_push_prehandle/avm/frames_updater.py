"""Frames JSON 更新组件 - 同步文件引用 + 按 main_sensor 匹配 GT + 旧格式迁移

frame JSON (frames/*.json) 的 sensors 字段保存本帧各传感器对应的数据文件名,
以 main_sensor 的时间戳为基准, 文件名为 {ts}.json。

三类操作:
1. 扩展名引用改写: png 转 jpg (原 png 已删除) 后,
   将 JSON 中的文件引用同步改写, 否则下游按旧引用找不到文件。
2. GT 最近邻绑定:
   对每个 frame, 按 main_sensor 时间戳在 GT_OBJECT_V2 目录下找最近邻 GT json,
   写入 sensors[GT 目录名] = gt 文件名。
3. 旧格式迁移 (migrate_frames_json_v2): 兼容历史产线生成的旧 frames 格式
   (main_sensor / sensors key / sensor value 带目录前缀 / 无 frame_index/timestamp),
   一次性迁移到 send_label_api_4_pingcode 等现行产线约定的 v2 格式
   ({frame_index:06d}_{ts}.json + 完整字段)。

本模块为 avm 独立副本, 不引用 three_d_fusion。
"""

import json
import logging
import os
from bisect import bisect_left
from pathlib import Path

from gt_push_prehandle.common.clip_layout import resolve_data_root

logger = logging.getLogger(__name__)

# 转换后扩展名映射
EXT_MAP_PCD = {}
EXT_MAP_PNG = {".png": ".jpg"}

# GT 目录候选 (优先 V2)
GT_DIR_CANDIDATES = ("GT_OBJECT_V2", "GT_OBJECT")

# 定位目录名 (用于 frames.sensors[LOCALIZATION_DIR_NAME] 写入)
LOCALIZATION_DIR_NAME = "localization"

# 旧 → 新 sensor key 映射
SENSOR_KEY_MAP = {
    "lidar_front_long": "front_long_lidar",
    "lidar_left": "left_lidar",
    "lidar_right": "right_lidar",
    "camera_right_short_h265compressed": "right_short_camera",
    "camera_front_wide_h265compressed": "front_wide_camera",
    "camera_leftfront_wide_h265compressed": "leftfront_wide_camera",
    "camera_front_short_h265compressed": "front_short_camera",
    "camera_rightrear_wide_h265compressed": "rightrear_wide_camera",
    "camera_left_short_h265compressed": "left_short_camera",
    "camera_front_long_h265compressed": "front_long_camera",
    "camera_rightfront_wide_h265compressed": "rightfront_wide_camera",
    "camera_leftrear_wide_h265compressed": "leftrear_wide_camera",
}
# 旧 key 集合 (用于 _is_old_format 检测)
OLD_SENSOR_KEYS = frozenset(SENSOR_KEY_MAP.keys())


def _find_frames_dir(clip_dir: str) -> Path:
    """定位 frames 目录 (数据根目录下), 不存在返回 None"""
    frames_dir = resolve_data_root(clip_dir) / "frames"
    return frames_dir if frames_dir.is_dir() else None


def _replace_ext(value: str, ext_map: dict) -> str:
    """替换路径字符串的扩展名 (仅当以映射中的旧扩展名结尾时)"""
    for old, new in ext_map.items():
        if value.lower().endswith(old):
            return value[: -len(old)] + new
    return value


def _update_node(node, ext_map: dict) -> tuple:
    """递归改写 JSON 节点中的路径字符串。返回 (new_node, changed_count)"""
    if isinstance(node, dict):
        changed = 0
        new_dict = {}
        for k, v in node.items():
            nv, c = _update_node(v, ext_map)
            new_dict[k] = nv
            changed += c
        return new_dict, changed
    if isinstance(node, list):
        changed = 0
        new_list = []
        for v in node:
            nv, c = _update_node(v, ext_map)
            new_list.append(nv)
            changed += c
        return new_list, changed
    if isinstance(node, str):
        new_val = _replace_ext(node, ext_map)
        return new_val, (1 if new_val != node else 0)
    return node, 0


def update_frames_json(clip_dir: str, tag: str = "",
                       apply_pcd: bool = True,
                       apply_png: bool = True) -> tuple:
    """更新 frames/ 下所有 JSON 的文件引用 (数据根目录自动定位)。

    :param apply_pcd: 已废弃, 保留仅为 API 兼容.
    :param apply_png: 应用 .png -> .jpg 替换
    :return: (updated_files_count, error)
    """
    ext_map = {}
    if apply_pcd:
        ext_map.update(EXT_MAP_PCD)
    if apply_png:
        ext_map.update(EXT_MAP_PNG)
    if not ext_map:
        return 0, None

    frames_dir = _find_frames_dir(clip_dir)
    if frames_dir is None:
        logger.info("[%s] 未找到 frames/ 目录, 跳过 JSON 引用更新", tag)
        return 0, None

    json_files = sorted(p for p in frames_dir.rglob("*.json")
                        if not p.name.startswith("_"))
    if not json_files:
        logger.info("[%s] frames/ 下无 JSON 文件, 跳过引用更新", tag)
        return 0, None

    logger.info("[%s] 更新 frames JSON 引用: %d 个文件 %s",
                tag, len(json_files), ext_map)

    updated = 0
    total_refs = 0
    errors = 0
    sample_errors = []
    for jf in json_files:
        try:
            with open(jf, "r", encoding="utf-8") as f:
                data = json.load(f)
            new_data, changed = _update_node(data, ext_map)
            if changed:
                with open(jf, "w", encoding="utf-8") as f:
                    json.dump(new_data, f, ensure_ascii=False, indent=2)
                updated += 1
                total_refs += changed
        except Exception as e:
            errors += 1
            if len(sample_errors) < 5:
                sample_errors.append(f"{jf.name}: {e}")
            logger.warning("[%s] JSON 更新失败: %s - %s", tag, jf.name, e)

    logger.info("[%s] frames JSON 更新完成: %d/%d 文件, %d 处引用",
                tag, updated, len(json_files), total_refs)
    if errors:
        return updated, f"{errors} 个 JSON 更新失败: {sample_errors}"
    return updated, None


# ------------------------- GT 最近邻绑定 -------------------------

def _digits_to_ns(digits: str) -> int:
    val = int(digits)
    if len(digits) <= 13:
        return val * 1_000_000
    return val


def _parse_file_ts(name: str):
    """解析文件名时间戳, 统一为纳秒; 无法解析返回 None"""
    stem, _ext = os.path.splitext(name)
    if stem.isdigit():
        if len(stem) >= 13:
            return _digits_to_ns(stem)
        return None
    if "_" in stem:
        for p in reversed(stem.split("_")):
            if p.isdigit() and len(p) >= 13:
                return _digits_to_ns(p)
        head = stem.split("_", 1)[0]
        if head.isdigit():
            return _digits_to_ns(head)
    if "." in stem:
        sec, frac = stem.split(".", 1)
        if sec.isdigit() and frac.isdigit():
            frac_padded = (frac + "000000000")[:9]
            return int(sec) * 1_000_000_000 + int(frac_padded)
    return None


def _index_json_by_ts(json_dir: Path) -> tuple:
    """通用: 索引目录下带时间戳的 json 文件。返回 (文件名列表, 时间戳列表) 按 ts 升序"""
    fns, fts = [], []
    for fname in os.listdir(json_dir):
        if fname.startswith(".") or not fname.endswith(".json"):
            continue
        if not (json_dir / fname).is_file():
            continue
        ts = _parse_file_ts(fname)
        if ts is None:
            continue
        fns.append(fname)
        fts.append(ts)
    pairs = sorted(zip(fns, fts), key=lambda x: x[1])
    if not pairs:
        return [], []
    fns, fts = zip(*pairs)
    return list(fns), list(fts)


def _index_gt_jsons(gt_dir: Path) -> tuple:
    """索引 GT 目录下带时间戳的 json。返回 (文件名列表, 时间戳列表) 按 ts 升序"""
    return _index_json_by_ts(gt_dir)


def _nearest_index(sorted_ts: list, target: int) -> int:
    """有序时间戳列表中最近邻目标的下标"""
    i = bisect_left(sorted_ts, target)
    if i <= 0:
        return 0
    if i >= len(sorted_ts):
        return len(sorted_ts) - 1
    before, after = sorted_ts[i - 1], sorted_ts[i]
    return i - 1 if (target - before) <= (after - target) else i


def _exact_match_index(sorted_ts: list, target: int) -> int:
    """有序时间戳列表中精确匹配 target 的下标; 不存在返回 -1"""
    i = bisect_left(sorted_ts, target)
    if i < len(sorted_ts) and sorted_ts[i] == target:
        return i
    return -1


def bind_gt_to_frames(clip_dir: str, tag: str = "") -> tuple:
    """按 main_sensor 时间戳为每帧精确匹配 GT json,
    写入 frame JSON 的 sensors[GT目录名]。

    匹配规则: 严格精确匹配, 一 GT 一 frame。

    :return: (bound_count, error)
    """
    data_root = resolve_data_root(clip_dir)
    frames_dir = data_root / "frames"
    if not frames_dir.is_dir():
        logger.info("[%s] 未找到 frames/ 目录, 跳过 GT 绑定", tag)
        return 0, None

    gt_dir_name = next((n for n in GT_DIR_CANDIDATES
                        if (data_root / n).is_dir()), None)
    if not gt_dir_name:
        logger.info("[%s] 未找到 GT 目录 %s, 跳过 GT 绑定",
                    tag, "/".join(GT_DIR_CANDIDATES))
        return 0, None

    gt_names, gt_ts = _index_gt_jsons(data_root / gt_dir_name)
    if not gt_names:
        logger.info("[%s] GT 目录 %s 下无可用时间戳 json, 跳过 GT 绑定",
                    tag, gt_dir_name)
        return 0, None

    frame_files = sorted(p for p in frames_dir.glob("*.json")
                         if not p.name.startswith("_"))
    if not frame_files:
        logger.info("[%s] frames/ 下无 JSON 文件, 跳过 GT 绑定", tag)
        return 0, None

    logger.info("[%s] GT 精确绑定: %d 帧 x %d 个 GT json (%s, 一 GT 一 frame)",
                tag, len(frame_files), len(gt_names), gt_dir_name)

    bound = 0
    unmatched_no_gt = 0
    unmatched_taken = 0
    no_ts = 0
    errors = 0
    sample_errors = []
    matched_gt = set()
    for jf in frame_files:
        try:
            frame_ts = _parse_file_ts(jf.name)
            if frame_ts is None:
                no_ts += 1
                continue
            idx = _exact_match_index(gt_ts, frame_ts)
            if idx < 0:
                unmatched_no_gt += 1
                continue
            gt_name = gt_names[idx]
            if gt_name in matched_gt:
                unmatched_taken += 1
                continue
            matched_gt.add(gt_name)

            with open(jf, "r", encoding="utf-8") as f:
                data = json.load(f)
            sensors = data.get("sensors")
            if not isinstance(sensors, dict):
                sensors = {}
                data["sensors"] = sensors
            if sensors.get(gt_dir_name) == gt_name:
                bound += 1
                continue
            sensors[gt_dir_name] = gt_name
            with open(jf, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
            bound += 1
        except Exception as e:
            errors += 1
            if len(sample_errors) < 5:
                sample_errors.append(f"{jf.name}: {e}")
            logger.warning("[%s] GT 绑定失败: %s - %s", tag, jf.name, e)

    logger.info("[%s] GT 精确绑定完成: 命中 %d/%d 帧 "
                "(无同时间戳 GT: %d, GT 被抢占: %d, 无时间戳: %d)",
                tag, bound, len(frame_files),
                unmatched_no_gt, unmatched_taken, no_ts)
    if errors:
        return bound, f"{errors} 个 frame GT 绑定失败: {sample_errors}"
    return bound, None


# ------------------------- 定位最近邻绑定 -------------------------

def bind_localization_to_frames(clip_dir: str, tag: str = "",
                                delta_ms: int = 50) -> tuple:
    """按 main_sensor 时间戳为每帧匹配最近邻定位 json,
    写入 frame JSON 的 sensors[LOCALIZATION_DIR_NAME]。

    :return: (bound_count, error)
    """
    data_root = resolve_data_root(clip_dir)
    loc_dir = data_root / LOCALIZATION_DIR_NAME
    if not loc_dir.is_dir():
        logger.info("[%s] 未找到 localization/ 目录, 跳过定位绑定", tag)
        return 0, None

    loc_names, loc_ts = _index_json_by_ts(loc_dir)
    if not loc_names:
        logger.info("[%s] localization/ 下无可用时间戳 json, 跳过定位绑定", tag)
        return 0, None

    frames_dir = data_root / "frames"
    if not frames_dir.is_dir():
        logger.info("[%s] 未找到 frames/ 目录, 跳过定位绑定", tag)
        return 0, None

    frame_files = sorted(p for p in frames_dir.glob("*.json")
                         if not p.name.startswith("_"))
    if not frame_files:
        logger.info("[%s] frames/ 下无 JSON 文件, 跳过定位绑定", tag)
        return 0, None

    logger.info("[%s] 定位绑定: %d 帧 x %d 个 loc json (delta=%dms)",
                tag, len(frame_files), len(loc_names), delta_ms)
    delta_ns = int(delta_ms) * 1_000_000

    bound = 0
    over_delta = 0
    no_ts = 0
    errors = 0
    sample_errors = []
    for jf in frame_files:
        try:
            frame_ts = _parse_file_ts(jf.name)
            if frame_ts is None:
                no_ts += 1
                continue
            idx = _nearest_index(loc_ts, frame_ts)
            loc_name = loc_names[idx]
            dt = abs(loc_ts[idx] - frame_ts)

            with open(jf, "r", encoding="utf-8") as f:
                data = json.load(f)
            sensors = data.get("sensors")
            if not isinstance(sensors, dict):
                sensors = {}
                data["sensors"] = sensors
            if sensors.get(LOCALIZATION_DIR_NAME) == loc_name:
                bound += 1
                continue
            sensors[LOCALIZATION_DIR_NAME] = loc_name
            with open(jf, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
            bound += 1
            if dt > delta_ns:
                over_delta += 1
        except Exception as e:
            errors += 1
            if len(sample_errors) < 5:
                sample_errors.append(f"{jf.name}: {e}")
            logger.warning("[%s] 定位绑定失败: %s - %s", tag, jf.name, e)

    logger.info("[%s] 定位绑定完成: %d/%d 帧 (超 %dms: %d, 无时间戳: %d)",
                tag, bound, len(frame_files), delta_ms, over_delta, no_ts)
    if errors:
        return bound, f"{errors} 个 frame 定位绑定失败: {sample_errors}"
    return bound, None


# ------------------------- 旧格式 frame JSON 迁移 -------------------------

def _migrate_sensor_key(key: str) -> str:
    """旧 sensor key 转换为新 key; 已是新 key 时原样返回"""
    return SENSOR_KEY_MAP.get(key, key)


def _migrate_sensor_value(value) -> str:
    """sensor value 去 <dir>/ 前缀, 文件名本身保持不变"""
    if not isinstance(value, str) or "/" not in value:
        return value
    return value.rsplit("/", 1)[-1]


def _extract_frame_index_from_value(value: str) -> int | None:
    """从 sensor value 提取 frame_NNN 段中的 NNN。"""
    if not isinstance(value, str):
        return None
    parts = value.split("_")
    for i, p in enumerate(parts):
        if p == "frame" and i + 1 < len(parts) and parts[i + 1].isdigit():
            return int(parts[i + 1])
    if parts and parts[0].isdigit() and len(parts[0]) <= 6:
        return int(parts[0])
    return None


def _is_old_format(data: dict) -> bool:
    """判断 frame json 是否需要迁移"""
    sensors = data.get("sensors")
    if not isinstance(sensors, dict):
        return False
    return any(k in OLD_SENSOR_KEYS for k in sensors.keys())


def migrate_frames_json_v2(clip_dir: str, tag: str = "") -> tuple:
    """将 frames/*.json 从历史产线旧格式迁移到 v2 新格式 (幂等)。

    :return: (migrated_count, error)
    """
    data_root = resolve_data_root(clip_dir)
    frames_dir = data_root / "frames"
    if not frames_dir.is_dir():
        logger.info("[%s] 未找到 frames/ 目录, 跳过旧格式迁移", tag)
        return 0, None

    json_files = sorted(p for p in frames_dir.glob("*.json")
                        if not p.name.startswith("_")
                        and p.name != "frame_list.json")
    if not json_files:
        logger.info("[%s] frames/ 下无 JSON 文件, 跳过旧格式迁移", tag)
        return 0, None

    logger.info("[%s] frames 旧格式迁移扫描: %d 个文件", tag, len(json_files))

    migrated = 0
    skipped = 0
    errors = 0
    sample_errors = []
    for sort_idx, jf in enumerate(json_files, 1):
        try:
            with open(jf, "r", encoding="utf-8") as f:
                data = json.load(f)
            if not isinstance(data, dict):
                skipped += 1
                continue
            if not _is_old_format(data):
                skipped += 1
                continue

            # 1. main_sensor 旧 -> 新
            if "main_sensor" in data:
                data["main_sensor"] = _migrate_sensor_key(data["main_sensor"])

            # 2. sensors 旧 key -> 新 key; value 去目录前缀
            sensors = data.get("sensors")
            if isinstance(sensors, dict):
                old_sensor_keys = list(sensors.keys())
                old_sensor_count = len(old_sensor_keys)
                new_sensors = {}
                for k, v in sensors.items():
                    new_sensors[_migrate_sensor_key(k)] = _migrate_sensor_value(v)
                new_sensor_count = len(new_sensors)
                if new_sensor_count < old_sensor_count:
                    dropped = [k for k in old_sensor_keys
                               if _migrate_sensor_key(k) not in new_sensors]
                    logger.warning(
                        "[%s] 迁移将丢失 sensor key, 已回滚 %s: dropped=%s, "
                        "old=%d, new=%d",
                        tag, jf.name, dropped, old_sensor_count, new_sensor_count,
                    )
                    data["sensors"] = sensors
                else:
                    data["sensors"] = new_sensors

            # 3. frame_index
            main_sensor_new = data.get("main_sensor", "")
            main_value = data.get("sensors", {}).get(main_sensor_new, "")
            frame_index = (_extract_frame_index_from_value(main_value)
                           if isinstance(main_value, str) else None)
            if frame_index is None:
                frame_index = sort_idx
            data["frame_index"] = frame_index

            # 4. timestamp.{sec, nanosec}
            ts_ns = _parse_file_ts(jf.name)
            if ts_ns is not None and "timestamp" not in data:
                data["timestamp"] = {
                    "sec": ts_ns // 1_000_000_000,
                    "nanosec": ts_ns % 1_000_000_000,
                }

            # 5. 写回 JSON
            with open(jf, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, indent=2)

            # 6. 文件重命名
            if ts_ns is not None and "_" not in jf.stem:
                new_name = f"{frame_index:06d}_{ts_ns}.json"
                new_path = jf.parent / new_name
                if new_path != jf and not new_path.exists():
                    jf.rename(new_path)
            migrated += 1
        except Exception as e:
            errors += 1
            if len(sample_errors) < 5:
                sample_errors.append(f"{jf.name}: {e}")
            logger.warning("[%s] 迁移失败: %s - %s", tag, jf.name, e)

    logger.info("[%s] frames 迁移完成: %d 迁移 / %d 跳过 / %d 错误",
                tag, migrated, skipped, errors)
    if errors:
        return migrated, f"{errors} 个 frame 迁移失败: {sample_errors}"
    return migrated, None


def _extract_ts_from_sensor_value(value: str) -> int | None:
    """从 sensor value 提取时间戳。"""
    if not isinstance(value, str):
        return None
    stem, _ = os.path.splitext(value)
    stem = stem.rsplit("/", 1)[-1]
    parts = stem.split("_")
    for p in parts:
        if p.isdigit() and len(p) >= 13:
            return _digits_to_ns(p)
    return None


def migrate_frames_filename_v2(clip_dir: str, tag: str = "") -> tuple:
    """将 frames/*.json 从 {index}.json 文件名迁移到 v2 格式 (幂等)。

    :return: (migrated_count, error)
    """
    data_root = resolve_data_root(clip_dir)
    frames_dir = data_root / "frames"
    if not frames_dir.is_dir():
        logger.info("[%s] 未找到 frames/ 目录, 跳过文件名迁移", tag)
        return 0, None

    json_files = sorted(p for p in frames_dir.glob("*.json")
                        if not p.name.startswith("_")
                        and p.name != "frame_list.json")
    if not json_files:
        logger.info("[%s] frames/ 下无 JSON 文件, 跳过文件名迁移", tag)
        return 0, None

    logger.info("[%s] frames 文件名迁移扫描: %d 个文件", tag, len(json_files))

    migrated = 0
    skipped = 0
    errors = 0
    sample_errors = []
    for sort_idx, jf in enumerate(json_files, 1):
        try:
            if "_" in jf.stem:
                skipped += 1
                continue
            if not jf.stem.isdigit():
                skipped += 1
                continue

            with open(jf, "r", encoding="utf-8") as f:
                data = json.load(f)
            if not isinstance(data, dict):
                skipped += 1
                continue

            main_sensor = data.get("main_sensor", "")
            sensors = data.get("sensors", {})
            if not isinstance(sensors, dict) or main_sensor not in sensors:
                skipped += 1
                continue

            main_value = sensors.get(main_sensor, "")
            ts_ns = _extract_ts_from_sensor_value(main_value)
            if ts_ns is None:
                skipped += 1
                continue

            frame_index = data.get("frame_index")
            if not isinstance(frame_index, int):
                frame_index = sort_idx

            new_name = f"{frame_index:06d}_{ts_ns}.json"
            new_path = jf.parent / new_name
            if new_path != jf and not new_path.exists():
                jf.rename(new_path)
                migrated += 1
            else:
                skipped += 1
        except Exception as e:
            errors += 1
            if len(sample_errors) < 5:
                sample_errors.append(f"{jf.name}: {e}")
            logger.warning("[%s] 文件名迁移失败: %s - %s", tag, jf.name, e)

    logger.info("[%s] frames 文件名迁移完成: %d 迁移 / %d 跳过 / %d 错误",
                tag, migrated, skipped, errors)
    if errors:
        return migrated, f"{errors} 个 frame 文件名迁移失败: {sample_errors}"
    return migrated, None
