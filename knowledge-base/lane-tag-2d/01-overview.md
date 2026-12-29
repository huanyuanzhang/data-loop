# 01 — 项目总览（lane-tag-2d）

> 路径约定见 [AGENT.md](AGENT.md)：项目根 `/Users/deepway/self-test/data-loop/lane-tag-2d`，`T`=lane_label_tool，`S`=lane_label_tool/static，`W`=pipeline_workspace。

## 1. 定位

lane-tag-2d 是数据闭环中的 **2D 车道线标注 / 地图 GT 生成工具链**，覆盖完整链路：

```
BOS 采集数据 → BEV 全图 → clip 切分 → Web 标注(lane/curb) → 跨 clip 融合
→ 全局地图(merged_lanes) → 单帧 ego 真值(GT_HDMAP_V3/V4) → 可视化质检 → 上传 BOS
```

工程曾用名 `4dlabel_data_tools`（README.md 标题「4D Label 数据工具 v4.1」）、`lane_tag_3d`（DEPLOY.md）。两种使用形态：

1. **Web 服务**（`T/app.py`）：单进程同时提供标注页 `/`、流水线页 `/pipeline`、上传页 `/upload`、回放 viewer API。
2. **独立 CLI 脚本**：gen_clip / merge_clip_2 / generate_map_gt / 可视化 / 批量 shell，可脱离 Web 服务在离线服务器运行。

## 2. 技术栈与依赖

| 层 | 技术 | 证据 |
|---|---|---|
| Web 后端 | Python 标准库 `http.server.ThreadingHTTPServer`，无框架，if-elif 路由 | `T/app.py` L13、`do_GET` L1328 / `do_POST` L1455 |
| 前端 | 原生 HTML/CSS/JS，无构建工具，改完刷新即生效 | `S/index.html`、`S/app.js`（4907 行） |
| 数值/图像 | numpy、opencv-python、scipy | `requirements.txt` |
| 对象存储 | bce-python-sdk（百度 BOS） | `T/nnmap_adapter.py` `_create_bos_client` L151 |
| db3 解析 | rosbags、apsw、lz4、ruamel.yaml、protobuf（仅 prepare_data.py） | `T/prepare_data.py` |
| 地理坐标 | pyproj（经纬度→局部坐标） | `bev_mapping.py` `latlon_to_local` L171 |
| 视频合成 | ffmpeg（外部命令，batch_visualize_gt.py 调用） | `batch_visualize_gt.py` |
| 并发 | ThreadPoolExecutor：pipeline 8 / upload 3 / BOS 下载 8 / viewer 帧级 min(8,CPU) | `T/pipeline.py` L113、`T/upload.py` L319、`T/viewer.py` |
| 协同 | revision 乐观锁 + per-file RLock + PresenceStore 心跳（TTL 90s，轮询 30s） | `T/collaboration.py` L11-12 |

`requirements.txt` 全量：numpy>=1.24、opencv-python>=4.8、rosbags>=0.11、tqdm>=4.60、apsw>=3.40、lz4>=4.0、ruamel.yaml>=0.18、bce-python-sdk>=0.9、scipy>=1.10、pyproj>=3.4、pyyaml>=6.0、protobuf>=4.0、matplotlib>=3.5。

环境验证（DEPLOY.md）：`python3 -c "import cv2, numpy, scipy; from baidubce.services.bos.bos_client import BosClient; print('ok')"`

## 3. 目录结构（源码视角）

```
lane-tag-2d/
├── T/                          # Web 服务（详见 02-architecture.md 模块表）
│   ├── app.py                  # 服务入口 + 三类数据集 + 全部 API
│   ├── pipeline.py / nnmap_adapter.py / upload.py
│   ├── collaboration.py / viewer.py / viewer_ego.py / viewer_fullmap.py
│   ├── prepare_data.py         # db3 提取（独立 CLI，现行 pipeline 不调用）
│   ├── app-bak.py              # 历史备份，不参与运行
│   ├── static/                 # index.html/app.js、pipeline.html/pipeline.js、
│   │                           # upload.html/upload.js、viewer.js、styles.css
│   └── viewer/                 # merge_clip_2.py 增强副本（端点桥接 fallback）、
│                               # visualize_gt_hdmap_v3.py 副本（实验性，非主链路）
├── bev_mapping.py              # BEV 建图核心库（2638 行，115 个函数）
├── gen_clip.py                 # 点云叠帧 + 全图 + clip 切分 CLI
├── merge_clip.py / merge_clip_2.py / dataset_gt_lane_aggregator.py
├── generate_map_gt.py          # GT_HDMAP_V3 生成
├── visualize_lane_overlays.py / visualize_gt_hdmap_v3.py / batch_visualize_gt.py
├── sync_lanes_to_v2.py / backfill_source_frames.py / test_pipeline.py
├── mapillary_class_id_to_label_color.json
├── utils/down_bos.py / utils/densify_points.py
├── calib/car_configs/<车辆ID>/hardware_config.json(.prototxt)   # 100+ 车型
├── W/                          # 数据工作目录（详见 07-config-deploy.md）
├── docs/标注项目结构.md         # 前端结构与 payload 扁平格式权威说明
├── AGENTS.md / README.md / DEPLOY.md / 车道线标注.md / 新文件1.txt
├── run_gen_clip_batch.sh / run_gt_visualize_batch.sh(.md) / run_merge_visualize_batch.sh(.md)
└── requirements.txt
```

> 注意：`新文件1.txt` 与 `docs/标注项目结构.md` 内容基本重复；`AGENTS.md` 的 pipeline 5 步与嵌套 payload 描述已过时（以 `T/pipeline.py`、`T/app.py` 实际代码为准）。

## 4. 启动与运行方式

### 4.1 Web 服务（主入口）

```bash
pip install -r requirements.txt
export BOS_AK="<占位符>" BOS_SK="<占位符>" BOS_ENDPOINT="bj.bcebos.com"
python3 lane_label_tool/app.py --host 0.0.0.0 --port 8765 \
  --work-dir ./pipeline_workspace --calib-dir ./calib --workers 8
```

| 参数 | 默认 | 说明（`T/app.py` `main` L1677） |
|---|---|---|
| `--host` | 127.0.0.1 | 监听地址 |
| `--port` | 8765 | 监听端口 |
| `--dataset-root` | 无 | 启动即加载的数据集目录 |
| `--work-dir` | `<cwd>/pipeline_workspace` | pipeline/upload 工作目录 |
| `--calib-dir` | `<项目根>/calib` | 标定根目录 |
| `--workers` | 8 | pipeline 并行任务数 |
| `--viewer-workers` | 0（=min(8,CPU)） | viewer 帧渲染并行数 |

页面：`/` 标注、`/pipeline` 流水线、`/upload` 上传。前端改动刷新即可，后端改动需重启。

### 4.2 独立 CLI（标准四步工作流，README.md）

```bash
# Step1 切 clip（本地已有数据集：frames/ + localization/ + front_wide_camera/ + lidar）
python3 gen_clip.py --root /path/to/dataset --outdir /path/to/dataset/clips_200x100 \
  --pose-source localization --lidar-deskew --workers 8

# Step2 Web 标注（见 4.1）

# Step3 融合
python3 merge_clip_2.py --clips-dir /path/to/clips_200x100 \
  --out /path/to/clips_200x100/merged_lanes.json --render-target rgb_bev

# Step4 单帧真值
python3 generate_map_gt.py --clips-dir /path/to/clips_200x100 \
  --merged-json /path/to/clips_200x100/merged_lanes.json \
  --outdir /path/to/dataset/GT_HDMAP_V3 --target both --overwrite
```

### 4.3 其余脚本速查（完整参数见 [04-api.md](04-api.md)）

| 脚本 | 运行方式 | 用途 |
|---|---|---|
| `bev_mapping.py` | `python3 bev_mapping.py --root <数据集> --outdir <输出>` | 独立 BEV 建图（不切 clip），支持 --render-image-bev / --export-dense-lidar |
| `merge_clip.py` | `--clips-dir --out [--overlap-threshold 0.6]` | 旧版融合（仅 lane），推荐用 merge_clip_2 |
| `visualize_lane_overlays.py` | `clip|merged` 子命令 | clip/全图标注叠加 PNG |
| `visualize_gt_hdmap_v3.py` | `clip|merged|gt_hdmap|single_gt` 子命令 | 全功能可视化（含前视投影） |
| `batch_visualize_gt.py` | `--dataset-root <含 GT_HDMAP_V3>` | 逐帧渲染→ffmpeg MP4 |
| `T/prepare_data.py` | `--input bag.db3 --output ./prepared` | db3→frames/localization/传感器目录 |
| `sync_lanes_to_v2.py` | `[--root W/prepared] [--dry-run]` | localization 标注同步到 v2（硬编码数据集清单） |
| `backfill_source_frames.py` | `--root <prepared> [--dry-run]` | 回填 source_frames 缺失字段 |
| `test_pipeline.py` | `<本地数据集目录> [--skip-clips]` | pipeline 冒烟测试 |
| `utils/down_bos.py` | `bos:/bucket/prefix [-o 输出目录]` | 独立 BOS 下载（默认落 lane_label_tool/down_origin） |
| `utils/densify_points.py` | `[root_dir]` | 全景标注 points_image 等距插点（1m 间距/1.6m 阈值） |
| `run_gen_clip_batch.sh` | `[ROOT_DIR] [成功日志] [失败日志]` | 批量切 clip（env：PYTHON_BIN/WORKERS/DATASET_FILTER） |
| `run_gt_visualize_batch.sh` | `[--force] <list.txt>` | 批量 GT 生成+视频（env：PARALLEL/FPS/CRF） |
| `run_merge_visualize_batch.sh` | `[--force] <list.txt>` | 批量融合+可视化（env：VIEW_STEM） |

## 5. 数据集目录约定（运行时数据，非源码）

```
<数据集根 collect-xxx>/
├── frames/<ts>.json            # 统一帧 JSON（sensors 引用各传感器文件）
├── calibration/hardware_config.json
├── front_wide_camera/*.jpg
├── ins_data/ | localization/ | localization_v2/   # 位姿 JSON（随布局）
├── ins_data_bev/ | localization_bev/ | localization_v2_bev/
│   ├── full_<stem>.png         # BEV 全图
│   └── full_<stem>.json        # 全图元数据（canvas/aligned_map_to_world/轨迹/source_frames）
├── clips_200x100/
│   ├── clips_manifest.json
│   ├── clip_0000/{<source>_bev.png, <source>_lanes.json, lanes.json}
│   ├── merged_lanes.json       # merge_clip_2 输出
│   └── viewer_frames/          # 回放帧缓存（上传时排除）
├── GT_HDMAP_V3/ | GT_HDMAP_V4/ # 单帧真值 + manifest.json
├── cache/                      # 单帧回放缓存（上传时排除）
└── upload_config.json          # 上传类型配置（data_type）
```