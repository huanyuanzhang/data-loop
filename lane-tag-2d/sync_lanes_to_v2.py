#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
同步 localization_lanes.json 的标注数据到 localization_v2_lanes.json，
并将 v2 内容覆盖到 lanes.json（顶层加 lane_source='localization_v2'）。

独立可执行脚本，不依赖项目其他代码。

用法:
    python3 sync_lanes_to_v2.py                         # 使用默认根路径
    python3 sync_lanes_to_v2.py --root /path/to/prepared  # 指定根路径
    python3 sync_lanes_to_v2.py --dry-run               # 只打印，不实际写文件
"""

import argparse
import json
import os
import sys
import tempfile
from pathlib import Path

# ============================================================
# 配置
# ============================================================

# 默认根路径（相对脚本所在目录），可通过 --root 覆盖
DEFAULT_ROOT = 'pipeline_workspace/prepared'

# 需要保留 v2 原值的 key（白名单），其他所有 key 从 localization_lanes.json 复制
KEEP_KEYS = {
    'clip_id',
    'clip_length_meters',
    'clip_height_meters',
    'meters_per_pixel',
    'clip_to_aligned_map',
    'aligned_map_to_world',
    'source_frames',
}

# 要处理的 26 个数据集子目录名
DATASET_NAMES = [
    'collect-E2507_2808-20260711091953-20260711092023',
    'collect-E2507_2808-20260711092316-20260711092346',
    'collect-E2507_2808-20260711092346-20260711092416',
    'collect-E2507_2808-20260711093145-20260711093215',
    'collect-E2507_2808-20260711093634-20260711093704',
    'collect-E2507_2808-20260711094109-20260711094139',
    'collect-E2507_2808-20260711094139-20260711094209',
    'collect-E2507_2808-20260711095132-20260711095202',
    'collect-E2507_2808-20260711095205-20260711095235',
    'collect-E2507_2808-20260711100810-20260711100840',
    'collect-E2507_2808-20260711102318-20260711102348',
    'collect-E2507_2808-20260711103335-20260711103405',
    'collect-E2507_2808-20260711104330-20260711104400',
    'collect-E2507_2808-20260711104453-20260711104523',
    'collect-E2507_2808-20260711104639-20260711104709',
    'collect-E2507_2808-20260711115819-20260711115849',
    'collect-E2507_2808-20260714154116-20260714154146',
    'collect-E2507_2808-20260714154501-20260714154531',
    'collect-E2507_2808-20260714155349-20260714155419',
    'collect-E2507_2808-20260714155419-20260714155449',
    'collect-E2507_2808-20260714160148-20260714160218',
    'collect-E2507_2808-20260715093248-20260715093318',
    'collect-E2507_2808-20260715094020-20260715094050',
    'collect-E2507_2808-20260715095118-20260715095148',
    'collect-E2507_2808-20260715100102-20260715100132',
    'collect-E2507_2808-20260715110330-20260715110400',
]

LANE_SOURCE_VALUE = 'localization_v2'


# ============================================================
# 工具函数
# ============================================================

def load_json(path: Path) -> dict:
    """读取 JSON 文件，返回 dict。"""
    with open(path, 'r', encoding='utf-8') as f:
        return json.load(f)


def atomic_write_json(path: Path, payload: dict) -> None:
    """原子写入 JSON 文件（先写临时文件再 os.replace）。

    格式与项目保持一致：ensure_ascii=False, indent=2, UTF-8。
    """
    path = path.expanduser().resolve()
    data = json.dumps(payload, ensure_ascii=False, indent=2).encode('utf-8')
    tmp_name = None
    try:
        with tempfile.NamedTemporaryFile('wb', dir=path.parent, prefix=f'{path.name}.', suffix='.tmp', delete=False) as tmp:
            tmp_name = tmp.name
            tmp.write(data)
            tmp.flush()
            os.fsync(tmp.fileno())
        os.chmod(tmp_name, 0o666)
        os.replace(tmp_name, path)
    finally:
        if tmp_name is not None and os.path.exists(tmp_name):
            try:
                os.remove(tmp_name)
            except OSError:
                pass


def merge_v2(src_data: dict, v2_data: dict) -> dict:
    """构造新的 v2 数据。

    - 保留 v2 原文件里 KEEP_KEYS 中的 key（用 v2 原值）
    - 其他所有 key 从 src_data（localization_lanes.json）复制
    - 直接复制 points_image，不做坐标变换
    """
    result: dict = {}
    # 1. 先放 v2 保留的 key
    for key in v2_data:
        if key in KEEP_KEYS:
            result[key] = v2_data[key]
    # 2. 其他 key 从 src 复制（覆盖 v2 原有的非保留 key）
    for key in src_data:
        if key not in KEEP_KEYS:
            result[key] = src_data[key]
    return result


def build_lanes_json(v2_data: dict) -> dict:
    """构造 lanes.json 内容：顶层加 lane_source，其余为 v2 全部内容。"""
    result = {'lane_source': LANE_SOURCE_VALUE}
    result.update(v2_data)
    return result


# ============================================================
# 处理逻辑
# ============================================================

def process_clip_dir(clip_dir: Path, dry_run: bool) -> str:
    """处理单个 clip 目录。

    返回状态字符串：
      'ok'        - 成功
      'skipped'   - 跳过（缺文件）
      'error'     - 出错
    """
    src_path = clip_dir / 'localization_lanes.json'
    v2_path = clip_dir / 'localization_v2_lanes.json'
    lanes_path = clip_dir / 'lanes.json'

    # 检查源文件和 v2 文件是否存在
    if not src_path.exists():
        print(f'    [跳过] 缺少源文件: {src_path.name}')
        return 'skipped'
    if not v2_path.exists():
        print(f'    [跳过] 缺少 v2 文件: {v2_path.name}')
        return 'skipped'

    try:
        src_data = load_json(src_path)
        v2_data = load_json(v2_path)
    except (OSError, json.JSONDecodeError) as e:
        print(f'    [错误] 读取 JSON 失败: {e}')
        return 'error'

    # 步骤 1：合并生成新的 v2 数据
    new_v2 = merge_v2(src_data, v2_data)

    # 步骤 2：构造 lanes.json 数据
    new_lanes = build_lanes_json(new_v2)

    if dry_run:
        print(f'    [dry-run] 将写入: {v2_path.name} (keys: {len(new_v2)})')
        print(f'    [dry-run] 将写入: {lanes_path.name} (keys: {len(new_lanes)})')
        return 'ok'

    # 写入文件
    try:
        atomic_write_json(v2_path, new_v2)
        atomic_write_json(lanes_path, new_lanes)
    except OSError as e:
        print(f'    [错误] 写入文件失败: {e}')
        return 'error'

    return 'ok'


def process_dataset(dataset_dir: Path, dry_run: bool) -> dict:
    """处理一个数据集目录。

    返回统计 dict: {'ok': N, 'skipped': N, 'error': N}
    """
    stats = {'ok': 0, 'skipped': 0, 'error': 0}
    clips_root = dataset_dir / 'clips_200x100'

    if not clips_root.exists():
        print(f'  [警告] clips_200x100 不存在: {clips_root}')
        return stats

    # 遍历 clip_* 目录
    clip_dirs = sorted(
        [d for d in clips_root.iterdir() if d.is_dir() and d.name.startswith('clip_')],
        key=lambda d: d.name,
    )

    if not clip_dirs:
        print(f'  [警告] 未找到 clip_* 目录: {clips_root}')
        return stats

    for clip_dir in clip_dirs:
        status = process_clip_dir(clip_dir, dry_run)
        stats[status] += 1

    return stats


# ============================================================
# 主函数
# ============================================================

def main():
    parser = argparse.ArgumentParser(
        description='同步 localization_lanes.json 到 localization_v2_lanes.json 和 lanes.json',
    )
    parser.add_argument(
        '--root',
        default=DEFAULT_ROOT,
        help=f'根路径（默认: {DEFAULT_ROOT}，相对脚本所在目录或绝对路径）',
    )
    parser.add_argument(
        '--dry-run',
        action='store_true',
        help='只打印将要做什么，不实际写文件',
    )
    args = parser.parse_args()

    # 解析根路径
    root = Path(args.root).expanduser()
    if not root.is_absolute():
        # 相对路径：相对于脚本所在目录
        script_dir = Path(__file__).resolve().parent
        root = (script_dir / root).resolve()

    print(f'根路径: {root}')
    print(f'数据集数量: {len(DATASET_NAMES)}')
    print(f'Dry-run: {args.dry_run}')
    print('-' * 60)

    if not root.exists():
        print(f'[错误] 根路径不存在: {root}')
        sys.exit(1)

    total_stats = {'ok': 0, 'skipped': 0, 'error': 0}
    found_datasets = 0

    for name in DATASET_NAMES:
        dataset_dir = root / name
        print(f'\n处理: {name}')

        if not dataset_dir.exists():
            print(f'  [警告] 数据集目录不存在，跳过')
            continue

        found_datasets += 1
        stats = process_dataset(dataset_dir, args.dry_run)
        print(f'  结果: 成功={stats["ok"]}, 跳过={stats["skipped"]}, 错误={stats["error"]}')

        for k in total_stats:
            total_stats[k] += stats[k]

    # 汇总
    print('\n' + '=' * 60)
    print('汇总:')
    print(f'  数据集总数: {len(DATASET_NAMES)}')
    print(f'  找到数据集: {found_datasets}')
    print(f'  clip 成功: {total_stats["ok"]}')
    print(f'  clip 跳过: {total_stats["skipped"]}')
    print(f'  clip 错误: {total_stats["error"]}')

    if total_stats['error'] > 0:
        sys.exit(1)


if __name__ == '__main__':
    main()
