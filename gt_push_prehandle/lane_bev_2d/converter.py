"""lane_bev_2d 业务转换编排 - 单 clip 完整业务处理流程

业务流程 (与 three_d_fusion 相同, 但跳过 GT 相关步骤):
    1. ensure_meta_json: 标定转换 (calibration/ -> data_root/meta.json)
    2. migrate_frames_json_v2: frames JSON 旧格式迁移 (历史产线 -> v2)
    3. ensure_localization_json: localization CSV->JSON
    4. (已去除 PCD -> NPY 转换) lidar 点云保持 PCD 原格式
    5. convert_png_to_jpg: 图片 png -> jpg (含 frames JSON 引用改写)
    -- 跳过: attach_gt / bind_gt_to_frames (不下载 GT, 不绑定到 frames)
    6. generate_videos: 生成投影模式 MP4 (生成时直接读 .pcd)

GT 处理说明 (车道线项目特殊):
    - 公共 Step 2 优先下载 gt_path/clips_200x100 -> clip_dir/clips_200x100/
      (与原始数据同级, 直接读取)
    - clips_200x100 不存在时, 回退下载 gt_path/{clip_name}.json -> clip_dir/label_result/
      由本模块从全图 JSON 生成 clip_dir/GT_HDMAP_V4 每帧标注, 生成后删除 JSON
    - BEV 全图优先级: localization_v2_bev > localization_bev > ins_data_bev
    - 公共 Step 4a 跳过 (label_result -> GT_OBJECT_V2 重命名不适用)
    - 公共 Step 3: clip_addr 模式下 clips_200x100 直接推回源 BOS
    - 推送 (Step 13) 时 clips_200x100 原名跟随 clip 一起推送, 排除 GT_OBJECT_V2
    - 本模块不主动从 clips_200x100 读取, frames JSON 也不含 GT 绑定
"""

import json
import logging
import shutil
import time
import traceback
from pathlib import Path

from gt_push_prehandle.common.base_config import BaseConfig
from gt_push_prehandle.common.clip_layout import resolve_data_root
from gt_push_prehandle.common.runner import PipelineContext
from gt_push_prehandle.lane_bev_2d.config import LaneBev2dConfig
from gt_push_prehandle.lane_bev_2d.map_gt_per_frame import split_full_map_to_frames
from gt_push_prehandle.common.calib_converter import ensure_meta_json
from gt_push_prehandle.common.image_converter import convert_png_to_jpg
from gt_push_prehandle.common.video_maker import generate_videos
from gt_push_prehandle.three_d_fusion.frames_updater import (
    bind_localization_to_frames, migrate_frames_json_v2,
    migrate_frames_filename_v2, update_frames_json,
)
from gt_push_prehandle.common.loc_handler import ensure_localization_json

logger = logging.getLogger(__name__)


def _do_png_step(clip_dir: str, config: LaneBev2dConfig, tag: str) -> tuple:
    """png -> jpg + 改写 frames JSON 图片引用。返回 (err, n_jpg, n_json)"""
    n_jpg, e = convert_png_to_jpg(
        clip_dir, tag=tag,
        quality=config.jpg_quality, remove_png=config.remove_png)
    if e:
        logger.warning("[%s] png 转换告警: %s", tag, e)
    n_json, e = update_frames_json(clip_dir, tag=tag,
                                   apply_pcd=False, apply_png=True)
    if e:
        return f"frames JSON 更新失败: {e}", n_jpg, n_json
    return None, n_jpg, n_json


def _extract_clips_200x100(clip_dir: Path, tag: str) -> tuple:
    """定位 clip 下的 clips_200x100 目录 (Step 2 已直接下载到 clip_dir/clips_200x100)。

    候选源 (按顺序):
      1. {clip_dir}/clips_200x100          (Step 2 优先下载目标)
      2. {clip_dir}/label_result/clips_200x100 (回退下载全图 JSON 后由本模块切分)
    target 与候选 1 同源, 已存在则直接复用。

    重要: clips_200x100 存在但里面没有 clip_xxxx 子目录时, 视为未生成,
    返回 None 触发 JSON 切分。 避免上次失败留下的空目录遮蔽本次切分。

    :return: (clips_dir, error)
    """
    target = Path(clip_dir) / "clips_200x100"
    if target.is_dir() and any(p.is_dir() and p.name.startswith("clip_")
                               for p in target.iterdir()):
        return target, None

    candidates = [
        target,
        Path(clip_dir) / "label_result" / "clips_200x100",
    ]
    # 候选都不合格 (空目录或不存在), 清理空 target 后返回 None -> 触发 JSON 切分
    for src in candidates:
        if src.is_dir() and any(p.is_dir() and p.name.startswith("clip_")
                                for p in src.iterdir()):
            return src, None

    if target.is_dir():
        try:
            shutil.rmtree(target)
            logger.warning("[%s] 清理空的 clips_200x100 目录: %s", tag, target)
        except OSError as e:
            return None, f"清理空 clips_200x100 失败: {e}"

    return None, (f"clips_200x100 不存在或未生成 clip: 已检查 "
                  + ", ".join(str(c) for c in candidates))


def _copy_bev_full_png(clips_dir: Path, data_root: Path, tag: str) -> tuple:
    """复制 BEV 全图到 clips_200x100/full_rgb_bev.jpg。

    图片源优先级:
      1. {data_root}/localization_v2_bev
      2. {data_root}/localization_bev (兜底)
    兼容 .png 与 .jpg/.jpeg (Step 5 已把 png 转成 jpg, 故优先找 jpg)。
    多个候选时优先文件名含 rgb 的, 否则按名称排序取第一个。

    :return: (目标文件路径, error)
    """
    dst = clips_dir / "full_rgb_bev.jpg"
    for bev_name in ("localization_v2_bev", "localization_bev"):
        bev_dir = data_root / bev_name
        if not bev_dir.is_dir():
            continue
        imgs = [p for p in sorted(bev_dir.rglob("*"))
                if p.is_file() and p.suffix.lower() in (".png", ".jpg", ".jpeg")]
        if not imgs:
            continue
        jpgs = [p for p in imgs if p.suffix.lower() in (".jpg", ".jpeg")]
        pngs = [p for p in imgs if p.suffix.lower() == ".png"]

        def _pick(lst):
            return next((p for p in lst if "rgb" in p.stem.lower()), lst[0]) if lst else None
        # 优先 jpg (Step 5 已转换, 编码正确), 其次 png
        src = _pick(jpgs) or _pick(pngs)
        try:
            shutil.copy2(src, dst)
        except OSError as e:
            return None, f"复制 BEV 全图失败 ({src} -> {dst}): {e}"
        logger.info("[%s] BEV 全图复制: %s/%s -> clips_200x100/full_rgb_bev.jpg",
                    tag, bev_name, src.name)
        return dst, None

    return None, "localization_v2_bev / localization_bev 下均无 BEV 图片"


def convert_one_clip(clip_dir: str, row: dict, config: LaneBev2dConfig,
                     ctx: PipelineContext) -> dict:
    """业务转换主入口: 单 clip 完整流程 (无 GT 步骤), 返回结果 dict

    :return: 业务结果 dict (含 status / error / 业务特有指标)
    """
    clip_name = row["clip_name"]
    result = {
        "status": "failed",
        "error": "",
    }
    t0 = time.time()

    def log(msg):
        logger.info("[%s] (%.0fs) %s", clip_name, time.time() - t0, msg)

    try:
        # 检查 clips_200x100 是否存在 (clip_dir 直接下级),
        # 不存在则从 clip_dir/label_result 下的全图 JSON 切分
        data_root = resolve_data_root(str(clip_dir))
        clips_dir, _ = _extract_clips_200x100(Path(clip_dir), clip_name)
        if clips_dir is None:
            log("clips_200x100 不存在, 尝试从全图 JSON 生成每帧标注")
            label_result_dir = Path(clip_dir) / "label_result"
            if not label_result_dir.exists():
                result["error"] = f"label_result 目录不存在: {label_result_dir}"
                return result

            # 查找 JSON 文件 (排除 clips_manifest.json)
            json_files = [f for f in label_result_dir.glob("*.json") if f.name != "clips_manifest.json"]
            if not json_files:
                result["error"] = f"label_result 下无 JSON 文件: {label_result_dir}"
                return result

            json_path = json_files[0]
            log(f"找到全图 JSON: {json_path.name}")

            # 读取 JSON
            try:
                with open(json_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
            except (OSError, json.JSONDecodeError) as e:
                result["error"] = f"读取 JSON 失败: {e}"
                return result

            # 全图标注 1m 等距加密后写回磁盘 (保留不删除)
            from gt_push_prehandle.lane_bev_2d.map_gt_per_frame import densify_points_image
            canvas = data.get('canvas', {})
            meters_per_pixel = float(
                data.get('meters_per_pixel', canvas.get('meters_per_pixel', 0.1)))
            data['lane_instances'] = densify_points_image(
                data.get('lane_instances', []), meters_per_pixel)
            data['curb_instances'] = densify_points_image(
                data.get('curb_instances', []), meters_per_pixel)
            try:
                with open(json_path, "w", encoding="utf-8") as f:
                    json.dump(data, f, ensure_ascii=False, indent=2)
                log(f"全图标注 1m 加密已写回: {json_path.name}")
            except OSError as e:
                log(f"全图标注加密写回告警: {e}")

            # 全图 -> 每帧标注 (GT_HDMAP_V4)
            gt_out_dir = Path(clip_dir) / "GT_HDMAP_V4"
            try:
                split_full_map_to_frames(data, str(gt_out_dir), config)
                log(f"从全图 JSON 生成每帧标注完成: {gt_out_dir}")
            except Exception as e:
                result["error"] = f"从全图 JSON 生成每帧标注失败: {e}"
                return result

            # 全图 -> clips_200x100 切分 (恢复原逻辑)
            clips_dir = Path(clip_dir) / "clips_200x100"
            # 查找全图 BEV 图片, 优先级: localization_v2_bev > localization_bev > ins_data_bev
            bev_png = None
            for bev_name in ("localization_v2_bev", "localization_bev", "ins_data_bev"):
                bev_dir = data_root / bev_name
                if not bev_dir.is_dir():
                    continue
                imgs = [p for p in sorted(bev_dir.rglob("*"))
                        if p.is_file() and p.suffix.lower() in (".png", ".jpg", ".jpeg")]
                if imgs:
                    bev_png = imgs[0]
                    break
            if bev_png is None:
                log("未找到 BEV 全图, 跳过 clips_200x100 切分")
            else:
                log(f"找到全图 BEV: {bev_png} ({bev_png.parent.name})")
                try:
                    from gt_push_prehandle.lane_bev_2d.clip_splitter import (
                        split_clips_from_full_map)
                    split_clips_from_full_map(data, str(bev_png), str(clips_dir))
                    log(f"从全图 JSON 切分 clips_200x100 完成: {clips_dir}")
                except Exception as e:
                    log(f"从全图 JSON 切分 clips_200x100 告警: {e}")

            # 复制加密后的全图标注到 clips_200x100/merged_lanes.json
            if clips_dir.is_dir():
                merged_path = clips_dir / "merged_lanes.json"
                try:
                    shutil.copy2(json_path, merged_path)
                    log(f"全图标注已复制: {json_path.name} -> clips_200x100/merged_lanes.json")
                except OSError as e:
                    log(f"复制 merged_lanes.json 告警: {e}")

        # Step 1: 标定转换 (失败不阻断, 视频自动降级)
        meta_path, err = ensure_meta_json(str(clip_dir), tag=clip_name)
        if err:
            log(f"标定转换告警: {err}")
        result["meta_json"] = str(meta_path) if meta_path else ""

        # Step 2: frames JSON 旧格式迁移 (幂等, 历史产线 -> v2)
        n_mig, err = migrate_frames_json_v2(str(clip_dir), tag=clip_name)
        if err:
            log(f"frames 旧格式迁移告警: {err}")
        result["frames_migrated"] = n_mig

        # Step 2.5: frames 文件名 {index}.json -> {frame_index:06d}_{ts}.json
        n_fn_mig, err = migrate_frames_filename_v2(str(clip_dir), tag=clip_name)
        if err:
            log(f"frames 文件名迁移告警: {err}")
        result["frames_filename_migrated"] = n_fn_mig

        # Step 3: localization 就位 (失败不阻断, 仅告警; csv 不做转换)
        n_loc, err = ensure_localization_json(
            str(clip_dir), row, ctx.work_dir,
            ak=ctx.src.ak, sk=ctx.src.sk, endpoint=ctx.src.endpoint,
            tag=clip_name)
        if err:
            log(f"定位转换告警: {err}")
        result["loc_json"] = n_loc
        if n_loc > 0:
            n_bound, e = bind_localization_to_frames(
                str(clip_dir), tag=clip_name, delta_ms=config.loc_delta_ms)
            if e:
                log(f"定位绑定告警: {e}")
            result["loc_bound"] = n_bound

        # Step 4: 点云保持 PCD 原格式 (不转 NPY, frames JSON 引用不变)
        log("Step 4: 点云保持 PCD 原格式 (不转 NPY, frames JSON 引用不变)")

        # Step 5: 图片 png -> jpg
        err, n_jpg, n_json = _do_png_step(str(clip_dir), config, clip_name)
        if err:
            result["error"] = err
            return result
        result["png_converted"] = n_jpg
        if n_json:
            result["frames_json_updated"] = (
                result.get("frames_json_updated", 0) + n_json)

        # ⭐ lane_bev_2d: 跳过 Step 6 (GT 下载) 和 Step 6b (GT 绑定)
        # 公共 Step 2 已下载 GT:
        #   - 优先 gt_path/clips_200x100 -> clip_dir/clips_200x100
        #   - 回退 gt_path/{clip_name}.json  -> clip_dir/label_result
        # 公共 Step 4a (label_result -> GT_OBJECT_V2 重命名) 仅 three_d_fusion 执行,
        # lane_bev_2d 不参与 GT 处理, frames JSON 也不绑定 GT
        # 推送时 pusher 默认排除 GT_OBJECT_V2 目录
        log("Step 6: 跳过 GT 下载 (lane_bev_2d 不下载 GT)")
        log("Step 6b: 跳过 GT 绑定 (lane_bev_2d frames 不绑定 GT)")

        # Step 6c: 推送准备 - 抽出 clips_200x100 + 复制 BEV 全图
        clips_dir, err = _extract_clips_200x100(Path(clip_dir), clip_name)
        if err:
            log(f"clips_200x100 抽出告警: {err}")
            result["clips_extract_err"] = err
        else:
            result["clips_dir"] = str(clips_dir)
            log(f"Step 6c: clips_200x100 就位 -> {clips_dir}")
            bev_dst, err = _copy_bev_full_png(clips_dir, data_root, clip_name)
            if err:
                log(f"BEV 全图复制告警: {err}")
                result["bev_full_err"] = err
            else:
                result["bev_full_png"] = str(bev_dst)
                log(f"Step 6c: BEV 全图就位 -> {bev_dst}")

        # Step 7: 生成投影模式 MP4
        videos, err = generate_videos(
            str(clip_dir), tag=clip_name,
            fps=config.video_fps, projection=config.video_projection)
        if err:
            result["error"] = f"视频生成失败: {err}"
            return result
        result["videos"] = [str(v) for v in videos]

        result["status"] = "success"
        log("业务转换完成 (无 GT 步骤)")
        return result
    except Exception as e:
        logger.error("[%s] 业务转换异常: %s\n%s",
                     clip_name, e, traceback.format_exc())
        result["error"] = f"异常: {e}"
        return result


# ============================================================
# BaseModule 协议实现
# ============================================================

class LaneBev2dModule:
    """lane_bev_2d 业务模块

    处理流程与 three_d_fusion 一致, 但不下载 GT / 不绑定 GT 到 frames:
      - 标定 + frames 迁移 + 定位转换 + png/jpg + 视频生成
      - GT_OBJECT_V2 目录由公共流程维护, 推送时由 pusher 默认排除
    """

    name = "lane_bev_2d"
    push_subdir = "lane_bev_2d"

    def config_from_base(self, base: BaseConfig) -> LaneBev2dConfig:
        """从 BaseConfig 派生本模块配置
        当前所有 lane_bev_2d 字段均有默认值, 直接返回默认 config 即可。
        """
        return LaneBev2dConfig()

    def convert(self, clip_dir: str, row: dict,
                config: LaneBev2dConfig, ctx: PipelineContext) -> dict:
        return convert_one_clip(clip_dir, row, config, ctx)
