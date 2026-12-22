"""标定转换组件 - hardware_config.json -> meta.json
(适配 gt_web_8769 的标定结构, 参考其 script/dw_data_tools/calib_meta.py)

clip 解压后, 若数据根目录下存在 calibration/hardware_config.json,
转换为数据根目录下的 meta.json (与 calibration/ 同级) 供视频投影模式使用。

    - 幂等: meta.json 已存在且标定非空时跳过
    - 历史兼容: calibration/meta.json 会被归拢到数据根目录
    - main_sensor 取 frames JSON 中的实际值 (缺失时默认 front_long_lidar)
    - 双源: 包内 hardware_config/calibration.json 优先, 缺失时从
      calib/car_configs/{vehicle_id}/hardware_config.json 兑底 (需传入 vehicle_id + calib_root)
    - 无标定文件时静默跳过 (视频自动降级纯相机模式), 不阻断流程
"""

import json
import logging
import re
import shutil
from pathlib import Path
from typing import Optional

import numpy as np

from gt_push_prehandle.common.clip_layout import resolve_data_root

logger = logging.getLogger(__name__)

DEFAULT_MAIN_SENSOR = "front_long_lidar"

# ⭐ 20260501 及之后采集的 clip, 点云已统一输出为自车坐标系 (ego):
#    命中即直接认定 ego, 跳过点云坐标系自动检测 (lidar_frame_detect)
EGO_FRAME_CUTOFF_DATE = "20260501"
EGO_FRAME_CUTOFF_TS = EGO_FRAME_CUTOFF_DATE + "000000"
# clip 名称中的采集时间戳 (取首个匹配即起始时间), 两种形态:
#   1. 14 位秒级连续数字 YYYYMMDDHHMMSS — 兼容 17 位毫秒时间戳 (取前 14 位,
#      日期比较不受毫秒 3 位影响)
#   2. 日期-时间连字符格式 YYYYMMDD-HHMMSS (如 20260523-153833)
# (?<!\d) 防止匹配数字串中段 (如 19 位纳秒时间戳内的子串)
_CLIP_TS_RE = re.compile(r"(?<!\d)20(?:\d{12}|\d{6}-\d{6})")


def clip_is_ego_by_name(clip_name: str) -> bool:
    """clip 采集时间 >= 20260501 → 点云均为自车坐标系, 跳过坐标系判定。

    从 clip 名称中提取首个采集时间戳 (取首匹配即起始时间) 与阈值比较;
    支持 14 位秒级 / 17 位毫秒 (取前 14 位) / YYYYMMDD-HHMMSS 连字符三种形态;
    名称中无可识别时间戳时返回 False, 保持原有自动检测逻辑。

    :param clip_name: clip 名称, 如:
        E1801_3731_20260505093049_20260505093249_gt_continuously_sampling_3_rawdata
        E2507_2808_20260726090507000_20260726090537000_gt_continuously_sampling_13_rawdata
        E2507_2809_20260523-153833_to_20260523-153905_gt_continuously_sampling_50_rawdata
        L4-20590-E2521_2182-20260706112312_20260706112342-ebag
    :return: True=20260501 及之后采集 (自车坐标系); False=更早或无法判断
    """
    m = _CLIP_TS_RE.search(clip_name or "")
    return bool(m and m.group(0).replace("-", "") >= EGO_FRAME_CUTOFF_TS)


def _calibration_nonempty(meta: dict) -> bool:
    cal = meta.get("calibration") or {}
    return bool(cal.get("multi_cameras") or cal.get("lidars"))


def _detect_main_sensor(data_root: Path) -> str:
    """从 frames/ 下任一 JSON 读取实际 main_sensor, 失败返回默认值"""
    frames_dir = data_root / "frames"
    if not frames_dir.is_dir():
        return DEFAULT_MAIN_SENSOR
    for jf in sorted(frames_dir.glob("*.json"))[:5]:
        if jf.name.startswith("_"):
            continue
        try:
            with open(jf, "r", encoding="utf-8") as f:
                ms = (json.load(f).get("main_sensor") or "").strip()
            if ms:
                return ms
        except Exception:
            continue
    return DEFAULT_MAIN_SENSOR


def _convert_hardware_to_meta(hw: dict, data_root: Path) -> dict:
    """hardware_config.json 内容 -> meta.json 结构

    lidar_in_vehicle_frame 不在这里硬编码 — 在 ensure_meta_json 里通过
    lidar_frame_detect 自动检测后填入（用户显式值优先）。
    """
    meta = {
        "car_id": hw.get("carId", ""),
        "main_sensor": _detect_main_sensor(data_root),
        "rosbag_name": data_root.name,
        "frame_num": 0,
        "label_type": "",
        "sensors": [],
        "calibration": {
            "multi_cameras": {},
            "lidars": {},
            "update_time": hw.get("time", ""),
        },
        "calib_source": "hardware_config",
    }

    for cam in hw.get("camParam") or []:
        try:
            name = cam["name"]
        except (KeyError, TypeError):
            continue
        meta["sensors"].append(name)
        meta["calibration"]["multi_cameras"][name] = {
            "name": name,
            "extrinsic_param": {
                "rotation": [cam["rotation"]["yaw"],
                             cam["rotation"]["pitch"],
                             cam["rotation"]["roll"]],
                "translation": [cam["translation"]["x"],
                                cam["translation"]["y"],
                                cam["translation"]["z"]],
            },
            "intrinsic_param": {
                "height": cam["imageHeight"],
                "width": cam["imageWidth"],
                "camera_intrinsics": [cam["fx"], cam["fy"],
                                      cam["cx"], cam["cy"]],
                "camera_model": cam.get("cameraModel", "PINHOLE"),
                # 拼写与 gt_web_8769 calib_meta 输出保持一致 (下游两种拼写都兼容)
                "distortion_coeffcients": cam.get("distortion", []),
            },
        }

    for lidar in hw.get("lidarParam") or []:
        try:
            name = lidar["name"]
        except (KeyError, TypeError):
            continue
        meta["sensors"].append(name)
        meta["calibration"]["lidars"][name] = {
            "name": name,
            "extrinsic_param": {
                "rotation": [lidar["rotation"]["yaw"],
                             lidar["rotation"]["pitch"],
                             lidar["rotation"]["roll"]],
                "translation": [lidar["translation"]["x"],
                                lidar["translation"]["y"],
                                lidar["translation"]["z"]],
            },
        }

    frames_dir = data_root / "frames"
    if frames_dir.is_dir():
        meta["frame_num"] = sum(1 for p in frames_dir.iterdir()
                                if p.suffix == ".json")
    return meta


def _load_valid_meta(meta_path: Path):
    """读取 meta.json, 标定完整则返回内容 dict, 否则返回 None"""
    if not meta_path.is_file():
        return None
    try:
        old = json.loads(meta_path.read_text(encoding="utf-8"))
        if _calibration_nonempty(old):
            return old
    except (json.JSONDecodeError, OSError):
        pass  # 损坏的 meta.json 视为不存在
    return None


def ensure_meta_json(
    clip_dir: str,
    tag: str = "",
    vehicle_id: str = "",
    calib_root: Optional[str] = None,
) -> tuple:
    """确保数据根目录下存在 meta.json 标定 (与 calibration/ 同级, 幂等)。

    1. 若 meta.json 已存在且标定完整, 补 lidar_in_vehicle_frame 字段
       (用户显式值优先, 未设则调 lidar_frame_detect 自动检测)
    2. 若 calibration/meta.json 存在, 归拢到数据根目录, 同上补字段
    3. 优先读取 calibration/hardware_config.json, 不存在则回退到 calibration/calibration.json
       转换生成 meta.json 并调 lidar_frame_detect 自动填 lidar_in_vehicle_frame
    4. 兑底: 若包内两个标定文件都不存在, 但传入了 vehicle_id + calib_root,
       从 {calib_root}/car_configs/{vehicle_id}/hardware_config.json 复制到
       calibration/hardware_config.json 后走原流程

    :param vehicle_id: 车辆 ID (如 E2521_1455, 从 clip_name 提取), 用于兑底
    :param calib_root: 标定配置根目录 (含 car_configs/ 子目录), 兑底源
    :return: (meta_path 或 None, error)
             无标定文件/已有有效 meta 时 error 为 None
    """
    data_root = resolve_data_root(clip_dir)
    meta_path = data_root / "meta.json"

    if _load_valid_meta(meta_path) is not None:
        _ensure_lidar_in_vehicle_frame(meta_path, data_root, tag=tag)
        logger.info("[%s] meta.json 已存在且标定完整, 跳过转换", tag)
        return meta_path, None

    # 历史兼容: calibration/meta.json 归拢到数据根目录
    legacy_path = data_root / "calibration" / "meta.json"
    if _load_valid_meta(legacy_path) is not None:
        legacy_path.replace(meta_path)
        _ensure_lidar_in_vehicle_frame(meta_path, data_root, tag=tag)
        logger.info("[%s] calibration/meta.json 已归拢至数据根目录", tag)
        return meta_path, None

    # 标定文件选择: 包内 hardware_config.json > calibration.json > 兑底 calib/car_configs/
    hw_path = data_root / "calibration" / "hardware_config.json"
    calib_json_path = data_root / "calibration" / "calibration.json"
    if hw_path.is_file():
        calib_file = hw_path
    elif calib_json_path.is_file():
        calib_file = calib_json_path
        logger.info("[%s] 未找到 hardware_config.json, 回退到 calibration.json", tag)
    elif vehicle_id and calib_root:
        # 兑底: 标定包内无 hardware_config, 按 vehicle_id 从 calib/car_configs/ 匹配
        fallback = Path(calib_root) / "car_configs" / vehicle_id / "hardware_config.json"
        if fallback.is_file():
            try:
                hw_path.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(fallback, hw_path)
            except OSError as e:
                logger.warning("[%s] 兑底标定拷贝失败 %s: %s", tag, fallback, e)
                return None, f"兑底标定拷贝失败: {e}"
            calib_file = hw_path
            logger.info("[%s] 标定回退: %s -> %s (vehicle_id=%s)",
                        tag, fallback, hw_path, vehicle_id)
        else:
            logger.info("[%s] 未找到包内标定, 兑底目录也无 %s, 跳过标定转换",
                        tag, fallback)
            return None, None
    else:
        logger.info("[%s] 未找到 calibration/hardware_config.json 或 calibration/calibration.json, "
                    "跳过标定转换 (视频将降级纯相机模式)", tag)
        return None, None

    try:
        with open(calib_file, "r", encoding="utf-8") as f:
            hw = json.load(f)
        meta = _convert_hardware_to_meta(hw, data_root)
    except (json.JSONDecodeError, OSError, KeyError, TypeError) as e:
        return None, f"{calib_file.name} 解析失败: {e}"

    if not _calibration_nonempty(meta):
        return None, f"{calib_file.name} 中无 camParam/lidarParam 标定"

    # ⭐ 新生成的 meta: 20260501+ 采集直接认定 ego (跳过检测), 其余自动检测
    if clip_is_ego_by_name(tag):
        is_ego = True
        logger.info("[%s] clip 采集时间 >= %s, 点云直接认定自车坐标系, 跳过检测",
                    tag, EGO_FRAME_CUTOFF_DATE)
    else:
        is_ego = _detect_lidar_frame_for_meta(meta, data_root, tag=tag)
    meta["lidar_in_vehicle_frame"] = is_ego

    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=4, ensure_ascii=False)
    n_cam = len(meta["calibration"]["multi_cameras"])
    n_ld = len(meta["calibration"]["lidars"])
    logger.info("[%s] 标定转换完成: %s (%d 相机, %d lidar, main_sensor=%s, lidar_in_vehicle=%s, source=%s)",
                tag, meta_path, n_cam, n_ld, meta["main_sensor"], is_ego, calib_file.name)
    return meta_path, None


def _ensure_lidar_in_vehicle_frame(meta_path: Path, data_root: Path, tag: str = "") -> None:
    """为已有 meta.json 补 lidar_in_vehicle_frame 字段。

    优先级: clip 名称时间戳 >= 20260501 硬规则 (强制 ego, 仅解析 clip 名称)
            > 用户显式值 > 自动检测
    误处理: 读取/写入失败仅记日志, 不阻断流程。
    """
    try:
        with open(meta_path, "r", encoding="utf-8") as f:
            meta = json.load(f)
    except (json.JSONDecodeError, OSError) as e:
        logger.warning("[%s] meta.json 读取失败, 跳过 lidar_in_vehicle_frame 补齐: %s", tag, e)
        return
    # ⭐ 20260501 及之后采集: 点云均为自车坐标系, 强制 True
    #    (含纠正历史 meta 中误判的 False), 跳过自动检测
    if clip_is_ego_by_name(tag):
        if meta.get("lidar_in_vehicle_frame") is not True:
            meta["lidar_in_vehicle_frame"] = True
            try:
                with open(meta_path, "w", encoding="utf-8") as f:
                    json.dump(meta, f, indent=4, ensure_ascii=False)
                logger.info("[%s] clip 采集时间 >= %s, 强制 lidar_in_vehicle_frame=True (跳过检测)",
                            tag, EGO_FRAME_CUTOFF_DATE)
            except OSError as e:
                logger.warning("[%s] meta.json 补字段失败: %s", tag, e)
        return
    if "lidar_in_vehicle_frame" in meta:
        # 用户显式设置 — 尊重用户值
        return
    # 未设置 — 自动检测
    is_ego = _detect_lidar_frame_for_meta(meta, data_root, tag=tag)
    meta["lidar_in_vehicle_frame"] = is_ego
    try:
        with open(meta_path, "w", encoding="utf-8") as f:
            json.dump(meta, f, indent=4, ensure_ascii=False)
        logger.info("[%s] meta.json 补 lidar_in_vehicle_frame=%s (自动检测)",
                    tag, is_ego)
    except OSError as e:
        logger.warning("[%s] meta.json 补字段失败: %s", tag, e)


def _detect_lidar_frame_for_meta(meta: dict, data_root: Path, tag: str = "") -> bool:
    """检测点云坐标系, 返回 lidar_in_vehicle_frame 值。

    检测策略 (迁移自 gt_web_8769/script/dw_data_tools/lidar_frame_detect.py):
      1. 填充点特征: 固态雷达 5%+ 点在 translation 附近 → ego; 在原点 → lidar
      2. 空间分布:  z 中位数+地面点比例 推断
      3. 序列共识:  同一 clip 多路 lidar 共享坐标系, 保守合并

    :return: True=车身 (ego, 视频生成时跳过外参变换);
             False=lidar 系 (视频生成时需做 lidar→ego 外参变换)
             无法判断时返回 False (保守, 避免漏变换导致位置错位)
    """
    try:
        from gt_push_prehandle.common.lidar_frame_detect import (
            detect_sequence_is_ego_from_samples,
        )
    except ImportError as e:
        logger.warning("[%s] lidar_frame_detect 导入失败, 默认 lidar 系: %s", tag, e)
        return False

    # 收集样本: 从 frames/ 首帧各路 lidar
    samples = _collect_lidar_samples_for_detection(meta, data_root, tag=tag)
    if not samples:
        logger.info("[%s] 无可检测的 lidar 样本, 默认 lidar 系 (保守)", tag)
        return False

    is_ego = detect_sequence_is_ego_from_samples(samples)
    logger.info("[%s] lidar 坐标系检测: 收集 %d 路样本, 结果 is_ego=%s",
                tag, len(samples), is_ego)
    return is_ego


def _collect_lidar_samples_for_detection(
    meta: dict, data_root: Path, tag: str = ""
) -> list:
    """从 frames/ 首帧 + 标定收集各路 lidar 点云样本 (sensor_name, points, translation)。

    - 优先 frames/ 首帧 JSON 的 sensors 字段
    - 兑底: 标定中各 lidar 目录的首个点云文件
    """
    samples = []
    lidars = (meta.get("calibration") or {}).get("lidars") or {}
    if not isinstance(lidars, dict) or not lidars:
        return samples

    # 尝试从 frames/ 首帧获取各路 lidar 文件名
    sensor_to_file = _get_first_frame_sensors(data_root, tag=tag) or {}

    for sensor_name, calib_entry in lidars.items():
        if not isinstance(calib_entry, dict):
            continue
        # 取标定中 lidar 安装位置 (translation)
        ext = calib_entry.get("extrinsic_param") or {}
        translation = ext.get("translation") or [0, 0, 0]

        # 加载点云
        pts = _load_lidar_sample_for_sensor(
            data_root, sensor_name, sensor_to_file, tag=tag,
        )
        if pts is None or len(pts) < 1000:
            continue
        samples.append((sensor_name, pts, translation))

    return samples


def _get_first_frame_sensors(data_root: Path, tag: str = "") -> dict:
    """从 frames/ 首帧 JSON 读取 sensors 字段 {sensor_name: filename}"""
    frames_dir = data_root / "frames"
    if not frames_dir.is_dir():
        return {}
    try:
        frame_files = sorted(
            p for p in frames_dir.glob("*.json")
            if not p.name.startswith("_")
        )
    except OSError:
        return {}
    if not frame_files:
        return {}
    try:
        with open(frame_files[0], "r", encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, json.JSONDecodeError) as e:
        logger.warning("[%s] 首帧 JSON 读取失败: %s", tag, e)
        return {}
    sensors = data.get("sensors") or {}
    if not isinstance(sensors, dict):
        return {}
    return {k: v for k, v in sensors.items() if isinstance(v, str)}


def _load_lidar_sample_for_sensor(
    data_root: Path, sensor_name: str, sensor_to_file: dict, tag: str = ""
):
    """加载某路 lidar 的首个有效点云样本 (npy/pcd 优先)。"""
    # 1. 优先用 frames/ 首帧中的文件名
    filename = sensor_to_file.get(sensor_name)
    if filename:
        # 优先在 sensor_name/ 子目录
        candidate = data_root / sensor_name / filename
        if not candidate.is_file() and sensor_name.endswith("_real"):
            candidate = data_root / sensor_name[:-len("_real")] / filename
        if not candidate.is_file():
            candidate = data_root / filename  # 兑底
        if candidate.is_file():
            pts = _read_pointcloud_file(candidate, tag=tag)
            if pts is not None and len(pts) > 0:
                return pts

    # 2. 兑底: sensor_name/ 目录下首个 npy/pcd
    sensor_dir = data_root / sensor_name
    if not sensor_dir.is_dir() and sensor_name.endswith("_real"):
        sensor_dir = data_root / sensor_name[:-len("_real")]
    if not sensor_dir.is_dir():
        return None
    try:
        for p in sorted(sensor_dir.iterdir()):
            if p.suffix.lower() in (".npy", ".pcd") and p.is_file():
                pts = _read_pointcloud_file(p, tag=tag)
                if pts is not None and len(pts) > 0:
                    return pts
    except OSError:
        pass
    return None


def _read_pointcloud_file(path: Path, tag: str = ""):
    """读取 npy/pcd 点云为 Nx3 float32 数组。

    优先级:
      1. lidar_converter._read_pcd (pypcd4 / 纯 NumPy, 支持 binary/binary_compressed/ascii)
      2. 本地 _read_pcd_simple (兑底)

    任何子异常 (UTF-8 解码错误 / pypcd4 解析失败 / numpy reshape 错误) 均不向上传播,
    最终只返回 None 并记日志。
    """
    if path.suffix.lower() == ".npy":
        try:
            arr = np.load(str(path))
        except Exception as e:
            logger.warning("[%s] 点云读取失败 %s: %s", tag, path, e)
            return None
    elif path.suffix.lower() == ".pcd":
        arr = None
        # 1) 优先用 pcd_reader (更完善, 容错更强)
        try:
            from gt_push_prehandle.common.pcd_reader import _read_pcd
            result = _read_pcd(str(path))
            if result is not None and len(result) == 2:
                arr, _ = result
        except Exception as e:
            logger.debug("[%s] pcd_reader._read_pcd 失败 %s: %s", tag, path, e)
            arr = None
        # 2) 兑底: 本地 _read_pcd_simple
        if arr is None:
            try:
                arr, _ = _read_pcd_simple(str(path))
            except Exception as e:
                logger.warning("[%s] 点云读取失败 %s: %s", tag, path, e)
                return None
    else:
        return None
    if arr is None:
        return None
    try:
        arr = np.asarray(arr, dtype=np.float32)
        if arr.ndim != 2 or arr.shape[1] < 3:
            return None
        return arr[:, :3]
    except (TypeError, ValueError) as e:
        logger.warning("[%s] 点云读取失败 %s: %s", tag, path, e)
        return None


def _read_pcd_simple(pcd_path: str):
    """简化版 PCD 读取 (ASCII 优先, binary 兑底)。返回 (Nx3 array, fields)。

    适用于 lidar_converter 不可用的极端兑底场景; 生产环境请优先调用
    lidar_converter._read_pcd, 避免本函数 np.loadtxt 在 binary PCD 上的 UTF-8 解码错误。
    """
    meta_lines = []
    data_offset = 0
    data_kind = ""
    try:
        with open(pcd_path, "rb") as f:
            header = b""
            while True:
                line = f.readline()
                if not line:
                    break
                # 严格匹配 PCD header 结尾: 以 DATA 开头且后面跟 ascii/binary/binary_compressed
                stripped = line.strip()
                if stripped.startswith(b"DATA"):
                    tokens = stripped.split()
                    if len(tokens) >= 2 and tokens[1] in (b"ascii", b"binary", b"binary_compressed"):
                        data_kind = tokens[1].decode("ascii", "replace")
                        data_offset = f.tell()
                        break
                    # DATA 行但格式未知: 跳过, 继续读
                    continue
                header += line
        # 兑底: header 解码用 replace, 避免非 ASCII 注释行抛错
        try:
            meta_lines = header.decode("utf-8", "replace").splitlines()
        except (UnicodeDecodeError, AttributeError):
            return None, ()
    except OSError:
        return None, ()

    fields = []
    sizes = []
    types = []
    n_points = 0
    for line in meta_lines:
        parts = line.split()
        if not parts:
            continue
        if parts[0] == "FIELDS":
            fields = parts[1:]
        elif parts[0] == "SIZE":
            try:
                sizes = [int(x) for x in parts[1:]]
            except ValueError:
                return None, ()
        elif parts[0] == "TYPE":
            types = parts[1:]
        elif parts[0] == "POINTS":
            try:
                n_points = int(parts[1])
            except (ValueError, IndexError):
                return None, ()

    if not fields or n_points <= 0:
        return None, ()
    if not sizes:
        sizes = [4] * len(fields)
    if not types:
        types = ["F"] * len(fields)
    if len(sizes) != len(fields) or len(types) != len(fields):
        return None, ()

    is_binary = data_kind != "ascii"
    if is_binary:
        # binary / binary_compressed: 按 fields/sizes/types 解包
        type_map = {"F": ("f", 4), "D": ("d", 8), "I": ("i", 4), "U": ("I", 4)}
        try:
            fmt = "<" + "".join(type_map.get(t, ("f", 4))[0] for t in types)
        except Exception:
            return None, ()
        expected_size = sum(sizes)
        try:
            with open(pcd_path, "rb") as f:
                f.seek(data_offset)
                raw = f.read(expected_size * n_points)
        except OSError:
            return None, ()
        if len(raw) < expected_size * n_points:
            return None, ()
        try:
            npy_arr = np.frombuffer(raw, dtype=fmt).reshape(n_points, len(fields))
        except (ValueError, TypeError):
            return None, ()
    else:
        # ascii: 用 genfromtxt 代替 loadtxt, 避免 readline 报编码错误
        try:
            npy_arr = np.genfromtxt(
                pcd_path, skip_header=len(meta_lines) + 1,
                max_rows=n_points, dtype=np.float32,
                encoding="bytes", invalid_raise=False,
            )
            if npy_arr.ndim == 0 or npy_arr.size == 0:
                return None, ()
        except (ValueError, TypeError, OSError, UnicodeDecodeError):
            # 兑底: 若仍因 UTF-8 错误失败, 尝试以 latin-1 解码
            try:
                npy_arr = np.genfromtxt(
                    pcd_path, skip_header=len(meta_lines) + 1,
                    max_rows=n_points, dtype=np.float32,
                    encoding="latin-1", invalid_raise=False,
                )
                if npy_arr.ndim == 0 or npy_arr.size == 0:
                    return None, ()
            except Exception:
                return None, ()

    try:
        return np.asarray(npy_arr, dtype=np.float32)[:, :3], tuple(fields)
    except (TypeError, IndexError):
        return None, ()
