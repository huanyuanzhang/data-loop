# 03 — 数据模型（gt_push_prehandle）

> 路径约定见 [AGENT.md](AGENT.md)。本项目无数据库，数据模型 = **CSV/JSON 文件契约 + clip 目录布局 + BOS 对象键**。

## 1. 输入 CSV（前置流程）

`C/csv_loader.py:REQUIRED_COLUMNS`（7 必填列）+ `C/preprocess.py:CORE_FIELDS`(L69)。

| 列 | 必填 | 说明 |
|---|---|---|
| `clip_name` | ✓ | clip 业务键，须与 zip 文件名 stem 一致 |
| `clip_addr` | ✓* | 原始 clip 的 BOS 目录（`bos:/bucket/...`）；avm 优先直下 |
| `frame_count` | ✓* | 期望帧数（参考值，实际以清洗后计数为准） |
| `raw_data_addr` | ✓* | 原始数据（db3/ebag）BOS 地址，非空则 Step 9 重新解析定位 |
| `zip_addr` | ✓ | clip 压缩包或目录地址（默认优先于 clip_addr） |
| `gt_path` | ✓ | 真值 BOS 地址（目录或单 JSON） |
| `project` | ✓ | 业务模块名（three_d_fusion/lane_bev_2d/avm），决定路由 |
| `date` | 注入 | 推送日期 YYYYMMDD，前置统一注入（build_tasks 调用时刻当天） |
| `accept_detail_addr` | 可选 | 验收明细地址（兼容列名 `accept_detail`，归一到 `accept_detail_addr`） |
| 其余列 | 可选 | task_id/supplier/vehicle_id/vehicle_model/scene/weather/sky/region/road_type… → 归入 `tag` |

> `REQUIRED_TASK_FIELDS`(L74) = `(date, clip_name, zip_addr, gt_path, project)` 是**校验必填**（任一为空丢入 check_info）；`clip_addr/frame_count/raw_data_addr` 在 CORE_FIELDS 但非校验必填。

## 2. tasks JSON（前置输出 / 解析输入）

`C/preprocess.py:build_tasks`(L326) 产出，`tasks_to_json`(L424) 序列化。结构 = **CORE_FIELDS 顶层 + `tag: [dict]`**：

```json
{
  "clip_name": "collect-E2507_2809-xxx",
  "clip_addr": "bos:/adc-data-label-test/.../collect-E2507_2809-xxx",
  "frame_count": "120",
  "raw_data_addr": "bos:/.../raw",
  "zip_addr": "bos:/.../collect-E2507_2809-xxx.zip",
  "gt_path": "bos:/.../label_result",
  "project": "three_d_fusion",
  "date": "20260817",
  "accept_detail_addr": "bos:/.../accept.csv",
  "tag": [{"task_id": "...", "supplier": "...", "vehicle_id": "E2507_2809",
           "scene": "盲区机动车", "weather": "晴", "...": "..."}]
}
```

- 同一批次所有 task 共享 `push_date`（build_tasks 调用时刻），避免跨日运行日期漂移。
- tag 合并：JSON 标签文件优先，`gt_path` 强制用 CSV 值（见 05 流 1）。
- 解析流程 `run_pipeline` 逐 task 读 `project`/`date` 路由（`C/runner.py` L684-699）。

## 3. clip 目录布局（解析流程本地产物）

数据根由 `C/clip_layout.py:resolve_data_root`(L21) 定位（从 clip_dir 向下≤3 层找含 `frames/` 或 `*_lidar/` 的目录）。典型布局：

```
{work_dir}/{clip_name}/                 # clip_dir
└── {data_root}/                        # 数据根（可能=clip_dir，或一层 wrapper 子目录）
    ├── frames/                         # 帧 JSON（v2: {frame_index:06d}_{ns_ts}.json）
    ├── front_long_lidar/               # *_lidar/：点云 *.pcd
    ├── left_lidar/ right_lidar/
    ├── front_wide_camera/              # *_camera/：图片 *.jpg（png 转换后）
    ├── ..._camera/
    ├── GT_OBJECT_V2/                   # 3df/avm 真值（每帧 JSON，由 label_result 重命名）
    ├── localization/                   # 定位 JSON（{ts_ns}.json）
    ├── calibration/                    # hardware_config.json / calibration.json
    ├── meta.json                       # 标定元数据（数据根，与 calibration/ 同级）
    ├── tags.json                       # 标签（Step 6）
    └── {data_root.name}.mp4            # 预览视频（数据根，非 videos/ 子目录）
```

lane_bev_2d 额外产物：

```
{clip_dir}/
├── label_result/                       # 全图标注 JSON（Step 2 回退下载）
├── GT_HDMAP_V4/                        # 每帧 ego 系车道线/路沿标注
├── clips_200x100/                      # 200m×100m BEV 切片
│   ├── clip_0000/
│   │   ├── localization_bev.png        # warp 后的 BEV 图
│   │   ├── localization_lanes.json     # 切片车道线
│   │   ├── lanes.json
│   │   └── overlay_verify.png          # 叠加校验图
│   ├── clip_0001/ ...
│   ├── clips_manifest.json             # 切片清单
│   └── merged_lanes.json               # 加密后全图标注副本
└── localization_v2_bev/ localization_bev/ ins_data_bev/   # BEV 全图源（优先级递减）
```

> 视频输出在**数据根** `{name}.mp4`（`C/video_maker.py` L565），不是 `videos/` 子目录；`verify_pushed_files` 先查 `videos/` 再兜底根目录（见 05 流 2 Step 13.5）。

## 4. frame JSON（v2 格式）

`T/frames_updater.py:migrate_frames_json_v2`(L471) 定义。文件名 `{frame_index:06d}_{ns_ts}.json`（如 `000001_1785379718626710000.json`）：

```json
{
  "frame_index": 1,
  "timestamp": {"sec": 1785379718, "nanosec": 626710000},
  "complete": true,
  "main_sensor": "front_long_lidar",
  "sensors": {
    "front_long_lidar": "frame_001_1785379718626710000.pcd",
    "front_wide_camera": "frame_001_1785379718626710000.jpg",
    "GT_OBJECT_V2": "1785379718626710000.json",
    "localization": "1785379718626710000.json"
  }
}
```

- `sensors`：key=传感器目录名，value=**纯文件名**（无目录前缀）。GT 绑定写 `sensors["GT_OBJECT_V2"]`，定位绑定写 `sensors["localization"]`。
- `complete`：上游帧匹配阶段写入；`false` 的帧在 Step 4b-0 删除（`C/runner.py:_prune_non_complete_frames` L206）；**缺字段的历史数据保留**。
- `main_sensor`：时间戳基准传感器（默认 front_long_lidar）。

### 旧→新 sensor key 映射（`SENSOR_KEY_MAP`，12 条，L41-54）

| 旧 key | 新 key |
|---|---|
| `lidar_front_long` | `front_long_lidar` |
| `lidar_left` / `lidar_right` | `left_lidar` / `right_lidar` |
| `camera_front_wide_h265compressed` | `front_wide_camera` |
| `camera_front_long_h265compressed` | `front_long_camera` |
| `camera_front_short_h265compressed` | `front_short_camera` |
| `camera_left_short_h265compressed` | `left_short_camera` |
| `camera_right_short_h265compressed` | `right_short_camera` |
| `camera_leftfront_wide_h265compressed` | `leftfront_wide_camera` |
| `camera_rightfront_wide_h265compressed` | `rightfront_wide_camera` |
| `camera_leftrear_wide_h265compressed` | `leftrear_wide_camera` |
| `camera_rightrear_wide_h265compressed` | `rightrear_wide_camera` |

迁移规则：main_sensor/sensors key 旧→新；value 去 `<dir>/` 前缀；新增 frame_index（从 main value 的 `frame_NNN` 提取，兜底 sorted 序号）+ timestamp（文件名 ns 拆分）；文件重命名。**不动** pcd/jpg 文件名本身。幂等：已迁移文件跳过；key 数量减少则回滚不丢 key。

相关常量：`GT_DIR_CANDIDATES=("GT_OBJECT_V2","GT_OBJECT")`(L35)、`LOCALIZATION_DIR_NAME="localization"`(L38)、`EXT_MAP_PNG={".png":".jpg"}`(L32)、`EXT_MAP_PCD={}`（PCD 保持原格式不转 npy）。

## 5. GT_OBJECT_V2（3df/avm 真值）

每帧一个 JSON，文件名 = main_sensor 纳秒时间戳 `{ns_ts}.json`，内容为该帧 3D 目标标注（框/类别/属性）。由 Step 2 下载到 `label_result/`，Step 4a 重命名为 `GT_OBJECT_V2/`（`C/runner.py` L1019）。绑定规则：**精确时间戳匹配、一 GT 一 frame**（见 05 流 2 Step 4b）。

## 6. GT_HDMAP_V4（lane 每帧真值）

`L/map_gt_per_frame.py:make_frame_payload`(L256) 生成，每帧 ego 坐标系：

```json
{
  "coordinate_system": "ego",
  "global_coordinate_system": "aligned_map",
  "forward_range_meters": [0.0, 150.0],
  "lateral_range_meters": [-20.0, 20.0],
  "frame": {"selected_pose_index": 0, "sampled_traj_index": 0,
            "frame_file": "...", "camera_file": "...", "ts": 0},
  "global2ego_convention": "column_vector: ego_xyz_h = global2ego @ aligned_map_xyz_h",
  "global2ego": [[...4x4...]],
  "lanelines": [...], "curblines": [...],
  "lane_group": [...], "curb_group": [...],
  "meta": {"source": "full_map_per_frame", "is_in_tunnel": false}
}
```

文件名由 `output_filename`(L298) 推导（frame_file 名或 `{pose_index:06d}.json`）。范围由 `L/config.py:LaneBev2dConfig`：forward [0,150]m、lateral ±20m、per_frame_target="both"。

## 7. localization JSON

`C/loc_handler.py:_write_loc_json`(L234) 写出**完整 LocalizeOutput 结构**，文件名 `{ts_ns}.json`（ts_ns 取自 `common_header.timestamp_sec`）：

```json
{
  "header": {"timestamp_p": 0, "seq": 0},
  "common_header": {"timestamp_sec": 1785379718.626, "module_name": "...", "common_frame_id": "..."},
  "global_localize_result": {
    "global_level": {"lon": 116.xxx, "lat": 39.xxx, "alt": 0.0},
    "road_level": {...}, "lane_level": {...}, "lane_in_level": {...}
  },
  "local_localize_result": {"position": {...}, "rotation": {...}, "euler_ypr": {...}, "velocity": {...}},
  "global_to_local": {"rotation": {...}, "translation": {...}}
}
```

- db3 来源：rosbags CDR 反序列化 → `_msg_to_dict` 递归转 dict（dataclass 优先，`__slots__` 兜底）。
- ebag 来源：protobuf 反序列化 → dict 直接用。
- 格式与下游 gt_web_8769 地理抽取对齐（`C/loc_handler.py` docstring L21）。

## 8. meta.json（标定元数据）

`C/calib_converter.py:_convert_hardware_to_meta`(L83) 由 `calibration/hardware_config.json` 转换：

```json
{
  "car_id": "E2507_2809",
  "main_sensor": "front_long_lidar",
  "rosbag_name": "{data_root.name}",
  "frame_num": 120,
  "label_type": "",
  "sensors": ["front_long_lidar", "front_wide_camera", "..."],
  "calibration": {
    "multi_cameras": {
      "front_wide_camera": {
        "name": "front_wide_camera",
        "extrinsic_param": {"rotation": [yaw, pitch, roll], "translation": [x, y, z]},
        "intrinsic_param": {"height": 1080, "width": 1920,
          "camera_intrinsics": [fx, fy, cx, cy], "camera_model": "PINHOLE",
          "distortion_coeffcients": [...]}
      }
    },
    "lidars": {
      "front_long_lidar": {"name": "...", "extrinsic_param": {"rotation": [yaw,pitch,roll], "translation": [x,y,z]}}
    },
    "update_time": "..."
  },
  "calib_source": "hardware_config",
  "lidar_in_vehicle_frame": true
}
```

- 源字段：`carId`/`camParam[]`/`lidarParam[]`/`time`；相机内参 `fx/fy/cx/cy/imageHeight/imageWidth/cameraModel/distortion`。
- `distortion_coeffcients` 是**故意保留的拼写**（与 gt_web_8769 calib_meta 一致，下游两种拼写都兼容，L126）。
- `lidar_in_vehicle_frame`：不在转换时硬编码，由 `ensure_meta_json` 经 ego 判定/`lidar_frame_detect` 填入（见 05 流 6）。
- `main_sensor` 由 `_detect_main_sensor`(L65) 探测（默认 front_long_lidar）。

## 9. push_verify（推送完整性校验结果）

`C/pusher.py:verify_pushed_files`(L194) 返回，写入 `{clip_name}.json`：

```json
{
  "passed": true,
  "actual_frame_count": 118,
  "checks": [
    {"dir": "frames", "count": 118, "expected": 118, "passed": true, "skipped": false},
    {"dir": "front_long_lidar", "count": 118, "expected": 118, "passed": true, "skipped": false},
    {"dir": "front_wide_camera", "count": 118, "expected": 118, "passed": true, "skipped": false},
    {"dir": "GT_OBJECT_V2", "count": 118, "expected": 118, "passed": true, "skipped": false},
    {"dir": "localization", "count": 118, "expected": 118, "passed": true, "skipped": true}
  ],
  "errors": []
}
```

- frames/GT_OBJECT_V2/localization 计 `.json`；`*_lidar` 计 `.pcd`；`*_camera` 计 `.jpg/.jpeg/.png`。
- GT_OBJECT_V2 仅 three_d_fusion/avm 校验（L286）；localization **仅统计**（`skipped=true`，不参与 passed）。
- meta.json 必检（缺失 passed=false）；视频数 ≥ expected_videos。

## 10. {clip_name}.json（统计信息，后置输入）

`C/pusher.py:push_clip_stats_info`(L444) 上传到 `bos:/{BOS_BUCKET}/gt_push_info/parse/{date}/{project}/{clip_name}.json`。内容 = process_one_clip 的 result dict（过滤 `_` 前缀与非序列化值），含 clip_name/project/date/push_addr/status/frame_count/actual_frame_count/scene/pcd_transformed/png_converted/frames_json_updated/unmatched_deleted/push_verify/accept_detail 等。后置 `_scan_clip_stats_from_bos`(L335) 扫描这些文件作为唯一输入。

## 11. 交付报告 / scene JSON / check_info（后置产物）

- **交付报告 CSV**：`DELIVERY_REPORT_COLUMNS`（`P/postprocess_component.py` L767）16 列：passed/clip_name/frame_count/actual_frame_count/scene/push_addr/clip_addr/zip_addr/raw_data_addr/gt_path/accept_detail/pcd_transformed/png_converted/frames_json_updated/unmatched_deleted/checks。
- **scene JSON**：`{clip_count, frame_count, clip_list}`，按 date×scene 聚合（`_aggregate_scene_stats` L455）。
- **check_info CSV**：前置丢弃行（原 CSV 列 + `msg` 列），`_upload_check_info_csv`(L226)。

## 12. 坐标系与变换

| 坐标系 | 含义 | 相关 |
|---|---|---|
| lidar 系 | 雷达自身坐标系 | cutoff 20260501 前采集的点云 |
| ego（自车）系 | 车体坐标系 | cutoff 后默认；Step 7 把 lidar 系 PCD 变换到此 |
| aligned_map | lane 全图米制全局系 | 像素↔aligned_map 经 meters_per_pixel/cropped_x_min/cropped_y_max |
| world | 世界系 | aligned_map_to_world 关联 |

- **lidar→ego**：`C/pcd_reader.py:transform_clip_pcds_lidar_to_ego`(L429)，scipy `Rotation.from_euler("ZYX",[yaw,pitch,roll])` 构造 4×4 T，就地改写 PCD。
- **global2ego**：`L/pose.py:build_global2ego_matrix`(L19)，**列向量约定** `ego_xyz_h = global2ego @ aligned_map_xyz_h`。
- **像素→aligned_map**：`L/clip_splitter.py:pixel_to_aligned_map`(L120)。
- **ego 判定**：`C/calib_converter.py:clip_is_ego_by_name`(L42)（名称日期≥20260501）+ `C/lidar_frame_detect.py`（填充点启发式：at_trans>5%→ego，at_zero>5%→lidar，序列共识保守）。

## 13. clips_manifest.json（lane 切片清单）

`L/clip_splitter.py:split_clips_from_full_map`(L287) 产出：root/clip_count/clip_length_meters(200)/clip_height_meters(100)/clip_overlap_meters(10)/meters_per_pixel/bev_sources/pose_sources/full_map_views/lane_source/clips[]。每窗口含 clip_id/origin_xy/rotation/u_min~u_max(-100~100)/v_min~v_max/start~end_distance_meters。