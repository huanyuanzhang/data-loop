#!/usr/bin/env python3
"""pipeline 冒烟测试脚本 — 输入本地数据集目录，执行 BEV clip 切分 + 投影验证。

新流程（无 db3）：输入目录需包含
front_wide_camera / localization_bev / ins_data_bev / ins_data_json /
frames / localization / calibration 等子目录。

用法:
    # 基本测试（clip 输出到 <dataset>/clips_200x100）
    python3 test_pipeline.py /path/to/dataset

    # 指定 clip 输出目录
    python3 test_pipeline.py /path/to/dataset --clips-out /path/to/clips

    # 只校验目录与标定，跳过 clip 生成
    python3 test_pipeline.py /path/to/dataset --skip-clips
"""
from __future__ import annotations

import argparse
import json
import logging
import sys
import time
import traceback
from pathlib import Path

# 将项目根目录 (lane_tag_3d/) 加入 sys.path
PROJECT_ROOT = Path(__file__).resolve().parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("test_pipeline")

EXPECTED_SUBDIRS = (
    "front_wide_camera",
    "localization_bev",
    "ins_data_bev",
    "ins_data_json",
    "frames",
    "localization",
    "calibration",
)


# ── 工具函数 ────────────────────────────────────────────────

def print_section(title: str) -> None:
    width = 60
    print()
    print("=" * width)
    print(f"  {title}")
    print("=" * width)


def print_kv(label: str, value, ok: bool = True) -> None:
    tag = "✓" if ok else "✗"
    print(f"  [{tag}] {label}: {value}")


def check_dataset_dir(dataset_root: Path) -> dict:
    """校验输入数据集目录的子目录完整性。"""
    result: dict = {"exists": dataset_root.exists(), "subdirs": {}}
    if not result["exists"]:
        return result
    for name in EXPECTED_SUBDIRS:
        sub = dataset_root / name
        if not sub.exists():
            result["subdirs"][name] = None
            continue
        result["subdirs"][name] = len(list(sub.iterdir()))
    return result


def check_clips_output(clips_dir: Path) -> dict:
    """校验 clips 目录的产物完整性。"""
    result: dict = {
        "exists": clips_dir.exists(),
        "manifest": False,
        "clip_count": 0,
        "clip_dirs": [],
        "lanes_json_count": 0,
        "bev_images": 0,
    }
    if not result["exists"]:
        return result

    manifest_path = clips_dir / "clips_manifest.json"
    result["manifest"] = manifest_path.exists()

    if result["manifest"]:
        manifest = json.loads(manifest_path.read_text())
        result["clip_count"] = manifest.get("clip_count", 0)
        result["bev_sources"] = manifest.get("bev_sources", [])

    for child in sorted(clips_dir.iterdir()):
        if child.is_dir() and child.name.startswith("clip_"):
            result["clip_dirs"].append(child.name)
            if (child / "lanes.json").exists():
                result["lanes_json_count"] += 1
            for bev_name in ("localization_bev.png", "ins_data_bev.png",
                             "rgb_bev.png", "mapillary_bev.png"):
                if (child / bev_name).exists():
                    result["bev_images"] += 1

    result["full_map_images"] = len(list(clips_dir.glob("full_*.png")))
    return result


def check_projection(clips_dir: Path) -> dict:
    """测试 front_wide_camera 投影功能。"""
    result: dict = {"available": False, "tested": 0, "success": 0, "errors": []}

    if not clips_dir.exists():
        return result

    manifest_path = clips_dir / "clips_manifest.json"
    if not manifest_path.exists():
        result["errors"].append("clips_manifest.json 不存在")
        return result

    try:
        from bev_mapping import resolve_camera_projection, project_points_to_camera
        import lane_label_tool.app as _app
        clip_pixels_to_world = _app.clip_pixels_to_world
        transform_points_to_local_with_pose = _app.transform_points_to_local_with_pose
        flatten_points_to_local_ground = _app.flatten_points_to_local_ground
    except ImportError as exc:
        result["errors"].append(f"导入失败: {exc}")
        return result

    manifest = json.loads(manifest_path.read_text())
    source_root_str = manifest.get("root", "")
    if source_root_str:
        source_root = Path(source_root_str)
        if not source_root.is_absolute():
            source_root = (clips_dir / source_root).resolve()
    else:
        source_root = clips_dir.parent.resolve()

    camera_proj = resolve_camera_projection(source_root, camera_name="front_wide_camera")
    result["available"] = camera_proj is not None
    if camera_proj is None:
        result["errors"].append(
            f"resolve_camera_projection 返回 None (source_root={source_root})"
        )
        return result

    result["camera_width"] = camera_proj["width"]
    result["camera_height"] = camera_proj["height"]
    result["camera_model"] = camera_proj["model"]

    clip_dirs = sorted(d for d in clips_dir.iterdir() if d.is_dir() and d.name.startswith("clip_"))
    result["clip_dirs"] = [d.name for d in clip_dirs]
    for clip_dir in clip_dirs[:5]:
        lanes_path = clip_dir / "lanes.json"
        if not lanes_path.exists():
            continue
        payload = json.loads(lanes_path.read_text())
        source_frames = payload.get("source_frames", [])
        if not source_frames:
            result["errors"].append(f"{clip_dir.name}: source_frames 为空")
            continue

        first_frame = source_frames[0]
        result["tested"] += 1

        all_instances = list(payload.get("lane_instances", [])) + list(payload.get("curb_instances", []))
        total_points = 0
        projected_points = 0

        for lane in all_instances:
            pts_image = lane.get("points_image", [])
            if not pts_image:
                continue
            points_world = clip_pixels_to_world(pts_image, payload)
            if len(points_world) == 0:
                continue
            total_points += len(points_world)

            points_vehicle = transform_points_to_local_with_pose(points_world, first_frame)
            points_vehicle = flatten_points_to_local_ground(points_vehicle)
            valid_indices, pixels = project_points_to_camera(points_vehicle, camera_proj)
            if valid_indices is not None and pixels is not None:
                projected_points += len(valid_indices)

        ok = projected_points > 0 or total_points == 0
        clip_info = f"{clip_dir.name}: {total_points} 点 → {projected_points} 投影成功"
        if ok:
            result["success"] += 1
            print_kv(clip_dir.name, clip_info)
        else:
            result["errors"].append(f"{clip_dir.name}: {total_points} 点, 0 投影成功")
            print_kv(clip_dir.name, clip_info, ok=False)

    return result


# ── 主流程 ─────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(description="pipeline 冒烟测试（BEV 目录输入）")
    parser.add_argument("dataset_dir", help="本地数据集目录（含 frames/localization/localization_bev 等子目录）")
    parser.add_argument("--clips-out", default="", help="clip 输出目录（默认: <dataset>/clips_200x100）")
    parser.add_argument("--skip-clips", action="store_true", help="跳过 clip 生成步骤")
    args = parser.parse_args()

    dataset_root = Path(args.dataset_dir).resolve()
    clips_outdir = Path(args.clips_out).resolve() if args.clips_out else dataset_root / "clips_200x100"

    total_start = time.time()
    step_times: dict[str, float] = {}

    # ── Step 0: 预检 ──────────────────────────────────────
    print_section("Step 0: 数据集目录预检")
    if not dataset_root.exists():
        print(f"  ✗ 数据集目录不存在: {dataset_root}")
        sys.exit(1)

    info = check_dataset_dir(dataset_root)
    for name, count in info["subdirs"].items():
        if count is None:
            required = name in ("frames",)
            print_kv(f"{name}/", "缺失", ok=not required)
        else:
            print_kv(f"{name}/", f"{count} 个文件", ok=count > 0 or name not in ("frames",))
    print_kv("输出目录", str(clips_outdir))

    if info["subdirs"].get("frames") in (None, 0):
        print_kv("致命问题", "frames/ 目录缺失或为空，无法继续", ok=False)
        sys.exit(1)

    # ── Step 1: 标定可用性 ─────────────────────────────────
    print_section("Step 1: 标定检查 (calibration/ 优先)")
    try:
        from bev_mapping import resolve_camera_projection
        camera_proj = resolve_camera_projection(dataset_root, camera_name="front_wide_camera")
        if camera_proj is not None:
            print_kv("front_wide_camera 标定",
                     f"可用 ({camera_proj['width']}x{camera_proj['height']}, model={camera_proj['model']})")
        else:
            print_kv("front_wide_camera 标定", "不可用（投影预览将失败）", ok=False)
    except Exception as exc:
        print_kv("标定检查异常", f"{exc}", ok=False)
        traceback.print_exc()

    # ── Step 2: BEV clip 切分 ───────────────────────────────
    if args.skip_clips:
        print_section("Step 2: BEV clip 切分 (已跳过)")
    else:
        print_section("Step 2: BEV clip 切分 (run_gen_bev_clips)")
        t0 = time.time()
        try:
            import lane_label_tool.nnmap_adapter as _adapter
            manifest = _adapter.run_gen_bev_clips(
                PROJECT_ROOT, dataset_root, clips_outdir,
            )
            step_times["gen_clips"] = time.time() - t0
            print_kv("clip 数量", manifest["clip_count"])
            print_kv("耗时", f"{step_times['gen_clips']:.1f}s")
            print_kv("输出目录", str(clips_outdir))
        except Exception as exc:
            print_kv("clip 生成异常", f"{exc}", ok=False)
            traceback.print_exc()
            sys.exit(1)

    # ── Step 2b: 校验 clips 目录 ────────────────────────────
    if not args.skip_clips:
        print_section("Step 2b: clips 目录校验")
        clips_info = check_clips_output(clips_outdir)
        print_kv("manifest", "存在" if clips_info["manifest"] else "不存在",
                 ok=clips_info["manifest"])
        print_kv("clip 数量 (manifest)", clips_info["clip_count"])
        print_kv("BEV 来源", clips_info.get("bev_sources", []))
        print_kv("clip 目录数", len(clips_info["clip_dirs"]))
        print_kv("lanes.json 数", clips_info["lanes_json_count"],
                 ok=clips_info["lanes_json_count"] > 0)
        print_kv("BEV 图片数", clips_info["bev_images"])
        print_kv("全图 BEV 数", clips_info.get("full_map_images", 0))
        if clips_info["clip_dirs"]:
            print(f"  clip 目录: {clips_info['clip_dirs'][:5]}{'...' if len(clips_info['clip_dirs']) > 5 else ''}")

    # ── Step 3: 投影测试 ────────────────────────────────────
    if not args.skip_clips:
        print_section("Step 3: front_wide_camera 投影测试")
        try:
            proj_result = check_projection(clips_outdir)
            if proj_result["available"]:
                print_kv("标定可用", f"是 ({proj_result.get('camera_width', '?')}x{proj_result.get('camera_height', '?')}, "
                         f"model={proj_result.get('camera_model', '?')})")
                print_kv("测试 clip 数", proj_result["tested"])
                print_kv("投影成功 clip", proj_result["success"],
                         ok=proj_result["success"] > 0)
                if proj_result["errors"]:
                    for err in proj_result["errors"]:
                        print_kv("错误", err, ok=False)
            else:
                print_kv("标定可用", "否", ok=False)
                if proj_result["errors"]:
                    for err in proj_result["errors"]:
                        print_kv("原因", err, ok=False)
        except Exception as exc:
            print_kv("投影测试异常", f"{exc}", ok=False)
            traceback.print_exc()

    # ── 汇总 ────────────────────────────────────────────────
    total_elapsed = time.time() - total_start
    print_section(f"测试完成 (总耗时 {total_elapsed:.1f}s)")
    for step, elapsed in step_times.items():
        print_kv(step, f"{elapsed:.1f}s")
    print_kv("数据集目录", str(dataset_root))
    if not args.skip_clips:
        print_kv("clips 目录", str(clips_outdir))


if __name__ == "__main__":
    main()
