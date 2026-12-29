# 03 — 核心数据模型（lane-tag-2d）

> 路径约定见 [AGENT.md](AGENT.md)。所有格式均以实际代码/样例数据校验；字段约束的权威来源是 `T/app.py` `_normalize_payload`（L688）。

## 1. 坐标系总览（三层 + ego + 相机）

```
clip 像素 (points_image, y 向下)
   │  clip_to_aligned_map: u = u_min + x*mpp; v = v_max - y*mpp; aligned = [u,v] @ rotation + origin_xy
   ▼
aligned map (米制全局系：轨迹首帧原点 + 首帧航向对齐)
   │  aligned_map_to_world: world = aligned @ rotation + start_xy
   ▼
world (米制绝对系)
   │  ego = (world - world_translation) @ world_rotation   （行向量约定）
   ▼
ego 车体系 ── vehicle_to_camera + K/D ──► 相机像素
```

- 像素→aligned：`merge_clip_2.pixel_points_to_aligned`（L19）、`merge_clip.clip_pixels_to_aligned`（L51，新旧格式自适应）。**y 轴翻转**：`v = v_max - image_y * mpp`。
- aligned→ego 的列向量 4×4 矩阵：`merge_clip_2.build_global2ego_matrix`（L468），`ego_h = global2ego @ aligned_h`；GT JSON 中 `global2ego_convention` 字段显式声明该约定。
- 相机投影：`bev_mapping.project_points_to_camera`（L1343），PINHOLE 用 `cv2.projectPoints`（畸变系数≥8 保留 rational 模型 k4~k6，截断会致近场数千像素偏差），EQUIDISTANT 用 `cv2.fisheye.projectPoints`；深度>0.1m 且像素在图内才保留。

## 2. clip 标注文件 lanes.json（扁平结构）

位置：`clips_200x100/clip_xxxx/lanes.json`（聚合镜像）与 `{pose_source}_lanes.json`（位姿变体，如 `ins_data_lanes.json` / `localization_lanes.json` / `localization_v2_lanes.json`）。

```json
{
  "lane_source": "ins_data | null",
  "clip_id": 0,
  "clip_length_meters": 200.0,
  "clip_height_meters": 100.0,
  "meters_per_pixel": 0.10,
  "clip_to_aligned_map": {
    "origin_xy": [0.0, 0.0], "rotation": [[1,0],[0,1]],
    "u_min": -100.0, "u_max": 100.0, "v_min": -50.0, "v_max": 50.0,
    "meters_per_pixel": 0.10,
    "x_min": -100.0, "x_max": 100.0, "y_min": -50.0, "y_max": 50.0
  },
  "aligned_map_to_world": { "start_xy": [0.0, 0.0], "rotation": [[1,0],[0,1]] },
  "source_frames": [ { "sampled_traj_index": 0, "selected_pose_index": 0,
      "frame_file": "frames/xxx.json", "camera_file": "front_wide_camera/xxx.jpg",
      "ts": 1784341468.4, "world_rotation": [[...3x3]], "world_translation": [x,y,z] } ],
  "lane_instances": [ { "instance_id": 1, "type": 0,
      "class": "solid", "subclass": "other", "color": "white", "orientation": "forward",
      "legacy_color": 0, "is_road_boundary": false,
      "points_image": [[120.0, 300.0], [121.5, 295.0]] } ],
  "curb_instances": [ ... ],
  "lane_group": [ { "group_id": 1, "type": "double-line", "line_ids": [1, 2] } ],
  "curb_group": [ ... ],
  "revision": 3, "updated_at": "2026-12-29T00:00:00Z"
}
```

**字段约束**（`T/app.py` L751-833，保存时强制校验）：

| 字段 | lane | curb |
|---|---|---|
| class | dash / solid（默认 solid） | general / temporary（默认 general） |
| subclass | deceleration / diversion / other（默认 other） | soft / hard（默认 hard） |
| color | white / yellow / other | 同左 |
| orientation | forward / reverse（默认 forward） | 同左 |
| instance_id | 正整数，**lane 与 curb 共享 id 空间**，跨 kind 冲突报错 | 同左 |
| group type | double-line / split / merge；line_ids 非空、无重复、必须存在 | 同左 |

- `type / legacy_color / is_road_boundary`：兼容旧数据与下游工具保留。
- 旧顶层键 `group/groups` 自动迁移为 `lane_group` 并删除（L704-710、L836）。
- `x_min/x_max/y_min/y_max` 与 `u_min/...` 双写兼容（L727-729）。
- `source_frames` 保存时**以磁盘当前值为准**（L749），前端不可篡改。
- 变体文件不存在而请求了 pose_source 时：用聚合文件元数据但**清空标注集合**，防止串图层（`load_clip` L613-618）。
- 写变体时双写：变体文件（无 lane_source）+ 镜像覆盖 lanes.json（`lane_source=pose_source`）；写默认 lanes.json 时 `lane_source=null`（`save_clip` L666-684）。

> ⚠️ 自带 AGENTS.md/README.md 中的 `lanes:{instances,groups}` 嵌套结构已过时；`docs/标注项目结构.md` 明确修正为扁平结构。

## 3. clips_manifest.json（数据集索引）

由 `nnmap_adapter.run_gen_bev_clips`（L1259）或 `gen_clip.main`（L513）产出：

```json
{
  "root": "../",                       // 相对 clips 目录的数据集根
  "pose_source": "ins_data",           // 主来源（首个成功切分的来源）
  "pose_sources": ["ins_data", "localization"],
  "bev_sources": ["ins_data_bev", "localization_bev"],
  "clip_length_meters": 200.0, "clip_height_meters": 100.0, "clip_overlap_meters": 10.0,
  "meters_per_pixel": 0.10, "clip_count": 12,
  "full_map_views": { "<source>_bev": { "image_path": "...", "georef": {...} } },
  "clips": [ { "clip_id": 0, "directory": "clip_0000", "pose_source": "ins_data",
      "origin_xy": [...], "rotation": [[...]], "u_min": ..., "u_max": ..., "v_min": ..., "v_max": ...,
      "start_distance_meters": 0.0, "end_distance_meters": 200.0, "center_distance_meters": 100.0,
      "source_frame_count": 200, "source_frames": [...] } ]
}
```

- `gen_clip.py` 独立运行时另含 `full_map_views.<stem>.{canvas 字段, image_path}`（render_full_map_image 返回的 cropped canvas）。
- 历史数据 manifest 用旧名 bev_sources（localization_bev/localization_v2_bev），服务端经 `LEGACY_SOURCE_TO_LAYER` 翻译（`T/app.py` L111）。
- 样例数据（`W/down_origin/clips_200x100/clips_manifest.json`）可见额外字段 `bev_path/lanes_json/image_filename/lanes_filename/lane_source`（其他版本工具产出），读取端均按可选字段处理。

## 4. 全图元数据 full_\<stem\>.json（全景模式权威）

位置：`<数据集根>/<stem>_bev/full_<stem>.json`，由 `nnmap_adapter.build_bev_full_maps`（L989-1003）产出：

```json
{
  "root": "../", "image_path": "full_ins_data_bev.png", "meters_per_pixel": 0.10,
  "canvas": { "x_min": ..., "x_max": ..., "y_min": ..., "y_max": ..., "width": ..., "height": ...,
              "crop_row_offset": ..., "crop_col_offset": ...,
              "cropped_width": ..., "cropped_height": ..., "cropped_x_min": ..., "cropped_y_max": ... },
  "aligned_map_to_world": { "start_xy": [...], "rotation": [[...]] },
  "aligned_trajectory": [[x, y], ...],
  "source_frames": [ { "sampled_traj_index", "selected_pose_index", "frame_file", "camera_file",
                       "ts", "world_rotation", "world_translation" } ]
}
```

- `canvas.cropped_*` 是裁剪后 PNG 像素对齐的 georef 权威源；老数据缺失时回退原始 canvas + crop 偏移换算（`FullMapDataset._fullmap_canvas` L874）。
- 全景标注文件 = `{全景目录}/{父目录名}.json`，payload 与 lanes.json 同构（clip_id 恒 0，clip_to_aligned_map 为恒等旋转+画布 georef，`_empty_payload` L970）；source_frames 加载时从 full_meta 补注（L962）。
- 切分 clip 时轨迹/帧位姿优先取本文件的 aligned_trajectory/source_frames，保证与全图几何严格一致（`_gen_clips_for_source` L1050）。

## 5. merged_lanes.json（merge_clip_2 输出，annotation_schema_version=2）

```json
{
  "clip_count": 12, "input_lane_instance_count": 300, "lane_instance_count": 80,
  "input_curb_instance_count": ..., "curb_instance_count": ...,
  "annotation_schema_version": 2, "coordinate_system": "aligned_map",
  "merge_parameters": { "min_overlap_meters": 4.0, "point_distance_meters": 0.5,
      "direction_cosine_threshold": 0.95, "endpoint_direction_meters": 10.0,
      "dedup_distance_meters": 0.2, "comparison_spacing_meters": 0.2, "output_spacing_meters": 0.3 },
  "lanelines": [ { "instance_id": 1, "type": 0, "class": "solid", "subclass": "other",
      "color": "white", "orientation": "forward", "legacy_color": 0, "is_road_boundary": false,
      "point_count": 600, "points_aligned": [[x,y],...], "points_pixels": [[c,r],...] } ],
  "curblines": [...],
  "lane_instances": "...同 lanelines（双写兼容）", "curb_instances": "...同 curblines",
  "lane_group": [ { "group_id": 1, "type": "double-line", "line_ids": [1,2],
                    "source_group_ids": ["lane:0:1", "lane:1:3"] } ],
  "curb_group": [...],
  "render_target": "rgb_bev", "full_map_view": {...},
  "aligned_map_to_world": {...},
  "global2ego_convention": "column_vector: ego_xyz_h = global2ego @ aligned_map_xyz_h",
  "frame_global2ego": [ { "selected_pose_index", "sampled_traj_index", "frame_file",
                          "camera_file", "ts", "global2ego": [[4x4]] } ]
}
```

证据：`merge_clip_2.main` L695-727。`points_pixels` 仅当 manifest 含对应 full_map_view 时输出（`aligned_to_pixels` L599）；`frame_global2ego` 按 source_frame_key 去重（相邻 clip 共享帧，L492）。

## 6. GT_HDMAP_V3 / V4 单帧真值

`generate_map_gt.py` 输出 V3（`make_frame_payload` L147）；下游 gt_push_prehandle 生成同构 V4（`W/GT_HDMAP_V4/` 有真实样例）。文件名 = frame_file 的 basename（如 `000001_1784341468399963000.json`），无 frame_file 时 `{pose_index:06d}.json`（`output_filename` L187）。

```json
{
  "coordinate_system": "ego", "global_coordinate_system": "aligned_map",
  "forward_range_meters": [0.0, 150.0],
  "frame": { "selected_pose_index", "sampled_traj_index", "frame_file", "camera_file", "ts" },
  "global2ego_convention": "column_vector: ...", "global2ego": [[4x4]],
  "lanelines": [ { "instance_id": 1, "source_instance_id": 1, "piece_index": 0,
      "type": 0, "class": "solid", "subclass": "other", "color": "white",
      "orientation": "forward", "legacy_color": 0, "is_road_boundary": false,
      "points": [[x,y,z], ...] } ],
  "curblines": [...],
  "lane_group": [ { "group_id", "type", "line_ids": [帧内 instance_id], "source_group_ids": [...] } ],
  "curb_group": [...],
  "meta": { "source": "merged_lanes_v2", "is_in_tunnel": false }
}
```

- 一条全局线被前方范围裁剪成多段时，每段一个 item：`source_instance_id` 溯源 + `piece_index` 段序（`process_lines` L93）。
- Group 的 line_ids 映射为**帧内** instance_id（`build_frame_groups` L122）。
- 目录级 `manifest.json`：format/coordinate_system/forward_range/source_merged_json/target/frame_count/各类总数（L244-257）。
- V4 与 V3 格式一致（样例校验），区别在生成方：V4 由 gt_push_prehandle `map_gt_per_frame.split_full_map_to_frames` 从全图标注直接生成（可加横向 ±20m 裁剪）；`T/viewer_ego.py` 只读 V4。

## 7. 标定参数

### 7.1 calib/car_configs/\<车辆ID\>/hardware_config.json

顶层键（实测 E2507_2809）：`carId / camParam / lidarParam / time`。

- `camParam[]`：name（front_wide_camera 等 9 相机）、fx/fy/cx/cy、distortion、imageWidth/imageHeight、imageFormat、cameraModel（PINHOLE/EQUIDISTANT）、rotation{yaw,pitch,roll}、translation{x,y,z}、xi。
- `lidarParam[]`：name、rotation、translation（传感器→车体外参）。
- 解析：`bev_mapping.camera_projection_from_hardware_config`（L1289）→ {model, K, D, width, height, vehicle_to_camera}；`resolve_camera_projection`（L1333）优先 `calibration/hardware_config.json`，回退 `meta.json` 的 `calibration.multi_cameras.<name>.intrinsic_param/extrinsic_param`（`get_camera_projection` L1256）。
- 车型命名 `<大类>_<车型>_<ID>`（calib/README.md），100+ 车型目录；同目录另有 .prototxt 旧格式。

### 7.2 位姿 JSON

- localization_output（`localization/` 或 legacy `localization_v2/`）：`local_localize_result.position{x,y,z}` + `euler_ypr{x=yaw,y=pitch,z=roll}`（`nnmap_adapter.load_localization_frame_poses` L425）。
- ins（新 `ins_data/` 扁平格式）：`timestamp_ns/east/north/up/roll/pitch/yaw`（ENU，yaw 为罗盘航向弧度）；legacy `localization/` 为转换格式（`_iter_ins_pose_rows` L474）。ins yaw 用轨迹方向中位数估计偏移校正 + 解卷绕（`load_ins_pose_series` L537-550）。
- frames/\<ts\>.json：`main_sensor` + `sensors{传感器名: 相对文件名}`（实测样例），帧文件名 stem 即时间戳 ns。

## 8. mapillary 类别映射

`mapillary_class_id_to_label_color.json`（项目根）：`{"<class_id>": {"class_name", "color_rgb":[r,g,b], "color_bgr":[b,g,r]}}`，如 0=Bird、2=Curb。

- 加载：`bev_mapping.load_mapillary_class_metadata`（L96，lru_cache）→ color_lut / dynamic_lut / class_name_by_id。
- `DYNAMIC_MAPILLARY_CLASS_NAMES`（L63）：Car/Person/Truck 等 19 个动态类，建图时过滤动态物体点。
- 语义着色点云结构 `DENSE_LIDAR_DTYPE`（L84）：x/y/z(float32) + mapillary_r/g/b(uint8) + mapillary_class_id(uint32)；`--export-dense-lidar` 可逐帧导出。

## 9. 任务与配置文件

| 文件 | 位置 | 结构要点 |
|---|---|---|
| tasks.json（pipeline） | `W/.pipeline/tasks.json` | PipelineTask 数组：task_id/bos_path/clip_name/mode(1\|2)/status/progress/message/error/output_dir/clip_count/created_at/finished_at/log_file（`T/pipeline.py` L72） |
| tasks.json（upload） | `W/.upload/tasks.json` | UploadTask 数组：另含 local_path/dataset_name/data_type/mode(raw\|typed)/bos_addr/prefix/file_count/uploaded_count/total_bytes/uploaded_bytes（`T/upload.py` L214） |
| 任务日志 | `W/.pipeline/<task_id>.log`、`W/.upload/<task_id>.log` | 文本 |
| upload_config.json | 数据集根 | `{"data_type": "clip"|"ins_data"|"localization"}`（`T/app.py` /api/upload-config L1510 写入） |
| viewer index.json | `clips_200x100/viewer_frames/index.json` | 帧索引 + version=3 + generated_at 版本戳（`T/viewer.py` L67-69） |
| ego 回放缓存 | `<数据集根>/cache/` | GT_HDMAP_V4 回放帧（`T/viewer_ego.py` L53-57） |

## 10. 实体关系图

```mermaid
erDiagram
    DATASET ||--o{ CLIP : "clips_manifest.json"
    DATASET ||--o{ FULLMAP : "*_bev/full_*.json+png"
    DATASET ||--o{ GT_FRAME : "GT_HDMAP_V3/V4"
    CLIP ||--|| LANES_JSON : "lanes.json 镜像"
    CLIP ||--o{ VARIANT : "{pose_source}_lanes.json"
    LANES_JSON ||--o{ LANE_INSTANCE : "lane_instances"
    LANES_JSON ||--o{ CURB_INSTANCE : "curb_instances"
    LANES_JSON ||--o{ GROUP : "lane_group/curb_group"
    LANES_JSON ||--o{ SOURCE_FRAME : "source_frames"
    FULLMAP ||--|| FULLMAP_LABEL : "{父目录名}.json"
    CLIP }o--|| MERGED : "merge_clip_2 融合"
    MERGED ||--o{ MERGED_LINE : "lanelines/curblines(points_aligned)"
    MERGED ||--o{ FRAME_G2E : "frame_global2ego"
    MERGED ||--o{ GT_FRAME : "generate_map_gt 逐帧投影"
    GT_FRAME ||--o{ GT_LINE : "lanelines/curblines(points ego)"
    SOURCE_FRAME ||--|| FRAME_G2E : "去重+矩阵构造"
```