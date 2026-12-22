"""avm 业务转换 - frames 迁移

AVM 都是自车坐标系, 无需 lidar 校验。
原并行编排已移至 common/runner.py 按步骤顺序执行,
本模块仅保留 frames 迁移。

本模块为 avm 独立副本, 不引用 three_d_fusion。
"""

import logging

from gt_push_prehandle.common.base_config import BaseConfig
from gt_push_prehandle.common.runner import PipelineContext
from gt_push_prehandle.avm.frames_updater import (
    migrate_frames_json_v2,
)
from gt_push_prehandle.avm.config import AvmConfig

logger = logging.getLogger(__name__)


def convert_one_clip(clip_dir: str, row: dict, config: AvmConfig,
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


class AvmModule:
    """avm 业务模块 (精简版: frames迁移)

    AVM 都是自车坐标系, 无需 lidar 校验。
    """

    name = "avm"
    push_subdir = "avm"

    def config_from_base(self, base: BaseConfig) -> AvmConfig:
        return AvmConfig()

    def convert(self, clip_dir: str, row: dict,
                config: AvmConfig, ctx: PipelineContext) -> dict:
        return convert_one_clip(clip_dir, row, config, ctx)
