#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""对 fullmap BEV 标注 json 中的 points_image 做等距插点（densify）。

规则：
- 折线相邻两点构成一段，段长(米) = meters_per_pixel * 像素欧氏距离。
- 段长 > 阈值(1.6m) 时，从段起点起每 1m 插一个点，直到剩余 <= 1.6m 为止。
- 原地覆盖写回，处理 lane_instances 与 curb_instances 两个集合。
- 仅依赖 Python 标准库，可直接运行。

用法：
    python tmp/densify_points.py [root_dir]
（不传 root_dir 时会提示输入路径）

匹配规则：
- 递归查找 root_dir 下所有 json，仅处理“文件名与所在目录同名”的 json
  （例如 博登/L4-xxx/L4-xxx.json），避免误改目录下其他无关 json。
"""
import json
import math
import sys
from pathlib import Path

STEP_METERS = 1.0        # 插点间距（米）
THRESHOLD_METERS = 1.6   # 段长阈值（米），大于该值才插点


def dist_px(p, q):
    return math.hypot(q[0] - p[0], q[1] - p[1])


def densify_segment(a, b, mpp):
    """对单条线段 a->b 插点，返回包含两端点的点列表。"""
    if mpp * dist_px(a, b) <= THRESHOLD_METERS:
        return [a, b]

    out = [a]
    cursor = a
    while True:
        cur_m = mpp * dist_px(cursor, b)
        if cur_m <= THRESHOLD_METERS:
            out.append(b)
            break
        t = STEP_METERS / cur_m
        nxt = [cursor[0] + (b[0] - cursor[0]) * t,
               cursor[1] + (b[1] - cursor[1]) * t]
        out.append(nxt)
        cursor = nxt
    return out


def densify_polyline(points, mpp):
    if len(points) < 2:
        return points
    out = [points[0][:]]
    for i in range(len(points) - 1):
        seg = densify_segment(points[i], points[i + 1], mpp)
        out.extend(seg[1:])
    return out


def process_instance(inst, mpp):
    pts = inst.get("points_image")
    if not isinstance(pts, list) or len(pts) < 2 or not isinstance(pts[0], list):
        return 0
    new_pts = densify_polyline(pts, mpp)
    inst["points_image"] = new_pts
    return len(new_pts) - len(pts)


def process_file(path):
    with open(path, "r", encoding="utf-8") as f:
        data = json.load(f)

    mpp = data.get("meters_per_pixel")
    if mpp is None:
        mpp = (data.get("canvas") or {}).get("meters_per_pixel")
    if not mpp:
        raise ValueError(f"{path}: 缺少 meters_per_pixel")

    added = 0
    for key in ("lane_instances", "curb_instances"):
        for inst in data.get(key) or []:
            added += process_instance(inst, mpp)

    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    return added


def main():
    if len(sys.argv) > 1:
        raw = sys.argv[1]
    else:
        raw = input("请输入要处理的目录路径：").strip()
    if not raw:
        print("未输入路径")
        return 1

    root = Path(raw).expanduser().resolve()
    if not root.is_dir():
        print(f"路径不存在或不是目录：{root}")
        return 1

    files = [fp for fp in sorted(root.rglob("*.json"))
             if fp.stem == fp.parent.name]
    if not files:
        print(f"未找到符合条件的 json（文件名需与所在目录同名）：{root}")
        return 1

    total_points = 0
    changed = 0
    for fp in files:
        added = process_file(fp)
        total_points += added
        if added:
            changed += 1
            print(f"  +{added:4d} 点  {fp.parent.name}/{fp.name}")

    print(f"完成：处理 {len(files)} 个文件，其中 {changed} 个有变化，共新增 {total_points} 个点")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())