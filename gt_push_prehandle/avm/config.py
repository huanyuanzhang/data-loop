"""avm 业务模块配置

仅含本模块特有字段;
公共字段 (BOS 凭证 / work_dir / 推送目录) 在 common.base_config.BaseConfig。
"""

from dataclasses import dataclass


@dataclass
class AvmConfig:
    """avm 模块配置

    AVM 都是自车坐标系, 无需 lidar 校验。

    :param jpg_quality:      png->jpg 压缩质量 (1-100); None 时用 cv2 默认值
    :param remove_png:       png 转换成功后是否删除原 png
    :param loc_delta_ms:     localization 最近邻时间差阈值 (毫秒), 超阈值仅计数告警
    :param gt_delta_ms:      GT 最近邻时间差阈值 (毫秒), 超阈值仅计数告警
    :param gt_subdir:        gt 数据放入数据根目录下的子目录名 (与传感器目录平级)
    :param video_fps:        图片->MP4 视频帧率 (默认 10)
    :param video_projection: 视频投影模式, 需 meta.json 标定,
                             无标定时自动降级纯相机宫格 (默认开启)
    """
    jpg_quality: int = None
    remove_png: bool = True
    loc_delta_ms: int = 50
    gt_delta_ms: int = 50
    gt_subdir: str = "GT_OBJECT_V2"
    video_fps: int = 10
    video_projection: bool = True
