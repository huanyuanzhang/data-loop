# 08 — 领域术语表（gt_push_prehandle）

> 路径约定见 [AGENT.md](AGENT.md)。按字母/主题分组，每条附代码锚点。

## 数据实体

| 术语 | 含义 | 锚点 |
|---|---|---|
| **clip** | 一段自动驾驶采集数据片段，业务键 `clip_name`；数据根含 frames/*_lidar/*_camera/localization/calibration/meta.json | C/clip_layout.py |
| **task** | 一个 clip 的处理单元，前置产出（CORE_FIELDS 顶层 + tag:[dict]），内嵌 project/date 供解析路由 | C/preprocess.py:build_tasks L326 |
| **job** | 平台解析组件把 tasks 按 TASKS_PER_JOB=10 拆的批，job 间 ThreadPool 并行 | P/component.py L128/L351 |
| **work** | Ray 远程执行的一个 task（每 task 一个 remote，独立进程） | P/component.py:_run_single_task L360 |
| **frame** | 一帧数据，frames/*.json；v2 文件名 {frame_index:06d}_{ns_ts}.json | T/frames_updater.py L471 |
| **main_sensor** | 帧时间戳基准传感器（默认 front_long_lidar），GT/定位按其 ts 匹配 | C/calib_converter.py:_detect_main_sensor L65 |
| **sensors** | frame JSON 中 {传感器目录名: 纯文件名} 映射；GT 绑定写 sensors["GT_OBJECT_V2"]，定位写 sensors["localization"] | T/frames_updater.py |
| **complete** | frame 完整性标记（上游帧匹配阶段写入）；false 在 Step 4b-0 删除，缺字段的历史数据保留 | C/runner.py:_prune_non_complete_frames L206 |
| **tag** | 标签（task_id/supplier/vehicle_id/scene/weather 等），CSV 非核心列归入 tag；写 tags.json | C/preprocess.py:_extract_tag_from_row L104 |
| **scene** | 场景标签（如「盲区机动车」），后置按 date×scene 聚合 clip_count/frame_count/clip_list | P/postprocess_component.py:_aggregate_scene_stats L455 |

## 真值（GT）

| 术语 | 含义 | 锚点 |
|---|---|---|
| **GT（Ground Truth）** | 真值/标注产物，与原始 clip 对齐后推送训练 | — |
| **GT_OBJECT_V2** | 3df/avm 每帧 3D 目标真值目录（由 label_result 重命名），每帧 {ns_ts}.json | C/runner.py L1019 |
| **GT_OBJECT** | GT 目录旧名候选（GT_DIR_CANDIDATES 优先 V2） | T/frames_updater.py L35 |
| **label_result** | GT 下载初始目录名（Step 2），3df/avm Step 4a 重命名为 GT_OBJECT_V2；lane 存全图 JSON | C/clip_downloader.py:download_gt L265 |
| **GT_HDMAP_V4** | lane 每帧 ego 系车道线/路沿真值（coordinate_system:ego, global_coordinate_system:aligned_map） | L/map_gt_per_frame.py:make_frame_payload L256 |
| **clips_200x100** | lane 200m×100m BEV 切片目录，clip_XXXX/{localization_bev.png,lanes.json,overlay_verify.png} | L/clip_splitter.py:split_clips_from_full_map L287 |
| **clips_manifest.json** | lane 切片清单（clip_count/窗口参数/full_map_views/clips[]） | L/clip_splitter.py L344 |
| **merged_lanes.json** | 加密后全图标注副本（clips_200x100/ 下） | L/converter.py L238 |
| **lanelines / curblines** | GT_HDMAP_V4 中车道线/路沿（ego 系裁剪后） | L/map_gt_per_frame.py:process_lines L111 |
| **lane_group / curb_group** | 车道/路沿分组（按 source_to_ids 映射到每帧） | L/map_gt_per_frame.py:build_frame_groups L144 |

## 坐标系与几何

| 术语 | 含义 | 锚点 |
|---|---|---|
| **ego（自车）系** | 车体坐标系；cutoff 20260501 后采集默认 ego | C/calib_converter.py:clip_is_ego_by_name L42 |
| **lidar 系** | 雷达自身坐标系；cutoff 前点云需 Step 7 变换到 ego | C/pcd_reader.py L429 |
| **EGO_FRAME_CUTOFF_DATE** | 20260501，clip 名日期≥此值直接认定 ego 系 | C/calib_converter.py L32 |
| **lidar_in_vehicle_frame** | meta.json 字段，标记点云是否已在自车系；名称硬规则>用户显式值>自动检测 | C/calib_converter.py:_ensure_lidar_in_vehicle_frame L265 |
| **aligned_map** | lane 全图米制全局坐标系 | L/clip_splitter.py:pixel_to_aligned_map L120 |
| **world** | 世界系，aligned_map_to_world 关联 | L/pose.py |
| **global2ego** | aligned_map→ego 变换矩阵，**列向量约定** ego_xyz_h = global2ego @ aligned_map_xyz_h | L/pose.py:build_global2ego_matrix L19 |
| **meters_per_pixel** | BEV 图米/像素比例（默认 0.1），像素↔米制换算 | L/map_gt_per_frame.py L337 |
| **cropped_x_min / cropped_y_max** | 全图裁剪原点，像素→aligned_map 偏移 | L/clip_splitter.py L330 |
| **warpAffine** | cv2 仿射变换，把全图 BEV warp 到每切片 | L/clip_splitter.py:warp_full_bev_to_clip L170 |
| **填充点启发式** | 判定点云坐标系：at_trans>5%→ego，at_zero>5%→lidar，序列共识保守 | C/lidar_frame_detect.py L25/L73 |
| **ZYX 欧拉角** | scipy Rotation.from_euler("ZYX",[yaw,pitch,roll]) 构造旋转矩阵 | C/pcd_reader.py L467 |

## 算法/处理

| 术语 | 含义 | 锚点 |
|---|---|---|
| **GT 精确绑定** | 按 main_sensor ts 严格精确匹配 GT，一 GT 一 frame（非最近邻） | T/frames_updater.py:bind_gt_to_frames L252 |
| **定位最近邻绑定** | 按 frame ts 最近邻匹配 loc，delta 50ms，一 loc 一 frame | T/frames_updater.py:bind_localization_to_frames L350 |
| **定位对齐** | 贪心一 loc 一 frame，delta 20ms，删未匹配 loc | C/loc_handler.py:align_localization_to_frames L710 |
| **1m 加密（densify）** | 像素折线按 1m 等距插点（阈值 1.6m），稀疏标注平滑 | L/map_gt_per_frame.py:_densify_segment L173 |
| **200×100 切分** | 轨迹累计距离按步长 190m（200-10 重叠）滑窗切片 | L/clip_splitter.py:build_clip_windows L231 |
| **v2 迁移** | 旧 frames 格式（{ns_ts}.json/旧 sensor key/带目录前缀）→ v2（{index:06d}_{ts}.json/新 key/纯文件名） | T/frames_updater.py:migrate_frames_json_v2 L471 |
| **文件名迁移** | {index}.json → {frame_index:06d}_{ts}.json | T/frames_updater.py:migrate_frames_filename_v2 L620 |
| **SENSOR_KEY_MAP** | 旧→新 sensor key 映射（12 条：lidar_xxx→xxx_lidar，camera_*_h265compressed→*_camera） | T/frames_updater.py L41 |
| **孤儿回收** | 删帧/删定位后清理无引用的传感器/定位/GT 文件 | C/runner.py:_cleanup_orphan_sensors_and_loc L546 |
| **引用去重** | 多 frame 引用同一传感器文件时保留首个 frame，删重复 frame+独有传感器 | C/runner.py:_dedup_frames_by_sensor_refs L456 |
| **投影模式视频** | 点云投影到相机+BEV 宫格生成 MP4；无标定降级纯相机宫格 | C/video_maker.py:generate_videos L538 |
| **幂等护栏（Step 0）** | 已推送且 push_verify.passed==true 则跳过全部步骤、复用远端 stats | C/pusher.py:check_already_pushed L23 |

## 存储/文件

| 术语 | 含义 | 锚点 |
|---|---|---|
| **BOS** | 百度对象存储（bce-python-sdk），bos:/bucket/key 格式 | C/bos_utils.py:parse_bos_url L45 |
| **源桶 / 目标桶** | 源（BOS_BUCKET，原始 clip+GT+gt_push_info）/ 目标（DST_BOS_BUCKET，训练数据 nn_data） | C/project_config.py |
| **gt_push_info** | 源桶共享契约目录：check/parse/delivery_report 三子目录 | P/preprocess_component.py L233 等 |
| **check_info** | 前置丢弃行报告 CSV（原列+msg），gt_push_info/check/{date}/ | P/preprocess_component.py:_upload_check_info_csv L226 |
| **{clip_name}.json** | clip 统计信息，gt_push_info/parse/{date}/{project}/，后置唯一输入 | C/pusher.py:push_clip_stats_info L444 |
| **delivery_report** | 交付报告 CSV（16 列），gt_push_info/delivery_report/{date}/{date}_{project}_delivery_report.csv | P/postprocess_component.py L767/L903 |
| **scene JSON** | {clip_count,frame_count,clip_list}，目标桶 push_dir/tag/{scene}.json | P/postprocess_component.py:_build_scene_json_bos_url L567 |
| **push_verify** | 推送完整性校验结果 {passed,actual_frame_count,checks[],errors} | C/pusher.py:verify_pushed_files L194 |
| **meta.json** | 标定元数据（car_id/main_sensor/calibration.multi_cameras+lidars/lidar_in_vehicle_frame） | C/calib_converter.py:_convert_hardware_to_meta L83 |
| **hardware_config.json** | 标定源文件（carId/camParam/lidarParam），包内或 calib/car_configs/{vehicle_id}/ 兜底 | C/calib_converter.py L207 |
| **PCD** | 点云文件格式（pypcd4 优先 numpy 兜底读写），保持原格式不转 npy | C/pcd_reader.py |
| **db3** | ROS2 bag 文件（sqlite3），rosbags CDR 反序列化定位消息 | C/loc_handler.py:_parse_localization_output L334 |
| **ebag** | 自定义 ROS bag v2.1 容器（op 0x01-0x07，bz2），纯 Python 解析+protobuf 动态消息 | C/ebag_reader.py / ebag_parser.py |
| **LocalizeOutput** | 定位消息类型，topic /localization/output，输出完整结构 json | C/loc_handler.py L45/L234 |
| **MSG_DEFS** | 20 个 .msg 定义（db3 解析用，源自 send_label_api_4_pingcode） | C/msg_defs.py L21 |
| **tags.json** | clip 标签文件（Step 6 写数据根） | C/tag_loader.py:TagLoader L47 |
| **data_root** | 数据根目录，resolve_data_root 向下≤3 层找 frames/ 或 *_lidar | C/clip_layout.py:resolve_data_root L21 |
| **work_dir** | 本地工作目录（默认 ./gt_push_work，平台 PIPELINE_OUTPUT_ROOT） | C/base_config.py L64 |

## 平台/架构

| 术语 | 含义 | 锚点 |
|---|---|---|
| **PipelineComponent** | pipeline_sdk 组件基类，run(ctx)→outputs dict；ImportError 回退空基类 | 三组件文件 |
| **ctx** | 运行上下文，input(name)/parameters/upstream_outputs/resources/runtime | P/component.py:_RuntimeContext L148 |
| **fan-out** | 平台分片调度：Launcher 拆 job，Worker 按 job_index 执行单 job | P/component.py L589/L658/L673 |
| **outputs 透传** | 解析组件顶层仅返回 {project,date}（_first_task_meta），供后置路由 | P/component.py L512 |
| **stub 包注入** | Ray worker 用 types.ModuleType 占位 gt_push_prehandle（不执行 __init__），手动 import 业务模块注册 | P/component.py:_ensure_package_context L90 |
| **_BUSINESS_MODULES** | 业务模块元组，需与根 __init__ import 行手动同步 | P/component.py L69 |
| **BaseModule** | PEP544 Protocol 契约（name/push_subdir/config_from_base/convert） | P/base.py L18 |
| **@register** | 注册装饰器，按类属性 name 注册到 _REGISTRY（存类非实例） | P/registry.py L27 |
| **PROJECT_PUSH_CONFIG** | project→push_dir 模板集中映射表 | C/project_config.py L18 |
| **apply_project** | BaseConfig 按 project 填推送目录/凭证，显式入参优先 | C/base_config.py L71 |
| **dry_run** | 预览模式，不实际下载/上传，本地产物保留 | C/base_config.py L67 |
| **skip_steps** | 本地测试跳过的步骤编号集合（默认 3,11,13） | P/test_run.py L546 |
| **push_subdir** | 模块推送子目录（默认=name） | P/base.py L34 |

## 业务模块

| 术语 | 含义 |
|---|---|
| **three_d_fusion（3df）** | 3D 融合真值推送（GT_OBJECT_V2 目标框），别名 3d_fusion/3df |
| **lane_bev_2d** | 2D 车道线 BEV 真值推送（GT_HDMAP_V4 + clips_200x100） |
| **avm** | 全景环视真值推送（恒 ego 系，frames_updater 独立副本） |
| **occ** | 仅 PROJECT_PUSH_CONFIG 占位（nn_data/od_gt_data），无注册模块 |