# AGENT.md — lane-tag-2d 知识库入口（AI Agent 必读）

> 本文件是其他 AI Agent 理解本项目的**唯一入口**。先读本文件，再按需跳转专题文档。
> 所有结论均基于真实代码勘探，引用路径可跳转验证。项目自带的 `AGENTS.md`/`README.md` 部分内容已过时（见第 5 节事实 1/2），以本知识库为准。

## 1. 项目一句话定位

**lane-tag-2d 是自动驾驶数据闭环中的「2D 车道线标注 / 地图 GT 生成」Python 工具链**（工程曾用名 `4dlabel_data_tools` / `lane_tag_3d`）：从百度 BOS 下载采集数据 → 生成/复用 BEV 全图 → 沿轨迹切 200m×100m clip → 浏览器 Web 标注车道线（lane）与路沿（curb）→ 跨 clip 几何融合为全局地图 → 投影到每帧 ego 坐标生成 `GT_HDMAP_V3/V4` 单帧真值 → 可视化质检 → 标注结果上传回 BOS，供下游 `gt_push_prehandle` 推送产线。

- 形态：**单进程 Web 服务（标注/流水线/上传/回放四合一）+ 一组独立 CLI 脚本**，无微服务、无数据库、无消息队列
- 技术栈：Python ≥3.10 / 标准库 `http.server.ThreadingHTTPServer`（**无 Web 框架**，if-elif 手写路由）/ 原生 HTML+JS 前端（**无构建工具**）/ numpy + opencv-python + scipy / bce-python-sdk（BOS）/ rosbags+apsw（db3 解析，仅 prepare_data.py）
- 并发：`ThreadPoolExecutor`（pipeline 8 路 / upload 3 路 / viewer 帧级并行）；协同：revision 乐观锁 + 心跳轮询（单机内存态）
- 默认端口：8765（`lane_label_tool/app.py --port`）

## 2. 路径约定（全知识库通用）

项目根：`/Users/deepway/self-test/data-loop/lane-tag-2d`

| 缩写 | 展开 |
|---|---|
| `T` | `lane_label_tool`（Web 服务与后台任务模块目录） |
| `S` | `lane_label_tool/static`（前端静态文件） |
| `W` | `pipeline_workspace`（默认数据工作目录，含样例数据） |

例：`T/app.py` = `<项目根>/lane_label_tool/app.py`。行号为勘探快照，可能随代码演进漂移，定位以函数名/类名为准。

## 3. 文档导航（按需读取）

| 文档 | 内容 | 什么时候读 |
|---|---|---|
| [01-overview.md](01-overview.md) | 定位、依赖清单、目录结构、各脚本运行方式 | 初次接触项目 |
| [02-architecture.md](02-architecture.md) | 工具链全景架构、三类数据集、双数据布局、模块依赖图 | 改代码前理解架构约束 |
| [03-data-model.md](03-data-model.md) | lanes.json / clips_manifest / full_*.json / merged JSON / GT_HDMAP / 标定 / mapillary 映射 | 涉及数据格式/坐标系 |
| [04-api.md](04-api.md) | 全部 HTTP API + 15 个 CLI 脚本参数清单 + 前端界面功能 | 对接接口/跑脚本 |
| [05-business-flows.md](05-business-flows.md) | 6 条核心流函数级调用链 + mermaid 图 | 理解/修改业务逻辑 |
| [06-data-flows.md](06-data-flows.md) | 数据来源（BOS/采集）与去向（GT 上传/gt_push_prehandle/pipeline-platform） | 排查数据链路/集成 |
| [07-config-deploy.md](07-config-deploy.md) | 环境变量、启动参数、DEPLOY.md 部署方式、pipeline_workspace 用途 | 改配置/部署/排障 |
| [08-glossary.md](08-glossary.md) | 术语表（BEV/clip/aligned map/ego/GT_HDMAP/Group/位姿来源…） | 遇到不懂的黑话 |

## 4. 模块地图（速查）

```
lane-tag-2d/
├── lane_label_tool/            # Web 服务主体（T）
│   ├── app.py                  # ★ HTTP 服务 + 全部 API 路由 + 三类数据集模型（1724 行）
│   ├── pipeline.py             # BOS 下载→BEV→clip 流水线任务管理（489 行）
│   ├── nnmap_adapter.py        # BOS 探测/下载、位姿加载、BEV 地理参考、clip 切分适配层（1286 行）
│   ├── upload.py               # 标注结果上传 BOS（typed/raw 两种模式，593 行）
│   ├── collaboration.py        # revision 乐观锁 + 文件锁 + PresenceStore 在线状态
│   ├── viewer.py               # 合并标注逐帧相机投影回放（帧缓存 viewer_frames/）
│   ├── viewer_ego.py           # GT_HDMAP_V4 单帧标注回放（缓存 cache/）
│   ├── viewer_fullmap.py       # 全景标注回放 payload 组装（与 clip merged 同构）
│   ├── prepare_data.py         # db3(ROS2 bag)→frames/localization/传感器目录（独立 CLI，1916 行）
│   ├── app-bak.py              # app.py 历史备份（不参与运行）
│   ├── static/                 # 前端：index.html+app.js(4907行) 标注页 / pipeline / upload / viewer.js
│   └── viewer/                 # merge_clip_2.py 增强副本（端点桥接）+ visualize 副本（实验性）
├── gen_clip.py                 # 独立 CLI：点云叠帧建图 + 全图渲染 + clip 切分（566 行）
├── bev_mapping.py              # ★ BEV 建图核心库：位姿/点云/相机投影/mapillary 着色（2638 行）
├── merge_clip.py               # 旧版融合（仅 lane，重叠率判据）；clip_pixels_to_aligned 被 app.py 复用
├── merge_clip_2.py             # ★ 推荐融合：米级几何重叠 + 跨 clip 约束 + Group 重建（739 行）
├── dataset_gt_lane_aggregator.py  # 车道线聚合/去重纯函数库（被 merge_clip.py 与 bev_mapping 调用）
├── generate_map_gt.py          # ★ merged→GT_HDMAP_V3 单帧 ego 真值（262 行）
├── visualize_lane_overlays.py  # clip/merged 标注叠加可视化（clip|merged 子命令）
├── visualize_gt_hdmap_v3.py    # 全功能可视化（clip|merged|gt_hdmap|single_gt）+ 投影函数库
├── batch_visualize_gt.py       # GT_HDMAP_V3 逐帧渲染→ffmpeg 合成 MP4
├── sync_lanes_to_v2.py         # 一次性运维：localization 标注同步到 v2（硬编码 26 个数据集名）
├── backfill_source_frames.py   # 一次性运维：从全图元数据回填 source_frames 缺失字段
├── test_pipeline.py            # pipeline 冒烟测试（本地 BEV 目录输入）
├── mapillary_class_id_to_label_color.json  # mapillary 类别 id→名称/颜色映射表
├── utils/                      # down_bos.py 独立下载 / densify_points.py 全景标注插点
├── calib/car_configs/<车辆ID>/ # 100+ 车型标定 hardware_config.json/prototxt（随工程部署）
├── pipeline_workspace/         # 默认工作目录（W）：prepared 数据 / .pipeline / .upload / GT_HDMAP_V4 样例
├── run_gen_clip_batch.sh       # 批量切 clip（离线服务器）
├── run_gt_visualize_batch.sh   # 批量 generate_map_gt + batch_visualize_gt（.md 为使用说明）
├── run_merge_visualize_batch.sh# 批量 merge_clip_2 + visualize_lane_overlays（.md 为使用说明）
├── AGENTS.md / README.md / DEPLOY.md / 车道线标注.md / docs/标注项目结构.md  # 自带文档（部分过时）
└── requirements.txt
```

## 5. 十条关键架构事实（改代码前必知）

1. **标注 payload 是扁平结构**：顶层 `lane_instances / curb_instances / lane_group / curb_group`（`T/app.py` `_normalize_payload` L688）。自带 `AGENTS.md` 描述的 `lanes:{instances,groups}` 嵌套结构**已过时错误**，`docs/标注项目结构.md` 已修正；旧顶层键 `group/groups` 保存时自动迁移为 `lane_group` 并删除。
2. **流水线已无 db3 解析步骤**：`T/pipeline.py` 只有 downloading/[building]/clipping/done（两种情况步骤表 L41-53）；`AGENTS.md` 的 5 步（parsing/merging/cleaning）是旧版。db3 提取仅存于独立 CLI `T/prepare_data.py`。
3. **三类数据集一个服务**：clip（`LaneDataset`，clips_manifest.json）/ fullmap（`FullMapDataset`，`*_bev/full_*.json+png`，标注恒写 `{父目录名}.json`）/ ego_frame（`EgoFrameDataset`，GT_HDMAP_V4 单帧回放），由 `get_dataset_entry`（`T/app.py` L263）判定，`DatasetLRUCache` 缓存上限 10。
4. **双数据布局 new/legacy**：以 `ins_data_bev` 是否存在区分（`T/nnmap_adapter.py` `is_new_layout_root` L83）。新布局图层 ins_data_bev/localization_bev 对应位姿 ins_data/localization；历史布局 localization_bev/localization_v2_bev 仅改名展示（`T/app.py` `LAYER_FILES_BY_LAYOUT` L91、`POSE_SOURCE_BY_LAYOUT` L106）。图层决定读哪个 `{pose_source}_lanes.json` 变体。
5. **保存链路**：per-file RLock（`collaboration.lane_path_lock`）→ revision 乐观锁校验（冲突返回 409）→ `_normalize_payload` 严格属性校验 → `atomic_write_bytes`（temp+fsync+os.replace，chmod 0o666；挂载盘拒绝建临时文件时回退直写）。写变体时**双写**：`{pose_source}_lanes.json` + 镜像覆盖 `lanes.json`（顶层 `lane_source` 标记来源）。
6. **属性枚举按 kind 区分**（`T/app.py` L776-791）：lane class=dash/solid、subclass=deceleration/diversion/other；curb class=general/temporary、subclass=soft/hard；color=white/yellow/other；orientation=forward/reverse。**lane 与 curb 共享 instance_id 空间**（跨 kind 冲突检测）。Group 类型仅 double-line/split/merge。
7. **pipeline 每次重下重切**：`_step_download`（`T/pipeline.py` L392）无条件删除 `_BOS_DATA_SUBDIRS` 全部旧目录再下载（DEPLOY.md「缓存复用」描述与当前代码不符）；任务持久化 `W/.pipeline/tasks.json`，服务重启后未完成任务置 error，不跨进程恢复。
8. **clip 切分几何**：沿 aligned 轨迹累计里程切 200m×100m 窗口、重叠 10m（`gen_clip.py` L26-28；README 示例的 50m 非默认值）；窗口中心+切线方向建局部系；底图用 `cv2.remap` 仿射裁剪（`nnmap_adapter.crop_bev_clip` L770，规避 warpAffine 大平移黑块缺陷）；轨迹/帧位姿优先取全图元数据 `aligned_trajectory/source_frames` 保证与全图严格一致。
9. **融合只允许跨 clip**：`merge_clip_2.merge_lane_group`（L345）要求 source_clips 不相交；判据=语义类别一致 + 端点切线余弦≥0.95 + 近点重叠长度≥4m；20m 空间网格+AABB 快速拒绝；输出 0.3m 等距重采样；Group 经 source_keys 溯源重建（`merge_output_groups`）。
10. **坐标链与 GT 格式**：像素→aligned map→world→ego→相机（行向量约定），GT 用列向量 4×4 `global2ego`（`merge_clip_2.build_global2ego_matrix` L468 显式转换）。`generate_map_gt.py` 输出 GT_HDMAP_V3（ego 坐标、前方 [0,150]m 裁剪、按帧切段 piece_index）；下游 gt_push_prehandle 生成同构 **GT_HDMAP_V4**，`T/viewer_ego.py` 回放 V4。

## 6. 核心领域概念速览（详见 08-glossary.md）

- **clip**：沿行驶轨迹切出的 200m×100m BEV 标注单元，目录 `clip_0000/`，含底图 PNG + lanes.json。
- **BEV**：鸟瞰图（Bird's Eye View），0.10 m/px；rgb_bev（相机着色）/ mapillary_bev（语义着色）/ ins_data_bev / localization_bev（位姿来源命名）。
- **aligned map**：以轨迹首帧为原点、首帧航向对齐的米制全局坐标系；world 为其平移旋转还原的绝对系。
- **地图 GT（GT_HDMAP_V3/V4）**：每帧一个 JSON，车道线/路沿已投影到该帧 ego 车体系并裁剪前方范围。
- **Group**：车道线关系标注（double-line 双线 / split 分叉 / merge 合流）。
- **pose_source**：切分位姿来源（ins_data / localization / localization_v2），决定底图与标注变体文件。
- **fullmap（全景）**：整幅 BEV 大图标注模式，无 clip 切分，标注文件 `{collect 根名}.json`。

## 7. 与其他项目的关系（详见 [06-data-flows.md](06-data-flows.md) 与 ../CROSS-PROJECT-MAP.md）

- **上游**：采集链路（adc-data-collection）产出的数据经 BOS 分发（`bos:/<bucket>/.../collect-<车辆>-<时间窗>/`）；本工具 `T/nnmap_adapter.py` 下载。
- **下游**：标注结果经 `T/upload.py` 推回 BOS（clips_200x100 整目录或全景单 JSON）→ **gt_push_prehandle** 的 `lane_bev_2d` 模块下载 clips/全图 JSON，`map_gt_per_frame.split_full_map_to_frames` 生成 GT_HDMAP_V4 并推送产线（其 `gt_push_prehandle/lane_bev_2d/clip_splitter.py` 显式参考本仓库 `gen_clip.py`）。
- **旁路**：pipeline-platform 通过 `gt_push_prehandle/component.py` 平台组件触发推送流水线（见 gt_push_prehandle/功能说明.md）；与本仓库**无直接代码耦合**。
- **标定**：`calib/car_configs/` 与采集车硬件配置同源（车型命名 `<大类>_<车型>_<ID>`，如 E2507_2809）。