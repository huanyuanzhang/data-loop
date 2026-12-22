"""公共配置 - 跨业务模块复用的配置项

仅含公共字段 (BOS 凭证 / work_dir / 推送目录 / 并行数 / dry_run);
各业务模块特有配置 (keep_pcd / jpg_quality / loc_delta_ms / video_fps 等)
放在对应 modules/<name>/config.py 中。
"""

import logging
import os
from dataclasses import dataclass, field

from gt_push_prehandle.common.project_config import render_template, resolve_push_config
from gt_push_prehandle.common.bos_utils import parse_bos_url

logger = logging.getLogger(__name__)

# 默认 endpoint
DEFAULT_ENDPOINT = os.environ.get("BOS_ENDPOINT", "https://bj.bcebos.com")


@dataclass
class BosCredential:
    """单个 BOS 账号配置 (ak/sk/endpoint 均可显式传入, 默认读环境变量)"""
    ak: str = ""
    sk: str = ""
    endpoint: str = ""

    def __post_init__(self):
        self.ak = self.ak or os.environ.get("BOS_AK", "") or os.environ.get("BOS_ACCESS_KEY_ID", "")
        self.sk = self.sk or os.environ.get("BOS_SK", "") or os.environ.get("BOS_SECRET_ACCESS_KEY", "")
        self.endpoint = self.endpoint or os.environ.get("BOS_ENDPOINT", DEFAULT_ENDPOINT)

    def validate(self) -> str:
        """返回错误信息, 空字符串表示通过"""
        if not self.ak or not self.sk:
            return "缺少 BOS AK/SK (请传参或设置环境变量 BOS_AK/BOS_ACCESS_KEY_ID 和 BOS_SK/BOS_SECRET_ACCESS_KEY)"
        return ""


@dataclass
class BaseConfig:
    """公共流水线配置 (业务模块通用字段)

    :param src:                源 BOS 凭证 (下载 csv / clip / gt 用)
    :param dst:                目标 BOS 凭证 (推送处理后数据用, bucket/AK 可配置)
    :param project:            业务模块名 (按 project_config.PROJECT_PUSH_DIRS
                               映射表解析推送目录, 如 three_d_fusion)
    :param dst_bucket:         目标 bucket 名称 (显式指定时优先于项目配置)
    :param dst_prefix:         目标 bucket 内的上传前缀, 支持 {date} 占位符
                               (显式指定时优先于项目配置)
    :param unzip_upload_base:  zip_addr 解压后的上传根目录 (bos:/bucket/path)
    :param work_dir:           本地工作目录
    :param upload_workers:     上传并行数
    :param gt_download_workers: GT 目录下载并行线程数 (1 退化为串行)
    :param dry_run:            预览模式, 不实际下载/上传
    """
    src: BosCredential = field(default_factory=BosCredential)
    dst: BosCredential = field(default_factory=BosCredential)
    project: str = ""
    dst_bucket: str = ""
    dst_prefix: str = ""
    unzip_upload_base: str = "send_label/gt_upload/{date}/{module_name}"
    unzip_upload_bucket: str = "adc-data-label-test"  # clip 上传 bucket (空则读环境变量 BOS_BUCKET)
    work_dir: str = "./gt_push_work"
    upload_workers: int = 4
    gt_download_workers: int = 8
    dry_run: bool = False
    tag_file: str = ""           # 标签文件路径 (可选, 用于生成 tags.json)
    push_date: str = ""          # 推送日期 YYYYMMDD (空 = 今天, 来自 task 的 date 字段)

    def apply_project(self) -> "BaseConfig":
        """按项目映射表填充推送目录和凭证 (指定 project 时), 显式入参优先。

        :param self.push_date: 推送日期 YYYYMMDD (来自 task 的 date 字段; 为空时用今天)
        """
        if self.project:
            push_config = resolve_push_config(self.project, date=self.push_date)
            # push_url 是完整 BOS URL (bos:/{bucket}/{push_dir})
            bucket, prefix = parse_bos_url(push_config["push_url"])
            if not self.dst_bucket:
                self.dst_bucket = bucket
            if not self.dst_prefix:
                self.dst_prefix = prefix
            # 凭证覆盖: 模块配置了非空值时, 覆盖默认 dst 账号
            if push_config.get("dst_ak"):
                self.dst.ak = push_config["dst_ak"]
            if push_config.get("dst_sk"):
                self.dst.sk = push_config["dst_sk"]
            if push_config.get("dst_endpoint"):
                self.dst.endpoint = push_config["dst_endpoint"]
            logger.info("项目配置 [%s]: 推送 -> bos:/%s/%s (凭证: %s, 日期=%s)",
                        self.project, self.dst_bucket, self.dst_prefix,
                        "模块专属" if push_config.get("dst_ak") else "默认",
                        self.push_date or "(今天)")
        self.dst_prefix = render_template(self.dst_prefix, module_name=self.project, date=self.push_date) or "gt_push"
        self.unzip_upload_base = render_template(self.unzip_upload_base, module_name=self.project, date=self.push_date)
        return self

    def validate(self) -> str:
        """返回错误信息, 空字符串表示通过 (目标 bucket 暂不校验, 为空时跳过推送)"""
        err = self.src.validate()
        if err:
            return f"源 BOS: {err}"
        err = self.dst.validate()
        if err:
            return f"目标 BOS: {err}"
        return ""

    @property
    def dst_upload_base(self) -> str:
        """目标推送根路径: bos:/{dst_bucket}/{dst_prefix}"""
        return f"bos:/{self.dst_bucket}/{self.dst_prefix.strip('/')}"


# 兼容旧 API 别名 (历史 PipelineConfig = BaseConfig + 业务字段)
# 业务字段已迁至 modules/three_d_fusion/config.py, 此处仅做 import 兼容
PipelineConfig = BaseConfig
