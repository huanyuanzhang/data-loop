"""lane_bev_2d 业务模块配置"""

from dataclasses import dataclass


@dataclass
class LaneBev2dConfig:
    """lane_bev_2d 模块配置

    流程和 three_d_fusion 一致, 但:
      - 不下载 GT (公共 Step 2 仍下载到 label_result, 但不参与业务转换)
      - 不绑定 GT 到 frames JSON
      - 推送时 pusher 默认排除 GT_OBJECT_V2 目录

    :param jpg_quality:      png->jpg 压缩质量 (1-100); None 时用 cv2 默认值
    :param remove_png:       png 转换成功后是否删除原 png
    :param loc_delta_ms:     localization 最近邻时间差阈值 (毫秒)
    :param video_fps:        图片->MP4 视频帧率 (默认 10)
    :param video_projection: 视频投影模式 (点云投影 + BEV), 需 meta.json 标定,
                             无标定时自动降级纯相机宫格 (默认开启)
    """
    jpg_quality: int = None
    remove_png: bool = True
    loc_delta_ms: int = 50
    video_fps: int = 10
    video_projection: bool = True
    # 全图 -> 每帧标注 (GT_HDMAP_V4) 参数
    forward_min_meters: float = 0.0
    forward_max_meters: float = 150.0
    lateral_max_meters: float = 20.0  # 左右各 20 米 (y 轴 [-20, 20])
    per_frame_target: str = "both"  # lanes / curbs / both
