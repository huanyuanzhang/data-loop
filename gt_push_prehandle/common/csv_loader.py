"""CSV 加载组件 - 从 BOS 或本地读取输入 CSV 并解析为行记录"""

import csv
import logging
from pathlib import Path

from gt_push_prehandle.common.bos_utils import download_bos_file, is_bos_url

logger = logging.getLogger(__name__)

REQUIRED_COLUMNS = ["clip_name", "clip_addr", "frame_count",
                    "raw_data_addr", "zip_addr", "gt_path", "project"]


def fetch_csv(csv_path: str, work_dir: str,
              ak: str = "", sk: str = "", endpoint: str = "") -> str:
    """获取 CSV 文件本地路径。支持 bos:/ 地址或本地路径"""
    if is_bos_url(csv_path):
        local_dir = Path(work_dir) / "_input_csv"
        local_dir.mkdir(parents=True, exist_ok=True)
        fname = Path(csv_path.rstrip("/")).name
        local_file = local_dir / fname
        download_bos_file(ak, sk, endpoint, csv_path, str(local_file))
        return str(local_file)
    p = Path(csv_path)
    if not p.is_file():
        raise FileNotFoundError(f"CSV 文件不存在: {csv_path}")
    return str(p)


def load_rows(csv_file: str) -> list:
    """解析 CSV 为 dict 列表, 校验必需列。
    必需列: clip_name, clip_addr, frame_count, raw_data_addr, zip_addr, gt_path, project
    可选列: date (推送日期 YYYYMMDD, 为空时由 build_tasks 注入当天日期)
    project 列决定解析流程走哪个业务模块 (如 three_d_fusion / occ / lane)

    过滤规则:
      - 整行所有列为空 → 静默跳过 (常见的空行残留)
      - 仅有部分列, 但 clip_name 为空 → 跳过并打 warning
    """
    with open(csv_file, "r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        header = reader.fieldnames or []
        missing = [c for c in REQUIRED_COLUMNS if c not in header]
        if missing:
            raise ValueError(f"CSV 缺少必需列: {missing}, 实际列: {header}")
        rows = []
        skipped_empty = 0
        for i, raw in enumerate(reader, start=2):
            row = {k: (v or "").strip() for k, v in raw.items() if k}
            # 整行所有列都为空 → 静默跳过
            if not any(row.values()):
                skipped_empty += 1
                continue
            # clip_name 为空 → warning 后跳过
            if not row.get("clip_name"):
                logger.warning("第 %d 行缺少 clip_name, 跳过 (列值: %s)", i, row)
                continue
            row["_line"] = i
            rows.append(row)
    if skipped_empty:
        logger.info("CSV 解析完成: %d 条有效记录 (跳过 %d 行空行, 文件: %s)",
                    len(rows), skipped_empty, csv_file)
    else:
        logger.info("CSV 解析完成: %d 条有效记录 (%s)", len(rows), csv_file)
    return rows
