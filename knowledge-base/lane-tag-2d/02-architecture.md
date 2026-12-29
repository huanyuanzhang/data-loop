# 02 — 工具链架构（lane-tag-2d）

> 路径约定见 [AGENT.md](AGENT.md)。本项目无分层微服务架构，架构核心是「**一个 Web 服务 + 一条数据流水线 + 一组可独立运行的几何处理脚本**」。

## 1. 全景架构图

```mermaid
flowchart TB
    subgraph BOS["百度 BOS（对象存储）"]
        RAW["采集数据 collect-xxx/<br/>frames/calibration/相机/位姿/lidar<br/>(可选已有 *_bev 全图)"]
        UP["标注结果<br/>clips_200x100/ 或 全图{collect名}.json"]
    end

    subgraph SVC["Web 服务 T/app.py（ThreadingHTTPServer，单进程）"]
        DM["DatasetManager<br/>LaneDataset / FullMapDataset / EgoFrameDataset<br/>+ DatasetLRUCache(10)"]
        PM["PipelineManager (T/pipeline.py)<br/>线程池 8"]
        UM["UploadManager (T/upload.py)<br/>线程池 3"]
        VM["ViewerManager (T/viewer.py)<br/>EgoViewerManager (T/viewer_ego.py)"]
        CO["collaboration.py<br/>revision 乐观锁 + 文件锁 + Presence"]
        FE["前端 S/<br/>index.html+app.js 标注<br/>pipeline / upload / viewer.js"]
    end

    subgraph ADAPT["适配层 T/nnmap_adapter.py"]
        INSPECT["inspect_bos_dataset<br/>情况1/2 判定"]
        DL["download_dataset_from_bos"]
        BUILD["build_bev_full_maps<br/>(情况2: ins+loc 两套全图)"]
        CLIP["run_gen_bev_clips<br/>→ _gen_clips_for_source<br/>build_clip_windows + crop_bev_clip"]
    end

    subgraph CLI["独立 CLI 脚本（可离线运行）"]
        GEN["gen_clip.py<br/>点云叠帧建图+切clip"]
        BEV["bev_mapping.py<br/>BEV/位姿/相机投影核心库"]
        MC2["merge_clip_2.py<br/>跨clip几何融合"]
        GT["generate_map_gt.py<br/>GT_HDMAP_V3 单帧真值"]
        VIS["visualize_* / batch_visualize_gt.py<br/>质检可视化"]
        AGG["dataset_gt_lane_aggregator.py<br/>聚合去重纯函数"]
    end

    subgraph DOWN["下游（其他仓库）"]
        GTP["gt_push_prehandle/lane_bev_2d<br/>下载 clips/全图JSON → GT_HDMAP_V4 → 推送产线"]
        PP["pipeline-platform<br/>(经 gt_push_prehandle component.py 触发)"]
    end

    RAW -->|BOS_AK/SK| DL
    INSPECT --> DL --> BUILD --> CLIP
    PM --> INSPECT
    CLIP -->|clips_200x100| DM
    FE <-->|HTTP API| DM
    DM --> CO
    FE --> PM & UM & VM
    UM -->|upload_plan_files| UP
    UP --> GTP
    PP -.触发.-> GTP
    DM -->|lanes.json| MC2 --> GT --> VIS
    VM -->|复用 merge_lanes| MC2
    GEN --> BEV
    GEN --> AGG
    MC2 -.->|旧版 merge_clip.py 复用| AGG
    BUILD --> BEV & GEN
    CLIP --> GEN
    GT -.->|格式对齐| GTP
```

## 2. Web 服务内部结构（`T/app.py`）

无框架，路由为 `do_GET`（L1328）/`do_POST`（L1455）中的 if-elif 链；依赖通过 `build_handler`（L1664）把 5 个 manager 绑定为 Handler 类属性：

| 组件 | 位置 | 职责 |
|---|---|---|
| `DatasetManager` | L1077 | 数据集打开/切换/LRU 缓存；`save_clip_with_revision`（L1185）统一保存入口 |
| `LaneDataset` | L443 | clip 数据集：manifest 解析、布局判定、图层回退链、变体 lanes.json 读写、`_normalize_payload` 校验 |
| `FullMapDataset` | L842 | 全景数据集：包装成「仅 1 个 clip（id=0）」，标注恒写 `{父目录名}.json`，复用父类校验/原子写 |
| `EgoFrameDataset` | L1036 | 单帧标注数据集占位（GT_HDMAP_V4），clips 恒空，仅供回放 |
| `DatasetLRUCache` | L46 | OrderedDict + RLock，上限 10，逐出时清相机图缓存 |
| `LaneLabelHandler` | L1271 | 全部 API；错误映射：ConflictError→409、PermissionError→403、其余→400 |
| `PipelineManager` | `T/pipeline.py` L110 | 任务状态机 + 线程池 + tasks.json 持久化 |
| `UploadManager` | `T/upload.py` L316 | 上传计划（纯函数层）+ 任务编排 + 重试 |
| `ViewerManager` / `EgoViewerManager` | `T/viewer.py` / `T/viewer_ego.py` | 回放帧序列异步渲染与缓存 |
| `PresenceStore` / 锁 | `T/collaboration.py` | 在线编辑者（内存态 TTL 90s）、per-file RLock、revision 断言 |

**线程安全约定**：共享状态（DatasetManager._lock、各 Manager._lock、lane_path_lock、PRESENCE._lock）均有锁；ThreadingHTTPServer 每请求一线程。

## 3. 三类数据集与双数据布局

### 3.1 数据集类型判定（`get_dataset_entry` L263）

| 类型 | 判定条件 | 标注文件 | 用途 |
|---|---|---|---|
| clip | 目录（或其 clips_200x100 子目录）含 `clips_manifest.json` | `clip_xxxx/{pose_source}_lanes.json` + `lanes.json` 镜像 | 主标注模式 |
| fullmap | 目录含 `full_*.json` 且同名 `full_*.png` | `{全景目录}/{父目录名}.json` | 整幅 BEV 大图标注（天然连续，无需融合） |
| ego_frame | 目录含 `GT_HDMAP_V4/` 子目录 | 只读（每帧 ego JSON） | 单帧标注回放 |

全景目录**不进子数据集下拉**（`discover_lane_datasets` L306 / `_attach_presence` L1133 过滤），clip/全景切换统一由「底图图层」下拉控制。

### 3.2 双布局（new / legacy）

判定：manifest `bev_sources` 含 `ins_data_bev`，或 clip 目录存在 `ins_data_bev.png`（`LaneDataset._detect_layout` L467；适配层 `is_new_layout_root` L83）。

| 展示图层 | new 布局文件 / 位姿 | legacy 布局文件 / 位姿 |
|---|---|---|
| ins_data_bev | ins_data_bev.png / ins_data | localization_bev.png（回退 rgb_bev.png）/ localization |
| localization_bev | localization_bev.png / localization | localization_v2_bev.png（回退 localization_bev.png）/ localization_v2 |

证据：`T/app.py` `LAYER_FILES_BY_LAYOUT` L91、`POSE_SOURCE_BY_LAYOUT` L106、`LEGACY_SOURCE_TO_LAYER` L111。**图层→位姿来源→标注变体文件**三者联动：切换底图即切换读写 `{pose_source}_lanes.json`。

## 4. 流水线两种情况（`T/pipeline.py`）

```mermaid
flowchart LR
    SUBMIT["POST /api/pipeline/submit<br/>bos_path"] --> CACHE{"local_dataset_mode<br/>本地已缓存?"}
    CACHE -->|否| INSPECT["inspect_bos_dataset<br/>列举 BOS 一级子目录"]
    CACHE -->|是| RUN
    INSPECT --> MODE{"含 *_bev 全图目录?"}
    MODE -->|是 mode=1| RUN["_run_task"]
    MODE -->|否 mode=2| RUN
    RUN --> D["downloading<br/>删旧目录+并行下载"]
    D -->|mode=2| B["building<br/>build_bev_full_maps<br/>ins+loc_output 两套全图"]
    D -->|mode=1| C
    B --> C["clipping<br/>run_gen_bev_clips<br/>两套来源分别切分"]
    C --> DONE["done<br/>output_dir=prepared/{name}"]
```

- 步骤表：`STEPS_WITH_BEV`（L41，下载 55%/切分 40%/完成 5%）与 `STEPS_RAW`（L48，30%/40%/25%/5%）；下载步骤探测出 mode=2 时动态切换步骤表（L307）。
- 下载清单：`SUBDIRS_WITH_BEV` / `SUBDIRS_RAW`（`T/nnmap_adapter.py` L48/L61），只下载实际存在的子目录；`frames/` 缺失为致命错误（L389）。
- **每次重下重切**：`_step_download` 先无条件删除 `_BOS_DATA_SUBDIRS`（含 clips_200x100、GT_HDMAP_V3）再下载（L401-408）。
- 容错：单套全图/单来源切分失败仅告警跳过；两套全失败才报错（`build_bev_full_maps` L1008、`run_gen_bev_clips` L1246）。

## 5. 几何处理脚本依赖关系

```mermaid
flowchart BT
    bev["bev_mapping.py<br/>（核心库：位姿/点云/投影/mapillary）"]
    agg["dataset_gt_lane_aggregator.py<br/>merge_overlapping_lane_instances"]
    gen["gen_clip.py<br/>build_clip_windows/render_*"]
    mc1["merge_clip.py（旧版）<br/>clip_pixels_to_aligned"]
    mc2["merge_clip_2.py（推荐）<br/>load_lanes/merge_lanes/build_frame_global2ego_records"]
    gt["generate_map_gt.py"]
    vis["visualize_gt_hdmap_v3.py<br/>project_ego_points/split_continuous_segments"]
    app["T/app.py"]
    adapter["T/nnmap_adapter.py"]
    viewer["T/viewer.py + viewer_fullmap.py"]
    ego["T/viewer_ego.py"]

    gen --> bev & agg
    mc1 --> agg
    adapter -->|动态 import| gen & bev
    app --> bev & mc1 & vis
    viewer --> mc2 & vis
    ego --> vis & viewer
    gt -->|读 merged JSON| mc2
```

关键复用点（函数级）：
- `T/app.py` L37 导入 `merge_clip.clip_pixels_to_aligned` 做投影预览的像素→aligned 换算；L38 导入 `visualize_gt_hdmap_v3.split_continuous_segments` 切飞线。
- `T/nnmap_adapter.py` 通过 `get_gen_clip`/`get_bev_mapping`（L111/L121）**动态 import** 根目录模块（sys.path 注入项目根）。
- `T/viewer.py` `build_merged_payload`（L177）程序化复用 `merge_clip_2.load_lanes/merge_lanes/merge_output_groups/build_frame_global2ego_records`，不落盘 merged JSON；`MERGE_DEFAULTS`（L50）与 merge_clip_2 CLI 默认值一致。
- `bev_mapping.build_complete_map_data`（L2414）内部调用 `dataset_gt_lane_aggregator.merge_overlapping_lane_instances` 聚合预标注车道线（L2476）。
- `T/viewer/merge_clip_2.py`（930 行）是根目录版的**增强实验副本**（多了端点桥接 fallback、重叠区只保留后 clip 点），主链路未引用，勿混淆。

## 6. 架构约束与注意事项

1. **单机内存态**：Presence、任务线程池、LRU 缓存均不跨进程；服务重启 running 任务置 error（pipeline/upload/viewer 同语义）。
2. **写盘只写真实数据目录**：保存失败多因写权限；`atomic_write_bytes` 对拒绝建临时文件的挂载盘回退直写（`T/app.py` L165-171）。
3. **路径安全**：`resolve_within`（L134）限制解析路径不得越出允许根；manifest root 失效自动回退 clips 父目录（L453-457）。
4. **请求体上限** 16MB（`MAX_JSON_BODY_BYTES` L42）；文件流式输出 1MB chunk。
5. **viewer 帧缓存带版本戳**：index.json `VIEWER_INDEX_VERSION=3`，URL 携带 generated_at，可 immutable 长缓存；旧版本缓存自动失效重渲染。
6. **上传排除派生缓存**：`EXCLUDED_DIR_NAMES={'viewer_frames','cache'}`（`T/upload.py` L49）。