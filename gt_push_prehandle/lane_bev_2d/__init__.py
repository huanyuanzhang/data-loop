"""lane_bev_2d 业务模块

与 three_d_fusion 流程一致, 但不下载 GT / 不绑定 GT 到 frames:
  - 标定转换 + frames 迁移 + 定位转换 + PNG/JPG + 视频生成
  - 公共 Step 2 下载的 GT 由公共 Step 5.5 重命名为 GT_OBJECT_V2
  - 推送时 pusher 默认排除 GT_OBJECT_V2 目录 (与 OD 一致)

通过 project="lane_bev_2d" 接入流水线。
"""

from gt_push_prehandle.lane_bev_2d.config import LaneBev2dConfig
from gt_push_prehandle.lane_bev_2d.converter import (
    LaneBev2dModule, convert_one_clip,
)
from gt_push_prehandle.registry import register

__all__ = [
    "LaneBev2dConfig",
    "LaneBev2dModule",
    "convert_one_clip",
    "Registered",
]


@register
class Registered(LaneBev2dModule):
    """已注册到 registry 的 lane_bev_2d 模块类 (供 get_module 加载)"""
    pass
