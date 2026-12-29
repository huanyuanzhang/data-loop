# 05 — 核心业务流（gt_push_prehandle）

> 路径约定见 [AGENT.md](AGENT.md)（P/C/T/L/A）。每条流给出：入口 → 函数级调用链 → 数据去向 → 关键算法举例。
> 行号为勘探快照，定位以函数名为准。Step 编号以 `C/runner.py` 为准。

## 流 1：前置流程（CSV + 标签 JSON → tasks）

### 时序图

```mermaid
sequenceDiagram
    participant CLI as test_run/平台前置组件
    participant RP as run.py:run_preprocess
    participant PP as common/preprocess.py
    participant CSV as csv_loader
    participant TAG as load_tags
    participant BOS as BOS(check_info)
    CLI->>RP: run_preprocess(csv_path, tag_file)
    RP->>PP: run_preprocess(L433)
    PP->>CSV: fetch_csv + load_rows
    PP->>TAG: load_tags(tag_file)→{clip_name:tag}
    PP->>PP: build_tasks(L326)
    PP->>PP: _validate_and_dedup(L187) 四规则
    PP->>PP: 逐valid行组装task(CORE_FIELDS+tag)
    PP-->>RP: (tasks, check_info_rows)
    RP-->>CLI: tasks
    CLI->>BOS: _upload_check_info_csv→gt_push_info/check/{date}/{csv名}_check_info.csv
```

### 调用链

1. 入口 `P/run.py:run_preprocess`(L34) → `C/preprocess.py:run_preprocess`(L433) → `build_tasks`(L326)。
2. `fetch_csv`（`C/csv_loader.py` L15，BOS 地址先下载）→ `load_rows`(L31)（DictReader，附 `_line` 内部字段）。
3. `load_tags`(L81)：读标签 JSON 的 `tag[]` 数组 → `{clip_name: tag_dict}` 映射。
4. **`_validate_and_dedup`(L187) 四规则**（按序执行，后续跳过前面已丢弃行）：
   - **规则 1 clip_name 冲突**（L229）：同 clip_name ≥2 行且 5 元组不完全相同 → **整 clip 全部丢弃**（即使部分行相同也丢），msg「clip_name 重复但其他字段不同, 整 clip 跳过 (共 K 行)」。
   - **规则 2 五元组去重**（L250）：`(date, clip_name, zip_addr, gt_path, project)` 全等 → 保留首行，后续丢弃，msg「与第 {首行 line} 行重复」。
   - **规则 3 必填空**（L263）：`REQUIRED_TASK_FIELDS`(L74) 任一为空 → 丢弃，msg「必填字段 {首个空字段} 为空」。
   - **规则 4 名称一致性**（L273，`_check_clip_name_consistency` L155）：zip_addr 文件名 stem 须 == clip_name；clip_addr 末级目录名须 == clip_name → 不一致丢弃。
   - 剩余 → valid_rows；丢弃行 → check_info_rows（原 CSV 全列 + `msg` 列，按 _line 排序）。
5. 逐 valid 行组装 task：CORE_FIELDS(L69) 顶层 + `tag:[dict]`。tag 合并（`_extract_tag_from_row` L104 + JSON 标签）：**JSON 标签优先，`gt_path` 强制用 CSV 值**；`date` 由 build_tasks 统一注入（调用时刻当天，整批共享 push_date，避免跨日漂移）；`accept_detail`/`accept_detail_addr` 归一。
6. check_info 上传：平台 `_upload_check_info_csv`（`P/preprocess_component.py` L226）或 CLI（`P/test_run.py` L628）→ `bos:/{src_bucket}/gt_push_info/check/{push_date}/{源csv名}_check_info.csv`。

**数据去向**：tasks（内存/JSON 文件）→ 解析流程；check_info CSV → 源 BOS。
**举例**：CSV 有 3 行 clip_name=A，其中 2 行五元组相同、1 行 gt_path 不同 → 规则 1 判定冲突 → **3 行全丢**（不是只丢不同的那行）。

## 流 2：解析流程（逐 clip 13 步全链路）★核心

### 时序图

```mermaid
sequenceDiagram
    participant RP as run_pipeline(L619)
    participant PC as process_one_clip(L743)
    participant CK as pusher.check_already_pushed
    participant DL as clip_downloader
    participant FU as frames_updater(T/A)
    participant CB as calib_converter
    participant LH as loc_handler
    participant PCD as pcd_reader
    participant VM as video_maker
    participant PU as pusher
    participant BOS as 源/目标BOS
    RP->>RP: BOS_BUCKET必填校验(L664)
    loop 每个task
        RP->>RP: task.project路由+date覆盖+apply_project(L684-699)
        RP->>PC: process_one_clip
        PC->>CK: Step0 幂等护栏
        alt push_verify.passed==true
            CK-->>PC: 跳过,复用远端stats(L834)
        else 未推送/校验未过
            PC->>DL: Step1 prepare_clip+extract_zip
            PC->>DL: Step1b lane定位下载(仅lane)
            PC->>DL: Step2 download_gt(覆盖)
            PC->>PU: Step3 push_gt_to_src_bos(clip_addr非空)
            PC->>FU: Step4 4a重命名/4b-0过滤/4b绑定/4c清理
            PC->>PC: Step4d/4e 传感器缺失清理+引用去重
            PC->>CB: Step5 ensure_meta_json
            PC->>PC: Step6 tags.json
            PC->>PCD: Step7 PCD lidar→ego
            PC->>PC: Step8 png→jpg+update_frames_json
            PC->>LH: Step9 ensure_localization_json
            PC->>FU: Step9 bind_localization_to_frames(50ms)
            PC->>LH: Step10 align_localization_to_frames(20ms删未匹配)
            PC->>PC: Step10.5 孤儿回收/Step11 清理+计数
            PC->>VM: Step12 module.convert+generate_videos
            PC->>PU: Step13 push_clip→目标BOS
            PC->>PU: Step13.5 verify_pushed_files(不阻断)
            PC->>PU: push_clip_stats_info→源BOS {clip_name}.json
        end
        PC-->>RP: result
        RP->>RP: finally清理本地目录(L725)
    end
```

### 逐步调用链（`C/runner.py:process_one_clip` L743）

| Step | 行 | 调用 | 行为要点 |
|---|---|---|---|
| **0** 幂等护栏 | L787 | `C/pusher.py:check_already_pushed`(L23) | 读 `bos:/{BOS_BUCKET}/gt_push_info/parse/{date}/{project}/{clip_name}.json`；`push_verify.passed==true` → 跳过全部步骤、复用远端 stats（L834）；`skip_already_pushed=False`（--force-reprocess）禁用 |
| **1** 下载 clip | L869 | `clip_downloader.prepare_clip`(L20) + `extract_zip`(L124) | zip_addr 优先（avm 例外 clip_addr 优先）；zip 需同名根目录；lane 排除 ins_data/ins_data_bev/localization/localization_v2 目录（由 1b 处理） |
| **1b** lane 定位 | L924 | `clip_downloader.download_lane_localization`(L149) | 仅 lane；localization_v2 优先，平铺 json 到 localization/ |
| **2** 下载 GT | L943 | `clip_downloader.download_gt`(L265) | **强制覆盖**（先清空本地 GT 目录）；3df/avm: gt_path→label_result；lane: gt_path/clips_200x100 优先，回退 gt_path/{clip_name}.json→label_result |
| **3** GT 回传源桶 | L969 | `pusher.push_gt_to_src_bos`(L502) | clip_addr 非空才回传 GT 到 `bos:/{src_bucket}/{clip_addr_key}/{gt_subdir}/`；为空跳过（不阻断） |
| **4** GT 对齐绑定 | L1004 | 仅 3df/avm | **4a**(L1019) label_result→GT_OBJECT_V2 重命名；**4b-0**(L1032) `_prune_non_complete_frames`(L206) 删 complete=false（缺字段保留）；**4b**(L1041) `bind_gt_to_frames`(T L252/A L230) 精确绑定；**4c**(L1056) `_prune_incomplete_frames`(L266) 删无 GT/缺传感器帧 |
| **4d** 传感器缺失清理 | L1073 | `_prune_frames_missing_sensors_and_cleanup`(L357) | 3df+avm 都执行；删缺 *_lidar/*_camera 的 frame + 孤儿传感器文件（共享文件不删） |
| **4e** 引用去重 | L1093 | `_dedup_frames_by_sensor_refs`(L456) | 3df+avm 都执行；保留首个引用某传感器的 frame，删重复 frame + 其独有传感器 |
| **5** 标定转换 | L1108 | `calib_converter.ensure_meta_json`(L169) | 仅 3df/avm；vehicle_id 正则 `E\d{4}_\d+`(L1115) 从 clip_name 提取；calib_root=包内 calib/(L1118)；详见流 6 |
| **6** tags.json | L1130 | row.tag 或 `tag_loader.TagLoader`(L47) | 写数据根 tags.json |
| **7** PCD 坐标变换 | L1159 | `pcd_reader.transform_clip_pcds_lidar_to_ego`(L429) | `clip_is_ego_by_name`(cutoff 20260501) 或 meta.lidar_in_vehicle_frame 判定；仅 lidar 系变换；详见流 6 |
| **8** PNG→JPG | L1198 | `image_converter.convert_png_to_jpg`(L68) + `frames_updater.update_frames_json`(L97) | 转 jpg 删 png（remove_png）；frames JSON 引用 .png→.jpg |
| **9** 定位解析 | L1228 | `loc_handler.ensure_localization_json`(L583) + `bind_localization_to_frames`(T L350/A L319) | raw_data_addr 非空→下载 db3/ebag 重解析（覆盖）；否则用现有 json（csv 不转）；绑定最近邻 delta 50ms；详见流 4 |
| **10** 定位对齐 | L1263 | `loc_handler.align_localization_to_frames`(L710) | 贪心一 loc 一 frame，delta 20ms，删未匹配 loc json |
| **10.5** 孤儿回收 | L1287 | `_cleanup_orphan_sensors_and_loc`(L546) | 删帧/删定位后二次清理孤儿传感器/定位/GT（防 GT 计数>帧数致 13.5 FAIL） |
| **11** 清理+计数 | L1303 | `_cleanup_unmatched_sensor_data`(L83) + `_count_actual_frames`(L131) | 删未匹配传感器；统计实际帧数 actual_frame_count |
| **12** 模块转换+视频 | L1322 | `module.convert()` + `video_maker.generate_videos`(L538) | 3df/avm convert 仅 migrate_frames_json_v2；lane convert 全图切分（流 3）；视频投影+BEV，无标定降级相机宫格，输出数据根 {name}.mp4 |
| **13** 推送目标桶 | L1351 | `pusher.push_clip`(L395) | 排除 label_result/metadata.yaml/summary.json/desc.yaml；lane 额外排除 GT_OBJECT_V2；accept_detail_addr 先下载随 clip 推送；→ `bos:/{dst_bucket}/{push_dir}/{clip_name}/` |
| **13.5** 完整性校验 | L1407 | `pusher.verify_pushed_files`(L194) | 对照 actual_frame_count 校验 frames/*_lidar/*_camera/GT_OBJECT_V2 计数 + meta.json 必检 + 视频≥expected；localization 仅统计 skipped；**不阻断仅记录** push_verify |
| 末尾 统计上传 | L1454 | `pusher.push_clip_stats_info`(L444) | result→`bos:/{BOS_BUCKET}/gt_push_info/parse/{date}/{project}/{clip_name}.json`；date 兜底链 result.date→row.date→push_addr 正则→今天 |

**run_pipeline 外层**（L619）：BOS_BUCKET 起手 raise（L664）→ 逐 task：project 路由切换 module（L684）、date 覆盖 push_date（L689）、`apply_project`（L699，显式 dst_prefix 不覆盖）→ 构造 PipelineContext（L705）→ process_one_clip → **finally 清理本地目录**（L725，dry_run/skip_steps 非空除外）。

**数据去向**：处理后 clip → 目标训练桶；{clip_name}.json → 源桶 gt_push_info/parse；GT 回传 → 源桶 clip_addr。

### 关键算法举例：GT 精确绑定（`T/frames_updater.py:bind_gt_to_frames` L252）

- 索引 GT 目录（GT_DIR_CANDIDATES 优先 GT_OBJECT_V2）所有 json 的时间戳 → 有序列表。
- 逐 frame 解析文件名 ts → `_exact_match_index`(L239) **二分精确查找**（非最近邻）。
- 命中且该 GT 未被占用（`matched_gt` set）→ 写 `sensors["GT_OBJECT_V2"]=gt文件名`，标记占用。
- **一 GT 一 frame**：GT 已被其他 frame 占用 → 当前 frame 跳过（unmatched_taken）；无同 ts GT → unmatched_no_gt。
- 例：frame ts=1785379718626710000，GT 目录有同名 ts json → 绑定；若两 frame 同 ts（重复帧），第二个因 GT 被抢占而跳过（后续 4e 去重会删重复 frame）。

## 流 3：lane 全图 → GT_HDMAP_V4 + clips_200x100

### 时序图

```mermaid
flowchart TB
    START["L/converter.py:convert_one_clip L139"] --> CHK{clips_200x100存在?}
    CHK -->|是| SKIP[直接用现有切片]
    CHK -->|否| READ[读label_result全图JSON]
    READ --> DENS["densify_points_image L204<br/>1m等距加密(像素)"]
    DENS --> WRITE[加密结果写回全图JSON]
    WRITE --> SPLIT1["split_full_map_to_frames L313<br/>→GT_HDMAP_V4每帧ego标注"]
    WRITE --> BEV{找BEV全图<br/>v2_bev>bev>ins_data_bev}
    BEV -->|找到| SPLIT2["split_clips_from_full_map L287<br/>→clips_200x100 warp切片"]
    BEV -->|无| NOSPLIT[跳过切片]
    SPLIT2 --> MERGE[复制全图→merged_lanes.json]
    SKIP --> META[ensure_meta_json]
    MERGE --> META
    SPLIT1 --> META
    META --> MIG[migrate_frames_json_v2+filename_v2]
    MIG --> LOC[ensure_localization_json+bind]
    LOC --> PNG[png→jpg]
    PNG --> VID[generate_videos]
```

### 调用链（`L/converter.py:convert_one_clip` L139）

1. `_extract_clips_200x100`(L62) 检查 clip_dir/clips_200x100 是否存在。
2. **不存在** → 读 `label_result/` 全图 JSON（排除 clips_manifest.json，取首个，L168-173）：
   - `densify_points_image`（`L/map_gt_per_frame.py` L204）对 lane_instances/curb_instances 的 points_image **1m 等距加密**，写回磁盘（L194）。
   - `split_full_map_to_frames`(L313) → `GT_HDMAP_V4/` 每帧 ego 标注。
   - 找 BEV 全图（优先级 localization_v2_bev > localization_bev > ins_data_bev，L213）→ `split_clips_from_full_map`（`L/clip_splitter.py` L287）→ `clips_200x100/`。
   - 复制加密全图 → `clips_200x100/merged_lanes.json`(L238)。
3. 公共后续：ensure_meta_json(L244) → migrate_frames_json_v2(L250) → migrate_frames_filename_v2(L256) → ensure_localization_json+bind(L262-274) → 点云保持 PCD(L277) → png→jpg(L280) → **跳过 GT 下载/绑定**(L296，公共 Step 2 已下载，lane 不绑定 GT 到 frames) → `_extract_clips_200x100`+`_copy_bev_full_png`(L300-313) → generate_videos(L316)。
4. lane converter **复用** `T/frames_updater.py`(L39) 的 migrate/bind 函数。

### 关键算法 1：1m 等距加密（`L/map_gt_per_frame.py:_densify_segment` L173）

- 像素线段 a→b，物理长度 = `meters_per_pixel * hypot(b-a)`。
- 若 ≤ `DENSIFY_THRESHOLD_METERS=1.6`(L33) → 不加密，返回 [a,b]。
- 否则从 a 起每 `DENSIFY_STEP_METERS=1.0`(L32) 插一点：`t = 1.0/cur_m`，nxt = cursor + (b-cursor)*t，直到剩余 ≤1.6m 补 b。
- **例**：mpp=0.1，线段 50px → 物理 5m > 1.6m → 插值成约 1m 间距的 6 个点。目的：稀疏标注折线加密后，每帧裁剪/投影更平滑。
- `densify_points_image`(L204) 对整条折线逐段加密（`_densify_polyline` L193），返回新列表不改入参。

### 关键算法 2：全图→每帧（`split_full_map_to_frames` L313）

- 加密 → `pixel_instances_to_aligned`(L225) 像素转 aligned_map 米制（经 cropped_x_min/cropped_y_max/meters_per_pixel）。
- 逐 frame 用 `global2ego`（`L/pose.py:build_global2ego_matrix` L19，列向量 4×4）把 aligned_map 点变到 ego 系。
- `process_lines`(L111) 按 forward [0,150]m / lateral ±20m 裁剪（`clip_polyline_to_axis_range` L71）→ `make_frame_payload`(L256) 产 GT_HDMAP_V4 payload（结构见 03§6）。

### 关键算法 3：200×100 切片（`L/clip_splitter.py`）

- `build_clip_windows`(L231)：轨迹累计距离 cumulative_distances；步长 `step = CLIP_LENGTH(200) - CLIP_OVERLAP(10) = 190m`(L243)；窗口起点 0,190,380…，末窗对齐 `total_distance-200`(L246)。
- 每窗口：中心点插值（`interpolate_polyline_xy` L195）→ 切线方向（`estimate_tangent_direction` L214）→ 旋转矩阵（`build_clip_rotation` L96）→ 局部坐标 u∈[-100,100]、v 动态居中（`local_center_v±50`）。
- `split_clips_from_full_map`(L287)：`warp_full_bev_to_clip`(L170) 用 `build_clip_warp_matrix`(L140) + cv2.warpAffine 把全图 BEV  warp 到每切片 → `clip_{id:04d}/{localization_bev.png, localization_lanes.json, lanes.json, overlay_verify.png}` + clips_manifest.json。
- **例**：轨迹总长 500m → 窗口起点 0,190,300(=500-200) → 3 个切片，相邻重叠 10m。常量 CLIP_LENGTH=200/HEIGHT=100/OVERLAP=10（L26-28）。

**数据去向**：GT_HDMAP_V4/ + clips_200x100/ 随 clip 推送目标桶（lane 排除 GT_OBJECT_V2）。

## 流 4：定位数据解析与对齐（db3/ebag → localization JSON）

### 调用链

1. **`C/loc_handler.py:ensure_localization_json`(L583)**（Step 9）：
   - **raw_data_addr 非空**（L604）：先清空 localization/ 旧文件 → `_download_raw_data`(L543) 下载 db3/ebag → 解析：
     - db3：`_setup_loc_typestore`(L105) 注册 MSG_DEFS（`C/msg_defs.py`，20 个 .msg）→ `_parse_localization_output`(L334)：rosbags 读 topic `/localization/output`(L45) → CDR 反序列化 LocalizeOutput → `_write_loc_json`(L234)。
     - ebag：`_parse_localization_from_ebag`(L447)：`C/ebag_reader.py:EBagReader`（纯 Python ROS bag v2.1 容器，op 0x01-0x07，bz2 解压）读消息 → `C/ebag_parser.py`（protobuf FileDescriptorSet 动态消息类）反序列化 → `_write_loc_json`。
     - 解析 0 条 → 报错（不静默）。
   - **raw_data_addr 为空**（L652）：localization/ 已有 json → 直接用；仅 csv/无文件 → 报错（**csv 不做转换**）。
2. **`_write_loc_json`(L234)**：文件名 `{ts_ns}.json`（ts_ns 取 common_header.timestamp_sec）；db3 消息经 `_msg_to_dict`(L248) 递归转 dict（dataclass 优先，`__slots__` 兜底，深度≤5）；ebag dict 直接用。输出完整 LocalizeOutput 结构（见 03§7）。
3. **`bind_localization_to_frames`**（T L350/A L319，Step 9）：按 frame ts 最近邻匹配 loc，delta_ms=50，写 `sensors["localization"]`。
4. **`align_localization_to_frames`(L710)**（Step 10）：贪心一 loc 一 frame，delta_ms=20，**删除未被任何帧匹配的 loc json**。

### 关键算法：贪心最近邻对齐（L789-800）

- loc ts 有序列表 + frame ts 有序列表。
- 逐 frame（按 ts 升序）`bisect.bisect_left` 找最近 loc，比较左右候选取 |dt| 最小；若 dt>delta_ns(20ms) 或 loc 已被占用（matched_loc_set）→ 不绑定。
- 未被任何 frame 匹配的 loc → 删除。
- **例**：frame ts=1000ms，loc 有 995ms/1010ms → 选 995ms（dt=5ms<20ms）；下一 frame ts=1005ms 若最近 loc 995ms 已占用 → 尝试 1010ms（dt=5ms）；剩余无帧匹配的 loc 删除。
- 与 GT 绑定区别：GT **精确相等**（流 2），定位 **最近邻+阈值**；对齐(20ms)比绑定(50ms)更严，删除多余定位。

**数据去向**：localization/*.json 随 clip 推送；未匹配 loc 本地删除。失败不阻断流程（仅告警，下游 gt_web_8769 地理抽取自动跳过）。

## 流 5：后置流程（BOS 扫描 → 交付报告 + scene JSON）

### 时序图

```mermaid
sequenceDiagram
    participant PC as GtPushPostprocessComponent.run
    participant RP as _run_postprocess(L937)
    participant IN as _load_postprocess_input(L678)
    participant SCAN as _scan_clip_stats_from_bos(L335)
    participant AGG as _aggregate_scene_stats(L455)
    participant WR as _write_scene_json_files(L296)
    participant UP as _upload_scene_json_to_bos(L604)
    participant DR as _generate_and_upload_delivery_report(L848)
    participant BOS as BOS
    PC->>RP: run(ctx)
    RP->>IN: 加载输入(仅BOS扫描)
    IN->>SCAN: gt_push_info/parse/{date}/{project?}/{clip}.json
    SCAN-->>IN: results扁平列表
    IN-->>RP: results_all(二次过滤project/date)
    RP->>AGG: date×scene聚合
    RP->>WR: {work_dir}/{date}/tag/{scene}.json
    RP->>UP: scene JSON→bos:/{dst_bucket}/{push_dir}/tag/{scene}.json
    RP->>DR: 按(date,project)分组→delivery_report.csv
    DR->>BOS: gt_push_info/delivery_report/{date}/{date}_{project}_delivery_report.csv
    RP-->>PC: {scene_stats,scene_files,scene_bos_urls,delivery_reports,status}
```

### 调用链（`P/postprocess_component.py:_run_postprocess` L937）

1. **`_load_postprocess_input`(L678)**：唯一输入模式 = BOS 扫描。src_bucket（ctx.input→env BOS_BUCKET/BOS_SRC_BUCKET）+ date（**优先上游 outputs.date 透传** `_pick_field_from_upstream` L243→ctx.input）必填，缺失 raise（L725）。project 优先上游透传。→ `_scan_clip_stats_from_bos`(L335) 扫 `gt_push_info/parse/{date}/{project?}/` 下 {clip_name}.json → 扁平 results；再按 project/date 二次过滤（L739-750）。
2. **`_aggregate_scene_stats`(L455)**：按 date×scene 两级聚合 `{clip_count, frame_count(累加 actual_frame_count), clip_list}`。
3. **`_write_scene_json_files`(L296)**：写本地 `{work_dir}/{date}/tag/{scene}.json`（scene 名经 `_sanitize_filename` L271 处理非法字符）。
4. **scene JSON 上传**：`primary_project` 优先上游 outputs.project→ctx.input→`_pick_project_from_results`(L755)；**必须在 PROJECT_PUSH_CONFIG 中否则 raise**（L1042）。`_upload_scene_json_to_bos`(L604)：dst_bucket 由 `_resolve_dst_bucket`(L528) 从 results[*].push_addr 解析（兜底 unzip_upload_url/env/UPLOAD_BUCKET）；dst_ak 用目标凭证（DST_BOS_*→src 兜底）；路径 `_build_scene_json_bos_url`(L567) = **`bos:/{dst_bucket}/{push_dir}/tag/{scene}.json`**（push_dir=render_template(PROJECT_PUSH_CONFIG[project].push_dir, module_name=project, date=date)，L601）。
5. **交付报告**：按 (date,project) 分组（L1066）→ `_generate_and_upload_delivery_report`(L848)：`_build_delivery_report_rows`(L787) 按 DELIVERY_REPORT_COLUMNS(L767) 16 列拼装 → 临时 CSV → `upload_single_file` 到 **`bos:/{src_bucket}/gt_push_info/delivery_report/{date}/{date}_{project}_delivery_report.csv`**（src_bucket=scene_bucket=BOS_BUCKET→BOS_SRC_BUCKET→UPLOAD_BUCKET，L1018/L1082）。
6. 返回 `{source, component, result_count, scene_stats, scene_files, scene_bos_urls, delivery_reports, status}`。

**数据去向**：scene JSON → 目标训练桶（与 clip 推送同级 push_dir/tag/）；交付报告 → 源桶 gt_push_info/delivery_report。
**注意**：scene JSON 用**目标凭证**推**目标桶**（从 push_addr 解析）；交付报告用**源凭证**推**源桶**。两者桶/凭证不同。

## 流 6：标定转换 + PCD 坐标变换

### 调用链

1. **`C/calib_converter.py:ensure_meta_json`(L169)**（Step 5）：
   - 已有有效 meta.json（`_load_valid_meta` L156）→ 补 lidar_in_vehicle_frame（`_ensure_lidar_in_vehicle_frame` L265）→ 返回。
   - calibration/meta.json 存在 → 归拢到数据根。
   - 标定文件选择（L207）：包内 `calibration/hardware_config.json` > `calibration/calibration.json` > **兜底** `{calib_root}/car_configs/{vehicle_id}/hardware_config.json`（复制到包内，L217）。vehicle_id 由 runner 从 clip_name 正则 `E\d{4}_\d+` 提取（runner L1115）；calib_root=包内 calib/（105 车型）。
   - `_convert_hardware_to_meta`(L83)：carId→car_id、camParam[]→multi_cameras、lidarParam[]→lidars（结构见 03§8）。
   - **ego 判定**（L247）：`clip_is_ego_by_name`(L42) 名称日期 ≥ `EGO_FRAME_CUTOFF_DATE=20260501`(L32) → 直接 is_ego=True 跳过检测；否则 `_detect_lidar_frame_for_meta`(L306) 自动检测。写 meta.lidar_in_vehicle_frame。
2. **`C/lidar_frame_detect.py`**（填充点启发式）：
   - `infer_lidar_in_vehicle_spatial`(L25)：统计点云落在「平移向量附近」(at_trans) vs「原点附近」(at_zero) 的比例；at_trans>5% → ego（点云已含车体偏移），at_zero>5% → lidar（点云以雷达为中心）。
   - `resolve_sequence_lidar_in_vehicle`(L73)：多帧检测序列共识，**保守**（不一致时倾向判 lidar 系以触发变换，避免漏转）。
3. **`C/pcd_reader.py:transform_clip_pcds_lidar_to_ego`(L429)**（Step 7）：
   - 仅当判定为 lidar 系（非 ego）才变换；cutoff 后或 meta.lidar_in_vehicle_frame=true 跳过。
   - 逐 lidar 读 meta.calibration.lidars[name].extrinsic_param → scipy `Rotation.from_euler("ZYX",[yaw,pitch,roll])` 构造 4×4 T（L467）→ 对目录下每个 PCD 就地改写（`_transform_one_pcd_to_ego` L393）。
   - PCD 读写：pypcd4 优先（`_read_pcd` L244），不可用 numpy 手工解析兜底（`_read_pcd_numpy` L123）；写 `_write_pcd_binary`(L362)。

### 关键算法举例：填充点判定

- 雷达系点云以雷达为原点 → 大量点聚集在原点附近（at_zero 高）；自车系点云原点=车体中心，雷达安装位置有偏移 → 点云聚集在平移向量附近（at_trans 高）。
- 例：某 lidar 外参 translation=[1.5,0,2.0]，采样点云中 >5% 的点落在 [1.5,0,2.0] 附近 → 判 ego（已在自车系，无需变换）；若 >5% 落在 [0,0,0] 附近 → 判 lidar（需变换）。
- 变换：`p_ego = R @ p_lidar + t`，R 由 ZYX 欧拉角构造，就地覆盖 PCD 文件。

**数据去向**：meta.json 写数据根；PCD 就地改写（lidar→ego）；无标定/兜底失败 → 视频降级纯相机宫格（不阻断）。

## 附：与 `功能说明.md` 的差异（以代码为准）

| 功能说明.md 说法 | 代码实际 | 锚点 |
|---|---|---|
| Step 5.5 重命名 label_result | 在 **Step 4a** | runner L1019 |
| Step 4d/4e 仅 three_d_fusion | **3df 和 avm 都执行** | runner L1073/L1093 |
| lane「不下载 GT」 | 公共 Step 2 **确实下载** clips_200x100 或全图 json | clip_downloader L265 |
| msg_defs 21 个 | 实际 **20 个**（loc_handler 注释 21 过时） | msg_defs L21-424 |
| 视频在 videos/ 子目录 | 在**数据根** {name}.mp4 | video_maker L565 |

> pusher/downloader docstring 残留旧编号（Step 5.5/6/7），完整差异与 CLI bug 见 [07-config-deploy.md](07-config-deploy.md)§7。