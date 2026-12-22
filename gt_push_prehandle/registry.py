"""业务模块注册表 - 按项目名查模块实例

新增业务模块时, 在 <name>/__init__.py 中:
    from .module import MyModule
    from gt_push_prehandle.registry import register

    @register
    class _Registered(MyModule):
        pass

导入根包触发自动注册 (根 __init__.py 已 import 各个业务模块):
    import gt_push_prehandle  # noqa
"""

import logging
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from gt_push_prehandle.base import BaseModule

logger = logging.getLogger(__name__)

# 模块名 -> 类 (而非实例, 方便多实例/重入安全)
_REGISTRY: dict = {}


def register(cls) -> type:
    """装饰器: 把业务模块类注册到全局表 (按类属性 name 作为 key)"""
    name = getattr(cls, "name", None)
    if not name or not isinstance(name, str):
        raise ValueError(
            f"业务模块类必须定义非空字符串属性 name, 实际: {name!r} ({cls})"
        )
    if name in _REGISTRY:
        existing = _REGISTRY[name]
        if existing is not cls:
            logger.warning("业务模块 '%s' 重复注册: %s 覆盖 %s",
                           name, cls, existing)
    _REGISTRY[name] = cls
    logger.debug("注册业务模块: %s -> %s", name, cls)
    return cls


def get_module(name: str) -> "BaseModule":
    """按模块名查实例, 不存在时列出可选项并抛错"""
    if name not in _REGISTRY:
        raise ValueError(
            f"未注册业务模块 '{name}', 可选: {sorted(_REGISTRY)}"
        )
    return _REGISTRY[name]()


def list_modules() -> list:
    """列出已注册的所有模块名"""
    return sorted(_REGISTRY)
