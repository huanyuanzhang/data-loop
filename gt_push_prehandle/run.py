"""统一入口 - 函数式 API (前置流程 + 解析流程)

提供接口入参方式调用业务模块，而非命令行解析。
测试脚本 (test_run.py) 解析命令行参数后调用本模块的函数式 API。

前置流程 (CSV + 标签 JSON → tasks):
    from gt_push_prehandle.run import run_preprocess
    tasks, check_info_rows = run_preprocess(csv_path="input.csv", tag_file="tags.json")

解析流程 (tasks → 逐 clip 处理):
    from gt_push_prehandle.run import run_module
    results = run_module("three_d_fusion", base_config=base_config, tasks=tasks)

串联用法 (前置 → 解析):
    tasks, check_info_rows = run_preprocess(csv_path, tag_file, output="tasks.json")
    results = run_module("three_d_fusion", base_config=base_config, tasks=tasks)
"""

import importlib
import logging
from typing import Optional

from gt_push_prehandle.common.base_config import BaseConfig
from gt_push_prehandle.common.runner import run_pipeline
from gt_push_prehandle import get_module, list_modules

logger = logging.getLogger(__name__)


# ============================================================
# 前置流程
# ============================================================

def run_preprocess(
    csv_path: str,
    tag_file: str = "",
    output: str = "",
    ak: str = "",
    sk: str = "",
    endpoint: str = "",
    work_dir: str = "./gt_push_work",
) -> tuple:
    """前置流程 - CSV + 标签 JSON 匹配, 生成 tasks JSON

    :param csv_path:  CSV 文件路径 (BOS 地址或本地路径)
    :param tag_file:  标签 JSON 文件路径 (可选)
    :param output:    输出 tasks JSON 文件路径 (为空则不写文件)
    :param ak/sk/endpoint: BOS 凭证 (CSV 在 BOS 时需要)
    :param work_dir:  工作目录
    :return: (tasks, check_info_rows) 元组
             - tasks           : 通过校验/去重的 task 列表
             - check_info_rows : 被丢弃的行, 上层需上传到 BOS 为 check_info.csv
    """
    from gt_push_prehandle.common.preprocess import run_preprocess as _run_preprocess
    return _run_preprocess(
        csv_path=csv_path,
        tag_file=tag_file,
        output=output,
        ak=ak, sk=sk, endpoint=endpoint,
        work_dir=work_dir,
    )


# ============================================================
# 解析流程
# ============================================================

def run_module(
    module_name: str,
    base_config: BaseConfig,
    csv_url: str = "",
    tasks: Optional[list] = None,
    tasks_file: str = "",
    module_config: Optional[object] = None,
    cleanup: bool = False,
) -> list:
    """解析流程入口 - 根据模块名称分发调用具体业务模块

    支持两种输入模式:
      A. tasks 驱动 (推荐): 传入 tasks 列表或 tasks_file 路径 (来自前置流程)
      B. CSV 直连 (兼容):   传入 csv_url

    :param module_name:   业务模块名 (如 "three_d_fusion")
    :param base_config:   公共配置 (BOS 凭证 / work_dir / 并行数等)
    :param csv_url:       模式 B: CSV 的 BOS 地址或本地路径
    :param tasks:         模式 A: 前置流程输出的 tasks 列表
    :param tasks_file:    模式 A: tasks JSON 文件路径
    :param module_config: 业务模块特有配置 (可选, None 时由模块自动派生)
    :param cleanup:       推送成功后是否清理本地目录
    :return: 结果列表 (每个 clip 一个 dict)
    """
    # 验证输入
    if not tasks and not tasks_file and not csv_url:
        raise ValueError("需要提供 tasks / tasks_file / csv_url 之一")

    # 验证模块已注册
    available = list_modules()
    if module_name not in available:
        raise ValueError(
            f"未注册业务模块 '{module_name}', 可选: {available}"
        )

    # 获取业务模块实例
    module = get_module(module_name)

    # 若未提供 module_config, 由模块从 base_config 自动派生
    if module_config is None:
        module_config = module.config_from_base(base_config)

    # 调用通用流水线
    return run_pipeline(
        project=module_name,
        base_config=base_config,
        csv_bos_url=csv_url,
        tasks=tasks,
        tasks_file=tasks_file,
        cleanup=cleanup,
        module_config=module_config,
    )


def get_module_config_class(module_name: str):
    """获取业务模块的配置类 (方便调用方构造 module_config)

    :param module_name: 业务模块名
    :return: 配置类 (如 ThreeDFusionConfig)
    """
    try:
        mod = importlib.import_module(
            f"gt_push_prehandle.{module_name}.config"
        )
        # 约定: 配置类名为 <ModuleName>Config (如 ThreeDFusionConfig)
        class_name = "".join(
            word.capitalize() for word in module_name.split("_")
        ) + "Config"
        return getattr(mod, class_name)
    except (ImportError, AttributeError) as e:
        raise ValueError(
            f"无法加载业务模块 '{module_name}' 的配置类: {e}"
        )


__all__ = [
    "run_preprocess",
    "run_module",
    "get_module_config_class",
]
