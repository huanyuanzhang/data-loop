#!/usr/bin/env python3
"""gt_push_prehandle CLI 测试脚本 - 命令行入参调用函数式 API

支持四种模式:
  A. 前置流程:           --csv + --tag-file → 生成 tasks JSON
  B. 解析流程 (tasks):   --tasks tasks.json → 逐 clip 处理
  C. 解析流程 (CSV 兼容): --csv → 直接逐行处理
  D. db3 本地解析:       --db3 xxx.db3 → 解析 db3 生成 clip 目录结构

用法:
    # 前置流程: CSV + 标签 → tasks JSON
    python3 test_run.py --preprocess --csv input.csv --tag-file tags.json -o tasks.json

    # 解析流程: 从 tasks JSON 驱动
    python3 test_run.py --tasks tasks.json --project three_d_fusion

    # 解析流程: CSV 直连 (兼容旧模式)
    python3 test_run.py --csv bos:/bucket/input/tasks.csv --project three_d_fusion

    # 串联: 前置 + 解析 (自动串联)
    python3 test_run.py --csv input.csv --tag-file tags.json --project three_d_fusion

    # db3 本地解析: 指定 db3 文件, 解析生成 clip 目录结构 (纯本地, 不涉及 BOS)
    python3 test_run.py --db3 /path/to/xxx.db3
    python3 test_run.py --db3 /path/to/xxx.db3 --clip-name my_clip --max-frames 20

    # 一键快速测试: 自动用本目录下 20260817_test_list.csv + tag_20260817_test.json
    #   默认跳过 Step 3/11/13 (BOS 上传/清理/推送), 适合本地验证
    python3 test_run.py --quick-test
    python3 test_run.py --quick-test --dry-run
    python3 test_run.py --quick-test --output tasks.json --work-dir ./gt_push_work

    # 列出已注册模块
    python3 test_run.py --list
"""

import argparse
import json
import os
import sys
from datetime import datetime

# 保证从仓库根目录跑也能找到包
_HERE = os.path.dirname(os.path.abspath(__file__))
_PROJECT_ROOT = os.path.dirname(_HERE)
if _PROJECT_ROOT not in sys.path:
    sys.path.insert(0, _PROJECT_ROOT)
# 独立 db3_parser 包 (与 gt_push_prehandle 同级)
_DB3_PARSER_ROOT = os.path.join(_PROJECT_ROOT, "db3_parser")
if os.path.isdir(_DB3_PARSER_ROOT) and _DB3_PARSER_ROOT not in sys.path:
    sys.path.insert(0, _DB3_PARSER_ROOT)


# ============================================================
# db3 本地解析模式
# ============================================================

def _detect_sensor_topics(topics):
    """从 topic 列表自动识别 lidar / camera 传感器 topic

    识别规则:
      - 标定: /sensorparam
      - 定位: /localization/output
      - lidar: topic 名含 'pointcloud'
      - camera: topic 名含 'image' / 'compressed'

    :return: dict {kind: [(topic_name, sensor_name), ...]}
             kind: 'calibration' / 'localization' / 'lidar' / 'camera'
             sensor_name: 从 topic 路径推断 (如 front_long_lidar)
    """
    result = {'calibration': [], 'localization': [], 'lidar': [], 'camera': []}
    for t in topics:
        name = t.name
        low = name.lower()
        if name == '/sensorparam':
            result['calibration'].append((name, ''))
        elif name == '/localization/output':
            result['localization'].append((name, ''))
        elif 'pointcloud' in low:
            # 从 topic 路径提取传感器名:
            # /data_interface/sensor/front_long_lidar/pointcloud -> front_long_lidar
            parts = [p for p in name.strip('/').split('/') if p]
            sensor = parts[-2] if len(parts) >= 2 and parts[-1] == 'pointcloud' else parts[-1]
            result['lidar'].append((name, sensor))
        elif 'image' in low or 'compressed' in low:
            parts = [p for p in name.strip('/').split('/') if p]
            raw_sensor = parts[-2] if len(parts) >= 2 else parts[-1]
            # 清理传感器名: 去掉编码后缀 (image_h265compressed -> camera, image_raw -> camera)
            clean = raw_sensor
            for suffix in ('_h265compressed', '_raw', '_compressed'):
                if clean.endswith(suffix):
                    clean = clean[:-len(suffix)]
            result['camera'].append((name, clean))
    return result


def _calib_fallback_from_car_configs(db3_path: str, clip_name: str):
    """db3 解析不到标定时的兜底: 按车型 ID 匹配 calib/car_configs/{vehicle_id}/hardware_config.json。

    车型 ID 依次从 db3 文件名 / clip 名 / db3 父目录名提取 (E\\d{4}_\\d+ 形式),
    calib 目录取当前项目目录下的 calib/ (与 send_label_4_collect 的
    get_calibration 双源回退逻辑一致)。

    :return: (calib dict | None, 来源文件路径 | "")
    """
    import re as _re
    import json as _json_mod
    from pathlib import Path as _Path

    candidates = [_Path(db3_path).name, clip_name or "", _Path(db3_path).parent.name]
    vehicle_id = ""
    for c in candidates:
        m = _re.search(r'(E\d{4}_\d+)', c or "")
        if m:
            vehicle_id = m.group(1)
            break
    if not vehicle_id:
        print("  [兜底] 无法从文件名提取车型 ID (E\\d{4}_\\d+), 跳过 calib 目录匹配")
        return None, ""

    calib_root = _Path(__file__).resolve().parent / "calib" / "car_configs"
    src = calib_root / vehicle_id / "hardware_config.json"
    if not src.is_file():
        print(f"  [兜底] calib 目录未找到 {vehicle_id} 的 hardware_config.json: {src}")
        return None, ""
    try:
        with open(src, "r", encoding="utf-8") as f:
            config = _json_mod.load(f)
    except (OSError, ValueError) as e:
        print(f"  [兜底] 读取 calib 目录标定失败: {src}: {e}")
        return None, ""
    if not (config.get("camParam") or config.get("lidarParam")):
        print(f"  [兜底] calib 目录标定不完整 (无 camParam/lidarParam): {src}")
        return None, ""
    return config, str(src)


def _run_db3_parse_mode(args):
    """db3 本地解析模式 - 解析 db3 生成 clip 目录结构 (纯本地, 不涉及 BOS)

    流程:
      1. 列出 db3 所有 topic
      2. 自动识别传感器 topic (lidar / camera / calibration / localization)
      3. 解析标定 -> calibration/hardware_config.json
      4. 解析点云 -> {sensor_name}/*.pcd
      5. 解析图片 -> {sensor_name}/*.jpg
      6. 按时间戳匹配生成 frames/*.json
      7. 解析定位 -> localization/*.json
    """
    import json as _json
    from pathlib import Path as _Path

    db3_path = str(_Path(args.db3).resolve())
    if not _Path(db3_path).is_file():
        print(f"错误: db3 文件不存在: {db3_path}")
        return 1

    clip_name = args.clip_name or _Path(db3_path).stem
    work_dir = args.output_dir
    clip_dir = _Path(work_dir) / clip_name
    (clip_dir / "frames").mkdir(parents=True, exist_ok=True)

    print(f"=" * 60)
    print(f"db3 本地解析模式")
    print(f"  db3:       {db3_path}")
    print(f"  clip_name: {clip_name}")
    print(f"  clip_dir:  {clip_dir}")
    print(f"  max_frames: {args.max_frames or '全部'}")
    print(f"=" * 60)

    # 导入 db3_parser
    try:
        from db3_parser import (
            list_topics,
            parse_calibration,
            parse_localization,
        )
        from db3_parser.pointcloud import parse_pointcloud_to_pcd
        from db3_parser.image import save_raw_images
    except ImportError as e:
        print(f"错误: 无法导入 db3_parser: {e}")
        print("请确保 db3_parser 已安装 (pip install -e db3_parser/)")
        return 1

    # ---- Step 1: 列出所有 topic ----
    print(f"\n[Step 1] 列出 topic...")
    topics = list_topics(db3_path)
    for t in topics:
        print(f"  {t.name:60s} {t.type:50s} count={t.message_count}")

    if not topics:
        print("错误: db3 中无 topic")
        return 1

    # ---- Step 2: 自动识别传感器 topic ----
    print(f"\n[Step 2] 识别传感器 topic...")
    sensor_map = _detect_sensor_topics(topics)
    for kind, items in sensor_map.items():
        if items:
            for topic, sensor in items:
                label = f" -> {sensor}" if sensor else ""
                print(f"  [{kind:12s}] {topic}{label}")

    # ---- Step 3: 解析标定 ----
    print(f"\n[Step 3] 解析标定...")
    calib = parse_calibration(db3_path)
    if calib:
        calib_dir = clip_dir / "calibration"
        calib_dir.mkdir(parents=True, exist_ok=True)
        hw_path = calib_dir / "hardware_config.json"
        with open(hw_path, "w", encoding="utf-8") as f:
            _json.dump(calib, f, ensure_ascii=False, indent=2)
        n_cam = len(calib.get("camParam", []))
        n_lid = len(calib.get("lidarParam", []))
        print(f"  标定保存: {hw_path} (camera={n_cam}, lidar={n_lid})")
    else:
        # 兜底: db3 无 /sensorparam 或解析失败, 按车型从 calib/car_configs/ 匹配
        print("  db3 标定解析失败或无 /sensorparam topic, 尝试 calib 目录兜底...")
        calib, calib_src = _calib_fallback_from_car_configs(db3_path, clip_name)
        if calib:
            calib_dir = clip_dir / "calibration"
            calib_dir.mkdir(parents=True, exist_ok=True)
            hw_path = calib_dir / "hardware_config.json"
            with open(hw_path, "w", encoding="utf-8") as f:
                _json.dump(calib, f, ensure_ascii=False, indent=2)
            n_cam = len(calib.get("camParam", []))
            n_lid = len(calib.get("lidarParam", []))
            print(f"  [兜底] 标定保存: {hw_path} (camera={n_cam}, lidar={n_lid}, 来源: {calib_src})")
        else:
            print("  标定解析失败且 calib 目录兜底未命中")

    # ---- Step 4: 解析点云 -> PCD ----
    print(f"\n[Step 4] 解析点云...")
    lidar_ts_map = {}  # sensor_name -> {ts_ns: pcd_filename}
    for topic, sensor in sensor_map['lidar']:
        out_dir = str(clip_dir / sensor)
        print(f"  {sensor}: {topic}")
        pcd_files = parse_pointcloud_to_pcd(
            db3_path, topic, out_dir, max_frames=args.max_frames)
        ts_map = {}
        for pf in pcd_files:
            ts_ns = int(pf.stem)
            ts_map[ts_ns] = pf.name
        lidar_ts_map[sensor] = ts_map
        print(f"    -> {len(pcd_files)} 个 PCD")

    # ---- Step 5: 解析图片 -> JPG ----
    print(f"\n[Step 5] 解析图片...")
    camera_ts_map = {}  # sensor_name -> {ts_ns: jpg_filename}
    for topic, sensor in sensor_map['camera']:
        out_dir = str(clip_dir / sensor)
        print(f"  {sensor}: {topic}")
        img_files = save_raw_images(
            db3_path, topic, out_dir, max_frames=args.max_frames)
        ts_map = {}
        for imf in img_files:
            if imf.suffix.lower() in ('.jpg', '.jpeg', '.png'):
                ts_ns = int(imf.stem)
                ts_map[ts_ns] = imf.name
        camera_ts_map[sensor] = ts_map
        print(f"    -> {len(img_files)} 个文件 ({len(ts_map)} 张 jpg)")

    # ---- Step 6: 生成 frames JSON ----
    print(f"\n[Step 6] 生成 frames JSON...")
    # 收集所有唯一时间戳 (以 lidar 时间戳为基准, camera 就近匹配)
    all_ts = set()
    for sensor, ts_map in lidar_ts_map.items():
        all_ts.update(ts_map.keys())
    for sensor, ts_map in camera_ts_map.items():
        all_ts.update(ts_map.keys())
    all_ts_sorted = sorted(all_ts)

    # 确定 main_sensor (优先 lidar)
    main_sensor = ""
    if sensor_map['lidar']:
        main_sensor = sensor_map['lidar'][0][1]
    elif sensor_map['camera']:
        main_sensor = sensor_map['camera'][0][1]

    # 为每个时间戳生成 frames JSON
    # 文件名格式: {frame_index:06d}_{ts}.json (与 pipeline 约定一致)
    frames_dir = clip_dir / "frames"
    frame_count = 0
    delta_tolerance_ns = 50_000_000  # 50ms

    for idx, ts in enumerate(all_ts_sorted):
        sensors = {}
        # lidar: 精确匹配
        for sensor, ts_map in lidar_ts_map.items():
            if ts in ts_map:
                sensors[sensor] = ts_map[ts]
        # camera: 就近匹配 (50ms 容差)
        for sensor, ts_map in camera_ts_map.items():
            if ts in ts_map:
                sensors[sensor] = ts_map[ts]
            elif ts_map:
                cam_ts = sorted(ts_map.keys())
                nearest_i = min(range(len(cam_ts)),
                                key=lambda i: abs(cam_ts[i] - ts))
                if abs(cam_ts[nearest_i] - ts) <= delta_tolerance_ns:
                    sensors[sensor] = ts_map[cam_ts[nearest_i]]

        if not sensors:
            continue

        frame_data = {
            "frame_index": idx + 1,
            "timestamp": ts,
            "main_sensor": main_sensor,
            "sensors": sensors,
        }
        fname = f"{idx + 1:06d}_{ts}.json"
        with open(frames_dir / fname, "w", encoding="utf-8") as f:
            _json.dump(frame_data, f, ensure_ascii=False, indent=2)
        frame_count += 1

    print(f"  生成 {frame_count} 个 frames JSON (main_sensor={main_sensor})")

    # ---- Step 7: 解析定位 -> localization/*.json ----
    print(f"\n[Step 7] 解析定位...")
    loc_count = 0
    if sensor_map['localization']:
        loc_topic = sensor_map['localization'][0][0]
        loc_dir = clip_dir / "localization"
        loc_dir.mkdir(parents=True, exist_ok=True)
        records = parse_localization(
            db3_path, topic=loc_topic, max_frames=args.max_frames)
        for rec in records:
            ts_ns = rec.header_timestamp_ns or rec.db_timestamp_ns
            if ts_ns <= 0:
                continue
            # 与 loc_handler._write_loc_json 格式保持一致
            loc_data = {
                "local_localize_result": {
                    "position": rec.local_position,
                    "rotation": {},
                    "euler_ypr": rec.local_euler_ypr,
                },
                "global_localize_result": {
                    "global_level": {
                        "latitude": rec.latitude,
                        "longitude": rec.longitude,
                        "altitude": rec.altitude,
                    },
                },
                "common_header": {"timestamp_sec": rec.utc_time_sec},
            }
            with open(loc_dir / f"{ts_ns}.json", "w", encoding="utf-8") as f:
                _json.dump(loc_data, f, ensure_ascii=False, indent=2)
            loc_count += 1
        print(f"  生成 {loc_count} 个定位 JSON")
    else:
        print("  无 /localization/output topic, 跳过")

    # ---- db3 解析汇总 ----
    n_pcd = sum(len(m) for m in lidar_ts_map.values())
    n_jpg = sum(len(m) for m in camera_ts_map.values())
    print(f"\n{'=' * 60}")
    print(f"db3 解析完成")
    print(f"  clip_dir:     {clip_dir}")
    print(f"  calibration:  {'hardware_config.json' if calib else '(无)'}")
    print(f"  lidar:        {len(sensor_map['lidar'])} 路, {n_pcd} 个 PCD")
    print(f"  camera:       {len(sensor_map['camera'])} 路, {n_jpg} 张 JPG")
    print(f"  frames:       {frame_count} 个 JSON")
    print(f"  localization: {loc_count} 个 JSON")
    print(f"{'=' * 60}")

    # ================================================================
    # Step 8: 运行 13 步流水线 (本地测试模式: 跳过 Step 1/2/3/11/13)
    #   Step 1/2: 数据已在本地 (db3 解析生成), 跳过下载
    #   Step 3:   跳过上传到源 BOS (本地测试)
    #   Step 11:  跳过清理未匹配传感器数据 (本地测试)
    #   Step 13:  跳过推送到目标 BOS (本地测试)
    # ================================================================
    print(f"\n{'=' * 60}")
    print(f"Step 8: 运行 13 步流水线 (本地测试模式)")
    print(f"  跳过: Step 1/2 (已解析), Step 3 (源BOS), Step 11 (清理), Step 13 (推送)")
    print(f"{'=' * 60}")

    from gt_push_prehandle.common.runner import process_one_clip, PipelineContext
    from gt_push_prehandle.three_d_fusion.config import ThreeDFusionConfig
    from gt_push_prehandle.common.base_config import BaseConfig, BosCredential
    from gt_push_prehandle import get_module

    # 构造 row
    row = {
        "clip_name": clip_name,
        "date": "",
        "frame_count": str(frame_count),
        "clip_addr": "",       # 空 → Step 1 不下载
        "zip_addr": "",        # 空 → Step 1 不下载
        "raw_data_addr": "",   # 空 → Step 9 不下载原始数据
        "gt_path": "",         # 空 → Step 2 不下载 GT
    }

    # 构造 BaseConfig (本地测试, BOS 凭证留空)
    _dummy_cred = BosCredential(ak="", sk="", endpoint="")
    base = BaseConfig(
        src=_dummy_cred, dst=_dummy_cred,
        project="three_d_fusion",
        work_dir=str(_Path(work_dir)),
    )

    # 构造 ThreeDFusionConfig (复用 CLI 参数)
    config = ThreeDFusionConfig(
        keep_pcd=args.keep_pcd,
        jpg_quality=args.jpg_quality,
        remove_png=not args.keep_png,
        loc_delta_ms=args.loc_delta_ms,
        gt_delta_ms=args.gt_delta_ms,
        gt_subdir=args.gt_subdir,
        video_fps=args.video_fps,
        video_projection=not args.no_projection,
    )

    # 构造 PipelineContext (本地测试, 跳过 BOS 相关步骤)
    ctx = PipelineContext(
        src=_dummy_cred,
        dst=_dummy_cred,
        upload_base="",
        work_dir=str(_Path(work_dir)),
        dst_bucket="",          # 空 → 跳过推送
        upload_workers=1,
        download_workers=1,
        dry_run=False,
        skip_steps={1, 2, 3, 11, 13},  # 本地测试跳过
    )

    module = get_module("three_d_fusion")
    convert_result = process_one_clip(row, base, ctx, module, config)

    # ---- 转换结果汇总 ----
    status = convert_result.get("status", "failed")
    print(f"\n{'=' * 60}")
    print(f"真值推送解析流程完成")
    print(f"  status:       {status}")
    if convert_result.get("error"):
        print(f"  error:        {convert_result['error']}")
    print(f"  meta_json:    {convert_result.get('meta_json', '')}")
    print(f"  frames_mig:   {convert_result.get('frames_migrated', 0)}")
    print(f"  loc_json:     {convert_result.get('loc_json', 0)}")
    print(f"  loc_bound:    {convert_result.get('loc_bound', 0)}")
    print(f"  png_converted:{convert_result.get('png_converted', 0)}")
    print(f"  gt_bound:     {convert_result.get('gt_bound', 0)}")
    print(f"  videos:       {convert_result.get('videos', [])}")
    print(f"  clip_dir:     {clip_dir}")
    print(f"{'=' * 60}")

    return 0 if status == "success" else 1


def main():
    parser = argparse.ArgumentParser(
        description="gt_push_prehandle CLI (前置流程 + 解析流程)")

    # ---- 模式选择 ----
    parser.add_argument("--preprocess", action="store_true",
                        help="仅执行前置流程 (CSV + 标签 → tasks JSON, 不执行解析)")
    parser.add_argument("--tasks", default="",
                        help="tasks JSON 文件路径 (解析流程输入, 来自前置流程输出)")
    parser.add_argument("--csv", default="",
                        help="CSV 文件路径 (BOS 地址或本地路径, 前置流程输入或 CSV 直连)")

    # ---- 前置流程参数 ----
    parser.add_argument("--tag-file", default="",
                        help="标签 JSON 文件路径 (前置流程用, 可选)")
    parser.add_argument("-o", "--output", default="",
                        help="前置流程输出 tasks JSON 路径 (默认: 不写文件)")

    # ---- 通用参数 ----
    parser.add_argument("--project", default="three_d_fusion",
                        help="业务模块名 (默认: three_d_fusion)")
    # 源 BOS (默认读环境变量)
    parser.add_argument("--ak", default=os.environ.get("BOS_AK", "") or os.environ.get("BOS_ACCESS_KEY_ID", ""),
                        help="源 BOS AK (默认读环境变量 BOS_AK 或 BOS_ACCESS_KEY_ID)")
    parser.add_argument("--sk", default=os.environ.get("BOS_SK", "") or os.environ.get("BOS_SECRET_ACCESS_KEY", ""),
                        help="源 BOS SK (默认读环境变量 BOS_SK 或 BOS_SECRET_ACCESS_KEY)")
    parser.add_argument("--endpoint", default=os.environ.get("BOS_ENDPOINT", ""),
                        help="源 BOS Endpoint (默认读环境变量 BOS_ENDPOINT)")
    # 目标 BOS
    parser.add_argument("--dst-bucket", default="",
                        help="目标 bucket 名称 (缺省由项目配置提供)")
    parser.add_argument("--dst-prefix", default="",
                        help="目标 bucket 内上传前缀, 支持 {date} 占位符")
    parser.add_argument("--dst-ak", default="", help="目标 BOS AK (缺省同源账号)")
    parser.add_argument("--dst-sk", default="", help="目标 BOS SK (缺省同源账号)")
    parser.add_argument("--dst-endpoint", default="",
                        help="目标 BOS Endpoint (缺省同源账号)")
    # 公共配置
    parser.add_argument("--unzip-upload-base", default="",
                        help="zip 解压后上传到 BOS 的路径 (默认: send_label/gt_upload/{date}/{module_name})")
    parser.add_argument("--unzip-upload-bucket", default="",
                        help="zip 解压后上传的 bucket (默认读环境变量 BOS_BUCKET)")
    parser.add_argument("--src-bucket", default=os.environ.get("BOS_BUCKET", "") or os.environ.get("BOS_SRC_BUCKET", ""),
                        help="源 BOS bucket (check_info CSV 上传用, 默认读环境变量 BOS_BUCKET 或 BOS_SRC_BUCKET)")
    parser.add_argument("--work-dir", default="./gt_push_work", help="本地工作目录")
    parser.add_argument("--upload-workers", type=int, default=4,
                        help="上传并行数 (默认: 4)")
    parser.add_argument("--gt-download-workers", type=int, default=8,
                        help="GT 目录下载并行线程数 (默认: 8)")
    # 控制
    parser.add_argument("--cleanup", action="store_true",
                        help="clip 推送成功后清理本地目录")
    parser.add_argument("--dry-run", action="store_true", help="预览模式")
    parser.add_argument("--list", action="store_true",
                        help="列出已注册业务模块后退出")
    parser.add_argument("--log-level", default="INFO",
                        choices=["DEBUG", "INFO", "WARNING", "ERROR"])

    # ---- db3 本地解析模式 ----
    parser.add_argument("--db3", default="",
                        help="本地 db3 文件路径 (本地解析模式, 纯本地不涉 BOS)")
    parser.add_argument("--clip-name", default="",
                        help="[db3] clip 名称 (默认取 db3 文件名)")
    parser.add_argument("--output-dir", default="./gt_push_work",
                        help="[db3] 输出 clip 目录 (默认: ./gt_push_work)")
    parser.add_argument("--max-frames", type=int, default=None,
                        help="[db3] 每个 sensor 最多解析帧数 (默认: 全部)")

    # ---- three_d_fusion 业务配置 (其他模块按需扩展) ----
    parser.add_argument("--gt-subdir", default="GT_OBJECT_V2",
                        help="[three_d_fusion] GT 数据子目录 (默认: GT_OBJECT_V2)")
    parser.add_argument("--gt-delta-ms", type=int, default=50,
                        help="[three_d_fusion] GT 时间差阈值 (毫秒, 默认: 50)")
    parser.add_argument("--loc-delta-ms", type=int, default=50,
                        help="[three_d_fusion] localization 时间差阈值 (毫秒, 默认: 50)")
    parser.add_argument("--keep-pcd", action="store_true",
                        help="[three_d_fusion] pcd->npy 转换后保留原 pcd")
    parser.add_argument("--jpg-quality", type=int, default=None,
                        help="[three_d_fusion] png->jpg 压缩质量 1-100")
    parser.add_argument("--keep-png", action="store_true",
                        help="[three_d_fusion] png 转换后保留原文件")
    parser.add_argument("--video-fps", type=int, default=10,
                        help="[three_d_fusion] 图片->MP4 视频帧率 (默认: 10)")
    parser.add_argument("--no-projection", action="store_true",
                        help="[three_d_fusion] 视频禁用投影模式")

    # ---- 一键快速测试模式 (默认用本目录测试文件) ----
    parser.add_argument("--quick-test", action="store_true",
                        help="一键快速测试: 自动用本目录下 20260817_test_list.csv + "
                             "tag_20260817_test.json, 跳过 Step 3/11/13, 适合本地验证")
    parser.add_argument("--csv-default", default="20260817_test_list.csv",
                        help="[--quick-test] 默认 CSV 文件名 (默认: 20260817_test_list.csv)")
    parser.add_argument("--tag-default", default="tag_20260817_test.json",
                        help="[--quick-test] 默认标签 JSON 文件名 (默认: tag_20260817_test.json)")
    parser.add_argument("--skip-steps", default="3,11,13",
                        help="跳过的步骤编号 (逗号分隔, 默认: 3,11,13 = 跳过源BOS上传/清理/目标推送)")
    parser.add_argument("--full", action="store_true",
                        help="运行完整 13 步 (不跳过任何步骤, 默认跳过 3/11/13)")
    parser.add_argument("--force-reprocess", action="store_true",
                        help="禁用 Step 0 已推送校验 (强制重新处理, 不跳过已推送的 clip)")

    args = parser.parse_args()

    # ---- --quick-test 模式: 自动解析默认测试文件 ----
    if args.quick_test:
        # 解析 CSV 默认路径 (优先本目录)
        if not args.csv:
            for cand in (
                os.path.join(_HERE, args.csv_default),
                os.path.join(".", args.csv_default),
            ):
                if os.path.isfile(cand):
                    args.csv = os.path.abspath(cand)
                    break
        # 解析 tag JSON 默认路径
        if not args.tag_file:
            for cand in (
                os.path.join(_HERE, args.tag_default),
                os.path.join(".", args.tag_default),
            ):
                if os.path.isfile(cand):
                    args.tag_file = os.path.abspath(cand)
                    break
        # 项目默认 three_d_fusion
        if args.project == "three_d_fusion" and not args.tasks and not args.db3:
            pass  # 保持默认
        # 打印 banner
        print("=" * 60)
        print("一键快速测试模式 (--quick-test)")
        print("=" * 60)
        print(f"  CSV:        {args.csv or '(未找到)'}")
        print(f"  tag-file:   {args.tag_file or '(未找到)'}")
        print(f"  project:    {args.project}")
        print(f"  work-dir:   {args.work_dir}")
        print(f"  skip_steps: {{3, 11, 13}}  (BOS 上传/清理/推送)")
        if args.dry_run:
            print("  dry-run:    True (预览模式, 不实际下载/上传)")
        print("=" * 60)
        if not args.csv:
            print("错误: 未找到默认 CSV 文件, 请用 --csv 指定或创建 20260817_test_list.csv")
            return 1

    # 配置日志
    import logging
    logging.basicConfig(
        level=getattr(logging, args.log_level),
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )

    # --list 列出已注册模块
    if args.list:
        from gt_push_prehandle import list_modules
        print("已注册业务模块:", list_modules())
        return 0

    # ---- 模式 D: db3 本地解析 (纯本地, 不涉及 BOS) ----
    if args.db3:
        return _run_db3_parse_mode(args)

    # ---- 模式 A: 仅前置流程 ----
    if args.preprocess:
        if not args.csv:
            parser.error("前置流程需要 --csv 参数")
        from gt_push_prehandle.run import run_preprocess
        tasks, check_info_rows = run_preprocess(
            csv_path=args.csv,
            tag_file=args.tag_file,
            output=args.output,
            ak=args.ak, sk=args.sk, endpoint=args.endpoint,
            work_dir=args.work_dir,
        )
        print(f"\n前置流程完成: 共 {len(tasks)} 个 tasks, 丢弃 {len(check_info_rows)} 行 (需上传 check_info)")
        if args.output:
            print(f"tasks JSON 已写入: {args.output}")
        # 若有 check_info 行且提供了 --src-bucket, 上传到 BOS
        if check_info_rows and args.src_bucket:
            try:
                from gt_push_prehandle.preprocess_component import _upload_check_info_csv
                from pathlib import Path as _P
                source_csv_name = _P(args.csv).stem
                push_date = datetime.now().strftime("%Y%m%d")
                info = _upload_check_info_csv(
                    check_rows=check_info_rows,
                    source_csv_name=source_csv_name,
                    src_bucket=args.src_bucket,
                    ak=args.ak, sk=args.sk, endpoint=args.endpoint,
                    push_date=push_date,
                )
                print(f"check_info CSV 上传: {info}")
            except Exception as e:
                print(f"check_info CSV 上传失败: {e}")
        elif check_info_rows and not args.src_bucket:
            print("提示: 有 %d 行 check_info, 但未提供 --src-bucket, 未上传"
                  % len(check_info_rows))
        return 0

    # ---- 模式 B/C: 解析流程 ----
    # 确定输入来源
    has_tasks = bool(args.tasks)
    has_csv = bool(args.csv)
    has_tag_file = bool(args.tag_file)

    if not has_tasks and not has_csv:
        parser.error("需要提供 --tasks (tasks JSON) 或 --csv (CSV 文件)")

    # 构造公共配置
    from gt_push_prehandle.common.base_config import BaseConfig, BosCredential
    src = BosCredential(ak=args.ak, sk=args.sk, endpoint=args.endpoint)
    dst = BosCredential(
        ak=args.dst_ak or src.ak,
        sk=args.dst_sk or src.sk,
        endpoint=args.dst_endpoint or src.endpoint)

    base_config = BaseConfig(
        src=src, dst=dst,
        project=args.project,
        dst_bucket=args.dst_bucket,
        dst_prefix=args.dst_prefix,
        work_dir=args.work_dir,
        upload_workers=args.upload_workers,
        gt_download_workers=args.gt_download_workers,
        dry_run=args.dry_run,
        tag_file=args.tag_file,
    )
    # 可选参数: 只在 CLI 传入非空值时覆盖默认配置
    if args.unzip_upload_base:
        base_config.unzip_upload_base = args.unzip_upload_base
    if args.unzip_upload_bucket:
        base_config.unzip_upload_bucket = args.unzip_upload_bucket

    # 构造业务模块配置 (按模块类型)
    module_config = None
    if args.project == "three_d_fusion":
        from gt_push_prehandle.three_d_fusion.config import ThreeDFusionConfig
        module_config = ThreeDFusionConfig(
            keep_pcd=args.keep_pcd,
            jpg_quality=args.jpg_quality,
            remove_png=not args.keep_png,
            loc_delta_ms=args.loc_delta_ms,
            gt_delta_ms=args.gt_delta_ms,
            gt_subdir=args.gt_subdir,
            video_fps=args.video_fps,
            video_projection=not args.no_projection,
        )
    else:
        # 其他模块: 尝试动态加载配置类
        try:
            from gt_push_prehandle.run import get_module_config_class
            config_cls = get_module_config_class(args.project)
            module_config = config_cls()  # 使用默认值
        except ValueError:
            pass  # 无配置类, 由模块自动派生

    # ---- 串联模式: CSV + tag-file → 先前置后解析 ----
    tasks = None
    tasks_file = ""
    csv_url = ""

    if has_tasks:
        # 模式 B: 直接传入 tasks JSON
        tasks_file = args.tasks
    elif has_csv and has_tag_file:
        # 串联模式: 先执行前置流程, 再将 tasks 传给解析流程
        print("=" * 60)
        print("串联模式: 先执行前置流程, 再执行解析流程")
        print("=" * 60)
        from gt_push_prehandle.run import run_preprocess
        tasks, check_info_rows = run_preprocess(
            csv_path=args.csv,
            tag_file=args.tag_file,
            output=args.output,
            ak=args.ak, sk=args.sk, endpoint=args.endpoint,
            work_dir=args.work_dir,
        )
        print(f"前置流程完成: {len(tasks)} 个 tasks, "
              f"丢弃 {len(check_info_rows)} 行, 开始解析流程...")
        # 串联模式也支持 check_info 上传 (仅在有 src_bucket 时)
        if check_info_rows and args.src_bucket:
            try:
                from gt_push_prehandle.preprocess_component import _upload_check_info_csv
                from pathlib import Path as _P
                source_csv_name = _P(args.csv).stem
                push_date = datetime.now().strftime("%Y%m%d")
                info = _upload_check_info_csv(
                    check_rows=check_info_rows,
                    source_csv_name=source_csv_name,
                    src_bucket=args.src_bucket,
                    ak=args.ak, sk=args.sk, endpoint=args.endpoint,
                    push_date=push_date,
                )
                print(f"check_info CSV 上传: {info}")
            except Exception as e:
                print(f"check_info CSV 上传失败: {e}")
        print("=" * 60)
    elif has_csv:
        # 模式 C: CSV 直连 (兼容旧流程)
        csv_url = args.csv

    # 调用解析流程 (本地测试默认跳过 Step 3/11/13, --full 取消跳过)
    from gt_push_prehandle.common.runner import run_pipeline
    if args.full:
        _skip_steps = set()
    else:
        _skip_steps = set(int(s.strip()) for s in args.skip_steps.split(",") if s.strip())
    if args.quick_test or not args.full:
        print(f"  skip_steps: {sorted(_skip_steps) if _skip_steps else '无 (走全部 13 步)'}")
    results = run_pipeline(
        project=args.project,
        base_config=base_config,
        csv_bos_url=csv_url,
        tasks=tasks,
        tasks_file=tasks_file,
        module_config=module_config,
        skip_steps=_skip_steps,
        skip_already_pushed=not args.force_reprocess,
    )

    # 输出结果
    print("\n==================== 结果汇总 ====================")
    for r in results:
        status = "OK " if r["status"] == "success" else "FAIL"
        print(f"[{status}] {r['clip_name']}: push_addr={r.get('push_addr', '')} "
              f"error={r.get('error', '')}")
    print(json.dumps(results, ensure_ascii=False, indent=2, default=str))

    n_fail = sum(1 for r in results if r["status"] != "success")
    return 1 if n_fail else 0


if __name__ == "__main__":
    sys.exit(main())
