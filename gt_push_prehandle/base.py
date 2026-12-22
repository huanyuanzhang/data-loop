"""业务模块协议 - 通用编排器与业务模块之间的契约

业务模块通过实现 BaseModule 协议接入流水线:
    - name:           唯一模块名 (与 CSV 行级 project 列对应)
    - push_subdir:    推送时使用的子目录 (默认 = name)
    - config_from_base: 从 BaseConfig 派生本模块的 ModuleConfig
    - convert:        业务转换主入口, 返回 dict 结果
"""

from typing import TYPE_CHECKING, Protocol, runtime_checkable

if TYPE_CHECKING:
    from gt_push_prehandle.common.base_config import BaseConfig
    from gt_push_prehandle.common.runner import PipelineContext


@runtime_checkable
class BaseModule(Protocol):
    """业务模块协议 (PEP 544 Protocol)

    各业务模块 (如 three_d_fusion) 必须实现:
        - name:          唯一模块名
        - push_subdir:   推送子目录
        - config_from_base(): 从 BaseConfig 派生本模块配置
        - convert():     业务转换主入口
    """

    @property
    def name(self) -> str:
        """业务模块名 (与 CSV project 列 / registry key 一致)"""
        ...

    @property
    def push_subdir(self) -> str:
        """推送子目录 (默认 = name)"""
        ...

    def config_from_base(self, base: "BaseConfig") -> object:
        """从 BaseConfig 派生本模块的 ModuleConfig

        业务模块可在此筛选/补充自己关心的字段 (keep_pcd / loc_delta_ms 等)。
        返回值类型由各模块自行定义 (一般是 dataclass)。
        """
        ...

    def convert(self, clip_dir: str, row: dict,
                config: object, ctx: "PipelineContext") -> dict:
        """业务转换主入口

        :param clip_dir:  clip 本地目录 (由公共 prepare_clip 准备)
        :param row:       CSV 解析后的一行
        :param config:    本模块的配置 (config_from_base 返回)
        :param ctx:       公共上下文 (BOS 凭证 / 并行数等)
        :return: dict 结果, 推荐字段:
            - status: "success" / "failed"
            - error:  错误信息 (失败时)
            - <业务特有指标>: pcd_converted / loc_json / gt_bound / videos ...
        """
        ...
