# 04 — 入口清单：HTTP API / CLI 脚本 / 界面功能（lane-tag-2d）

> 路径约定见 [AGENT.md](AGENT.md)。HTTP 路由权威来源：`T/app.py` `do_GET`（L1328）/`do_POST`（L1455）；静态页映射 `STATIC_FILES`（L115）。

## 1. HTTP API 全清单

通用约定：
- 查询参数 `?dataset=<数据集根 URL 编码>` 指定数据集（多数据集并行编辑）；`?pose_source=<来源>` 指定标注变体。
- POST body 为 JSON，上限 16MB；错误统一 `{"error": "..."}`，revision 冲突 409 附 `expected_revision/current_revision`。
- 无鉴权（内网工具），多人协同靠 revision 乐观锁 + presence。

### 1.1 页面与静态文件（GET）

| 路径 | 文件 | 用途 |
|---|---|---|
| `/`、`/index.html` | `S/index.html` + `S/app.js` | 标注页（Lane Studio） |
| `/pipeline`、`/pipeline.html` | `S/pipeline.html` + `S/pipeline.js` | 流水线管理页 |
| `/upload`、`/upload.html` | `S/upload.html` + `S/upload.js` | 上传管理页 |
| `/styles.css` `/app.js` `/viewer.js` `/pipeline.js` `/upload.js` | `S/` 同名文件 | 静态资源 |

### 1.2 数据集与标注

| API | 方法 | 参数 | 作用 |
|---|---|---|---|
| `/api/dataset` | GET | — | 当前数据集根路径 |
| `/api/manifest` | GET | — | 数据集 manifest（clips/layers/layout/fullmap_layers/presence/available_datasets） |
| `/api/dataset/open` | POST | `{root, selected_dataset_root?}` | 打开根路径，扫描子数据集（`DatasetManager.open` L1208） |
| `/api/dataset/select` | POST | `{dataset_root}` | 切换子数据集（L1236） |
| `/api/clip/{id}` | GET | `?dataset&pose_source` | 加载标注 payload（含 revision/clip_meta/available_layers） |
| `/api/clip/{id}/save` | POST | `?dataset&pose_source`；body `{expected_revision(必填), payload}` | 保存（乐观锁+校验+原子写+变体双写），返回 `{ok, payload}` |
| `/api/image/{id}/{layer}` | GET | `?dataset` | BEV 底图 PNG；layer∈ins_data_bev/localization_bev（兼容 rgb_bev/mapillary_bev/localization_v2_bev），按布局回退链解析 |
| `/api/projection/{id}` | GET/POST | GET `?dataset`；POST body `{payload?, highlighted_refs?:["lane:3","curb:1"]}` | 首帧相机投影预览 PNG（POST 可带未保存 payload 与高亮对象） |

### 1.3 多人协同

| API | 方法 | 参数 | 作用 |
|---|---|---|---|
| `/api/presence` | GET | `?dataset` | 当前数据集在线编辑者（TTL 90s） |
| `/api/presence/heartbeat` | POST | `{dataset_root, session_id, display_name}` | 心跳续期 |
| `/api/presence/leave` | POST | `{session_id}` | 离开 |

### 1.4 流水线（PipelineManager）

| API | 方法 | 参数 | 作用 |
|---|---|---|---|
| `/api/pipeline/submit` | POST | `{bos_path}` | 提交任务；本地已缓存跳过 BOS 探测，否则先 `inspect_bos_dataset` 校验（L1486-1504） |
| `/api/pipeline/list` | GET | — | 任务列表 |
| `/api/pipeline/status/{id}` | GET | — | 单任务状态（status/progress/message/error/output_dir/clip_count） |
| `/api/pipeline/log/{id}` | GET | — | 任务日志文本 |
| `/api/pipeline/cancel/{id}` | POST | — | 取消（置 cancelled，下载/切分检查点响应） |

### 1.5 上传（UploadManager）

| API | 方法 | 参数 | 作用 |
|---|---|---|---|
| `/api/upload-config` | POST | `{data_type}` ∈ clip/ins_data/localization | 写 `upload_config.json` 到数据集根（全景写 source_root） |
| `/api/upload/submit` | POST | `{bos_addr, prefix?, local_paths[], mode?: raw\|typed}` | 批量提交，逐路径返回 `{local_path, ok, task_id?, error?, ...}` |
| `/api/upload/list` | GET | — | 任务列表 |
| `/api/upload/status/{id}` | GET | — | 单任务状态 |
| `/api/upload/log/{id}` | GET | — | 任务日志 |
| `/api/upload/cancel/{id}` | POST | — | 取消 |

### 1.6 回放（ViewerManager / EgoViewerManager）

| API | 方法 | 参数 | 作用 |
|---|---|---|---|
| `/api/viewer/prepare` | POST | `{dataset_root, force?}` | 合并标注+渲染帧序列（clip 或全景自动识别） |
| `/api/viewer/frames` | GET | `?dataset` | 帧索引 index.json（未就绪 404） |
| `/api/viewer/frame` | GET | `?dataset&index` | 单帧 JPEG（immutable 长缓存，URL 带版本戳） |
| `/api/viewer/status/{id}` | GET | — | 渲染任务状态 |
| `/api/viewer/cancel/{id}` | POST | — | 取消 |
| `/api/viewer_ego/prepare` | POST | `{dataset_root, force?}` | GT_HDMAP_V4 单帧标注回放渲染 |
| `/api/viewer_ego/frames` / `frame` / `status/{id}` / `cancel/{id}` | GET/POST | 同上 | 单帧回放对应接口 |

## 2. CLI 脚本清单

### 2.1 `T/app.py` — Web 服务

参数见 [01-overview.md](01-overview.md) 4.1（--host/--port/--dataset-root/--work-dir/--calib-dir/--workers/--viewer-workers）。输入：数据集目录/BOS 路径；输出：HTTP 服务 + 落盘标注。

### 2.2 `gen_clip.py` — 点云建图 + clip 切分（L452）

输入：`--root` 数据集（frames/ + 位姿 + lidar + front_wide_camera）；输出：`--outdir` 下 full_*.png + clip_xxxx/ + clips_manifest.json。

| 参数 | 默认 | 说明 |
|---|---|---|
| `--root` / `--outdir` | 必填 | 数据集根 / clip 输出目录 |
| `--pose-source` | auto | auto/gps/ins/localization |
| `--pose-time-offset-ms` | 0 | 位姿查询时间偏移 |
| `--lidar-deskew` | off | 逐点时间戳+插值位姿运动补偿 |
| `--localization-subdir` / `--lidar-subdir` | 空 | 精定位子目录 / 备用 lidar 目录 |
| `--max-frames` / `--frame-stride` | 0 / 1 | 限帧 / 隔帧建图 |
| `--max-points-per-frame` | 30000 | 每帧点数上限 |
| `--front-only` | off | 仅保留 lidar 前方点 |
| `--min-z/--max-z` | -5.0/3.5 | lidar 系 z 过滤 |
| `--vehicle-min-z/--vehicle-max-z` | -0.2/2.8 | 车体系 z 过滤 |
| `--bev-voxel-size` | 0.12 | 体素降采样（0 禁用） |
| `--bev-density-cell-size` / `--bev-min-points-per-cell` | 0.20 / 2 | 密度滤波 |
| `--clip-length-meters/--clip-height-meters/--clip-overlap-meters` | 200/100/**10** | 窗口尺寸与重叠 |
| `--show-bev-trajectory/--hide-bev-trajectory` | hide | 轨迹叠加 |
| `--workers` | 0（自动） | 并行数 |

### 2.3 `bev_mapping.py` — 独立 BEV 建图（L2491）

与 gen_clip 共享建图参数（--root 默认指向历史服务器路径，需显式传；--max-frames 默认 600），另支持：`--pose-source` 多一个 `localization_v2` 选项、`--render-image-bev`（相机地面马赛克 BEV）、`--image-bev-x-min/x-max/side-range/grid-size/min-row-ratio`、`--export-dense-lidar`（逐帧导出 mapillary 着色稠密点云并写回 frame json）。输出：`--outdir`（默认 ./output）下 rgb_bev.png / mapillary_bev.png。

### 2.4 `merge_clip_2.py` — 标注融合（推荐，L610）

输入：`--clips-dir`（读各 clip lanes.json）；输出：`--out` merged JSON。

| 参数 | 默认 | 说明 |
|---|---|---|
| `--clips-dir` / `--out` | 必填 | clip 目录 / 输出路径 |
| `--render-target` | rgb_bev | 输出 points_pixels 用的全图视图 |
| `--min-overlap-meters` | 4.0 | 可合并的最小近点重叠长度 |
| `--point-distance-meters` | 0.5 | 近点距离阈值 |
| `--direction-cosine-threshold` | 0.95 | 端点切线方向余弦阈值 |
| `--endpoint-direction-meters` | 10.0 | 端点局部方向估计长度 |
| `--dedup-distance-meters` | 0.2 | 合并点去重距离 |
| `--comparison-spacing-meters` | 0.2 | 比较用重采样间距 |
| `--output-spacing-meters` | 0.3 | 输出重采样间距 |

### 2.5 `merge_clip.py` — 旧版融合（L149）

`--clips-dir --out [--render-target rgb_bev] [--overlap-threshold 0.6]`。仅 lane、按重叠率判据（dataset_gt_lane_aggregator），无 curb/Group/frame_global2ego。其 `clip_pixels_to_aligned` 仍被 `T/app.py` 复用。

### 2.6 `generate_map_gt.py` — 单帧真值（L197）

| 参数 | 默认 | 说明 |
|---|---|---|
| `--clips-dir` / `--merged-json` | 必填 | clip 目录（解析默认输出路径）/ merged JSON |
| `--outdir` | `<clips-dir>/../GT_HDMAP_V3` | 输出目录 |
| `--target` | both | lanes/curbs/both |
| `--forward-min/--forward-max` | 0.0/150.0 | ego 纵向保留范围（max 必须 > min） |
| `--overwrite` | off | 允许覆盖已存在帧 JSON（否则 FileExistsError） |

### 2.7 可视化三件套

- `visualize_lane_overlays.py`（L218）：子命令 `clip`（--clip-dir 必填，--image-name 默认 mapillary_bev.png，--out）/ `merged`（--clips-dir 必填，--merged-json 默认 <clips-dir>/merged_lanes.json，--view-stem 默认 mapillary_bev，--target lanes|curbs|groups，--out）。
- `visualize_gt_hdmap_v3.py`（L562）：子命令 `clip` / `merged`（同上）+ `gt_hdmap`（--clips-dir 必填，--merged-json，帧定位三选一 --selected-pose-index/--camera-file/--frame-file，--target lanes|curbs|both，--thickness 3，--out）+ `single_gt`（--dataset-root、--gt-json 必填，--thickness，--out）。
- `batch_visualize_gt.py`（L18）：`--dataset-root`（含 GT_HDMAP_V3 与 front_wide_camera）必填，`--workers 8`、`--fps 10`、`--crf 25`、`--keep-pngs`；逐帧调 visualize_gt_hdmap_v3 渲染后 ffmpeg 合成 `<数据集名>.mp4`。

### 2.8 `T/prepare_data.py` — db3 提取（L1838）

`--input`（.db3 或目录，必填）、`--output`（必填）、`--topic /localization/output`、`--max-frames 0`、`--skip-sensors`、`--skip-decode`（保留 .h265）、`--main-lidar`、`--no-slice`、`--slice-sec 30`、`--num-work 0`、`--list-topics`、`--log-level INFO`。输出 frames/ + localization/ + 各传感器目录 + extract_summary.json。**现行 pipeline 不调用本脚本**（BOS 数据已是目录结构）。

### 2.9 运维/辅助脚本

| 脚本 | 参数 | 输入→输出 |
|---|---|---|
| `sync_lanes_to_v2.py` | `--root`（默认 W/prepared）、`--dry-run` | localization_lanes.json 标注复制到 localization_v2_lanes.json（保留 v2 几何元数据白名单 KEEP_KEYS）+ 覆盖 lanes.json（lane_source=localization_v2）；数据集清单硬编码 26 个 collect-E2507_2808-* |
| `backfill_source_frames.py` | `--root`、`--dry-run` | 从 full_*.json 的 camera_file 索引回填各 lanes.json source_frames 的 sampled_traj_index/selected_pose_index/frame_file |
| `test_pipeline.py` | 位置参数 dataset_dir、`--clips-out`、`--skip-clips` | 本地数据集预检→（可选）切 clip 冒烟测试，打印分步耗时 |
| `utils/down_bos.py` | 位置参数 bos_path、`-o/--output`（默认 lane_label_tool/down_origin） | BOS 目录并行下载（8 线程，需 BOS_AK/SK 环境变量） |
| `utils/densify_points.py` | 位置参数 root_dir（可交互式输入） | 递归找「文件名与所在目录同名」的全景标注 json，段长>1.6m 时每 1m 插点，原地写回 |

### 2.10 批量 shell

| 脚本 | 用法 | 关键环境变量 |
|---|---|---|
| `run_gen_clip_batch.sh` | `[ROOT_DIR] [success_log] [fail_log]`；有效数据集=含 frames/+meta.json；成功日志去重 | PYTHON_BIN、WORKERS=8、DATASET_FILTER、MAX_DATASETS |
| `run_gt_visualize_batch.sh` | `[--force] <list.txt> [success_log] [fail_log]`；每数据集 generate_map_gt→batch_visualize_gt | PARALLEL=4、WORKERS=4、FPS=10、CRF=25、KEEP_PNGS、CLIPS_SUBDIR |
| `run_merge_visualize_batch.sh` | `[--force] <list.txt> [...]`；每数据集 merge_clip_2→visualize_lane_overlays | VIEW_STEM=mapillary_bev、CLIPS_SUBDIR |

## 3. lane_label_tool 界面功能

### 3.1 标注页 `/`（`S/index.html` + `S/app.js`，三栏布局）

- **左栏**：clip 导航、显示过滤/锁定未选中、缩略导航小地图、对象列表。
- **中央画布**：BEV 底图（ins_data_bev/localization_bev 切换，含全景选项）+ 透明度调节；单选/多选/框选；拖点、双击线段插点、双击空白新建、端点追加、按点切分、缩短前后端、批量平移/旋转（WASD/QE 精细步长）、路口端点框选连接。
- **右栏**：首帧相机投影预览（可开大图模态框缩放检查，选中对象高亮）；属性编辑（instance_id/class/subclass/color/orientation，lane 与 curb schema 不同）；Group 管理（double-line/split/merge，一线可属多组）；撤销/重做；快捷键与步长自定义。
- **保存**：1.5s 防抖自动保存 + 切 clip 前自动保存；revision 冲突提示；在线编辑者列表（心跳轮询）。
- 前端模块地图详见项目 `docs/标注项目结构.md`（state 单一数据源、finalizeMutation 统一收尾等约定）。

### 3.2 流水线页 `/pipeline`

填 BOS 路径（支持批量多行）→ 提交 → 进度条/状态/日志查看 → 取消 → 完成后「标注」按钮带 `?root=` 跳转标注页。

### 3.3 上传页 `/upload`

设置 data_type（写 upload_config.json）→ 填 bos_addr + 用户 prefix + 本地路径列表 → 批量提交（raw/typed 模式）→ 任务进度/日志/取消。

### 3.4 回放（viewer.js）

合并标注回放（clip/全景）与单帧标注回放（GT_HDMAP_V4）：prepare 异步渲染 → 帧序列播放（有标注帧叠加投影线，无标注帧播原图）→「重新生成」force 重跑。