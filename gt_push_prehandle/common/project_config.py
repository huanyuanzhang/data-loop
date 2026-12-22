"""项目配置组件 - 按项目(模块)名解析推送目录和凭证

直接在本模块内维护映射表, 新增项目添加一行即可, 无需外部配置文件。
每个模块可配置:
    - push_dir:     推送路径 (相对路径, 不含 bucket, 如 "test/gt_push/{module_name}/{date}")
                   运行时与 DST_BOS_BUCKET 环境变量拼接为 bos:/{bucket}/{push_dir}/
    - dst_ak/sk/endpoint: 推送用 BOS 凭证 (可选, 空 = 用默认 dst 账号)
"""

import os
from datetime import datetime

# 项目(模块) -> 推送配置映射表
# push_dir 支持 {date} 占位符, 运行时渲染为当天日期 YYYYMMDD
# push_dir 也支持 {module_name} 占位符, 渲染为项目名
# 最终路径: bos:/{DST_BOS_BUCKET}/{push_dir}/  (push_dir 自动去除前导/尾部斜杠)
# dst_ak/dst_sk/dst_endpoint 为空字符串时, 使用调用方传入的默认 dst 账号
PROJECT_PUSH_CONFIG = {
    "three_d_fusion": {
        "push_dir": "nn_data/bucket/training.od/{date}/",
        # "push_dir": "nn_data/nn_od_history_backup/{date}/",
        "dst_ak": "",           # 空 = 用默认 dst 账号
        "dst_sk": "",
        "dst_endpoint": "https://bj.bcebos.com",
    },
    "occ": {
        "push_dir": "nn_data/od_gt_data/{date}/",
        "dst_ak": "",
        "dst_sk": "",
        "dst_endpoint": "https://bj.bcebos.com",
    },
    "lane_bev_2d": {
        "push_dir": "nn_data/bucket/training.ld/{date}/",
        "dst_ak": "",
        "dst_sk": "",
        "dst_endpoint": "https://bj.bcebos.com",
    },
    "avm": {
        "push_dir": "nn_data/bucket/training.avm/{date}/",
        "dst_ak": "",
        "dst_sk": "",
        "dst_endpoint": "https://bj.bcebos.com",
    },
    # 示例: 使用不同 BOS 账号的模块
    # "other_module": {
    #     "push_dir": "gt_push/other/{date}",
    #     "dst_ak": "OTHER_AK",
    #     "dst_sk": "OTHER_SK",
    #     "dst_endpoint": "https://sjz.bcebos.com",
    # },
}


def render_template(value: str, module_name: str = "", date: str = "") -> str:
    """渲染占位符: {date} -> 日期 YYYYMMDD, {module_name} -> 模块名

    :param date: 显式传入的日期 (YYYYMMDD); 为空时取今天
    """
    if not value:
        return value
    date_str = date or datetime.now().strftime("%Y%m%d")
    result = value.replace("{date}", date_str)
    if module_name:
        result = result.replace("{module_name}", module_name)
    return result


def _resolve_bucket() -> str:
    """获取目标 bucket (优先 DST_BOS_BUCKET 环境变量, 其次 BOS_BUCKET)"""
    return os.environ.get("DST_BOS_BUCKET") or os.environ.get("BOS_BUCKET") or "adc-data-label-test"


def resolve_push_config(project: str, date: str = "") -> dict:
    """解析项目推送配置 (地址 + 凭证), 未配置时抛错并列出可选项

    :param date: 推送日期 YYYYMMDD (为空时用今天)

    返回:
        {
            "push_dir": "nn_data/od_gt_data/20260810",   # 相对路径(已渲染, 含 {date})
            "push_url": "bos:/adc-data-label-test/nn_data/od_gt_data/20260810",  # 完整 BOS URL
            "bucket": "adc-data-label-test",
            "dst_ak": "...",
            "dst_sk": "...",
            "dst_endpoint": "...",
        }
    """
    if project not in PROJECT_PUSH_CONFIG:
        raise ValueError(f"项目 '{project}' 未配置, 可选: {sorted(PROJECT_PUSH_CONFIG)}")
    config = PROJECT_PUSH_CONFIG[project].copy()
    # 渲染占位符 (使用指定 date 或今天)
    push_dir = render_template(config["push_dir"], module_name=project, date=date).strip("/")
    config["push_dir"] = push_dir
    # 拼接完整 BOS URL: bos:/{bucket}/{push_dir}
    bucket = _resolve_bucket()
    config["bucket"] = bucket
    config["push_url"] = f"bos:/{bucket}/{push_dir}"
    return config
