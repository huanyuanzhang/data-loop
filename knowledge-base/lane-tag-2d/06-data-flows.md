# 06 — 数据流：来源与去向（lane-tag-2d）

> 路径约定见 [AGENT.md](AGENT.md)。本项目无数据库/MQ，数据载体 = **本地文件目录 + 百度 BOS 对象存储**。

## 1. 端到端数据流全景

```mermaid
flowchart LR
    subgraph 采集上游
        COL["采集车数据<br/>(adc-data-collection 链路)"]
    end
    subgraph BOS["百度 BOS"]
        B1["bos:/bucket/.../collect-车辆-时间窗/<br/>frames/calibration/相机/位姿/lidar<br/>(可选 *_bev 全图)"]
        B2["标注结果前缀<br/>prefix/用户prefix/数据集名/<br/>clips_200x100/ 或 数据集名.json"]
        B3["产线目标 BOS<br/>(gt_push_prehandle Step13 推送)"]
    end
    subgraph 本工具["lane-tag-2d"]
        DL["nnmap_adapter 下载"]
        PREP["prepared/{name}/<br/>BEV 全图 + clips_200x100"]
        LABEL["Web 标注 lanes.json"]
        MERGE["merge_clip_2 → merged_lanes.json"]
        GT["generate_map_gt → GT_HDMAP_V3"]
        UP["upload.py 上传"]
    end
    subgraph 下游
        GTP["gt_push_prehandle/lane_bev_2d<br/>Step2 下载 clips_200x100 或全图 JSON<br/>→ map_gt_per_frame 生成 GT_HDMAP_V4<br/>→ Step13 推送(排除 GT_OBJECT_V2)"]
        PP["pipeline-platform<br/>component.py 平台组件触发 run_pipeline"]
        TRAIN["产线训练/真值消费"]
    end
    COL --> B1 --> DL --> PREP --> LABEL --> MERGE --> GT
    LABEL --> UP --> B2 --> GTP --> B3 --> TRAIN
    PP -.CSV 任务/触发.-> GTP
    GT -.格式对齐(代码无直连).-> GTP
```

## 2. 数据来源（入站）

### 2.1 BOS 采集数据（主来源）

- 入口：`/api/pipeline/submit` 的 `bos_path`（`bos:/<bucket>/<prefix>/collect-xxx/`）；凭证环境变量 `BOS_AK/BOS_SK/BOS_ENDPOINT`（`nnmap_adapter._create_bos_client` L151，**仓库无硬编码密钥**）。
- 两种情况（`inspect_bos_dataset` L235）：
  - **mode=1**：BOS 已含 BEV 全图目录（ins_data_bev/localization_bev/localization_v2_bev 任一）→ 下载 `SUBDIRS_WITH_BEV`（L48）：calibration、front_wide_camera、三套 *_bev、ins_data、localization、localization_v2、frames。
  - **mode=2**：仅原始数据 → 下载 `SUBDIRS_RAW`（L61）：front_long_lidar、frames、calibration、front_wide_camera、ins_data、localization、localization_v2，本地生成两套全图。
- 下载语义：只下载实际存在的子目录；`frames/` 缺失致命；同大小文件跳过（但 `_step_download` 先删旧目录，实际每次重下）。
- 数据内容：frames/\<ts\>.json（sensors 引用）、位姿 JSON、相机 JPG、lidar PCD、标定 hardware_config.json。

### 2.2 本地已有数据集（离线 CLI）

`gen_clip.py --root` 直接吃本地目录（frames/ + meta.json + 位姿 + lidar + 相机）；`run_gen_clip_batch.sh` 批量扫描（有效数据集=含 frames/+meta.json）。历史 db3 包经 `T/prepare_data.py` 提取为同构目录（现行 Web 流水线不再走 db3）。

### 2.3 标定来源

- 数据集自带 `calibration/hardware_config.json` 优先；
- 工程 `calib/car_configs/<车辆ID>/` 随部署提供（`--calib-dir`），车型命名与采集车一致（E2507_2809 等）；
- 解析链 `bev_mapping.resolve_camera_projection`（L1333）：hardware_config → meta.json。

### 2.4 预标注（dataset GT）

`bev_mapping.load_dataset_gt_lanelines`（L719）可读取数据集已有车道线真值参与建图聚合（`build_complete_map_data` L2476 调 `dataset_gt_lane_aggregator.merge_overlapping_lane_instances`），gen_clip 切分时写入 lanes.json 作为初始标注。

## 3. 数据去向（出站）

### 3.1 本地落盘（工具内闭环）

| 产物 | 位置 | 生成方 |
|---|---|---|
| BEV 全图 + 元数据 | `prepared/{name}/<stem>_bev/full_<stem>.png/.json` | nnmap_adapter.build_bev_full_maps / gen_clip |
| clip 底图 + 空标注 | `prepared/{name}/clips_200x100/clip_xxxx/` | run_gen_bev_clips / gen_clip |
| 人工标注 | 同上 `{pose_source}_lanes.json` + `lanes.json` | Web 保存（流 2） |
| 全景标注 | `<stem>_bev/{collect根名}.json` | FullMapDataset.save_clip |
| 融合地图 | `clips_200x100/merged_lanes.json` | merge_clip_2 |
| 单帧真值 | `GT_HDMAP_V3/`（本工具）/ `GT_HDMAP_V4/`（下游生成，样例在 W/） | generate_map_gt / gt_push_prehandle |
| 质检视频 | `<数据集名>.mp4` | batch_visualize_gt + ffmpeg |
| 回放缓存 | `clips_200x100/viewer_frames/`、`<根>/cache/` | viewer / viewer_ego（上传时排除） |
| 任务状态/日志 | `W/.pipeline/`、`W/.upload/` | PipelineManager / UploadManager |

### 3.2 BOS 上传（标注交付，`T/upload.py`）

- key 组装：`{bos_prefix}/{用户prefix}/{数据集名}/{rel_key}`（`build_key_prefix` L169；docstring 示例前缀形如 `send_label/xxx/pre_A/collect-001`）。
- 三种 typed 内容（`upload_config.json` 决定）：
  - `clip`：clips_200x100 整目录（保留结构，排除 viewer_frames/cache）；
  - `ins_data` / `localization`：仅 `{ins_data_bev|localization_bev}/{父目录名}.json`，扁平 key=`{父目录名}.json`（同前缀两类型互相覆盖属预期，日志告警留痕）。
- `raw` 模式：任意目录原样上传。
- 重试：单文件 3 次指数退避（1s/2s/4s）；任务级 3 路并行避免挤占下载带宽。

### 3.3 与 gt_push_prehandle 的集成（已证实）

下游仓库 `gt_push_prehandle` 的 **lane_bev_2d** 业务模块消费本工具产物（证据均在该仓库）：

1. **触发**：pipeline-platform 平台组件 `gt_push_prehandle/component.py` → `gt_push_prehandle/common/runner.py` `run_pipeline()`（`gt_push_prehandle/功能说明.md` L218）；CSV 任务行 `project=lane_bev_2d` 路由到本模块，`gt_path` 列指向本工具上传的标注前缀。
2. **GT 下载（Step 2）**：优先 `gt_path/clips_200x100` → 本地 `clip_dir/clips_200x100/`（`gt_push_prehandle/common/runner.py` L945-980）；不存在时回退下载 `gt_path/{clip_name}.json`（即本工具全景标注单文件）。
3. **全图→单帧**：`gt_push_prehandle/lane_bev_2d/map_gt_per_frame.py` `split_full_map_to_frames` 从全图 JSON 生成 `GT_HDMAP_V4`（坐标链：像素→aligned_map→ego→前方 [0,150]m 裁剪，横向 ±20m 可配；docstring 明确「输出格式对齐 generate_map_gt.py」）；`gt_push_prehandle/lane_bev_2d/clip_splitter.py` docstring 明确「切分逻辑参考 lane-tag-2d/gen_clip.py」（200/100/10m 常量一致）。
4. **BEV 全图优先级**：localization_v2_bev > localization_bev > ins_data_bev（`gt_push_prehandle/lane_bev_2d/converter.py` docstring）。
5. **推送（Step 3/13）**：clip_addr 模式下 clips_200x100 原名推回源 BOS；最终推送排除 GT_OBJECT_V2；不下载/不绑定 GT 到 frames（与 three_d_fusion 的差异）。

> 结论：**lane-tag-2d 与 gt_push_prehandle 通过 BOS 文件契约集成（clips_200x100 目录 / 全图 {数据集名}.json / GT_HDMAP 格式），无直接代码调用**；与 pipeline-platform 亦无直接耦合（经 gt_push_prehandle 间接关联）。

### 3.4 与数据闭环其他项目的关系

- **adc-data-collection / adc-data-management**：采集与数据管理上游产生 collect 数据并分发到 BOS（本工具只消费 BOS 目录，不调用其接口）。
- **adc-data-mining**：clip 标签中枢；本工具产物（车道线 GT）属于其「地图 GT」类真值的生产工具之一，二者无直接接口（mining 侧 gt_path 字段可指向此类产物，见 adc-data-mining 知识库 ClipDetailFetcher.fillGtPath）。
- **cloud_viewer_item/clip-viewer**：clip 可视化前端，与本工具 viewer 回放属同类质检能力，无代码共享。

## 4. 数据生命周期与幂等

| 环节 | 幂等/缓存语义 |
|---|---|
| pipeline 下载 | 每次删旧重下（`_BOS_DATA_SUBDIRS`）；下载器本身支持同大小跳过 |
| clip 切分 | 确定性几何（同轨迹同窗口），重跑结果一致 |
| 标注保存 | revision 单调递增；冲突 409 不覆盖 |
| merge/GT | 纯函数式重算；GT 已存在需 --overwrite |
| viewer | index.json 版本戳缓存，force 重渲染 |
| upload | 执行时重建 plan（以最新文件为准）；BOS put 覆盖写 |
| 下游推送 | gt_push_prehandle Step 0 已推送校验（parse/{date}/{project}/{clip}.json push_verify.passed） |