"""three_d_fusion 业务转换 - frames 迁移

原并行编排已移至 common/runner.py 按 13 步顺序执行,
本模块仅保留 frames 迁移 (GT 对齐/绑定/视频等由 runner 统一调度)。
"""

import logging

from gt_push_prehandle.common.base_config import BaseConfig
from gt_push_prehandle.common.runner import PipelineContext
from gt_push_prehandle.three_d_fusion.frames_updater import (
    migrate_frames_json_v2,
)
from gt_push_prehandle.three_d_fusion.config import ThreeDFusionConfig

logger = logging.getLogger(__name__)


def convert_one_clip(clip_dir: str, row: dict, config: ThreeDFusionConfig,
                     ctx: PipelineContext) -> dict:
    """frames 迁移 (runner 已处理 GT 对齐/标定/定位/png/pcd/video)

    :return: 业务结果 dict (含 status / error / 业务特有指标)
    """
    clip_name = row["clip_name"]
    result = {"status": "success", "error": ""}

    # frames JSON 旧格式迁移
    n_mig, err = migrate_frames_json_v2(str(clip_dir), tag=clip_name)
    if err:
        print(f"[{clip_name}] frames 迁移告警: {err}")
    result["frames_migrated"] = n_mig

    return result


class ThreeDFusionModule:
    """three_d_fusion 业务模块 (精简版: frames迁移)"""

    name = "three_d_fusion"
    push_subdir = "three_d_fusion"

    def config_from_base(self, base: BaseConfig) -> ThreeDFusionConfig:
        return ThreeDFusionConfig()

    def convert(self, clip_dir: str, row: dict,
                config: ThreeDFusionConfig, ctx: PipelineContext) -> dict:
        return convert_one_clip(clip_dir, row, config, ctx)
