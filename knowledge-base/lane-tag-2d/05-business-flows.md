# 05 — 核心业务流（lane-tag-2d）

> 路径约定见 [AGENT.md](AGENT.md)。每条流给出：入口 → 函数级调用链 → 数据去向。行号为勘探快照，定位以函数名为准。

## 流 1：流水线数据准备（BOS → BEV 全图 → clips）

### 流程图

```mermaid
sequenceDiagram
    participant FE as 前端 pipeline.js
    participant APP as T/app.py do_POST
    participant PM as PipelineManager
    participant AD as T/nnmap_adapter.py
    participant BOS as 百度 BOS
    participant GEN as gen_clip/bev_mapping
    FE->>APP: POST /api/pipeline/submit {bos_path}
    APP->>PM: local_dataset_mode(bos_path)
    alt 本地未缓存
        APP->>AD: inspect_bos_dataset(bos_path)
        AD->>BOS: list_objects(delimiter='/') 列举一级子目录
        AD-->>APP: {ok, mode(1|2), subdirs_to_download}
    end
    APP->>PM: submit(bos_path) → 线程池
    PM->>PM: _run_task（步骤表 STEPS_WITH_BEV）
    PM->>AD: _step_download: 删 _BOS_DATA_SUBDIRS 旧目录
    PM->>AD: download_dataset_from_bos（8 线程并行）
    AD->>BOS: get_object 逐文件（.part 临时+os.replace）
    alt mode=2（原始数据）
        PM->>AD: _step_build_bev → build_bev_full_maps
        AD->>GEN: _build_ins_map_data / build_complete_map_data
        AD->>GEN: render_full_map_image → full_{stem}.png+json ×2 套
    end
    PM->>AD: _step_gen_clips → run_gen_bev_clips
    AD->>GEN: build_clip_windows（200×100m 重叠 10m）
    AD->>AD: crop_bev_clip（cv2.remap 仿射裁剪）×每来源×每窗口
    AD-->>PM: clips_manifest.json + {source}_bev.png + {source}_lanes.json
    PM-->>FE: status=done, output_dir=prepared/{name}
```

### 函数级调用链

1. `T/app.py` do_POST `/api/pipeline/submit`（L1486）：`PipelineManager.local_dataset_mode`（`T/pipeline.py` L376，本地缓存判定）→ 未缓存时 `nnmap_adapter.inspect_bos_dataset`（L235）预校验 → `PipelineManager.submit`（L170）。
2. `submit`：`dataset_name_from_bos_path`（L192，取 BOS 路径末级消毒）→ 建 PipelineTask（task_id=uuid12）→ `_save_tasks` → `_ensure_pool`（ThreadPoolExecutor 8）→ `_run_task_wrapper`（L249）→ `_run_task`（L269）。
3. `_run_task`：按步骤表循环；`_step_download`（L392）先删 `_BOS_DATA_SUBDIRS`（L56，含 clips_200x100/GT_HDMAP_V3）→ `inspect_bos_dataset` 定 mode 与下载清单 → mode=2 时切换 `STEPS_RAW` → `download_dataset_from_bos`（`nnmap_adapter` L280：`_list_bos_objects` 分页列举 → 同大小跳过 → `_download_one` .part 原子落地 → frames/ 缺失致命）。
4. mode=2：`_step_build_bev`（L456）→ `build_bev_full_maps`（`nnmap_adapter` L920）：按布局定两套 (输出目录, 位姿类型)；ins 套走 `_build_ins_map_data`（L848：`load_ins_pose_series` yaw 中位数校正+解卷绕 → `interpolate_ins_pose` 逐帧插值 → `bev.build_sensor_record/build_trajectory/merge_lidar_pointclouds_with_rgb`）；loc 套走 `bev.build_complete_map_data(pose_source='localization_v2', localization_dir_name=...)` → `gen.build_aligned_lane_lines` → `gen.render_full_map_image` → 写 `full_{stem}.png` + `full_{stem}.json`（canvas/aligned_map_to_world/aligned_trajectory/source_frames）。
5. `_step_gen_clips`（L466）→ `run_gen_bev_clips`（L1192）：按布局选候选来源 → 逐来源 `_gen_clips_for_source`（L1013）：`_find_bev_png`（L616）→ 读同名 full json（缺失即报错）→ 轨迹优先 `aligned_trajectory`（缺失回退本地位姿）→ `gen.build_clip_windows`（`gen_clip.py` L130：累计里程滑窗+切线方向+局部 v 居中）→ 窗口-帧里程掩码关联 → `crop_bev_clip`（L770）→ 写 `{source}_bev.png` + `{source}_lanes.json`（lane_instances 空）→ manifest 按 clip_id 聚合（主来源优先）。
6. 完成：`_update_task(status=done, clip_count, output_dir)`；前端「标注」按钮带 `?root=` 跳转。

**数据去向**：`W/prepared/{数据集名}/`（BOS 子目录 + 两套全图 + clips_200x100）；任务状态 `W/.pipeline/tasks.json`，日志 `<task_id>.log`。
**容错**：单套全图/单来源失败跳过；重启后 running→error；取消在下载 chunk 与步骤边界响应。

## 流 2：Web 标注保存（乐观锁 + 校验 + 原子写 + 变体双写）

### 时序图

```mermaid
sequenceDiagram
    participant JS as S/app.js saveCurrentClip
    participant H as LaneLabelHandler.do_POST
    participant DM as DatasetManager
    participant CO as collaboration
    participant DS as LaneDataset
    participant FS as 磁盘 lanes.json
    JS->>H: POST /api/clip/{id}/save?dataset&pose_source<br/>{expected_revision, payload}
    H->>DM: save_clip_with_revision
    DM->>CO: lane_path_lock(lane_path) per-file RLock
    DM->>DS: load_clip(clip_id, pose_source)
    DM->>CO: assert_revision_from_payload(current, expected)
    alt revision 不一致
        CO-->>JS: 409 ConflictError {expected, current}
    end
    DM->>DS: save_clip(current, payload, next_revision=cur+1)
    DS->>DS: _normalize_payload（属性枚举/id 冲突/Group 校验）
    alt 写变体 {pose_source}_lanes.json
        DS->>FS: atomic_write_bytes(变体)
        DS->>FS: atomic_write_bytes(lanes.json 镜像, lane_source=pose_source)
    else 写默认
        DS->>FS: atomic_write_bytes(lanes.json, lane_source=null)
    end
    DS-->>JS: {ok, payload(revision+1, updated_at)}
```

### 函数级调用链

1. 前端 `S/app.js` `saveCurrentClip`（自动保存 1.5s 防抖 `scheduleAutosave`；编辑操作统一 `finalizeMutation` 收尾触发）。
2. `T/app.py` do_POST L1601：`expected_revision` 必填 → `DatasetManager.save_clip_with_revision`（L1185）。
3. `lane_path_lock`（`T/collaboration.py` L18，按解析后路径取 RLock）→ `dataset.load_clip` → `assert_revision_from_payload`（L31，不一致抛 ConflictError→409）。
4. `LaneDataset.save_clip`（L650）→ `_normalize_payload`（L688）：required_top_keys 补齐（缺省取磁盘当前值）→ clip_id 一致性 → 坐标变换字段 float 化 + x/u 双写 → `normalize_instances`（L751：id 正整数、跨 kind 冲突池、class/subclass/color/orientation 枚举按 kind）→ `normalize_groups`（L805：type 枚举、line_ids 存在性/去重）→ source_frames 以磁盘为准 → revision+1 + updated_at。
5. 写盘：`write_lane_json` → `atomic_write_bytes`（L154：同目录 temp + fsync + chmod 0o666 + os.replace；PermissionError 回退直写）；变体双写逻辑 L666-684。

**数据去向**：`clip_xxxx/{pose_source}_lanes.json` 与 `lanes.json`（真实数据目录，无 overlay）。
**并发边界**：锁粒度=单文件；跨文件/跨数据集无全局锁；Presence 仅提示不互斥。

## 流 3：跨 clip 标注融合（merge_clip_2）

### 流程图

```mermaid
flowchart TB
    A["load_lanes(clips_dir)<br/>逐 clip 读 lanes.json"] --> B["pixel_points_to_aligned<br/>像素→aligned map + 0.2m 重采样"]
    B --> C["normalize_input_groups<br/>group→source_lane_keys(kind:clip:id)"]
    C --> D["merge_lanes：lane_category 分组<br/>(semantic/legacy 命名空间)"]
    D --> E["merge_lane_group：20m 空间网格<br/>候选=跨 clip(source_clips 不相交)"]
    E --> F{"should_merge?<br/>类别一致+端点切线余弦≥0.95<br/>+AABB 接近+近点重叠≥4m"}
    F -->|是| G["merge_points：定向拼接+方向排序<br/>+0.2m 去重 → 更新缓存几何"]
    G --> E
    F -->|收敛| H["重编号 instance_id<br/>输出 0.3m 等距重采样"]
    H --> I["merge_output_groups<br/>source_keys 溯源→签名合并 Group"]
    I --> J["build_frame_global2ego_records<br/>帧去重+4x4 列向量矩阵"]
    J --> K["merged_lanes.json<br/>(lanelines/curblines/frame_global2ego)"]
```

### 函数级调用链（`merge_clip_2.py`）

1. `main`（L610）→ `load_lanes`（L530）：manifest 优先定 clip 清单（无 manifest  glob clip_*/lanes.json）→ 逐 clip `normalize_input_groups`（L59）+ `pixel_points_to_aligned`（L19）→ lane/curb 各带 `source_keys={kind:clip_id:instance_id}` + `comparison_points`（`resample_polyline` L130）。
2. `merge_lanes`（L431）：`lane_category`（L36，semantic 键=(type,class,subclass,color,orientation)，旧数据落 legacy 键）分组 → `cache_lane_geometry`（L186，AABB/端点切线/主方向）→ 每组 `merge_lane_group`（L345）。
3. `merge_lane_group`：while changed 循环；`build_lane_grid`（L310，20m cell）→ `grid_candidate_indices`（L319）过滤 `source_clips`（L333）相交者 → `should_merge`（L238：类别→`endpoint_direction_cosine`（L179）→`bounding_boxes_close`（L209）→`shared_overlap_length`（L219，短线采样防密度压制））→ 取重叠最大候选 `merge_points`（L276，`orient_like` 定向+投影排序+去重）→ 更新 comparison_points/几何缓存 → 收敛后重编号。
4. `merge_output_groups`（L90）：source_lane_keys 经合并溯源映射到最终 instance_id，(type, line_ids) 签名相同者合并 source_group_ids。
5. `build_frame_global2ego_records`（L501）：`source_frame_key`（L492，pose_index>frame_file>ts）去重 → `build_global2ego_matrix`（L468，行向量元数据→列向量 4×4）→ 按 pose_index 排序。
6. 输出（L695-731）：lanelines/curblines（points_aligned + 可选 points_pixels）+ lane_instances/curb_instances 双写 + merge_parameters + frame_global2ego。

**数据去向**：`--out` merged JSON（通常 clips_200x100/merged_lanes.json）。
**调参**：断裂→放宽 min-overlap/point-distance/direction-cosine（README 常见问题）。

## 流 4：单帧地图 GT 生成（generate_map_gt）

### 时序图

```mermaid
sequenceDiagram
    participant CLI as generate_map_gt.main
    participant M as merged_lanes.json
    participant P as process_lines
    participant OUT as GT_HDMAP_V3/
    CLI->>M: load_json（lanelines/curblines/groups/frame_global2ego）
    loop 每个 frame_global2ego 记录
        CLI->>P: make_frame_payload(frame, lanes, curbs, groups, x_min, x_max)
        P->>P: transform_points: ego_h = global2ego @ aligned_h
        P->>P: clip_polyline_forward: 逐段裁剪 [forward_min, forward_max]
        P->>P: make_line_item: 语义属性+source_instance_id+piece_index
        P->>P: build_frame_groups: group line_ids→帧内 id
        CLI->>OUT: <frame_file basename>.json（已存在且无 --overwrite 则报错）
    end
    CLI->>OUT: manifest.json（frame_count/各类总数）
```

### 函数级调用链（`generate_map_gt.py`）

1. `main`（L197）：校验 forward_max>forward_min → 默认 outdir=`<clips-dir>/../GT_HDMAP_V3` → 无 frame_global2ego 报错（提示先跑 merge_clip_2）。
2. 逐帧 `make_frame_payload`（L147）→ `process_lines`（L93）：`transform_points`（L20，齐次列向量）→ `clip_polyline_forward`（L48）→ `clip_segment_to_forward_range`（L26，线段与 x 区间求交，断点处分段）→ `make_line_item`（L71，保留全部语义属性）；`build_frame_groups`（L122）经 source_to_instance_ids 映射。
3. `output_filename`（L187）：frame_file basename 优先，否则 `{pose_index:06d}.json`；写帧 JSON + 目录 manifest.json（L244）。

**数据去向**：GT_HDMAP_V3/（每帧一 JSON + manifest）。下游 `gt_push_prehandle/lane_bev_2d/map_gt_per_frame.py` 以同格式生成 **V4**（从全图标注直接切帧，可加横向 ±20m 裁剪），`W/GT_HDMAP_V4/` 有真实样例。

## 流 5：投影质检（工具内预览 + 回放渲染）

### 5a. 标注页首帧投影预览

调用链（`T/app.py`）：do_GET/POST `/api/projection/{id}`（L1442/L1584）→ `LaneDataset.build_projection_preview`（L636）→ `select_camera_frame`（L367，顺序找首个含 camera_file 的帧，**图与位姿同帧**）→ `load_camera_image`（L525，缓存）→ `build_projection_preview_png`（L375）：
- 逐 kind 逐实例：`clip_pixels_to_world`（L333，复用 `merge_clip.clip_pixels_to_aligned` + aligned_map_to_world）→ `transform_points_to_local_with_pose`（L351）→ `flatten_points_to_local_ground`（L359，z=0）→ `bev_mapping.project_points_to_camera`（L1343）→ `split_continuous_segments`（visualize_gt_hdmap_v3 L153，切飞线）→ cv2.polylines 叠加（高亮对象独立 overlay，`highlighted_refs="kind:id"` 防串色）→ PNG。

### 5b. 合并标注回放（ViewerManager）

```mermaid
flowchart LR
    A["POST /api/viewer/prepare"] --> B["ViewerManager.submit L447<br/>运行中复用/缓存命中返回 done"]
    B --> C["_run_task L495<br/>清旧 viewer_frames/"]
    C --> D{"is_fullmap_root?"}
    D -->|全景| E["build_fullmap_payload<br/>(viewer_fullmap.py L73)<br/>像素→aligned 无需合并"]
    D -->|clip| F["build_merged_payload L177<br/>复用 merge_clip_2 函数组"]
    E & F --> G["render_viewer_frames L291<br/>扫 front_wide_camera 全帧序列"]
    G --> H["有标注帧: render_merged_gt_overlay<br/>无标注帧: _link_or_copy 硬链接原图"]
    H --> I["viewer_frames/*.jpg + index.json(v3)<br/>DCT 降采样解码/1600px/JPEG q85"]
    I --> J["前端 viewer.js 播放<br/>/api/viewer/frame?index (immutable 缓存)"]
```

要点：`_decode_profile`（L77）选 IMREAD_REDUCED_* 档（解码期降采样快 2~3 倍）；投影线在产物分辨率绘制（线宽不缩水）；帧级并行 `--viewer-workers`；同一时间仅一个渲染任务。

### 5c. 单帧标注回放（EgoViewerManager，`T/viewer_ego.py`）

数据源 `GT_HDMAP_V4/*.json`（ego 坐标，无需合并/变换）→ `render_ego_frame_overlay`（L123）：`project_ego_points`（visualize_gt_hdmap_v3 L101，深度>MIN_DEPTH + FOV 边缘收紧过滤）→ `split_continuous_segments` + `draw_endpoint_marker` → 缓存 `<数据集根>/cache/`（EGO_INDEX_VERSION=3）。调试归因 `_log_ego_projection`（L62）统计 depth/FOV 各删多少点。

### 5d. 离线批量质检

`run_gt_visualize_batch.sh`：逐数据集 `generate_map_gt.py` → `batch_visualize_gt.py`（逐帧 `visualize_gt_hdmap_v3.single_gt` 渲染 → ffmpeg MP4）；`run_merge_visualize_batch.sh`：`merge_clip_2.py` → `visualize_lane_overlays.py merged`。成功日志去重、--force 重跑。

## 流 6：标注结果上传 BOS（UploadManager）

### 时序图

```mermaid
sequenceDiagram
    participant FE as 前端 upload.js
    participant APP as T/app.py
    participant UM as UploadManager
    participant PLAN as build_upload_plan
    participant BOS as 百度 BOS
    FE->>APP: POST /api/upload-config {data_type}
    APP->>APP: 写数据集根 upload_config.json
    FE->>APP: POST /api/upload/submit {bos_addr, prefix, local_paths[], mode}
    APP->>UM: submit_batch
    loop 每个本地路径
        UM->>PLAN: build_upload_plan（本地预检先行）
        PLAN-->>UM: UploadPlan{files[(path, rel_key)], total_bytes}
        UM->>BOS: check_bos_reachable（每批一次懒预检 list_objects）
        UM->>UM: 建 UploadTask → 线程池(3)
    end
    UM->>UM: _run_task: 执行时重建 plan（以最新文件为准）
    UM->>BOS: upload_plan_files → _put_object_with_retry<br/>(put_object_from_file, 3 次指数退避 1s/2s/4s)
    UM-->>FE: status=done {file_count, total_bytes}
```

### 函数级调用链（`T/upload.py`）

1. `/api/upload-config`（`T/app.py` L1510）：data_type 枚举校验 → 写 `upload_config.json`（全景写 source_root，切割写 dataset_root）。
2. `/api/upload/submit`（L1537）→ `UploadManager.submit_batch`（L365）：逐路径 `build_upload_plan`（L146）策略分发：
   - mode=raw → `_build_raw_plan`（L129，原样全目录，排除 viewer_frames/cache）；
   - typed + data_type=clip（`load_data_type` L72，无配置默认 clip）→ `_build_dir_plan`（L99，clips_200x100 整目录保留结构）；
   - typed + ins_data/localization → `_build_single_file_plan`（L119，仅 `{ins_data_bev|localization_bev}/{父目录名}.json`，rel_key 扁平=`{父目录名}.json`，**同前缀互相覆盖属预期**，日志留痕）。
3. `check_bos_reachable`（L182，每批一次）→ 建任务持久化 `W/.upload/tasks.json` → `_run_task`（L500）：重建 plan → `build_key_prefix`（L169，`{bos_prefix}/{用户prefix}/{数据集名}`）→ `upload_plan_files`（L282，逐文件取消检查点+进度节流 2s）→ `_put_object_with_retry`（L265）。

**数据去向**：BOS `bos:/<bucket>/<prefix>/<用户prefix>/<数据集名>/...` → 下游 gt_push_prehandle 拉取（见 [06-data-flows.md](06-data-flows.md)）。