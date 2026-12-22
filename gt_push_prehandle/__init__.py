"""gt_push_prehandle - 真值数据推送预处理流水线

目录结构:
    common/                     # 公共层 (前置流程/解析流程/BOS/CSV/clip 下载/解压/推送)
    <name>/                     # 业务模块 (每个真值推送模块独立目录, 与 common/ 同级)

两阶段流水线:
    前置流程 (common/preprocess.py):
        CSV + 标签 JSON → 按 clip_name 匹配 → 生成 tasks JSON
    解析流程 (common/runner.py):
        tasks JSON → 逐 clip: 下载 → 业务转换 → 推送

用法:
    # 前置流程
    from gt_push_prehandle.run import run_preprocess
    tasks = run_preprocess(csv_path="input.csv", tag_file="tags.json")

    # 解析流程
    from gt_push_prehandle.run import run_module
    results = run_module("three_d_fusion", base_config=config, tasks=tasks)

    # 串联
    tasks = run_preprocess(csv_path, tag_file, output="tasks.json")
    results = run_module("three_d_fusion", base_config=config, tasks=tasks)
"""

# 触发各业务模块自动注册 (导入各业务模块即触发其 __init__.py 的 @register 装饰器)
# 新增业务模块时, 在此追加一行 import
from gt_push_prehandle import three_d_fusion  # noqa: F401
from gt_push_prehandle import lane_bev_2d     # noqa: F401
from gt_push_prehandle import avm            # noqa: F401

# ---- 重导出核心 API, 方便调用方直接 from gt_push_prehandle import ... ----
from gt_push_prehandle.base import BaseModule
from gt_push_prehandle.registry import get_module, list_modules, register

# ---- 旧 API 兼容重导出 (历史 pipeline.py / config.py 路径) ----
# 旧: from gt_push_prehandle.pipeline import run_pipeline
#     from gt_push_prehandle.config import PipelineConfig, BosCredential
from gt_push_prehandle.common.base_config import (
    BaseConfig, BosCredential, DEFAULT_ENDPOINT,
)
from gt_push_prehandle.common.base_config import PipelineConfig  # 别名 = BaseConfig
from gt_push_prehandle.common.runner import run_pipeline
from gt_push_prehandle.run import run_preprocess, run_module

# 旧包路径兼容 (允许 from gt_push_prehandle.pipeline / .config)
import sys as _sys
_sys.modules.setdefault(
    "gt_push_prehandle.pipeline",
    _sys.modules[__name__],
)
_sys.modules.setdefault(
    "gt_push_prehandle.config",
    _sys.modules["gt_push_prehandle.common.base_config"],
)

__all__ = [
    # 新 API
    "BaseModule", "get_module", "list_modules", "register",
    "BaseConfig", "BosCredential", "DEFAULT_ENDPOINT",
    "run_pipeline", "run_preprocess", "run_module",
    # 旧 API 兼容
    "PipelineConfig",
]
