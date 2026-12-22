"""流水线运行器 - 13 步顺序执行

Step 0:  已推送校验 (幂等性护栏): 若 bos:/{src_bucket}/gt_push_info/parse/{date}/{project}/{clip_name}.json
        存在且 push_verify.passed == true, 跳过当前 clip 的全部步骤
Step 1:  下载 clip 数据 / 压缩包解压
Step 2:  下载 GT 数据至 label_result
Step 3:  上传 clip 数据至源 BOS
Step 4:  GT 数据对齐及绑定（4a.重命名 label_result→GT_OBJECT_V2; 4b-0.过滤 complete!=true 帧; 4b.绑定到 frames)
Step 5:  标定转换为 meta.json
Step 6:  写入 tags.json
Step 7:  PCD 坐标系判定及转换
Step 8:  PNG 转 JPG
Step 9:  原始数据下载并解析定位数据
Step 10: 对齐定位数据 (删除未匹配)
Step 11: 清理未匹配传感器数据
Step 12: 模块转换 (frames迁移 + 视频生成)
Step 13: 推送 clip 数据至目标 BOS
"""

import json
import logging
import os
import re
import shutil
import time
import traceback
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Optional

from gt_push_prehandle.common.base_config import BaseConfig, BosCredential
from gt_push_prehandle.common.clip_downloader import (
    prepare_clip, extract_zip, download_gt, download_lane_localization,
)
from gt_push_prehandle.common.clip_layout import resolve_data_root
from gt_push_prehandle.common.pusher import (
    push_clip, push_clip_stats_info, push_gt_to_src_bos,
    verify_pushed_files, check_already_pushed,
)
from gt_push_prehandle.common.csv_loader import fetch_csv, load_rows
from gt_push_prehandle.common.tag_loader import TagLoader

from gt_push_prehandle.base import BaseModule
from gt_push_prehandle.common.loc_handler import (
    ensure_localization_json, align_localization_to_frames,
)
from gt_push_prehandle.common.pcd_reader import transform_clip_pcds_lidar_to_ego
from gt_push_prehandle.common.video_maker import generate_videos
from gt_push_prehandle.common.image_converter import convert_png_to_jpg
from gt_push_prehandle.common.calib_converter import (
    clip_is_ego_by_name, ensure_meta_json,
)
from gt_push_prehandle.three_d_fusion.frames_updater import (
    update_frames_json, bind_localization_to_frames,
)
# avm 独立模块: 按 project 条件导入 avm 独立副本的 frames_updater
# (avm 模块不引用 three_d_fusion, 此处按运行时 project 切换)
_frames_updater = None  # 延迟到 process_one_clip() 中按 project 初始化

logger = logging.getLogger(__name__)


@dataclass
class PipelineContext:
    """流水线运行上下文 (含 BOS 凭证 / 工作目录 / 并行度等)"""
    src: BosCredential = field(default_factory=BosCredential)
    dst: BosCredential = field(default_factory=BosCredential)
    upload_base: str = ""
    work_dir: str = "./gt_push_work"
    dst_bucket: str = ""
    upload_workers: int = 4
    download_workers: int = 8
    dry_run: bool = False
    skip_steps: set = field(default_factory=set)  # 本地测试: 跳过的步骤编号
    skip_already_pushed: bool = True  # Step 0: 若已推送过且校验通过, 跳过当前 clip


# ============================================================
# 辅助函数
# ============================================================

def _cleanup_unmatched_sensor_data(clip_dir: str, tag: str = "") -> tuple:
    """清理 frames JSON 中未引用的传感器文件, 返回 (删除数, error)"""
    frames_dir = Path(clip_dir) / "frames"
    if not frames_dir.is_dir():
        return 0, ""

    # 收集 frames JSON 引用的所有文件
    referenced = set()
    for jf in sorted(frames_dir.glob("*.json")):
        if jf.name.startswith("_") or jf.name == "frame_list.json":
            continue
        try:
            with open(jf, "r", encoding="utf-8") as f:
                data = json.load(f)
            if not isinstance(data, dict):
                continue
            for _sn, fname in (data.get("sensors") or {}).items():
                if fname:
                    referenced.add(fname)
        except Exception:
            continue

    # 扫描传感器目录, 删除未引用文件
    deleted = 0
    clip_path = Path(clip_dir)
    for sensor_dir in clip_path.iterdir():
        if not sensor_dir.is_dir():
            continue
        if sensor_dir.name in ("frames", "calibration", "localization",
                               "localization_bev", "localization_v2_bev",
                               "clips_200x100",
                               "label_result", "GT_OBJECT_V2", "videos",
                               "avm",
                               "_zip_cache"):
            continue
        for f in sensor_dir.iterdir():
            # frames JSON 的 sensors value 是带目录前缀的相对路径 (dir/filename),
            # 需同时匹配 目录/文件名 与 裸文件名 两种形式, 否则全部误删
            rel = f"{sensor_dir.name}/{f.name}"
            if f.is_file() and rel not in referenced and f.name not in referenced:
                try:
                    f.unlink()
                    deleted += 1
                except Exception:
                    pass
    return deleted, ""


def _count_actual_frames(clip_dir) -> int:
    """统计 frames/ 下有效帧 JSON 数量

    注意: 调用方需保证 frames/ 已经是"完整帧"集合 (Step 4c 已删除不完整帧).
    若在 Step 4c 之前调用, 该统计会把"无 GT" / "缺传感器" 的不完整帧也算进去.
    """
    frames_dir = Path(clip_dir) / "frames"
    if not frames_dir.is_dir():
        return 0
    return len([p for p in frames_dir.glob("*.json")
                if not p.name.startswith("_") and p.name != "frame_list.json"])


# 完整帧定义 (three_d_fusion): sensors 字段中所有 *_lidar / *_camera 引用文件存在,
#   且 GT (GT_OBJECT_V2 优先, 兜底 GT_OBJECT) 引用文件存在; localization 若被引用则文件也得存在.
#   不满足任一项即视为"不完整帧": frame json 直接删除, 后续 Step 10.5 / Step 11 会回收孤儿传感器和定位.
GT_DIR_CANDIDATES_PRUNE = ("GT_OBJECT_V2", "GT_OBJECT")


def _is_sensor_key(key: str) -> bool:
    """判断 sensors 字段的 key 是否是传感器 (而非 GT / localization / calibration 等).

    支持的 key 命名 (后缀 + 前缀 两种风格):
      - *_lidar  / lidar_*      (lidar 传感器, 如 front_long_lidar / lidar_front_long)
      - *_camera / camera_*     (camera 传感器, 如 front_long_camera / camera_front_long_h265compressed)
    不含上述子串的 key 视为非传感器 (如 GT_OBJECT_V2 / localization / main_sensor).
    """
    if not isinstance(key, str) or not key:
        return False
    kl = key.lower()
    if kl.startswith("lidar_") or kl.endswith("_lidar"):
        return True
    if kl.startswith("camera_") or kl.endswith("_camera"):
        return True
    return False


def _key_to_sensor_dir(key: str) -> str:
    """根据 sensors JSON key 推断传感器目录名 (前缀式 -> 后缀式).

    命名风格映射:
      - camera_<X>_<Y>_h265compressed -> <X>_<Y>_camera  (前缀式相机, e.g. front_long_camera)
      - lidar_<X>                      -> <X>_lidar        (前缀式 lidar, e.g. front_long_lidar)
      - 其余 (后缀式如 front_long_camera / side_lidar)  -> 原样返回
    """
    if key.startswith("camera_") and key.endswith("_h265compressed"):
        inner = key[len("camera_"):-len("_h265compressed")]
        return f"{inner}_camera"
    if key.startswith("lidar_") and not key.endswith("_lidar"):
        inner = key[len("lidar_"):]
        return f"{inner}_lidar"
    return key


def _parse_sensor_ref(key: str, val: str, data_root: Path) -> tuple:
    """解析 sensors 引用为 (sensor_dir, bare_filename, abs_path).

    val 形式:
      - "sensor_dir/filename.ext" -> (sensor_dir, filename.ext)
      - "filename.ext" (裸名)      -> sensor_dir 由 key 推断:
        * key 本身已是后缀式目录名 (如 front_long_camera / side_lidar) -> sensor_dir = key
        * key 是前缀式 (camera_*_h265compressed / lidar_*) -> 按 _key_to_sensor_dir
          转换为后缀式 (front_long_camera / front_long_lidar)
    路径拼装: data_root / sensor_dir / bare, 文件可能不存在 (调用方决定如何处理).
    """
    if not isinstance(val, str):
        return "", "", data_root
    if "/" in val:
        sensor_dir, bare = val.split("/", 1)
    else:
        sensor_dir = _key_to_sensor_dir(key)
        bare = val
    return sensor_dir, bare, data_root / sensor_dir / bare


def _prune_non_complete_frames(clip_dir, tag: str = "") -> tuple:
    """Step 4b-0: 删除 complete=false 的 frame JSON (上游帧匹配阶段写入).

    保留规则:
      - complete == True           -> 保留 (上游判定传感器匹配齐全的完整帧)
      - complete 字段缺失 / 非法   -> 保留 (历史数据无该字段,
        交给后续 4b GT 绑定 / 4c 文件存在性判定正常过滤)
      - complete == False          -> 删除 (上游判定传感器匹配不全)
      - JSON 解析失败 / 顶层非 dict -> 删除 (文件本身损坏, 无法参与后续匹配)
    被删帧的孤儿传感器文件由 Step 10.5 统一回收.
    在 GT 绑定 (Step 4b) 之前执行, 不完整帧不参与 GT 匹配与推送.

    :return: (kept_count, kept_legacy_count, deleted_false_count,
              deleted_invalid_count, reason_samples)
             kept_legacy_count: 保留帧中 complete 字段缺失/非法的数量 (历史数据)
    """
    frames_dir = resolve_data_root(str(clip_dir)) / "frames"
    if not frames_dir.is_dir():
        return 0, 0, 0, 0, []

    kept_legacy = 0
    deleted_false = 0
    deleted_invalid = 0
    reason_samples: list = []
    for jf in sorted(frames_dir.glob("*.json")):
        if jf.name.startswith("_") or jf.name == "frame_list.json":
            continue
        reason = ""
        try:
            data = json.loads(jf.read_text(encoding="utf-8"))
        except Exception as e:
            reason = f"JSON 解析失败 ({e})"
            deleted_invalid += 1
        else:
            if not isinstance(data, dict):
                reason = "顶层不是 dict"
                deleted_invalid += 1
            elif data.get("complete") is True:
                continue
            elif data.get("complete") is False:
                reason = "complete=false"
                deleted_false += 1
            else:
                # complete 缺失/非法: 历史数据无该字段, 保留并走后续匹配对齐逻辑,
                # 完整性由 4c 按引用文件存在性判定兜底, 不在此处直接删除.
                kept_legacy += 1
                continue
        if reason:
            try:
                jf.unlink(missing_ok=True)
                if len(reason_samples) < 5:
                    reason_samples.append(f"{jf.name}: {reason}")
            except OSError:
                pass

    kept = sum(1 for p in frames_dir.glob("*.json")
               if not p.name.startswith("_") and p.name != "frame_list.json")
    return kept, kept_legacy, deleted_false, deleted_invalid, reason_samples


def _prune_incomplete_frames(clip_dir, tag: str = "") -> tuple:
    """Step 4c: 扫描 frames/*.json, 删除不完整帧 (无 GT 或缺传感器/定位引用文件).

    完整帧判定:
      - sensors 字段中所有 *_lidar 与 *_camera 引用文件必须存在
      - sensors[GT_OBJECT_V2] (或 sensors[GT_OBJECT]) 引用文件必须存在
      - sensors[localization] 若存在则文件必须存在 (sensors 无该 key 不算缺失)

    不满足任一项 -> 删除 frame json, 记录缺失原因 (前 5 条样本).

    :return: (complete_count, deleted_count, reason_samples)
    """
    data_root = resolve_data_root(str(clip_dir))
    frames_dir = data_root / "frames"
    if not frames_dir.is_dir():
        return 0, 0, []

    gt_dir_name = next((n for n in GT_DIR_CANDIDATES_PRUNE
                        if (data_root / n).is_dir()), None)

    deleted = 0
    reason_samples: list = []
    for jf in sorted(frames_dir.glob("*.json")):
        if jf.name.startswith("_") or jf.name == "frame_list.json":
            continue
        try:
            data = json.loads(jf.read_text(encoding="utf-8"))
        except Exception as e:
            try:
                jf.unlink(missing_ok=True)
            except OSError:
                pass
            deleted += 1
            if len(reason_samples) < 5:
                reason_samples.append(f"{jf.name}: JSON 解析失败 ({e})")
            continue
        if not isinstance(data, dict):
            try:
                jf.unlink(missing_ok=True)
            except OSError:
                pass
            deleted += 1
            if len(reason_samples) < 5:
                reason_samples.append(f"{jf.name}: 顶层不是 dict")
            continue

        sensors = data.get("sensors") or {}
        if not isinstance(sensors, dict):
            sensors = {}

        missing: list = []
        # 1. 所有 *_lidar / *_camera 引用文件必须存在
        for key, val in sensors.items():
            if not isinstance(val, str) or not val:
                continue
            bare = val.split("/", 1)[-1]
            if key.endswith("_lidar") or key.endswith("_camera"):
                fp = data_root / key / bare
                if not fp.is_file():
                    missing.append(f"sensor:{key}={bare}")
        # 2. GT 必须匹配到 (V2 优先, 兜底 GT_OBJECT)
        gt_bound = False
        if gt_dir_name:
            gt_val = sensors.get(gt_dir_name)
            if isinstance(gt_val, str) and gt_val:
                bare = gt_val.split("/", 1)[-1]
                if (data_root / gt_dir_name / bare).is_file():
                    gt_bound = True
        if not gt_bound:
            missing.append(f"gt:{gt_dir_name or 'GT_OBJECT_V2'}")
        # 3. localization 若在 sensors 中, 文件必须存在
        loc_val = sensors.get("localization")
        if isinstance(loc_val, str) and loc_val:
            bare = loc_val.split("/", 1)[-1]
            if not (data_root / "localization" / bare).is_file():
                missing.append(f"localization={bare}")

        if missing:
            try:
                jf.unlink(missing_ok=True)
                deleted += 1
                if len(reason_samples) < 5:
                    reason_samples.append(f"{jf.name}: 缺 {missing}")
            except OSError:
                pass

    complete = sum(1 for p in frames_dir.glob("*.json")
                   if not p.name.startswith("_") and p.name != "frame_list.json")
    return complete, deleted, reason_samples


def _prune_frames_missing_sensors_and_cleanup(clip_dir, tag: str = "") -> tuple:
    """Step 4d: 推送前校验, 删除传感器缺失的 frame 及其引用的孤儿传感器文件.

    与 Step 4c 的区别:
      - 4c 只检查 "sensors 中所有引用文件都存在" 且同时检查 GT / localization;
        不完整仅删除 frame JSON, 传感器文件留待 Step 10.5 回收.
      - 4d 只看传感器 (lidar_* / camera_* / *_lidar / *_camera) 是否齐全; GT / localization 不看 (由 4c 处理).
        不完整的 frame 在本步直接删除, 且同时清理该 frame 引用的传感器文件 (避免推送臃肿).

    处理流程 (两遍扫描):
      1. 收集所有 "传感器齐全的 frame"  -> 设 alive_frames 集合
      2. 构造 (sensor_dir, filename) -> 被 alive_frames 引用次数 的反向索引
      3. 对非 alive frame:
         - 删除 frame JSON
         - 对该 frame 引用的每个传感器文件, 若不被任何 alive frame 引用, 删除

    安全机制: 同一传感器文件被多个 frame 共享时 (极少数情况), 只删未被引用的
    (避免误删 alive frame 仍在用的文件). 仅处理传感器 key (lidar / camera),
    GT / localization / calibration 等不在本步范围.

    :return: (alive_count, deleted_frame_count, deleted_sensor_count, reason_samples)
    """
    data_root = resolve_data_root(str(clip_dir))
    frames_dir = data_root / "frames"
    if not frames_dir.is_dir():
        return 0, 0, 0, []

    # ---- 第一遍: 判定 alive frame + 收集 alive frame 引用的传感器文件 ----
    alive_frames: set = set()            # alive frame 名称
    alive_refs: set = set()              # alive frame 引用的 (sensor_dir, filename) 对
    frame_sensor_refs: dict = {}         # frame_name -> [(sensor_dir, filename, abs_path)]
    reason_samples: list = []

    for jf in sorted(frames_dir.glob("*.json")):
        if jf.name.startswith("_") or jf.name == "frame_list.json":
            continue
        try:
            data = json.loads(jf.read_text(encoding="utf-8"))
        except Exception as e:
            if len(reason_samples) < 5:
                reason_samples.append(f"{jf.name}: JSON 解析失败 ({e})")
            continue
        if not isinstance(data, dict):
            if len(reason_samples) < 5:
                reason_samples.append(f"{jf.name}: 顶层不是 dict")
            continue

        sensors = data.get("sensors") or {}
        if not isinstance(sensors, dict):
            sensors = {}

        refs: list = []         # [(sensor_dir, filename, abs_path)]
        missing: list = []
        for key, val in sensors.items():
            if not isinstance(val, str) or not val:
                continue
            if not _is_sensor_key(key):
                continue
            sensor_dir, bare, fp = _parse_sensor_ref(key, val, data_root)
            refs.append((sensor_dir, bare, fp))
            if not fp.is_file():
                missing.append(f"{key}={sensor_dir}/{bare}")
        frame_sensor_refs[jf.name] = refs

        if missing:
            # 传感器缺失 -> 非 alive, 记录原因
            if len(reason_samples) < 5:
                reason_samples.append(f"{jf.name}: 缺传感器 {missing}")
        else:
            alive_frames.add(jf.name)
            for sensor_dir, bare, _ in refs:
                alive_refs.add((sensor_dir, bare))

    # ---- 第二遍: 删非 alive frame 及其引用的孤儿传感器文件 ----
    deleted_frame = 0
    deleted_sensor = 0
    for fname, refs in frame_sensor_refs.items():
        if fname in alive_frames:
            continue
        jf = frames_dir / fname
        try:
            jf.unlink(missing_ok=True)
            deleted_frame += 1
        except OSError:
            pass
        for sensor_dir, bare, fp in refs:
            # 二次保护: 若该文件还被某个 alive frame 引用, 跳过不删
            if (sensor_dir, bare) in alive_refs:
                continue
            try:
                if fp.is_file():
                    fp.unlink(missing_ok=True)
                    deleted_sensor += 1
            except OSError:
                pass

    return len(alive_frames), deleted_frame, deleted_sensor, reason_samples


def _dedup_frames_by_sensor_refs(clip_dir, tag: str = "") -> tuple:
    """Step 4e: 推送前校验, 对 frame JSON 之间的传感器引用去重.

    处理逻辑 (按文件名顺序):
      1. 维护 seen_refs: 已被前面 frame 引用过的 (sensor_dir, filename) 集合
      2. 遍历 frames/*.json:
         - 收集当前 frame 的 lidar / camera 引用 (lidar_* / camera_* / *_lidar / *_camera)
         - 若其中任意 (sensor_dir, filename) 在 seen_refs 中已存在 -> 重复 frame
            * 删除 frame JSON
            * 仅删除该 frame 独有的传感器文件, 重复的保留 (第一个 frame 还在用)
         - 否则保留, 将该 frame 的所有引用加入 seen_refs

    与 4d 的区别:
      - 4d 删除 "传感器缺失" 的 frame (引用文件不存在)
      - 4e 删除 "传感器引用重复" 的 frame (引用了前面 frame 已引用的传感器)
    仅处理传感器 key (lidar / camera), GT / localization / calibration 不参与.

    :return: (kept_count, deleted_frame_count, deleted_sensor_count, reason_samples)
    """
    data_root = resolve_data_root(str(clip_dir))
    frames_dir = data_root / "frames"
    if not frames_dir.is_dir():
        return 0, 0, 0, []

    seen_refs: set = set()        # 已被前面 frame 引用的 (sensor_dir, filename)
    kept_count = 0
    deleted_frame = 0
    deleted_sensor = 0
    reason_samples: list = []

    for jf in sorted(frames_dir.glob("*.json")):
        if jf.name.startswith("_") or jf.name == "frame_list.json":
            continue
        try:
            data = json.loads(jf.read_text(encoding="utf-8"))
        except Exception as e:
            if len(reason_samples) < 5:
                reason_samples.append(f"{jf.name}: JSON 解析失败 ({e})")
            continue
        if not isinstance(data, dict):
            if len(reason_samples) < 5:
                reason_samples.append(f"{jf.name}: 顶层不是 dict")
            continue

        sensors = data.get("sensors") or {}
        if not isinstance(sensors, dict):
            sensors = {}

        # 收集当前 frame 的传感器引用 (仅 lidar / camera)
        cur_refs: list = []  # [(sensor_dir, filename, abs_path)]
        for key, val in sensors.items():
            if not isinstance(val, str) or not val:
                continue
            if not _is_sensor_key(key):
                continue
            sensor_dir, bare, fp = _parse_sensor_ref(key, val, data_root)
            cur_refs.append((sensor_dir, bare, fp))

        cur_ref_set = {(sensor_dir, bare) for sensor_dir, bare, _ in cur_refs}
        duplicates = cur_ref_set & seen_refs
        if duplicates:
            # 重复 frame -> 删除 JSON
            try:
                jf.unlink(missing_ok=True)
                deleted_frame += 1
            except OSError:
                pass
            # 仅删独有的传感器, 重复的保留
            for sensor_dir, bare, fp in cur_refs:
                if (sensor_dir, bare) in seen_refs:
                    continue
                try:
                    if fp.is_file():
                        fp.unlink(missing_ok=True)
                        deleted_sensor += 1
                except OSError:
                    pass
            if len(reason_samples) < 5:
                reason_samples.append(
                    f"{jf.name}: 引用重复传感器 {sorted(duplicates)}")
            continue

        # 无重复 -> 保留
        kept_count += 1
        for sensor_dir, bare, _ in cur_refs:
            seen_refs.add((sensor_dir, bare))

    return kept_count, deleted_frame, deleted_sensor, reason_samples


def _cleanup_orphan_sensors_and_loc(clip_dir, tag: str = "") -> tuple:
    """Step 10.5: 在删帧/删定位后, 二次清理孤儿传感器/定位/GT.

    复用 _cleanup_unmatched_sensor_data 清理 *_lidar / *_camera 下的孤儿文件;
    单独清理 localization/ 下未被任何存活帧引用 (sensors[localization]) 的 json;
    单独清理 GT_OBJECT_V2 / GT_OBJECT 下未被任何存活帧引用的孤儿 GT (避免推送后
    GT 计数 > 帧数导致 Step 13.5 校验 FAIL).

    :return: (deleted_sensor_count, deleted_loc_count, deleted_gt_count)
    """
    # 1) 复用现有逻辑: 清理未引用 *_lidar / *_camera
    deleted_sensor, _ = _cleanup_unmatched_sensor_data(str(clip_dir), tag=tag)
    data_root = resolve_data_root(str(clip_dir))
    frames_dir = data_root / "frames"
    # 2) 单独清定位 (现有 helper 不处理 localization/)
    loc_dir = data_root / "localization"
    deleted_loc = 0
    if loc_dir.is_dir():
        referenced_loc: set = set()
        for jf in sorted(frames_dir.glob("*.json")):
            if jf.name.startswith("_") or jf.name == "frame_list.json":
                continue
            try:
                d = json.loads(jf.read_text(encoding="utf-8"))
            except Exception:
                continue
            v = (d.get("sensors") or {}).get("localization")
            if isinstance(v, str) and v:
                referenced_loc.add(v.split("/", 1)[-1])
        for f in loc_dir.glob("*.json"):
            if f.name not in referenced_loc:
                try:
                    f.unlink()
                    deleted_loc += 1
                except OSError:
                    pass
    # 3) 单独清孤儿 GT (现有清理均跳过 GT 目录): 收集存活帧引用的 GT 文件名,
    #    删除 GT_OBJECT_V2 / GT_OBJECT 下未被引用的文件, 保证推送后 GT 计数 = 帧数
    deleted_gt = 0
    referenced_gt: set = set()
    if frames_dir.is_dir():
        for jf in sorted(frames_dir.glob("*.json")):
            if jf.name.startswith("_") or jf.name == "frame_list.json":
                continue
            try:
                d = json.loads(jf.read_text(encoding="utf-8"))
            except Exception:
                continue
            sensors = d.get("sensors") or {}
            if not isinstance(sensors, dict):
                continue
            for gn in GT_DIR_CANDIDATES_PRUNE:
                v = sensors.get(gn)
                if isinstance(v, str) and v:
                    referenced_gt.add(v.split("/", 1)[-1])
        for gn in GT_DIR_CANDIDATES_PRUNE:
            gt_dir = data_root / gn
            if not gt_dir.is_dir():
                continue
            for f in gt_dir.iterdir():
                if f.is_file() and f.name not in referenced_gt:
                    try:
                        f.unlink()
                        deleted_gt += 1
                    except OSError:
                        pass
    return deleted_sensor, deleted_loc, deleted_gt


# ============================================================
# 通用流水线入口
# ============================================================

def run_pipeline(project: str, base_config: BaseConfig,
                 csv_bos_url: str = "",
                 tasks: Optional[list] = None,
                 tasks_file: str = "",
                 cleanup: bool = False,
                 module_config: object = None,
                 skip_steps: Optional[set] = None,
                 skip_already_pushed: bool = True) -> list:
    """通用流水线 - 加载 tasks 后逐 clip 调用 process_one_clip

    :param project:       业务模块名
    :param base_config:   公共配置
    :param csv_bos_url:   CSV 的 BOS 地址或本地路径 (与 tasks/tasks_file 二选一)
    :param tasks:         前置流程输出的 tasks 列表
    :param tasks_file:    tasks JSON 文件路径
    :param cleanup:       已弃用 (保留签名兼容); 本地目录现在每个 clip 结束后
                          无论成功还是失败都会清理 (dry_run 除外)
    :param module_config: 业务模块配置 (None 时由模块自动派生)
    :param skip_steps:    跳过的步骤编号集合 (本地测试用)
    :param skip_already_pushed: Step 0 开关 (True=若已推送且校验通过则跳过, 默认 True)
    :return: 结果列表
    """
    # 从 registry 子模块导入 (而非 from gt_push_prehandle import get_module):
    # Ray worker 上 component.py 注入的是 stub 包对象 (不执行 __init__.py 重导出),
    # 包根属性 get_module 不存在, 但经由 stub.__path__ 导入子模块是通的。
    from gt_push_prehandle.registry import get_module

    # 加载 tasks
    if tasks is None:
        if tasks_file:
            with open(tasks_file, "r", encoding="utf-8") as f:
                tasks = json.load(f)
        elif csv_bos_url:
            local_csv = fetch_csv(csv_bos_url, base_config.work_dir,
                                  ak=base_config.src.ak,
                                  sk=base_config.src.sk,
                                  endpoint=base_config.src.endpoint)
            tasks = load_rows(local_csv)
        else:
            raise ValueError("需要提供 tasks / tasks_file / csv_bos_url 之一")

    module = get_module(project)

    # ⭐ 必填环境变量: BOS_BUCKET (校验 / 上传 {clip_name}.json 共用同一桶,
    # 缺失会让幂等护栏和 json 推送两端都静默跳过, 强制起手检查)
    _bos_bucket_env = (os.environ.get("BOS_BUCKET") or "").strip()
    if not _bos_bucket_env:
        raise ValueError(
            "[run_pipeline] 环境变量 BOS_BUCKET 未配置或为空: "
            "请在平台组件参数 / 运行环境中显式设置 BOS_BUCKET "
            "(用于 Step 0 幂等护栏查询 + {clip_name}.json 推送)"
        )

    results = []

    # 调用方显式指定的推送前缀 (空 = 由项目映射表按 project/date 逐 task 渲染)
    _explicit_prefix = base_config.dst_prefix

    for i, task in enumerate(tasks):
        clip_name = task.get("clip_name", f"task_{i}")
        print(f"\n{'=' * 60}")
        print(f"[{i + 1}/{len(tasks)}] clip: {clip_name}")
        print(f"{'=' * 60}")

        # 每个 task 可能有自己的 project (如 CSV 行含 project 列)
        task_project = task.get("project", "").strip() or project
        if task_project != project:
            module = get_module(task_project)

        # 每个 task 可覆盖 push_date
        task_date = task.get("date", "").strip()
        if task_date:
            base_config.push_date = task_date

        # 按项目映射表填充推送前缀/凭证 (apply_project 此前从未被调用,
        # 导致 dst_prefix 为空, 推送路径退化为 bos:/{bucket}/{clip_name})。
        # 逐 task 重渲染: 尊重 per-task 的 project 与 push_date;
        # 调用方显式传入的前缀 (_explicit_prefix 非空) 不被覆盖。
        base_config.project = task_project
        base_config.dst_prefix = _explicit_prefix
        base_config.apply_project()

        per_module_config = module_config
        if per_module_config is None:
            per_module_config = module.config_from_base(base_config)

        ctx = PipelineContext(
            src=base_config.src,
            dst=base_config.dst,
            upload_base=base_config.dst_upload_base,
            work_dir=base_config.work_dir,
            dst_bucket=base_config.dst_bucket,
            upload_workers=base_config.upload_workers,
            download_workers=base_config.gt_download_workers,
            dry_run=base_config.dry_run,
            skip_steps=skip_steps or set(),
            skip_already_pushed=skip_already_pushed,
        )

        try:
            result = process_one_clip(task, base_config, ctx, module, per_module_config)
        finally:
            # 无论成功/失败/异常都清理本地 clip 目录 (dry_run 除外,
            # 预览模式下本地数据是产物; skip_steps 非空时步骤被跳过,
            # 产物可能仅存于本地, 同样保留); 已推送成功的 clip 数据在
            # 远端, 本地残留无保留价值
            if not ctx.dry_run and not ctx.skip_steps:
                task_dir = Path(base_config.work_dir) / clip_name
                if task_dir.exists():
                    try:
                        shutil.rmtree(task_dir, ignore_errors=True)
                        print(f"  已清理本地目录: {task_dir}")
                    except Exception as e:
                        print(f"  清理失败: {e}")
        results.append(result)

        status = "OK " if result["status"] == "success" else "FAIL"
        if result["status"] == "skipped":
            status = "SKIP"
        print(f"[{status}] {clip_name}: {result.get('error', '')}")

    return results


def process_one_clip(row: dict, base: BaseConfig, ctx: PipelineContext,
                     module: BaseModule, module_config: object) -> dict:
    """处理单个 clip 的完整流程 (13 步顺序执行), 返回结果 dict"""
    clip_name = row["clip_name"]
    # project 优先级: CSV 行级覆盖 > base.project
    # (与 run_pipeline 中 task_project 的优先级保持一致,
    #  否则 module 切换为 lane_bev_2d 但 GT 下载仍走 three_d_fusion 全量逻辑)
    project = row.get("project", "").strip() or base.project
    result = {
        "clip_name": clip_name,
        "project": project,
        "date": row.get("date", ""),
        "frame_count": row.get("frame_count", ""),
        "clip_addr": row.get("clip_addr", ""),
        "zip_addr": row.get("zip_addr", ""),
        "raw_data_addr": row.get("raw_data_addr", ""),
        "gt_path": row.get("gt_path", ""),
        "accept_detail_addr": row.get("accept_detail_addr", ""),
        "status": "failed",
        "error": "",
        "push_addr": "",
        "task_dir": "",
    }
    # 从 task["tag"] 提取 scene 字段
    _tag_list = row.get("tag") or []
    if isinstance(_tag_list, list) and _tag_list:
        _tag0 = _tag_list[0] if isinstance(_tag_list[0], dict) else {}
        _scene = _tag0.get("scene")
        if _scene is not None:
            result["scene"] = _scene
    t0 = time.time()

    def log(msg):
        print(f"[{clip_name}] ({time.time() - t0:.0f}s) {msg}")

    # ⭐ 必填环境变量: BOS_BUCKET (覆盖 CLI 直接调用 process_one_clip 的场景)
    if not (os.environ.get("BOS_BUCKET") or "").strip():
        raise ValueError(
            f"[{clip_name}] 环境变量 BOS_BUCKET 未配置或为空: "
            "请在运行环境中设置 BOS_BUCKET "
            "(用于 Step 0 幂等护栏查询 + {clip_name}.json 推送)"
        )

    # ================================================================
    # Step 0: 已推送校验 (幂等性护栏)
    #   检查 bos:/{src_bucket}/gt_push_info/parse/{date}/{project}/{clip_name}.json
    #   若文件存在且 push_verify.passed == true, 则跳过当前 clip 的全部步骤
    # ================================================================
    if ctx.skip_already_pushed:
        log("Step 0: 检查是否已推送 (skip_already_pushed=True)")
        # 校验用 bucket 直接读环境变量 BOS_BUCKET (不带兑底链;
        # 校验和上传两端必须完全一致, 否则幂等护栏会失效)
        _check_src_bucket = (os.environ.get("BOS_BUCKET") or "").strip()
        _check_date = (row.get("date") or base.push_date or "").strip()

        # 打印校验目标路径 (与 push_clip_stats_info / check_already_pushed 同一路径约定)
        _proj_for_log = str(project or "").strip()
        if _check_src_bucket and _check_date:
            if _proj_for_log:
                _check_remote_key = f"gt_push_info/parse/{_check_date}/{_proj_for_log}/{clip_name}.json"
            else:
                _check_remote_key = f"gt_push_info/parse/{_check_date}/{clip_name}.json"
            log(f"Step 0: 校验路径 -> bos:/{_check_src_bucket}/{_check_remote_key}")
        else:
            log(f"Step 0: 校验路径不完整 (src_bucket={_check_src_bucket or '(空)'!r}, "
                f"date={_check_date or '(空)'!r}), check_already_pushed 将以 missing_input 兑底")

        _check_res = check_already_pushed(
            ak=ctx.src.ak, sk=ctx.src.sk, endpoint=ctx.src.endpoint,
            src_bucket=_check_src_bucket,
            date=_check_date,
            project=project,
            clip_name=clip_name,
            dry_run=ctx.dry_run,
        )
        if _check_res.get("skip"):
            existing = _check_res.get("existing") or {}
            log(f"Step 0: 跳过 (reason={_check_res.get('reason')}, "
                f"remote_key={_check_res.get('remote_key')})")
            result["status"] = "skipped"
            result["error"] = ""
            result["skip_reason"] = _check_res.get("reason") or "already_pushed_and_verified"
            result["skip_stats_url"] = (
                f"bos:/{_check_src_bucket}/{_check_res.get('remote_key')}"
                if _check_src_bucket and _check_res.get("remote_key") else ""
            )
            result["skip_existing"] = existing
            # 从已存 stats 中复用关键字段, 避免下游消费者重查
            # 复用条件: existing 有该字段 且 result 里为空 (空字符串/None/空容器),
            # result 初始化时已用 "" 占位的 push_addr/clip_addr/zip_addr/raw_data_addr/gt_path/frame_count
            # 在这里会被远端值覆盖, 而 row 原生传入的真实值会被保留
            for _k in ("push_addr", "actual_frame_count", "frame_count",
                       "gt_path", "clip_addr", "zip_addr", "raw_data_addr",
                       "scene", "gt_bound", "videos"):
                if _k in existing and not result.get(_k):
                    result[_k] = existing[_k]
            log(f"Step 0: 完成 (跳过) -> 复用远端 stats, 不进入 Step 1-13")
            return result
        else:
            _reason = _check_res.get("reason") or ""
            if _reason == "not_found":
                # 常见场景: 首次推送 或 校验文件不存在; 不当作异常
                log(f"Step 0: 未找到 {clip_name}.json (remote_key={_check_res.get('remote_key') or 'N/A'}), "
                    f"需要运行流程")
            else:
                log(f"Step 0: 不跳过 (reason={_check_res.get('reason')}, "
                    f"remote_key={_check_res.get('remote_key') or 'N/A'}"
                    f"{', error=' + str(_check_res.get('error')) if _check_res.get('error') else ''})")

    # 模块配置 (延迟初始化)
    if module_config is None:
        module_config = module.config_from_base(base)

    # avm 独立模块: 按 project 条件导入 avm 独立副本的 frames_updater
    # (avm 模块不引用 three_d_fusion, 使用自己的 frames_updater)
    global _frames_updater, update_frames_json, bind_localization_to_frames
    if project == "avm":
        from gt_push_prehandle.avm.frames_updater import (
            update_frames_json as _avm_update_frames_json,
            bind_localization_to_frames as _avm_bind_loc,
        )
        update_frames_json = _avm_update_frames_json
        bind_localization_to_frames = _avm_bind_loc

    try:
        # ================================================================
        # Step 1: 下载 clip 数据 / 压缩包解压
        #   lane_bev_2d 选择性下载: 始终排除 ins_data/ins_data_bev 和
        #   localization/localization_v2 (json 目录由 Step 1b 统一处理)
        # ================================================================
        log("Step 1: 下载 clip 数据")
        t_step = time.time()
        exclude_dirs = None
        _clip_addr_raw = (row.get("clip_addr") or "").strip()
        if project == "lane_bev_2d" and _clip_addr_raw.startswith("bos:/"):
            exclude_dirs = ["ins_data", "ins_data_bev", "localization", "localization_v2"]
            log("Step 1: 排除 ins_data/ins_data_bev/localization/localization_v2 (由 Step 1b 处理)")
        clip_dir, src_kind, zip_local, err = prepare_clip(
            row, base.work_dir,
            ak=ctx.src.ak, sk=ctx.src.sk, endpoint=ctx.src.endpoint,
            dry_run=ctx.dry_run,
            download_workers=ctx.download_workers,
            exclude_dirs=exclude_dirs)
        if err:
            result["error"] = err
            return result
        result["src_kind"] = src_kind

        clip_addr = (row.get("clip_addr") or "").strip()
        zip_addr = (row.get("zip_addr") or "").strip()
        # zip_addr 优先 (不管 clip_addr 是否为空): 只要提供了 zip 就走解压+上传模式,
        # GT 以 Step 2 从 gt_path 下载的版本为准 (覆盖包内旧 GT)
        # avm 例外: clip_addr 非空时 prepare_clip 走 clip_addr 直下, zip_local 为空,
        #   解压分支天然跳过
        need_unzip_upload = bool(zip_addr)

        # zip 模式: 解压
        if need_unzip_upload and zip_local:
            log("Step 1: 解压 zip 包")
            if not ctx.dry_run:
                clip_dir, extract_err = extract_zip(zip_local, base.work_dir, clip_name)
                if extract_err:
                    result["error"] = extract_err
                    return result
            else:
                log("  [dry_run] 跳过解压")
        # 解压后清理: 如果 frames 下存在 frame_list.json, 先删除
        if clip_dir and clip_dir.exists():
            from gt_push_prehandle.common.clip_layout import resolve_data_root
            _dr = resolve_data_root(str(clip_dir))
            _frames_dir = _dr / "frames"
            _frame_list_json = _frames_dir / "frame_list.json"
            if _frame_list_json.exists():
                try:
                    _frame_list_json.unlink()
                    log(f"  已删除残留 frame_list.json: {_frame_list_json}")
                except OSError as e:
                    log(f"  删除 frame_list.json 告警: {e}")
        log(f"Step 1: 完成 ({time.time() - t_step:.1f}s, 来源={src_kind})")

        # ================================================================
        # Step 1b: 车道线定位数据下载 (仅 lane_bev_2d)
        #   优先 clip_addr/localization_v2 -> data_root/localization,
        #   无 localization_v2 时下载 clip_addr/localization
        # ================================================================
        if project == "lane_bev_2d" and clip_dir and clip_dir.exists() and not ctx.dry_run:
            log("Step 1b: 下载定位数据 (优先 localization_v2)")
            t_step = time.time()
            loc_local, loc_n_json, loc_err = download_lane_localization(
                clip_addr, str(clip_dir),
                ak=ctx.src.ak, sk=ctx.src.sk, endpoint=ctx.src.endpoint,
                download_workers=ctx.download_workers)
            if loc_err:
                log(f"Step 1b: 告警 (不阻断): {loc_err}")
            else:
                result["loc_local"] = loc_local
                result["loc_n_json"] = loc_n_json
                log(f"Step 1b: 完成 ({time.time() - t_step:.1f}s, {loc_n_json} 个 json) -> {loc_local}")

        # ================================================================
        # Step 2: 下载 GT 数据 (每次都强制下载并覆盖本地已有 GT, 直接落 clip_dir)
        #   three_d_fusion: 全量 gt_path -> clip_dir/label_result
        #   lane_bev_2d:    优先 gt_path/clips_200x100 -> clip_dir/clips_200x100
        #                   回退 gt_path/{clip_name}.json  -> clip_dir/label_result
        # ================================================================
        gt_path = (row.get("gt_path") or "").strip()
        if gt_path:
            log(f"Step 2: 下载 GT -> {gt_path}")
            t_step = time.time()
            if not ctx.dry_run:
                gt_local, gt_err = download_gt(
                    gt_path, str(clip_dir),
                    ak=ctx.src.ak, sk=ctx.src.sk, endpoint=ctx.src.endpoint,
                    project=project,
                    download_workers=base.gt_download_workers)
                if gt_err:
                    result["error"] = f"GT 下载失败: {gt_err}"
                    return result
                result["gt_local"] = gt_local
                log(f"Step 2: 完成 ({time.time() - t_step:.1f}s) -> {gt_local}")
            else:
                log("  [dry_run] 跳过 GT 下载")
        else:
            log("Step 2: gt_path 为空, 跳过")

        # ================================================================
        # Step 3: 回传源 BOS (可选, clip_addr 为空时跳过 GT 回传)
        #   - clip_addr 非空: 只推 GT 到源 BOS (原始数据已在源侧, 不重复上传)
        #   - clip_addr 为空: 跳过 GT 回传, 不阻断流程 (clip 数据仍由 Step 13 push_clip 推送到目标 BOS)
        # ================================================================
        if 3 in ctx.skip_steps:
            log("Step 3: 跳过 (本地测试模式)")
        elif clip_addr:
            # clip_addr 非空: 只推送 GT 到源 BOS, 不推送原始数据 (原始数据已存在)
            # GT 统一在 clip_dir 下 (Step 2 直接落 clip_dir):
            #   lane_bev_2d:    clip_dir/clips_200x100
            #   three_d_fusion: clip_dir/label_result
            gt_subdir = "clips_200x100" if project == "lane_bev_2d" else "label_result"
            gt_local_dir = Path(clip_dir) / gt_subdir if clip_dir else None
            if gt_local_dir and gt_local_dir.is_dir() and any(gt_local_dir.iterdir()):
                log(f"Step 3: 推送 {gt_subdir} 到源 BOS -> {clip_addr}/{gt_subdir}/ "
                    f"(clip_addr 非空, 不推送原始数据)")
                t_step = time.time()
                if not ctx.dry_run:
                    gt_url, gt_err = push_gt_to_src_bos(
                        str(clip_dir), clip_addr,
                        src_ak=ctx.src.ak, src_sk=ctx.src.sk, src_endpoint=ctx.src.endpoint,
                        gt_subdir=gt_subdir, tag=clip_name,
                        upload_workers=base.upload_workers)
                    if gt_err:
                        log(f"  告警 (不阻断): {gt_err}")
                    else:
                        log(f"Step 3: 完成 ({time.time() - t_step:.1f}s) -> {gt_url}")
                else:
                    log("  [dry_run] 跳过")
            else:
                log("Step 3: 无需上传 (clip_addr 模式, 数据已在源 BOS)")
        else:
            log("Step 3: clip_addr 为空, 跳过 GT 回传 (clip 数据由 Step 13 push_clip 推送到目标 BOS)")

        # ================================================================
        # Step 4: GT 数据对齐及绑定，写入到 frames
        #   4a. 重命名 label_result -> GT_OBJECT_V2 (仅 three_d_fusion)
        #   4b. GT 与帧时间戳对齐并绑定
        # ================================================================
        if project in ("three_d_fusion", "avm") and clip_dir and clip_dir.exists():
            log("Step 4: GT 数据对齐及绑定 -> frames")
            t_step = time.time()
            if project == "avm":
                from gt_push_prehandle.avm.frames_updater import bind_gt_to_frames
                from gt_push_prehandle.avm.config import AvmConfig
                _cfg = module_config if isinstance(module_config, AvmConfig) else AvmConfig()
            else:
                from gt_push_prehandle.three_d_fusion.frames_updater import bind_gt_to_frames
                from gt_push_prehandle.three_d_fusion.config import ThreeDFusionConfig
                _cfg = module_config if isinstance(module_config, ThreeDFusionConfig) else ThreeDFusionConfig()
            # 4a. 重命名 label_result -> GT_OBJECT_V2
            label_result_dir = Path(clip_dir) / "label_result"
            gt_object_dir = Path(clip_dir) / "GT_OBJECT_V2"
            if label_result_dir.exists() and not gt_object_dir.exists():
                try:
                    label_result_dir.rename(gt_object_dir)
                    result["gt_local"] = str(gt_object_dir)
                    log(f"  4a: 重命名 label_result -> GT_OBJECT_V2")
                except OSError as e:
                    log(f"  4a: 重命名告警: {e}")
            # 4b-0. 过滤 complete=false 帧 (不完整帧不参与 GT 绑定与推送,
            #        孤儿传感器由 Step 10.5 回收; 无 complete 字段的历史数据保留,
            #        走后续 GT 绑定 / 4c 存在性判定正常过滤)
            kept_n, kept_legacy_n, del_false_n, del_invalid_n, samples_nc = \
                _prune_non_complete_frames(str(clip_dir), tag=clip_name)
            result["non_complete_frames_deleted"] = del_false_n + del_invalid_n
            log(f"  4b-0: 过滤 complete=false 帧 (保留 {kept_n}"
                f"{f', 含无 complete 字段历史帧 {kept_legacy_n}' if kept_legacy_n else ''}, "
                f"删 complete=false {del_false_n}, 删损坏/非法 {del_invalid_n})")
            for _r in samples_nc:
                log(f"  样本: {_r}")
            # 4b. GT 与帧时间戳精确绑定 (一 GT 一 frame, 严格时间戳相等)
            n_gt, gt_bind_err = bind_gt_to_frames(
                str(clip_dir), tag=clip_name)
            if gt_bind_err:
                log(f"  告警: {gt_bind_err}")
            result["gt_bound"] = n_gt
            log(f"Step 4: 完成 ({time.time() - t_step:.1f}s, 绑定 {n_gt} 帧)")
            # ============================================================
            # Step 4c: 清理不完整帧 (无 GT 或缺传感器/定位引用)
            #   完整帧定义: sensors 中所有 *_lidar / *_camera 引用文件存在 +
            #               GT_OBJECT_V2 (兑底 GT_OBJECT) 引用文件存在;
            #               localization 若在 sensors 中, 文件也得存在
            #   不满足任一项 -> 删除 frame json, 后续 Step 10.5 / Step 11 回收孤儿传感器
            # ============================================================
            log("Step 4c: 清理不完整帧 (无 GT/缺传感器)")
            t_step4c = time.time()
            complete_n, del_n, reasons = _prune_incomplete_frames(
                str(clip_dir), tag=clip_name)
            result["incomplete_frames_deleted"] = del_n
            log(f"Step 4c: 完成 ({time.time() - t_step4c:.1f}s, "
                f"删 {del_n} 个, 完整 {complete_n} 个)")
            for _r in reasons:
                log(f"  样本: {_r}")
        else:
            log("Step 4: 跳过 (非 three_d_fusion/avm 或 clip_dir 不存在)")
        
        # ============================================================
        # Step 4d: 推送前校验, 清理传感器缺失的 frame + 孤儿传感器文件
        #   - 与 4c 互补: 4c 检查 sensors+GT+localization 齐全, 删 frame;
        #                 4d 再次扫, 仅看 *_lidar / *_camera 是否齐全, 删 frame + 删孤儿传感器
        #   - 仅处理 three_d_fusion 项目的 frames JSON
        #   - 二次保护: 同一传感器文件被多个 frame 共享时, 不删 (避免误删仍在用的文件)
        # ============================================================
        if project in ("three_d_fusion", "avm") and clip_dir and clip_dir.exists():
            log("Step 4d: 推送前校验 (传感器缺失 frame + 孤儿文件清理)")
            t_step4d = time.time()
            alive_n4d, del_frame_n4d, del_sensor_n4d, reasons4d = \
                _prune_frames_missing_sensors_and_cleanup(
                    str(clip_dir), tag=clip_name)
            result["missing_sensor_frames_deleted"] = del_frame_n4d
            result["orphan_sensor_files_deleted"] = del_sensor_n4d
            log(f"Step 4d: 完成 ({time.time() - t_step4d:.1f}s, "
                f"存活 {alive_n4d} 帧, 删 {del_frame_n4d} 帧, "
                f"删 {del_sensor_n4d} 个传感器文件)")
            for _r in reasons4d:
                log(f"  样本: {_r}")

        # ============================================================
        # Step 4e: 推送前校验, 对 frame JSON 之间的传感器引用去重
        #   - 保留第一个引用某传感器的 frame; 后面重复引用的 frame 视为重复
        #   - 重复 frame: 删 JSON + 仅删其独有的传感器 (重复的保留, 第一个 frame 还在用)
        #   - 仅处理 *_lidar / *_camera 后缀传感器
        # ============================================================
        if project in ("three_d_fusion", "avm") and clip_dir and clip_dir.exists():
            log("Step 4e: 推送前校验 (frame 间传感器引用去重)")
            t_step4e = time.time()
            kept_n4e, del_frame_n4e, del_sensor_n4e, reasons4e = \
                _dedup_frames_by_sensor_refs(
                    str(clip_dir), tag=clip_name)
            result["dedup_frames_deleted"] = del_frame_n4e
            result["dedup_orphan_sensor_deleted"] = del_sensor_n4e
            log(f"Step 4e: 完成 ({time.time() - t_step4e:.1f}s, "
                f"保留 {kept_n4e} 帧, 删 {del_frame_n4e} 个重复 frame, "
                f"删 {del_sensor_n4e} 个独有传感器)")
            for _r in reasons4e:
                log(f"  样本: {_r}")

        # ============================================================
        # Step 5: 标定转换为 meta.json
        # ============================================================
        if project in ("three_d_fusion", "avm") and clip_dir and clip_dir.exists():
            log("Step 5: 标定转换 -> meta.json")
            t_step = time.time()
            # 从 clip_name 提取 vehicle_id (E\d{4}_\d+) 用于标定兑底
            import re as _re_calib
            _v = _re_calib.search(r'(E\d{4}_\d+)', clip_name or "")
            _vehicle_id = _v.group(1) if _v else ""
            # 兑底源: 项目内的 calib/ 目录 (与 test_run.py _calib_fallback_from_car_configs 一致)
            _calib_root = str(Path(__file__).resolve().parent.parent / "calib")
            meta_path, calib_err = ensure_meta_json(
                str(clip_dir), tag=clip_name,
                vehicle_id=_vehicle_id, calib_root=_calib_root)
            if calib_err:
                log(f"  告警: {calib_err}")
            result["meta_json"] = str(meta_path) if meta_path else ""
            log(f"Step 5: 完成 ({time.time() - t_step:.1f}s)")
        else:
            log("Step 5: 跳过 (非 three_d_fusion/avm 或 clip_dir 不存在)")

        # ================================================================
        # Step 6: 写入 tags.json
        # ================================================================
        if clip_dir and clip_dir.exists():
            log("Step 6: 写入 tags.json")
            t_step = time.time()
            if "tag" in row:
                tags_data = row["tag"]
                tags_file = Path(clip_dir) / "tags.json"
                try:
                    tag_content = tags_data[0] if len(tags_data) == 1 else tags_data
                    with open(tags_file, "w", encoding="utf-8") as f:
                        json.dump(tag_content, f, ensure_ascii=False, indent=2)
                    result["tags_file"] = str(tags_file)
                    log(f"Step 6: 完成 ({time.time() - t_step:.1f}s, {len(tags_data)} 条标签)")
                except Exception as e:
                    log(f"  tags.json 写入失败: {e}")
            elif base.tag_file:
                if not hasattr(ctx, "_tag_loader"):
                    ctx._tag_loader = TagLoader(base.tag_file)
                tags_file = ctx._tag_loader.generate_tags_json(clip_name, str(clip_dir))
                if tags_file:
                    result["tags_file"] = tags_file
                    log(f"Step 6: 完成 ({time.time() - t_step:.1f}s, TagLoader)")
                else:
                    log("Step 6: TagLoader 未生成 tags.json")
            else:
                log("Step 6: 无标签数据, 跳过")

        # ================================================================
        # Step 7: PCD 坐标系判定及转换
        # ================================================================
        if project in ("three_d_fusion", "avm") and clip_dir and clip_dir.exists():
            log("Step 7: PCD 坐标系判定及转换")
            t_step = time.time()
            meta_path = Path(result.get("meta_json", "")) if result.get("meta_json") else None
            if meta_path and meta_path.exists():
                try:
                    with open(meta_path, "r", encoding="utf-8") as f:
                        _meta = json.load(f)
                    _in_vehicle = _meta.get("lidar_in_vehicle_frame", False)
                    # ⭐ 20260501 及之后采集: 点云均为自车坐标系, 跳过判定与变换
                    #    (兜底纠正 meta 中遗留的 False, Step 5 已优先处理)
                    if not _in_vehicle and clip_is_ego_by_name(clip_name):
                        log("Step 7: 跳过 (20260501 及之后采集, 已在自车坐标系)")
                        _meta["lidar_in_vehicle_frame"] = True
                        with open(meta_path, "w", encoding="utf-8") as f:
                            json.dump(_meta, f, indent=4, ensure_ascii=False)
                    elif _in_vehicle:
                        log("Step 7: 跳过 (已在自车坐标系)")
                    else:
                        n_t, t_err = transform_clip_pcds_lidar_to_ego(
                            str(clip_dir), _meta, tag=clip_name)
                        if t_err:
                            log(f"  告警: {t_err}")
                        else:
                            _meta["lidar_in_vehicle_frame"] = True
                            with open(meta_path, "w", encoding="utf-8") as f:
                                json.dump(_meta, f, indent=4, ensure_ascii=False)
                            result["pcd_transformed"] = n_t
                            log(f"Step 7: 完成 ({time.time() - t_step:.1f}s, {n_t} 个 PCD)")
                except (json.JSONDecodeError, OSError) as e:
                    log(f"  meta.json 读取失败: {e}")
            else:
                log("Step 7: 跳过 (无 meta.json)")
        else:
            log("Step 7: 跳过")

        # ================================================================
        # Step 8: PNG 转 JPG
        # ================================================================
        if project in ("three_d_fusion", "avm") and clip_dir and clip_dir.exists():
            log("Step 8: PNG 转 JPG")
            t_step = time.time()
            if project == "avm":
                from gt_push_prehandle.avm.config import AvmConfig
                _cfg = module_config if isinstance(module_config, AvmConfig) else AvmConfig()
            else:
                from gt_push_prehandle.three_d_fusion.config import ThreeDFusionConfig
                _cfg = module_config if isinstance(module_config, ThreeDFusionConfig) else ThreeDFusionConfig()
            n_jpg, png_err = convert_png_to_jpg(
                str(clip_dir), tag=clip_name,
                quality=_cfg.jpg_quality, remove_png=_cfg.remove_png)
            if png_err:
                log(f"  告警: {png_err}")
            # 改写 frames JSON 图片引用
            n_json_upd = 0
            n_json, upd_err = update_frames_json(str(clip_dir), tag=clip_name,
                                                  apply_pcd=False, apply_png=True)
            if not upd_err:
                n_json_upd = n_json
            result["png_converted"] = n_jpg
            if n_json_upd:
                result["frames_json_updated"] = result.get("frames_json_updated", 0) + n_json_upd
            log(f"Step 8: 完成 ({time.time() - t_step:.1f}s, {n_jpg} 张 JPG)")
        else:
            log("Step 8: 跳过")

        # ================================================================
        # Step 9: 原始数据下载并解析定位数据
        # ================================================================
        raw_addr = (row.get("raw_data_addr") or "").strip()
        if clip_dir and clip_dir.exists():
            log("Step 9: 解析定位数据" + (f" <- {raw_addr}" if raw_addr else ""))
            t_step = time.time()
            n_loc, loc_err = ensure_localization_json(
                str(clip_dir), row, ctx.work_dir,
                ak=ctx.src.ak, sk=ctx.src.sk, endpoint=ctx.src.endpoint,
                tag=clip_name)
            if loc_err:
                log(f"  告警: {loc_err}")
            result["loc_json"] = n_loc
            # 绑定定位到帧
            if n_loc > 0:
                if project == "avm":
                    from gt_push_prehandle.avm.config import AvmConfig
                    _cfg = module_config if isinstance(module_config, AvmConfig) else AvmConfig()
                else:
                    from gt_push_prehandle.three_d_fusion.config import ThreeDFusionConfig
                    _cfg = module_config if isinstance(module_config, ThreeDFusionConfig) else ThreeDFusionConfig()
                n_bound, be = bind_localization_to_frames(
                    str(clip_dir), tag=clip_name, delta_ms=_cfg.loc_delta_ms)
                if be:
                    log(f"  定位绑定告警: {be}")
                if n_bound:
                    result["loc_bound"] = n_bound
            # 注: localization 不再单独上传到源 BOS, 随 clip 一起推送到目标 BOS (Step 13)
            # 统计 localization JSON 数
            _loc_count = len(list((resolve_data_root(str(clip_dir)) / "localization").rglob("*.json"))) if (resolve_data_root(str(clip_dir)) / "localization").is_dir() else 0
            log(f"Step 9: 完成 ({time.time() - t_step:.1f}s, localization JSON={_loc_count})")
        else:
            log("Step 9: 跳过 (clip_dir 不存在)")

        # ================================================================
        # Step 10: 对齐定位数据 (删除未匹配)
        # ================================================================
        if clip_dir and clip_dir.exists():
            log("Step 10: 对齐定位数据")
            t_step = time.time()
            _dr = resolve_data_root(str(clip_dir))
            _ld = _dr / "localization"
            _fd = _dr / "frames"
            _nj = len(list(_ld.glob("*.json"))) if _ld.is_dir() else 0
            _nf = len([p for p in _fd.glob("*.json") if not p.name.startswith("_")]) if _fd.is_dir() else 0
            if _nj > 0 and _nf > 0:
                loc_matched, loc_deleted, loc_align_err = align_localization_to_frames(
                    str(clip_dir), tag=clip_name)
                if loc_align_err:
                    log(f"  告警: {loc_align_err}")
                result["loc_matched"] = loc_matched
                result["loc_deleted"] = loc_deleted
                log(f"Step 10: 完成 ({time.time() - t_step:.1f}s, {loc_matched} 匹配, {loc_deleted} 未匹配已删除)")
            else:
                log(f"Step 10: 跳过 (localization={_nj}, frames={_nf})")
        else:
            log("Step 10: 跳过")

        # ================================================================
        # Step 10.5: 二次清理孤儿传感器/定位/GT (删帧后)
        #   仅 three_d_fusion: 复用 _cleanup_unmatched_sensor_data 清传感器,
        #   单独清 localization/ 未被引用的 json, 及 GT_OBJECT_V2/GT_OBJECT 孤儿 GT
        # ================================================================
        if 10 in ctx.skip_steps or 11 in ctx.skip_steps:
            log("Step 10.5: 跳过 (本地测试模式)")
        elif project in ("three_d_fusion", "avm") and clip_dir and clip_dir.exists():
            log("Step 10.5: 二次清理孤儿传感器/定位/GT")
            t_step = time.time()
            del_sensor, del_loc, del_gt = _cleanup_orphan_sensors_and_loc(
                str(clip_dir), tag=clip_name)
            result["orphan_gt_deleted"] = del_gt
            log(f"Step 10.5: 完成 ({time.time() - t_step:.1f}s, "
                f"传感器 {del_sensor} 个, 定位 {del_loc} 个, GT {del_gt} 个)")

        # ================================================================
        # Step 11: 清理未匹配传感器数据
        # ================================================================
        if 11 in ctx.skip_steps:
            log("Step 11: 跳过 (本地测试模式)")
        elif clip_dir and clip_dir.exists():
            log("Step 11: 清理未匹配传感器数据")
            t_step = time.time()
            deleted, cleanup_err = _cleanup_unmatched_sensor_data(
                str(clip_dir), tag=clip_name)
            if cleanup_err:
                log(f"  告警: {cleanup_err}")
            result["unmatched_deleted"] = deleted
            actual_fc = _count_actual_frames(clip_dir)
            result["actual_frame_count"] = actual_fc
            log(f"Step 11: 完成 ({time.time() - t_step:.1f}s, 删除 {deleted} 个, 实际帧数 {actual_fc})")
        else:
            log("Step 11: 跳过")

        # ================================================================
        # Step 12: 模块转换 (frames迁移 + 视频生成)
        # ================================================================
        log(f"Step 12: [{module.name}] 模块转换 (frames迁移 + 视频)")
        t_step = time.time()
        convert_result = module.convert(clip_dir, row, module_config, ctx)
        if convert_result.get("status") == "failed":
            result["error"] = convert_result.get("error", "")
        for k, v in convert_result.items():
            if k not in result:
                result[k] = v
        # 视频生成 (three_d_fusion / avm)
        if project in ("three_d_fusion", "avm") and clip_dir and clip_dir.exists():
            if project == "avm":
                from gt_push_prehandle.avm.config import AvmConfig
                _cfg = module_config if isinstance(module_config, AvmConfig) else AvmConfig()
            else:
                from gt_push_prehandle.three_d_fusion.config import ThreeDFusionConfig
                _cfg = module_config if isinstance(module_config, ThreeDFusionConfig) else ThreeDFusionConfig()
            videos, vid_err = generate_videos(
                str(clip_dir), tag=clip_name,
                fps=_cfg.video_fps, projection=_cfg.video_projection)
            if vid_err:
                log(f"  视频生成告警: {vid_err}")
            if videos:
                result["videos"] = [str(v) for v in videos]
        # 注: GT 重命名 label_result -> GT_OBJECT_V2 已在 Step 4 完成
        log(f"Step 12: 完成 ({time.time() - t_step:.1f}s)")

        # ================================================================
        # Step 13: 推送 clip 数据至目标 BOS
        # ================================================================
        if 13 in ctx.skip_steps:
            log("Step 13: 跳过 (本地测试模式)")
            result["push_addr"] = ""
            result["status"] = convert_result.get("status", "success")
            return result
        if not ctx.dst_bucket:
            log("Step 13: 未配置目标 bucket, 跳过推送")
            result["push_addr"] = ""
            result["status"] = convert_result.get("status", "success")
            return result
        log("Step 13: 推送 clip 数据至目标 BOS")
        t_step = time.time()
        # 验收明细: accept_detail_addr 非空时先下载到 clip 目录根下 (保留原文件名), 随 clip 一起推送
        _accept_addr = str(row.get("accept_detail_addr") or "").strip()
        _accept_downloaded = False
        _accept_fname = ""
        if _accept_addr and _accept_addr.startswith("bos:/"):
            from gt_push_prehandle.common.bos_utils import download_bos_file
            _accept_fname = _accept_addr.rstrip("/").split("/")[-1]
            if not _accept_fname:
                log(f"Step 13: 验收明细地址无法解析文件名, 跳过下载: {_accept_addr}")
            else:
                try:
                    download_bos_file(
                        ctx.src.ak, ctx.src.sk, ctx.src.endpoint,
                        _accept_addr, str(Path(clip_dir) / _accept_fname))
                    _accept_downloaded = True
                    log(f"Step 13: 验收明细已下载 -> {clip_dir}/{_accept_fname} <- {_accept_addr}")
                except Exception as _e:
                    log(f"Step 13: 验收明细下载失败 (不阻断): {_e}")
        elif _accept_addr:
            log(f"Step 13: 验收明细地址非 BOS URL, 跳过下载: {_accept_addr}")
        # 车道线项目不推送真值目录 GT_OBJECT_V2
        push_excludes = ["GT_OBJECT_V2"] if project == "lane_bev_2d" else None
        push_addr, err = push_clip(
            str(clip_dir), clip_name,
            dst_ak=ctx.dst.ak, dst_sk=ctx.dst.sk,
            dst_endpoint=ctx.dst.endpoint,
            dst_upload_base=ctx.upload_base,
            upload_workers=ctx.upload_workers,
            dry_run=ctx.dry_run,
            exclude_patterns=push_excludes)
        if err:
            result["error"] = err
            return result
        result["push_addr"] = push_addr or ""
        # 验收明细推送地址 (下载+推送均成功后记录, 写入 {clip_name}.json 供交付报告解析)
        if _accept_downloaded and push_addr and _accept_fname:
            result["accept_detail"] = str(push_addr).rstrip("/") + "/" + _accept_fname
        biz_status = convert_result.get("status", "success")
        result["status"] = biz_status if biz_status == "success" else biz_status
        log(f"Step 13: 完成 ({time.time() - t_step:.1f}s) -> {push_addr}")

        # ================================================================
        # Step 13.5: 推送完整性校验 (不阻断, 仅记录)
        #   对照 actual_frame_count 校验点云/图片/frames/GT_OBJECT_V2 下的文件数
        # ================================================================
        actual_fc = result.get("actual_frame_count")
        if ctx.dry_run:
            log("Step 13.5: 跳过 (dry_run)")
        elif not push_addr or not str(push_addr).startswith("bos:/"):
            log("Step 13.5: 跳过 (push_addr 无效)")
        elif not actual_fc or int(actual_fc) <= 0:
            log(f"Step 13.5: 跳过 (actual_frame_count 无效: {actual_fc!r})")
        else:
            log(f"Step 13.5: 校验推送完整性 (actual_frame_count={actual_fc})")
            t_verify = time.time()
            # 期望视频数: 来自 Step 12 业务转换结果, 缺失/非列表时按 0 处理 (不校验视频)
            vids = result.get("videos")
            expected_videos = len(vids) if isinstance(vids, list) else 0
            verify_res = verify_pushed_files(
                push_addr,
                ak=ctx.dst.ak, sk=ctx.dst.sk, endpoint=ctx.dst.endpoint,
                actual_frame_count=int(actual_fc),
                project=project,
                expected_videos=expected_videos,
            )
            result["push_verify"] = verify_res
            check_lines = []
            n_ok = 0
            n_fail = 0
            for ck in verify_res.get("checks", []):
                tag = "OK  " if ck["passed"] else "FAIL"
                if ck.get("skipped"):
                    tag = "SKIP"
                check_lines.append(
                    f"    [{tag}] {ck['dir']:30s} count={ck['count']:5d} "
                    f"expected={ck['expected']:5d}"
                )
                if ck["passed"]:
                    n_ok += 1
                else:
                    n_fail += 1
            for line in check_lines:
                log(line)
            for err in verify_res.get("errors", []):
                log(f"  校验告警: {err}")
            overall = "PASS" if verify_res.get("passed") else "FAIL"
            log(f"Step 13.5: 完成 ({time.time() - t_verify:.1f}s) -> {overall} "
                f"(通过 {n_ok}, 失败 {n_fail})")

        # ---- 推送统计信息 (不阻断) ----
        # 送代顺序, 为空时逐级兑底 (避免静默跳过):
        #   1. result.date (Step 11 计数后填充)
        #   2. row.date (CSV 原始字段)
        #   3. push_addr 正则 (od_gt_data/YYYYMMDD)
        #   4. 今日 (YYYYMMDD)
        stats_date = (result.get("date") or row.get("date") or "").strip()
        if not stats_date and push_addr:
            _m = re.search(r"od_gt_data/(\d{8})", push_addr)
            if _m:
                stats_date = _m.group(1)
        if not stats_date:
            stats_date = datetime.now().strftime("%Y%m%d")

        # src_bucket 直接读环境变量 BOS_BUCKET (不带兑底链;
        # 校验和上传两端必须完全一致, 否则幂等护栏会失效)
        src_bucket = (os.environ.get("BOS_BUCKET") or "").strip()

        if stats_date and src_bucket:
            stats_info = {
                k: v for k, v in result.items()
                if not k.startswith("_") and isinstance(v, (str, int, float, bool, list, dict, type(None)))
            }
            stats_info.setdefault("clip_name", clip_name)
            stats_info.setdefault("project", project)
            stats_info.setdefault("date", stats_date)
            stats_info.setdefault("push_addr", push_addr or "")
            stats_info.setdefault("status", result.get("status", ""))
            stats_url, stats_err = push_clip_stats_info(
                src_ak=ctx.src.ak, src_sk=ctx.src.sk, src_endpoint=ctx.src.endpoint,
                src_bucket=src_bucket, date=stats_date, clip_name=clip_name,
                stats=stats_info, tag=clip_name, project=project,
                dry_run=ctx.dry_run)
            if stats_err:
                log(f"  统计信息推送告警 (不阻断): {stats_err}")
            else:
                result["stats_upload_url"] = stats_url or ""
                log(f"  统计信息已上传: {stats_url}")
        else:
            # ⭐ 任何一项仍为空才打跳过日志, 便于排查 (之前版本静默跳过)
            log(f"  统计信息推送跳过: stats_date={stats_date or '(空)'!r}, "
                f"src_bucket={src_bucket or '(空)'!r} (推送到 BOS 的 {{clip_name}}.json 不会生成)")

        # ---- 清理本地数据 ----
        log("清理本地数据")
        if clip_dir and clip_dir.exists():
            try:
                shutil.rmtree(clip_dir)
            except Exception as e:
                log(f"  清理 clip_dir 失败: {e}")
        if zip_local and Path(zip_local).exists():
            try:
                Path(zip_local).unlink()
            except Exception as e:
                log(f"  清理 zip 失败: {e}")

        log(f"全部完成 (总耗时 {time.time() - t0:.1f}s)")
        return result
    except Exception as e:
        print(f"[{clip_name}] 异常: {e}")
        print(traceback.format_exc())
        result["error"] = f"异常: {e}"
        return result
