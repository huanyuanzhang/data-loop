#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
backfill_source_frames.py

为历史切片数据补充 source_frames 里缺失的字段：
  - sampled_traj_index
  - selected_pose_index
  - frame_file

数据来源：每个数据集目录下的全图元数据 JSON
  - ins_data_bev/full_ins_data_bev.json
  - localization_bev/full_localization_bev.json
  - localization_v2_bev/full_localization_v2_bev.json

匹配规则：按 camera_file 字段查找对应的 sampled_traj_index / selected_pose_index / frame_file。

处理目标（每个 clip_NNNN 目录下）：
  - lanes.json                   → 根据 lane_source 字段选择索引
  - ins_data_lanes.json          → 用 ins_data_bev 索引
  - localization_lanes.json      → 用 localization_bev 索引
  - localization_v2_lanes.json   → 用 localization_v2_bev 索引

用法：
  # dry-run（只打印，不写文件）
  python3 backfill_source_frames.py --root /path/to/prepared --dry-run

  # 正式执行
  python3 backfill_source_frames.py --root /path/to/prepared

  # 指定单个数据集目录
  python3 backfill_source_frames.py --root /path/to/collect-XXX --dry-run
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
from pathlib import Path


# ---------------------------------------------------------------------------
# 全图元数据加载与索引构建
# ---------------------------------------------------------------------------

# pose_source → (全图目录名, 全图 JSON 文件名)
FULL_MAP_LAYOUT = {
    "ins_data": ("ins_data_bev", "full_ins_data_bev.json"),
    "localization": ("localization_bev", "full_localization_bev.json"),
    "localization_v2": ("localization_v2_bev", "full_localization_v2_bev.json"),
}


def load_json_safe(path: Path) -> dict | None:
    """安全读取 JSON 文件，失败返回 None。"""
    try:
        with path.open("r", encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return None
    except Exception as exc:
        print(f"    [警告] 读取 JSON 失败: {path} ({exc})")
        return None


def build_camera_index(full_meta: dict) -> dict[str, dict]:
    """
    从全图元数据 source_frames 构造索引：
      camera_file → { sampled_traj_index, selected_pose_index, frame_file }
    """
    index: dict[str, dict] = {}
    frames = full_meta.get("source_frames") or []
    for f in frames:
        camera_file = f.get("camera_file")
        if not camera_file:
            continue
        index[camera_file] = {
            "sampled_traj_index": f.get("sampled_traj_index"),
            "selected_pose_index": f.get("selected_pose_index"),
            "frame_file": f.get("frame_file"),
        }
    return index


def load_full_meta_indices(dataset_dir: Path) -> dict[str, dict[str, dict]]:
    """
    返回 { pose_source: camera_file → { sampled_traj_index, selected_pose_index, frame_file } }
    只加载存在的全图文件。
    """
    indices: dict[str, dict[str, dict]] = {}
    for pose_source, (subdir, filename) in FULL_MAP_LAYOUT.items():
        full_path = dataset_dir / subdir / filename
        if not full_path.exists():
            continue
        meta = load_json_safe(full_path)
        if meta is None:
            continue
        idx = build_camera_index(meta)
        indices[pose_source] = idx
        print(f"    索引 {pose_source}: {len(idx)} 条 (来自 {subdir}/{filename})")
    return indices


# ---------------------------------------------------------------------------
# 切片 source_frames 补字段
# ---------------------------------------------------------------------------

# 需要补的字段（按顺序）
BACKFILL_FIELDS = ("sampled_traj_index", "selected_pose_index", "frame_file")


def backfill_frames(frames: list, index: dict[str, dict]) -> tuple[int, int]:
    """
    给 frames 列表补字段，返回 (成功补字段数, 未匹配数)。
    原地修改 frames。
    """
    success = 0
    missed = 0
    for frame in frames:
        camera_file = frame.get("camera_file")
        if not camera_file:
            missed += 1
            continue
        hit = index.get(camera_file)
        if hit is None:
            missed += 1
            continue
        for field in BACKFILL_FIELDS:
            if field in hit:
                frame[field] = hit[field]
        success += 1
    return success, missed


def process_clip_json(
    json_path: Path,
    index: dict[str, dict],
    dry_run: bool,
) -> str:
    """
    处理单个切片 JSON 文件，返回状态字符串。
    """
    data = load_json_safe(json_path)
    if data is None:
        return "读取失败"

    frames = data.get("source_frames")
    if not isinstance(frames, list) or not frames:
        return "无 source_frames"

    # 判断是否已经全部补过
    first = frames[0]
    if all(first.get(f) is not None for f in BACKFILL_FIELDS):
        return "已补过，跳过"

    success, missed = backfill_frames(frames, index)

    if success == 0:
        return "无匹配，跳过"

    if dry_run:
        return f"[dry-run] 将写入 (补 {success} 条，未匹配 {missed})"

    # 原子写入
    write_json_atomic(json_path, data)
    return f"已写入 (补 {success} 条，未匹配 {missed})"


def process_lanes_json(
    json_path: Path,
    indices: dict[str, dict[str, dict]],
    dry_run: bool,
) -> str:
    """
    处理 lanes.json：根据 lane_source 字段选择索引。
    """
    data = load_json_safe(json_path)
    if data is None:
        return "读取失败"

    frames = data.get("source_frames")
    if not isinstance(frames, list) or not frames:
        return "无 source_frames"

    # 判断是否已经全部补过
    first = frames[0]
    if all(first.get(f) is not None for f in BACKFILL_FIELDS):
        return "已补过，跳过"

    lane_source = data.get("lane_source") or "localization"
    index = indices.get(lane_source)
    if index is None:
        # 降级到 localization
        index = indices.get("localization")
        if index is None:
            return f"无 {lane_source} 索引，跳过"

    success, missed = backfill_frames(frames, index)

    if success == 0:
        return "无匹配，跳过"

    if dry_run:
        return f"[dry-run] 将写入 (lane_source={lane_source}, 补 {success} 条，未匹配 {missed})"

    write_json_atomic(json_path, data)
    return f"已写入 (lane_source={lane_source}, 补 {success} 条，未匹配 {missed})"


# ---------------------------------------------------------------------------
# 原子写入
# ---------------------------------------------------------------------------

def write_json_atomic(path: Path, data: dict) -> None:
    """原子写入 JSON 文件：先写临时文件，再 os.replace。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_path = tempfile.mkstemp(
        prefix=path.name + ".",
        suffix=".tmp",
        dir=str(path.parent),
    )
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        os.replace(tmp_path, path)
    except Exception:
        if os.path.exists(tmp_path):
            os.unlink(tmp_path)
        raise


# ---------------------------------------------------------------------------
# 数据集处理
# ---------------------------------------------------------------------------

# pose_source → 切片文件名
VARIANT_LANE_FILES = {
    "ins_data": "ins_data_lanes.json",
    "localization": "localization_lanes.json",
    "localization_v2": "localization_v2_lanes.json",
}


def process_dataset(dataset_dir: Path, dry_run: bool) -> dict:
    """处理单个数据集目录，返回统计信息。"""
    stats = {
        "clips_total": 0,
        "clips_success": 0,
        "clips_skipped": 0,
        "clips_error": 0,
    }

    clips_dir = dataset_dir / "clips_200x100"
    if not clips_dir.is_dir():
        print(f"  [跳过] 无 clips_200x100 目录: {dataset_dir.name}")
        return stats

    # 加载全图索引
    print(f"  加载全图索引...")
    indices = load_full_meta_indices(dataset_dir)
    if not indices:
        print(f"  [跳过] 无任何全图元数据 JSON")
        return stats

    # 遍历 clip 目录
    clip_dirs = sorted(
        [d for d in clips_dir.iterdir() if d.is_dir() and d.name.startswith("clip_")]
    )
    stats["clips_total"] = len(clip_dirs)

    for clip_dir in clip_dirs:
        any_processed = False
        any_error = False

        # 1. 处理变体文件（ins_data_lanes.json / localization_lanes.json / localization_v2_lanes.json）
        for pose_source, filename in VARIANT_LANE_FILES.items():
            index = indices.get(pose_source)
            if index is None:
                continue
            json_path = clip_dir / filename
            if not json_path.exists():
                continue
            result = process_clip_json(json_path, index, dry_run)
            if result.startswith("已写入") or result.startswith("[dry-run]"):
                any_processed = True
                print(f"    {clip_dir.name}/{filename}: {result}")
            elif result in ("读取失败",):
                any_error = True
                print(f"    {clip_dir.name}/{filename}: {result}")

        # 2. 处理 lanes.json（根据 lane_source 字段）
        lanes_path = clip_dir / "lanes.json"
        if lanes_path.exists():
            result = process_lanes_json(lanes_path, indices, dry_run)
            if result.startswith("已写入") or result.startswith("[dry-run]"):
                any_processed = True
                print(f"    {clip_dir.name}/lanes.json: {result}")
            elif result in ("读取失败",):
                any_error = True
                print(f"    {clip_dir.name}/lanes.json: {result}")

        if any_error:
            stats["clips_error"] += 1
        elif any_processed:
            stats["clips_success"] += 1
        else:
            stats["clips_skipped"] += 1

    return stats


# ---------------------------------------------------------------------------
# 入口
# ---------------------------------------------------------------------------

def main() -> int:
    parser = argparse.ArgumentParser(
        description="为历史切片数据补充 source_frames 里的 sampled_traj_index / selected_pose_index / frame_file",
    )
    parser.add_argument(
        "--root",
        required=True,
        help="数据集根目录（包含多个 collect-XXX 目录）或单个数据集目录",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="只打印将要做什么，不实际写文件",
    )
    args = parser.parse_args()

    root = Path(args.root).expanduser()
    if not root.is_absolute():
        root = Path.cwd() / root

    if not root.exists():
        print(f"[错误] 根路径不存在: {root}")
        return 1

    print("=" * 60)
    print(f"根路径: {root}")
    print(f"Dry-run: {args.dry_run}")
    print("=" * 60)

    # 判断 root 是单数据集目录还是包含多个数据集的父目录
    # 单数据集目录的标志：自身有 clips_200x100 或 localization_bev
    if (root / "clips_200x100").is_dir() or (root / "localization_bev").is_dir():
        dataset_dirs = [root]
        print(f"模式: 单数据集目录")
    else:
        # 收集所有 collect-XXX 目录
        dataset_dirs = sorted(
            [d for d in root.iterdir() if d.is_dir() and d.name.startswith("collect-")]
        )
        print(f"模式: 父目录，找到 {len(dataset_dirs)} 个数据集")

    if not dataset_dirs:
        print("[警告] 未找到任何数据集目录")
        return 1

    total_stats = {
        "datasets_total": len(dataset_dirs),
        "datasets_success": 0,
        "datasets_skipped": 0,
        "datasets_error": 0,
        "clips_total": 0,
        "clips_success": 0,
        "clips_skipped": 0,
        "clips_error": 0,
    }

    for dataset_dir in dataset_dirs:
        print(f"\n处理: {dataset_dir.name}")
        try:
            stats = process_dataset(dataset_dir, args.dry_run)
        except Exception as exc:
            print(f"  [错误] 处理失败: {exc}")
            total_stats["datasets_error"] += 1
            continue

        total_stats["clips_total"] += stats["clips_total"]
        total_stats["clips_success"] += stats["clips_success"]
        total_stats["clips_skipped"] += stats["clips_skipped"]
        total_stats["clips_error"] += stats["clips_error"]

        if stats["clips_error"] > 0:
            total_stats["datasets_error"] += 1
        elif stats["clips_success"] > 0:
            total_stats["datasets_success"] += 1
        else:
            total_stats["datasets_skipped"] += 1

        print(
            f"  结果: 成功={stats['clips_success']}, "
            f"跳过={stats['clips_skipped']}, 错误={stats['clips_error']}, "
            f"总计={stats['clips_total']}"
        )

    print("\n" + "=" * 60)
    print("汇总:")
    print(
        f"  数据集: 成功={total_stats['datasets_success']}, "
        f"跳过={total_stats['datasets_skipped']}, "
        f"错误={total_stats['datasets_error']}, "
        f"总计={total_stats['datasets_total']}"
    )
    print(
        f"  clip:   成功={total_stats['clips_success']}, "
        f"跳过={total_stats['clips_skipped']}, "
        f"错误={total_stats['clips_error']}, "
        f"总计={total_stats['clips_total']}"
    )
    print("=" * 60)

    return 0


if __name__ == "__main__":
    sys.exit(main())
