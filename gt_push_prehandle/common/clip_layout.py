"""Clip 目录结构解析组件 - 定位数据根目录

zip 解压保留原结构时, 真实数据根目录 (含 frames/、front_long_lidar/ 等)
可能位于 clip_dir 的单层子目录下。此组件负责定位该数据根目录,
供 frames JSON 更新、GT 挂载、视频生成等组件共用。
"""

import logging
from pathlib import Path

logger = logging.getLogger(__name__)

# 最深向下查找层数
MAX_DEPTH = 3


def _is_candidate_dir(name: str) -> bool:
    return not name.startswith(".") and not name.startswith("_")


def resolve_data_root(clip_dir: str) -> Path:
    """定位数据根目录 (含 frames/ 或 *_lidar 传感器目录的层级)。

    查找顺序:
    1. clip_dir 本身含 frames/ 或 *_lidar 目录
    2. 沿唯一子目录向下 (最多 MAX_DEPTH 层), 每层检查
    3. 广度优先在浅层查找含 frames/ 的目录
    4. 兜底返回 clip_dir 本身
    """
    base = Path(clip_dir)

    def _is_data_root(d: Path) -> bool:
        if not d.is_dir():
            return False
        if (d / "frames").is_dir():
            return True
        try:
            return any(p.is_dir() and p.name.endswith("_lidar")
                       for p in d.iterdir())
        except OSError:
            return False

    if _is_data_root(base):
        return base

    # 沿唯一子目录链向下
    cur = base
    for _ in range(MAX_DEPTH):
        try:
            subdirs = sorted(p for p in cur.iterdir()
                             if p.is_dir() and _is_candidate_dir(p.name))
        except OSError:
            break
        if len(subdirs) != 1:
            break
        cur = subdirs[0]
        if _is_data_root(cur):
            logger.debug("数据根目录定位: %s -> %s", base, cur)
            return cur

    # 广度优先浅层查找 (2 层内)
    queue = [base]
    for _ in range(2):
        next_queue = []
        for d in queue:
            try:
                for p in sorted(d.iterdir()):
                    if p.is_dir() and _is_candidate_dir(p.name):
                        if _is_data_root(p):
                            logger.debug("数据根目录定位: %s -> %s", base, p)
                            return p
                        next_queue.append(p)
            except OSError:
                continue
        queue = next_queue

    return base
