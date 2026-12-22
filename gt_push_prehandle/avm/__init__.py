"""avm 业务模块

完整的真值数据处理: 标定 + 定位 + jpg + GT + 视频。
AVM 都是自车坐标系, 无需 lidar 校验。
注册到全局模块注册表, 通过 project="avm" 接入流水线。

本模块为 avm 独立副本, 不引用 three_d_fusion。
"""

from gt_push_prehandle.avm.config import AvmConfig
from gt_push_prehandle.avm.converter import (
    AvmModule, convert_one_clip,
)
from gt_push_prehandle.registry import register

__all__ = [
    "AvmConfig",
    "AvmModule",
    "convert_one_clip",
    "Registered",
]


@register
class Registered(AvmModule):
    """已注册到 registry 的 avm 模块类 (供 get_module 加载)"""
    pass
