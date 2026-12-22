"""three_d_fusion 业务模块

完整的真值数据处理: 标定 + 定位 + pcd/jpg + GT + 视频。
注册到全局模块注册表, 通过 project="three_d_fusion" 接入流水线。
"""

from gt_push_prehandle.three_d_fusion.config import ThreeDFusionConfig
from gt_push_prehandle.three_d_fusion.converter import (
    ThreeDFusionModule, convert_one_clip,
)
from gt_push_prehandle.registry import register

__all__ = [
    "ThreeDFusionConfig",
    "ThreeDFusionModule",
    "convert_one_clip",
    "Registered",
]


@register
class Registered(ThreeDFusionModule):
    """已注册到 registry 的 three_d_fusion 模块类 (供 get_module 加载)"""
    pass
