# 08 — 术语表（lane-tag-2d）

> 路径约定见 [AGENT.md](AGENT.md)。每条术语给定义 + 代码锚点（文件:函数/行号快照）。

## 几何与坐标

| 术语 | 定义 | 代码锚点 |
|---|---|---|
| **BEV** | Bird's Eye View 鸟瞰图；点云/相机投影到地面栅格化的俯视图，分辨率 0.10 m/px | `bev_mapping.py` `BEV_METERS_PER_PIXEL` L47、`rasterize_color_points` L1731 |
| **rgb_bev** | 相机 RGB 着色的 BEV（lidar 点投影到 front_wide_camera 取色） | `bev_mapping.get_render_targets` L1910、`sample_camera_rgb` L1389 |
| **mapillary_bev** | Mapillary 语义类别着色的 BEV（类别 id 图取色） | `bev_mapping.sample_mapillary_class_ids` L1404、`mapillary_class_id_to_label_color.json` |
| **aligned map** | 米制全局坐标系：轨迹首帧位置为原点、首帧航向对齐 x 轴；所有融合/GT 的中间系 | `bev_mapping.build_bev_alignment` L1693、`align_world_xy` L1721 |
| **world** | aligned map 经 `aligned_map_to_world`（start_xy + rotation）还原的绝对米制系 | `merge_clip.aligned_points_to_world` L136 |
| **ego（车体系）** | 单帧自车坐标系；GT_HDMAP 的输出坐标系，x 向前 | `generate_map_gt.transform_points` L20、`merge_clip_2.build_global2ego_matrix` L468 |
| **global2ego** | aligned map→ego 的 4×4 列向量齐次矩阵（`ego_h = global2ego @ aligned_h`），由行向量元数据显式转换 | `merge_clip_2.build_global2ego_matrix` L468；GT JSON `global2ego_convention` 字段 |
| **clip_to_aligned_map** | clip 像素→aligned map 变换：origin_xy/rotation/u_min/u_max/v_min/v_max/mpp；y 轴翻转 `v = v_max - y*mpp` | `merge_clip_2.pixel_points_to_aligned` L19 |
| **points_image / points_aligned / points(ego)** | 同一线要素在三种坐标系的点列：clip 像素 / aligned 米制 / ego 米制 | lanes.json / merged JSON / GT JSON（见 03-data-model.md） |
| **mpp（meters_per_pixel）** | 每像素米数，BEV 默认 0.10 | `bev_mapping.py` L47、`nnmap_adapter.DEFAULT_BEV_METERS_PER_PIXEL` L90 |
| **georef（地理参考）** | BEV PNG 像素↔世界坐标映射参数（origin_x/y、yaw0、x_min/y_min、mpp、宽高）；三级来源：full_*.json → clips_manifest → .meta.json → 绿十字锚点回退 | `nnmap_adapter.load_bev_georef` L632、`estimate_bev_georef_fallback` L715 |
| **绿十字锚点** | 上游全图在 aligned (0,0) 绘制的绿色 ego 十字；无元数据时检测它还原像素映射 | `nnmap_adapter._EGO_GREEN_BGR_LOW/HIGH` L93-94 |

## 数据单元

| 术语 | 定义 | 代码锚点 |
|---|---|---|
| **clip** | 沿轨迹切出的 200m×100m 标注单元（重叠 10m），目录 clip_0000/，含底图 PNG + lanes.json | `gen_clip.py` L26-28、`build_clip_windows` L130 |
| **clips_200x100** | clip 数据集根目录名（含 clips_manifest.json） | `T/app.py` `CLIPS_DIR_NAME` L102 |
| **clips_manifest.json** | 数据集索引：窗口几何/里程/source_frames/全图视图/位姿来源 | `nnmap_adapter.run_gen_bev_clips` L1259、`gen_clip.main` L513 |
| **source_frames** | clip 覆盖的采集帧记录（ts/frame_file/camera_file/world_rotation/world_translation），投影与 GT 的位姿来源 | `gen_clip.build_clip_source_frames` L200、`nnmap_adapter._build_source_frame_records` L814 |
| **fullmap（全景）** | 整幅 BEV 大图标注模式：`*_bev/full_*.json+png`，标注恒写 `{父目录名}.json`，无切分无融合 | `T/app.py` `FullMapDataset` L842、`T/viewer_fullmap.py` |
| **full_\<stem\>.json** | 全图元数据：canvas（含 cropped_*）/aligned_map_to_world/aligned_trajectory/source_frames | `nnmap_adapter.build_bev_full_maps` L989-1003 |
| **merged_lanes.json** | merge_clip_2 输出的全局地图（annotation_schema_version=2）：lanelines/curblines + Group + frame_global2ego | `merge_clip_2.main` L695-727 |
| **GT_HDMAP_V3 / V4** | 单帧地图真值：每帧一 JSON，ego 坐标、前方 [0,150]m 裁剪、按帧切段（piece_index）+ manifest.json；V3 本工具生成，V4 下游 gt_push_prehandle 生成（同构） | `generate_map_gt.make_frame_payload` L147、`T/viewer_ego.py` L53、`W/GT_HDMAP_V4/` 样例 |
| **地图 GT** | 上述单帧真值的统称（车道线+路沿的高精地图真值，供感知训练） | 同上 |
| **collect-xxx** | 采集数据集目录命名：`collect-<车辆ID>-<起始时间>-<结束时间>` | `sync_lanes_to_v2.py` DATASET_NAMES L41、W/ 样例目录 |
| **dense_lidar** | mapillary 着色的稠密结构化点云（x/y/z/rgb/class_id），可逐帧导出 | `bev_mapping.DENSE_LIDAR_DTYPE` L84、`export_dense_lidar_per_frame` L1623 |
| **viewer_frames / cache** | 回放帧缓存目录（合并回放 / 单帧回放），上传时排除 | `T/viewer.py` L65、`T/viewer_ego.py` L55、`T/upload.py` L49 |

## 标注语义

| 术语 | 定义 | 代码锚点 |
|---|---|---|
| **lane（车道线）** | 标注对象 kind=lane；class=dash/solid，subclass=deceleration/diversion/other | `T/app.py` L776-779、`车道线标注.md` |
| **curb（路沿）** | 标注对象 kind=curb；class=general/temporary，subclass=soft/hard | `T/app.py` L776-779 |
| **instance_id** | 对象正整数 id，**lane 与 curb 共享 id 空间**（跨 kind 冲突检测） | `T/app.py` `normalize_instances` L751 |
| **class / subclass / color / orientation** | 线属性四元组：虚实 / 减速·导流·其他（路沿软·硬）/ white·yellow·other / forward·reverse（打点顺序=朝向） | `T/app.py` L776-791、`车道线标注.md` |
| **Group** | 线关系标注：double-line（中央双线）/ split（分叉 3 线）/ merge（合流 3 线）；一线可属多组 | `T/app.py` `normalize_groups` L805、`车道线标注.md` |
| **source_keys / source_group_ids** | 融合溯源键 `kind:clip_id:instance_id`；Group 重建靠它映射到合并后 id | `merge_clip_2.py` L83-86、`merge_output_groups` L90 |
| **legacy_color / type / is_road_boundary** | 旧数据兼容字段（数值颜色/类型/道路边界标记），保存时保留 | `T/app.py` L792-801 |
| **lane_source** | lanes.json 顶层标记：当前聚合内容来自哪个 pose_source 变体（null=默认） | `T/app.py` `save_clip` L666-684 |
| **revision / updated_at** | 乐观锁版本号（每次保存+1）与 UTC 时间戳；冲突返回 409 | `T/collaboration.py` L31、`T/app.py` L662-664 |
| **presence** | 在线编辑者状态（内存态，TTL 90s，心跳 30s 轮询），仅提示不互斥 | `T/collaboration.py` `PresenceStore` L78 |
| **标注精度要求** | 线紧贴真实车道线；类别准确率>98%；点偏离≤1/8 车道线宽度；点密度与曲率正相关 | `车道线标注.md` |

## 位姿与布局

| 术语 | 定义 | 代码锚点 |
|---|---|---|
| **pose_source（位姿来源）** | 切分/建图所用位姿：ins_data（INS 原始）/ localization（localization_output 精定位）/ localization_v2（历史命名） | `nnmap_adapter.POSE_SOURCES` L845、`T/app.py` `POSE_SOURCE_BY_LAYOUT` L106 |
| **new / legacy 布局** | 以 ins_data_bev 是否存在区分：新=ins_data_bev/localization_bev；历史=localization_bev/localization_v2_bev（仅图层改名展示） | `nnmap_adapter.is_new_layout_root` L83、`T/app.py` `_detect_layout` L467 |
| **ins 位姿** | INS 输出：新数据 ins_data/（ENU 扁平 JSON，yaw 罗盘航向）；历史 localization/（转换格式）；yaw 需轨迹方向中位数校正+解卷绕 | `nnmap_adapter._iter_ins_pose_rows` L474、`load_ins_pose_series` L511 |
| **localization_output** | 精定位输出：`local_localize_result.position + euler_ypr`（x=yaw,y=pitch,z=roll） | `nnmap_adapter.load_localization_frame_poses` L425 |
| **{pose_source}_lanes.json** | 位姿变体标注文件；图层切换即切换变体；保存时镜像覆盖 lanes.json | `T/app.py` `get_original_lane_path` L585、`save_clip` L666 |
| **情况 1 / 情况 2（mode）** | pipeline 分支：BOS 已含 BEV 全图→直接切分；仅原始数据→先建两套全图再切分 | `nnmap_adapter.inspect_bos_dataset` L235、`T/pipeline.py` L41-53 |
| **lidar-deskew** | 逐点时间戳+插值位姿做点云运动补偿 | `gen_clip.py --lidar-deskew`、`bev_mapping.transform_points_to_world_at_times` L1465 |
| **frames/\<ts\>.json** | 统一帧 JSON：main_sensor + sensors{名称:相对文件}；stem=时间戳 ns | `T/prepare_data.py` 头部 docstring、W/down_origin/frames 样例 |

## 工具与流程

| 术语 | 定义 | 代码锚点 |
|---|---|---|
| **Lane Studio** | Web 标注工具名（标注页 `/`） | `lane_label_tool/README.md` 标题 |
| **pipeline（流水线）** | BOS 下载→[建全图]→切 clip 的后台任务链 | `T/pipeline.py` |
| **typed / raw 上传** | typed=按 upload_config.json 类型上传（clip 整目录/单 JSON）；raw=目录原样上传 | `T/upload.py` `build_upload_plan` L146 |
| **upload_config.json** | 数据集根的上传类型配置 `{data_type: clip\|ins_data\|localization}` | `T/upload.py` L38-46、`T/app.py` L1510 |
| **BOS** | 百度对象存储（Baidu Object Storage），bos:/bucket/prefix 路径约定 | `nnmap_adapter._parse_bos_path` L136 |
| **db3** | ROS2 bag  SQLite 包；prepare_data.py 提取为目录结构（现行 pipeline 不再处理） | `T/prepare_data.py` |
| **mapillary 类别** | Mapillary 街景语义分割类别体系（id→名称/颜色）；动态类（车/人等 19 类）建图时过滤 | `bev_mapping.load_mapillary_class_metadata` L96、`DYNAMIC_MAPILLARY_CLASS_NAMES` L63 |
| **飞线切段** | 投影后不连续点（遮挡/出视野）按间隔切段绘制，避免横穿画面的假连线 | `visualize_gt_hdmap_v3.split_continuous_segments` L153 |
| **DCT 降采样解码** | cv2.IMREAD_REDUCED_* 在 JPEG 解码阶段直接输出缩小图（快 2~3 倍），viewer 渲染性能关键 | `T/viewer.py` `_decode_profile` L77 |
| **端点桥接（endpoint-bridge）** | T/viewer/merge_clip_2.py 实验副本的额外合并 fallback：近共线+短端点间隙也合并（主链路未启用） | `T/viewer/merge_clip_2.py` 头部 docstring |
| **GT_HDMAP 质检视频** | batch_visualize_gt 逐帧渲染 single_gt 叠加图后 ffmpeg 合成 MP4 | `batch_visualize_gt.py`、`run_gt_visualize_batch.sh` |
| **gt_push_prehandle / lane_bev_2d** | 下游真值推送预处理仓库的车道线业务模块：消费本工具 BOS 产物，生成 GT_HDMAP_V4 推送产线 | `gt_push_prehandle/lane_bev_2d/converter.py`、`gt_push_prehandle/lane_bev_2d/map_gt_per_frame.py`（见 06-data-flows.md） |